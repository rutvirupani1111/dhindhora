"use client";
import { create } from "zustand";
import type { Doc } from "@/packages/renderer/core";
import { relayout, setQrEncoder } from "@/packages/renderer/layout";
import { fontsChanged } from "@/packages/renderer/scenes";
import { docScripts } from "@/packages/renderer/styles";
import { encodeQr } from "@/lib/qr";
import { loadDocFonts, loadScriptFonts, scriptFontsReady } from "./fonts";
import { idb, type HistEntry } from "./idb";
import { newProjectId } from "./newdoc";

setQrEncoder(encodeQr);

export type SyncState = "idle" | "local" | "sending" | "sent" | "failed" | "conflict";
const HIST_CAP = 200;
/** Canonical form for comparing docs. The server keeps the doc as jsonb, which reorders object keys, so a plain
 *  JSON.stringify of the same doc differs after a round trip. `lock` is derived layout, recomputed from the rest,
 *  so it never decides whether two edits disagree. */
export const canon = (v: unknown) => JSON.stringify(v, (k, x) => {
  if (k === "lock") return undefined;
  if (x && typeof x === "object" && !Array.isArray(x)) return Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, (x as Record<string, unknown>)[kk]]));
  return x;
});
export const eq = (a: unknown, b: unknown) => canon(a) === canon(b);

/** Three-way merge by brief field and scene id. A side that changed alone wins; both changed = conflict. */
export function merge3(base: Doc, mine: Doc, theirs: Doc): { doc: Doc; conflicts: string[] } {
  const conflicts: string[] = [];
  const pick = <T,>(k: string, b: T, m: T, t: T): T => {
    if (eq(m, b)) return t; if (eq(t, b) || eq(m, t)) return m;
    conflicts.push(k); return m;
  };
  const brief = { ...mine.brief } as any;
  for (const k of new Set([...Object.keys(base.brief), ...Object.keys(mine.brief), ...Object.keys(theirs.brief)])) {
    brief[k] = pick("brief." + k, (base.brief as any)[k], (mine.brief as any)[k], (theirs.brief as any)[k]);
  }
  const ids = new Set([...mine.scenes.map((s) => s.id), ...theirs.scenes.map((s) => s.id)]);
  const byId = (d: Doc, id: string) => d.scenes.find((s) => s.id === id);
  const merged = new Map<string, Doc["scenes"][number]>();
  for (const id of ids) {
    const b = byId(base, id), m = byId(mine, id), t = byId(theirs, id);
    if (m && t) merged.set(id, pick("scene." + id, b as typeof m | undefined, m, t) as typeof m);
    else if (m && !t) { if (!b || !eq(b, m)) merged.set(id, m); }
    else if (t && !m) { if (!b || !eq(b, t)) merged.set(id, t); }
  }
  const order = eq(mine.scenes.map((s) => s.id), base.scenes.map((s) => s.id)) ? theirs.scenes.map((s) => s.id) : mine.scenes.map((s) => s.id);
  for (const id of merged.keys()) if (!order.includes(id)) order.push(id);
  const doc: Doc = {
    ...mine, brief,
    style: pick("style", base.style, mine.style, theirs.style),
    aspect: pick("aspect", base.aspect, mine.aspect, theirs.aspect),
    lengthSec: pick("lengthSec", base.lengthSec, mine.lengthSec, theirs.lengthSec),
    seed: pick("seed", base.seed, mine.seed, theirs.seed),
    scenes: order.map((id) => merged.get(id)).filter(Boolean) as Doc["scenes"],
  };
  return { doc, conflicts };
}

type S = {
  id: string | null; doc: Doc | null; version: number; base: Doc | null;
  past: HistEntry[]; future: HistEntry[];
  sync: SyncState; serverVersion: number; publishedVersion: number | null; visibility: string; status: string;
  /** When the server asked us to wait (too many saves from this network): the time the next try goes out. */
  retryAt: number | null;
  conflict: { mine: Doc; theirs: Doc; version: number } | null;
  load: (id: string, doc: Doc, version: number, base: Doc | null, meta?: { visibility?: string; status?: string; publishedVersion?: number | null }, opts?: { saveLayout?: boolean }) => Promise<void>;
  commit: (label: string, fn: (d: Doc) => Doc, opts?: { coalesce?: string }) => void;
  undo: () => void; redo: () => void; jump: (pastIndex: number) => void;
  setMeta: (m: Partial<Pick<S, "visibility" | "status" | "publishedVersion">>) => void;
  resolveConflict: (keep: "mine" | "theirs") => void;
  flush: () => Promise<void>;
};

let syncTimer: number | undefined;
let histTimer: number | undefined;
let retryN = 0;
// one save at a time: a second PUT racing the first would carry a stale baseVersion, get a 409 and
// show the person a conflict with their own half-typed words. The request in flight re-schedules itself
// when the doc moved on while it was out; anyone who must see the latest save (publish, render) waits for it.
let inflight: Promise<void> | null = null;
let lastCoalesce: { key: string; at: number } | null = null;
// scripts whose fonts are on their way, so a burst of typing waits for one relayout, not one per key
const refitting = new Set<string>();
const BACKOFF = [2000, 5000, 15000, 60000];

export const useStudio = create<S>((set, get) => {
  const persist = () => {
    const s = get(); if (!s.id || !s.doc) return;
    // a copy in conflict is this tab's own: it is never written over the shared phone copy another tab will read
    if (s.conflict || s.sync === "conflict") return;
    idb.putDoc({ id: s.id, doc: s.doc, version: s.version, base: s.base, dirty: s.sync !== "sent" && s.sync !== "idle", updatedAt: Date.now(), visibility: s.visibility, status: s.status, publishedVersion: s.publishedVersion });
    window.clearTimeout(histTimer);
    histTimer = window.setTimeout(() => { const t = get(); if (t.id) idb.putHist({ id: t.id, past: t.past, future: t.future }); }, 500);
  };
  const schedule = (ms = 700) => { window.clearTimeout(syncTimer); syncTimer = window.setTimeout(() => get().flush(), ms); };
  // a word typed in a script whose fonts are not in yet was measured with a stand-in font: when they arrive,
  // every scene lays out again with the real ones, so the lock and the video agree
  const refit = (d: Doc) => {
    const missing = docScripts(d).filter((sc) => !scriptFontsReady(sc) && !refitting.has(sc));
    if (!missing.length) return;
    missing.forEach((sc) => refitting.add(sc));
    loadScriptFonts(missing).then(() => {
      missing.forEach((sc) => refitting.delete(sc));
      const s = get(); if (!s.doc) return;
      const doc = relayout({ ...s.doc, scenes: s.doc.scenes.map((x) => ({ ...x, lock: undefined })) }, undefined, Date.now());
      set({ doc, sync: s.sync === "sent" || s.sync === "idle" ? "local" : s.sync });
      persist(); schedule();
    });
  };
  if (typeof window !== "undefined") window.addEventListener("online", () => { retryN = 0; schedule(50); });

  return {
    id: null, doc: null, version: 0, base: null, past: [], future: [], sync: "idle", serverVersion: 0, publishedVersion: null, visibility: "private", status: "draft", conflict: null, retryAt: null,
    async load(id, doc, version, base, meta, opts) {
      // the layout lock measures text with the video fonts, so they must be in before relayout runs;
      // a slow or offline font gives up after 2.5 s rather than holding the studio closed
      const all = loadDocFonts(doc);
      let inTime = false;
      const fonts = Promise.race([all.then(() => { inTime = true; }), new Promise((ok) => setTimeout(ok, 2500))]);
      const [h] = await Promise.all([idb.getHist(id), fonts]);
      // fonts that came in after that: every scene was measured with stand-in letters, so it is laid out again with
      // the real ones and saved, and the link never plays a word wider than its card
      if (!inTime) all.then(() => {
        const s = get(); if (!s.doc || s.id !== id) return;
        fontsChanged();
        // a chit with no video yet has no layout to redo, so nothing changed and nothing is sent
        if (!s.doc.scenes.length) return;
        const doc = relayout({ ...s.doc, scenes: s.doc.scenes.map((x) => ({ ...x, lock: undefined })) }, undefined, Date.now());
        set({ doc, sync: s.sync === "sent" || s.sync === "idle" ? "local" : s.sync });
        persist(); schedule();
      });
      const laid = relayout(doc, undefined, Date.now());
      // a copy the server made (a translation) has no layout yet: lay it out here once and save it, so its link
      // plays the exact lines the studio shows
      const save = !!opts?.saveLayout && laid !== doc && version > 0;
      set({ id, doc: laid, version, base: base || doc, past: h?.past || [], future: h?.future || [], sync: save ? "local" : "idle", serverVersion: version, conflict: null, visibility: meta?.visibility || "private", status: meta?.status || "draft", publishedVersion: meta?.publishedVersion ?? null });
      if (save) { persist(); schedule(300); }
      refit(laid);
    },
    commit(label, fn, opts) {
      const s = get(); if (!s.doc) return;
      const next = relayout(fn(s.doc), undefined, Date.now());
      if (next === s.doc) return;
      const now = Date.now();
      const co = opts?.coalesce && lastCoalesce && lastCoalesce.key === opts.coalesce && now - lastCoalesce.at < 1200;
      lastCoalesce = opts?.coalesce ? { key: opts.coalesce, at: now } : null;
      let past = s.past;
      if (co && past.length) past = [...past.slice(0, -1), { ...past[past.length - 1], label }];
      else past = [...past, { label, doc: s.doc }].slice(-HIST_CAP);
      set({ doc: next, past, future: [], sync: "local" });
      persist(); schedule();
      refit(next);
    },
    undo() {
      const s = get(); if (!s.doc || !s.past.length) return;
      const prev = s.past[s.past.length - 1];
      set({ doc: prev.doc, past: s.past.slice(0, -1), future: [{ label: prev.label, doc: s.doc }, ...s.future], sync: "local" });
      lastCoalesce = null; persist(); schedule();
    },
    redo() {
      const s = get(); if (!s.doc || !s.future.length) return;
      const nx = s.future[0];
      set({ doc: nx.doc, future: s.future.slice(1), past: [...s.past, { label: nx.label, doc: s.doc }], sync: "local" });
      persist(); schedule();
    },
    jump(i) {
      const s = get(); if (!s.doc) return;
      if (i < 0 || i >= s.past.length) return;
      const target = s.past[i];
      const moved = [...s.past.slice(i + 1), { label: "Abhi", doc: s.doc }];
      // walking back i entries: each moved entry goes to the redo stack in order
      const future = moved.map((e, k) => ({ label: s.past[i + k]?.label ?? e.label, doc: e.doc })).concat(s.future);
      set({ doc: target.doc, past: s.past.slice(0, i), future, sync: "local" });
      persist(); schedule();
    },
    setMeta(m) { set(m as Partial<S>); persist(); },
    resolveConflict(keep) {
      const c = get().conflict; if (!c) return;
      const doc = keep === "mine" ? c.mine : c.theirs;
      set({ doc, base: c.theirs, version: c.version, conflict: null, sync: "local" });
      persist(); schedule(10);
    },
    async flush(): Promise<void> {
      if (inflight) { await inflight; return get().flush(); }
      const s = get(); if (!s.id || !s.doc || s.conflict) return;
      if (s.sync !== "local" && s.sync !== "failed") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) { set({ sync: "local" }); return; }
      const sent = s.doc;
      // only the edits that were in this doc get the server tick in the bahi
      const sentLen = s.past.length;
      let release!: () => void;
      inflight = new Promise<void>((ok) => { release = ok; });
      set({ sync: "sending" });
      try {
        let r: Response;
        try {
          if (s.version === 0) {
            r = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: s.id, doc: sent }) });
          } else {
            r = await fetch(`/api/projects/${s.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseVersion: s.version, doc: sent }) });
          }
        } catch { throw new Error("network"); }
        const j = await r.json().catch(() => ({}));
        if (r.status === 409 && s.version > 0 && j.doc) {
          const { doc, conflicts } = merge3(s.base || sent, get().doc!, j.doc);
          if (conflicts.length) { set({ conflict: { mine: get().doc!, theirs: j.doc, version: j.version }, sync: "conflict" }); return; }
          set({ doc: relayout(doc, undefined, Date.now()), base: j.doc, version: j.version, sync: "local" });
          persist(); schedule(10); return;
        }
        // the id belongs to a shop already on the server (another phone's, or a copied link): this one forks to a new
        // id and saves there. A 409 here is never a network problem, so it never shows the offline sign.
        if (r.status === 409 && s.version === 0 && j.error === "exists") {
          const from = s.id, to = newProjectId();
          idb.delDoc(from);
          set({ id: to, sync: "local" });
          persist();
          window.dispatchEvent(new CustomEvent("dh-forked", { detail: { from, to } }));
          schedule(10); return;
        }
        if (r.status === 404 && s.version > 0) {
          // saved before, but this browser can no longer reach it: signed out, another account, or closed
          set({ sync: "failed" }); persist();
          window.dispatchEvent(new CustomEvent("dh-lost", { detail: { id: s.id } }));
          return;
        }
        if (r.status === 429) {
          const wait = 1000 * Math.min(120, Number(r.headers.get("Retry-After")) || 30);
          set({ sync: "local", retryAt: Date.now() + wait }); persist();
          schedule(wait);
          return;
        }
        if (r.status >= 400 && r.status < 500) {
          // the server said no for a reason retrying will not fix: say what it was, keep the edits on this device
          set({ sync: "failed", past: get().past.map((e) => (e.confirmed ? e : { ...e, failed: true })) }); persist();
          window.dispatchEvent(new CustomEvent("dh-rejected", { detail: { message: j.message || "", code: j.error || String(r.status) } }));
          return;
        }
        if (!r.ok) throw new Error("server");
        retryN = 0;
        const still = get().doc === sent;
        // a first save gets its real id from the server: the id made on this phone was only a draft key
        const moved = s.version === 0 && typeof j.id === "string" && j.id !== s.id && get().id === s.id ? { from: s.id, to: j.id as string } : null;
        set({ retryAt: null });
        set({
          ...(moved ? { id: moved.to } : {}),
          version: j.version, base: sent, serverVersion: j.version, sync: still ? "sent" : "local",
          past: get().past.map((e, i) => (i < sentLen ? { ...e, confirmed: true, failed: false } : e)),
        });
        persist();
        if (moved) {
          idb.delDoc(moved.from); idb.delHist(moved.from);
          idb.putHist({ id: moved.to, past: get().past, future: get().future });
          window.dispatchEvent(new CustomEvent("dh-moved", { detail: moved }));
        }
        if (!still) schedule(300);
        window.dispatchEvent(new CustomEvent("dh-saved", { detail: { version: j.version } }));
      } catch (e) {
        set({ sync: navigator.onLine ? "failed" : "local", past: get().past.map((x) => (x.confirmed ? x : { ...x, failed: true })) });
        persist();
        const wait = BACKOFF[Math.min(retryN++, BACKOFF.length - 1)];
        // only a request that never reached the server is "kept here until the net is back"
        window.dispatchEvent(new CustomEvent((e as Error).message === "network" ? "dh-offline" : "dh-server-error"));
        schedule(wait);
      } finally {
        inflight = null; release();
      }
    },
  };
});
