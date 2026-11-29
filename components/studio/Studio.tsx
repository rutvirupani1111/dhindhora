"use client";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Doc } from "@/packages/renderer/core";
import { REGIONAL, STYLE_ORDER, isRegional, migrate } from "@/packages/renderer/core";
import { STYLES } from "@/packages/renderer/styles";
import { coverTime } from "@/packages/renderer/frame";
import { loadStyleFonts } from "@/lib/client/fonts";
import { idb } from "@/lib/client/idb";
import { blankDoc, newProjectId } from "@/lib/client/newdoc";
import { reshuffle } from "@/lib/client/edit";
import { eq, useStudio } from "@/lib/client/store";
import { DocCanvas } from "../DocCanvas";
import { useShell } from "../Shell";
import { Board } from "./Board";
import { Booth } from "./Booth";
import { Parchi } from "./Parchi";
import { Press } from "./Press";

export type At = "parchi" | "board" | "booth" | "press";
/** Four numbered steps. The verb says what you do there; the place name is the world's name for it. */
const PLACES: { at: At; verb: string; en: string; place: string; placeEn: string }[] = [
  { at: "parchi", verb: "Likho", en: "Write", place: "parchi", placeEn: "brief" },
  { at: "board", verb: "Dekho", en: "Review", place: "deewar", placeEn: "wall" },
  { at: "booth", verb: "Sajao", en: "Edit", place: "tambu", placeEn: "booth" },
  { at: "press", verb: "Bhejo", en: "Send", place: "chhapakhana", placeEn: "press" },
];

export function Studio({ id, initialAt, ai = false }: { id: string; initialAt: At; ai?: boolean }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { setDrum, lang, toast, clearToast } = useShell();
  const doc = useStudio((s) => s.doc);
  const sync = useStudio((s) => s.sync);
  const conflict = useStudio((s) => s.conflict);
  const version = useStudio((s) => s.version);
  const [at, setAtS] = useState<At>(initialAt);
  const [bahi, setBahi] = useState(false);
  const [rects, setRects] = useState<Record<string, DOMRect> | null>(null);

  const [palette, setPalette] = useState(false);
  // this browser cannot open the shop at this URL (another phone's or account's, or closed): what it can do instead
  const [lost, setLost] = useState<{ copy: Doc | null } | null>(null);
  // a toast belongs to the place it was raised in: moving on clears it
  const setAt = (a: At) => { clearToast(); setAtS(a); router.replace(`/studio/${id}?at=${a}`, { scroll: false }); window.scrollTo({ top: 0 }); };
  useEffect(() => { const a = sp.get("at") as At | null; if (a && a !== at) setAtS(a); }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps
  // the drummer and other fixed props read the current place from <html data-place>
  useEffect(() => { document.documentElement.dataset.place = at; return () => { delete document.documentElement.dataset.place; }; }, [at]);

  // first paint from IndexedDB, server copy reconciles in the background
  useEffect(() => {
    let alive = true;
    (async () => {
      const local = await idb.getDoc(id);
      const st = useStudio.getState();
      if (local && alive) await st.load(id, migrate(local.doc), local.version, local.base, { visibility: local.visibility, status: local.status, publishedVersion: local.publishedVersion });
      // a brand-new shop has nothing on the server yet: open the blank chit at once
      if (!local && sp.get("new") === "1") { if (alive) await useStudio.getState().load(id, blankDoc(), 0, null); return; }
      const r = await fetch(`/api/projects/${id}`).catch(() => null);
      if (!alive) return;
      // a 404 for a studio URL this browser never made (or made and lost): never a blank chit whose saves cannot land
      if (r?.status === 404 && sp.get("new") !== "1" && (!local || local.version > 0)) {
        const pub = local ? null : await fetch(`/v/${id}/data.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (!alive) return;
        setLost({ copy: local ? local.doc : pub ? migrate(pub) : null });
        return;
      }
      if (r?.ok) {
        const j = await r.json();
        const meta = { visibility: j.visibility, status: j.status, publishedVersion: j.published_version };
        // a save that reached the server just before a reload leaves the phone copy marked dirty with the old version:
        // when the server already holds the same doc, take its version instead of sending it again
        const same = !!local && eq(local.doc, j.doc);
        // a language copy arrives from the server without a layout: it is laid out here in its script and saved once
        if (!local || same || (!local.dirty && j.version >= local.version)) await useStudio.getState().load(id, migrate(same ? local!.doc : j.doc), j.version, j.doc, meta, { saveLayout: sp.get("bhasha") === "1" });
        else { useStudio.getState().setMeta(meta); if (local.dirty) { useStudio.setState({ sync: "local" }); useStudio.getState().flush(); } }
      } else if (!local) {
        await useStudio.getState().load(id, blankDoc(), 0, null);
      } else if (local.dirty) { useStudio.setState({ sync: "local" }); useStudio.getState().flush(); }
    })();
    return () => { alive = false; };
  }, [id]);

  useEffect(() => {
    const ok = () => { setDrum("nod"); setTimeout(() => setDrum("idle"), 600); };
    const off = () => { setDrum("shrug", lang === "en" ? "Kept here; it goes out when the net is back" : "Yahin rakh liya, net aate hi bhej denge"); setTimeout(() => setDrum("idle"), 2400); };
    const srv = () => toast(lang === "en" ? "The server did not answer. Trying again shortly." : "Server ne jawab nahi diya. Thodi der mein phir bhejenge.");
    const rejected = (e: Event) => {
      const d = (e as CustomEvent<{ message: string; code: string }>).detail;
      toast(d.message || (lang === "en" ? "This change was not accepted. Your edits are kept here." : "Ye badlaav server ne nahi liya. Likhawat yahin surakshit hai."));
    };
    const forked = (e: Event) => {
      const d = (e as CustomEvent<{ from: string; to: string }>).detail;
      router.replace(`/studio/${d.to}?at=${at}`, { scroll: false });
      toast(lang === "en" ? "That address was another shop's, so this one got its own new address." : "Ye pata kisi aur dukaan ka tha, isliye is dukaan ko naya pata mila.");
    };
    const lostIt = () => setLost({ copy: useStudio.getState().doc });
    window.addEventListener("dh-saved", ok); window.addEventListener("dh-offline", off); window.addEventListener("dh-server-error", srv);
    window.addEventListener("dh-rejected", rejected); window.addEventListener("dh-forked", forked); window.addEventListener("dh-lost", lostIt);
    return () => {
      window.removeEventListener("dh-saved", ok); window.removeEventListener("dh-offline", off); window.removeEventListener("dh-server-error", srv);
      window.removeEventListener("dh-rejected", rejected); window.removeEventListener("dh-forked", forked); window.removeEventListener("dh-lost", lostIt);
    };
  }, [setDrum, toast, lang, router, at]);

  /** Starts a new shop on this browser: from a copy of the old one when there is one, else a blank chit. */
  const startOver = async (from: Doc | null) => {
    const nid = newProjectId();
    const d = from ? { ...from } : blankDoc();
    await idb.putDoc({ id: nid, doc: d, version: 0, base: null, dirty: true, updatedAt: Date.now() });
    setLost(null);
    router.replace(`/studio/${nid}?at=${from && from.scenes.length ? "booth" : "parchi"}`);
  };

  // ask the browser what it can encode while the person is still writing, so the press answers at once
  useEffect(() => {
    const go = () => { import("@/lib/client/export").then((m) => m.probeFormat()).catch(() => undefined); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go); else setTimeout(go, 1500);
  }, []);

  // global keys: undo / redo, and Ctrl/Cmd+K for the command palette
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); return; }
      const tgt = e.target as HTMLElement;
      if (tgt.closest("input,textarea,[contenteditable=true]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) useStudio.getState().redo(); else useStudio.getState().undo(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const en = lang === "en";
  // honest save sign: a shop that was never saved does not claim "sent". s is the short form for narrow phones.
  const sign = version === 0 && (sync === "idle" || sync === "sent")
    ? { t: en ? "Not saved yet" : "Abhi save nahi", s: en ? "○ Draft" : "○ Kaccha", c: "bg-dusk text-chai" }
    : sync === "sent" || sync === "idle" ? { t: en ? "Saved ✓" : "Bhej diya ✓", s: en ? "✓ Saved" : "✓ Bheja", c: "bg-tota text-chai" }
    : sync === "sending" ? { t: en ? "Saving" : "Bhej rahe hain", s: en ? "… Saving" : "… Ja raha", c: "bg-chai text-kohl" }
    : sync === "failed" ? { t: en ? "Retry" : "Phir bhejo", s: en ? "↻ Retry" : "↻ Phir", c: "bg-mirchi text-chai" }
    : sync === "conflict" ? { t: en ? "Two versions" : "Do version", s: en ? "! Two" : "! Do", c: "bg-genda text-kohl" }
    : { t: en ? "Saved here" : "Yahin rakh liya", s: en ? "▣ Here" : "▣ Yahin", c: "bg-haldi text-kohl" };

  const lostSheet = lost && (
    <div className="fixed inset-0 z-[60] bg-kohl/70 flex items-end sm:items-center justify-center p-3">
      <div role="dialog" aria-modal="true" aria-labelledby="lost-h" className="w-full max-w-[480px] bg-chai text-kohl border-4 border-kohl hard-lg p-4 flex flex-col gap-3">
        <h2 id="lost-h" className="m-0 font-display text-[24px] leading-tight">{en ? "This shop belongs to another phone or account" : "Ye dukaan kisi aur phone ya khaate ki hai"}</h2>
        <p className="m-0 text-[15px]">{en ? "This browser cannot save to it. Sign in with the account that made it, or start a new shop here." : "Is browser se ismein save nahi hoga. Jis khaate se bani thi usse login karo, ya yahin nayi dukaan banao."}{lost.copy ? (en ? " The copy keeps everything written so far." : " Nakal mein ab tak ki saari likhawat rahegi.") : ""}</p>
        <a className="tin-btn" href={`/signin?next=${encodeURIComponent(`/studio/${id}?at=${at}`)}`}>{en ? "Sign in" : "Login karo"}</a>
        <button className="tin-btn chai" onClick={() => startOver(lost.copy)}>{lost.copy ? (en ? "Make a new shop from a copy" : "Iski nakal se nayi dukaan banao") : (en ? "Start a new shop" : "Nayi dukaan banao")}</button>
        <Link href="/" className="text-peacock font-bold min-h-[44px] flex items-center">{en ? "← Back to the lane" : "← Gali mein wapas"}</Link>
      </div>
    </div>
  );

  if (!doc) {
    return (
      <div className="min-h-svh tent grid place-items-center p-4">
        <div className="w-[min(92vw,420px)] aspect-[9/16] shutter-steel border-4 border-kohl" aria-label="Dukaan khul rahi hai" />
        {lostSheet}
      </div>
    );
  }
  const goBoard = (r: Record<string, DOMRect>) => { setRects(r); setAt("board"); };
  const made = doc.scenes.length > 0;

  return (
    <div className="min-h-svh bg-dusk text-chai">
      <header className="studio-head sticky top-0 z-30 bg-kohl border-b-4 border-haldi">
        <div className="flex items-center gap-2 px-3 py-1.5">
          <Link href="/" className="font-display text-[22px] text-chai no-underline min-h-[44px] min-w-[44px] flex items-center" aria-label={en ? "Back to the lane" : "Gali mein wapas"}>ढिं</Link>
          <h1 className="m-0 font-display text-[clamp(18px,4.6vw,24px)] truncate flex-1 min-w-0" style={{ viewTransitionName: `title-${id}` }}>{doc.brief.name || (en ? "New shop" : "Nayi dukaan")}{isRegional(doc.brief.lang) && <span className="text-haldi text-[0.8em]" lang={doc.brief.lang}> ({REGIONAL[doc.brief.lang].native})</span>}</h1>
          {/* on a short screen the four steps move up into this row, which gives the work 52 px back */}
          <Steps compact at={at} made={made} en={en} go={setAt} onLocked={() => toast(en ? "First fill the chit and press Make" : "Pehle parchi bharo aur Banao dabao")} />
          <button className={`min-h-[44px] px-2 border-2 border-chai text-[14px] leading-tight font-bold max-w-[42vw] shrink-0 ${sign.c}`} onClick={() => { if (sync === "failed") useStudio.getState().flush(); else setBahi(true); }} aria-label={`${sign.t}. ${en ? "Open the history ledger" : "Bahi kholo"}`}>
            <span className="sign-long">{sign.t}</span><span className="sign-short" aria-hidden>{sign.s}</span>
          </button>
        </div>
        <Steps at={at} made={made} en={en} go={setAt} onLocked={() => toast(en ? "First fill the chit and press Make" : "Pehle parchi bharo aur Banao dabao")} />
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main key={at} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 420, damping: 34 }}>
          {at === "parchi" && <Parchi onMade={goBoard} ai={ai} />}
          {at === "board" && <Board rects={rects} onClearRects={() => setRects(null)} onOpenBooth={() => setAt("booth")} onOpenParchi={() => setAt("parchi")} />}
          {at === "booth" && (made ? <Booth onOpenPress={() => setAt("press")} onOpenBahi={() => setBahi(true)} /> : <NotYet en={en} onOpenParchi={() => setAt("parchi")} />)}
          {at === "press" && (made ? <Press id={id} ai={ai} onOpenBooth={() => setAt("booth")} /> : <NotYet en={en} onOpenParchi={() => setAt("parchi")} />)}
        </motion.main>
      </AnimatePresence>

      {bahi && <Bahi onClose={() => setBahi(false)} />}
      {palette && <Palette onClose={() => setPalette(false)} made={made} go={(a) => setAt(a)} openBahi={() => setBahi(true)} />}
      {conflict && <ConflictSheet mine={conflict.mine} theirs={conflict.theirs} onPick={(k) => { useStudio.getState().resolveConflict(k); toast(k === "mine" ? "Yahan wala rakha" : "Server wala rakha"); }} />}
      {lostSheet}
    </div>
  );
}

/** The four numbered steps. Full: a row of tabs under the title. Compact (short screens only): inside the title row. */
function Steps({ compact, at, made, en, go, onLocked }: { compact?: boolean; at: At; made: boolean; en: boolean; go: (a: At) => void; onLocked: () => void }) {
  return (
    <nav className={compact ? "steps-compact" : "steps-full grid grid-cols-4"} aria-label={en ? "Steps" : "Kadam"}>
      {PLACES.map((p, i) => {
        const locked = i > 0 && !made;
        const here = at === p.at;
        return (
          <button key={p.at} aria-current={here ? "step" : undefined} aria-disabled={locked || undefined}
            onClick={() => { if (locked) { onLocked(); return; } go(p.at); }}
            className={compact
              ? `min-h-[44px] min-w-[44px] px-2 border-2 border-dusk cursor-pointer flex items-baseline justify-center gap-1 leading-none ${here ? "bg-haldi text-kohl" : locked ? "bg-kohl text-chai/45" : "bg-kohl text-chai"}`
              : `min-h-[52px] min-w-0 px-1 py-1 border-0 border-r-2 last:border-r-0 border-dusk cursor-pointer flex flex-col items-center justify-center leading-tight ${here ? "bg-haldi text-kohl" : locked ? "bg-kohl text-chai/45" : "bg-kohl text-chai"}`}>
            <span className="flex items-baseline gap-1"><span className="step-n">{i + 1}</span><span className="font-bold text-[15px] step-verb">{en ? p.en : p.verb}</span></span>
            {!compact && <span className={`text-[11px] ${here ? "text-kohl/80" : "opacity-70"}`}>{en ? p.placeEn : p.place}</span>}
          </button>
        );
      })}
    </nav>
  );
}

/** A place opened from a link before anything was made: chalk dots and one way forward. */
function NotYet({ en, onOpenParchi }: { en: boolean; onOpenParchi: () => void }) {
  return (
    <div className="rangoli min-h-[70svh] grid place-items-center p-6 text-center">
      <div className="bg-kohl text-chai p-4 border-2 border-chai max-w-[360px]">
        <p className="m-0 mb-3">{en ? "Nothing to show here yet. Fill the chit and press Make first." : "Yahan abhi kuch nahi. Pehle parchi bharo aur Banao dabao."}</p>
        <button className="tin-btn" onClick={onOpenParchi}>{en ? "1. Fill the chit" : "1. Parchi bharo"}</button>
      </div>
    </div>
  );
}

/** Munim ji's Bahi: a ledger of named edits; tap a line to jump there. */
function Bahi({ onClose }: { onClose: () => void }) {
  const past = useStudio((s) => s.past);
  const future = useStudio((s) => s.future);
  const sync = useStudio((s) => s.sync);
  return (
    <div className="fixed inset-0 z-50 bg-kohl/60" onClick={onClose}>
      <div role="dialog" aria-label="Munim ji ki Bahi" onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 max-h-[70svh] overflow-y-auto bg-[#8f1d1d] border-t-4 border-kohl p-3">
        <div className="paper-lines border-2 border-kohl p-3 text-kohl">
          <div className="flex items-center justify-between mb-2"><h2 className="m-0 font-display text-[24px]">Munim ji ki Bahi</h2><button className="tin-btn chai" onClick={onClose}>Band</button></div>
          {past.length === 0 && <p className="m-0">Abhi koi likhawat nahi.</p>}
          <ol className="m-0 p-0 list-none">
            {past.map((e, i) => (
              <li key={i} className="flex items-center gap-2 border-b border-[rgba(0,112,122,.25)]">
                <button className="flex-1 min-h-[44px] text-left bg-transparent border-0 cursor-pointer" onClick={() => { useStudio.getState().jump(i); onClose(); }}>
                  <span className="mono text-[13px] mr-2">{String(i + 1).padStart(3, "0")}</span>{e.label}
                </button>
                {e.confirmed ? <span className="text-tota font-bold" aria-label="Server ne maan liya">✓</span> : e.failed ? <button className="chip text-mirchi" onClick={() => useStudio.getState().flush()}>Phir bhejo</button> : <span className="text-[13px]">{sync === "sending" ? "..." : "phone pe"}</span>}
              </li>
            ))}
            <li className="min-h-[44px] flex items-center font-bold">Abhi yahan</li>
            {future.map((e, i) => <li key={"f" + i} className="min-h-[36px] flex items-center opacity-50 line-through">{e.label}</li>)}
          </ol>
        </div>
      </div>
    </div>
  );
}

function ConflictSheet({ mine, theirs, onPick }: { mine: Doc; theirs: Doc; onPick: (k: "mine" | "theirs") => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-kohl/70">
      <div role="dialog" aria-label="Do version" className="absolute inset-x-0 bottom-0 bg-chai text-kohl border-t-4 border-kohl p-4">
        <p className="m-0 mb-3 font-bold">Isi scene ko do jagah badla gaya. Kaunsa rakhein?</p>
        <div className="grid grid-cols-2 gap-3">
          {([["mine", mine, "Yahan wala rakho"], ["theirs", theirs, "Server wala rakho"]] as const).map(([k, d, l]) => (
            <div key={k} className="flex flex-col gap-2">
              <div className="border-2 border-kohl"><DocCanvas doc={d} t={coverTime(d)} detail={0} /></div>
              <button className="tin-btn" onClick={() => onPick(k)}>{l}</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

type Cmd = { id: string; hi: string; en: string; run: () => void; needsScenes?: boolean };
/** Command palette (Ctrl/Cmd+K): every studio action by name, in Hinglish or English. */
function Palette({ onClose, go, openBahi, made }: { onClose: () => void; go: (a: At) => void; openBahi: () => void; made: boolean }) {
  const { lang, setLang, calm, setCalm, toast } = useShell();
  const commit = useStudio((s) => s.commit);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const styles = STYLE_ORDER.map((st): Cmd => ({ id: "style-" + st, hi: `Rang: ${STYLES[st].label}`, en: `Style: ${STYLES[st].label}`, needsScenes: true, run: () => { loadStyleFonts(st).then(() => commit(`Rang badla: ${STYLES[st].label}`, (d) => ({ ...d, style: st }))); } }));
  const aspects = (["9:16", "1:1", "16:9"] as const).map((a): Cmd => ({ id: "aspect-" + a, hi: `Naap ${a}`, en: `Aspect ${a}`, run: () => commit(`Naap ${a}`, (d) => ({ ...d, aspect: a })) }));
  const all: Cmd[] = [
    { id: "parchi", hi: "1. Likho: parchi kholo", en: "1. Write: open the brief", run: () => go("parchi") },
    { id: "board", hi: "2. Dekho: deewar pe scenes", en: "2. Review: scenes on the wall", needsScenes: true, run: () => go("board") },
    { id: "booth", hi: "3. Sajao: tambu mein edit", en: "3. Edit: open the booth", needsScenes: true, run: () => go("booth") },
    { id: "press", hi: "4. Bhejo: video ya link", en: "4. Send: file or link", needsScenes: true, run: () => go("press") },
    { id: "shuffle", hi: "Phir se phento (naya take)", en: "Shuffle again (new take)", needsScenes: true, run: () => commit("Naya take", (d) => reshuffle(d)) },
    { id: "play", hi: "Chalao / roko", en: "Play / pause", needsScenes: true, run: () => { go("booth"); setTimeout(() => window.dispatchEvent(new Event("dh-play")), 350); } },
    { id: "undo", hi: "Wapas (undo)", en: "Undo", run: () => useStudio.getState().undo() },
    { id: "redo", hi: "Aage (redo)", en: "Redo", run: () => useStudio.getState().redo() },
    { id: "bahi", hi: "Bahi: saari likhawat", en: "History ledger", run: openBahi },
    ...styles, ...aspects,
    { id: "calm", hi: calm ? "Shaant mode band" : "Shaant mode chalu", en: calm ? "Calm mode off" : "Calm mode on", run: () => setCalm(!calm) },
    { id: "lang", hi: "English mein dikhao", en: "Show in Hinglish", run: () => setLang(lang === "en" ? "hi-Latn" : "en") },
    { id: "home", hi: "Gali mein wapas", en: "Back to the lane", run: () => { location.href = "/"; } },
  ];
  const needle = q.trim().toLowerCase();
  const list = all.filter((c) => !needle || c.hi.toLowerCase().includes(needle) || c.en.toLowerCase().includes(needle));
  const pick = (c: Cmd | undefined) => {
    if (!c) return;
    if (c.needsScenes && !made) { toast(lang === "en" ? "First fill the chit and press Make" : "Pehle parchi bharo aur Banao dabao"); return; }
    onClose(); c.run();
  };
  return (
    <div className="fixed inset-0 z-[70] bg-kohl/70 flex items-start justify-center pt-[12vh] px-4" onClick={onClose}>
      <div role="dialog" aria-label={lang === "en" ? "Commands" : "Hukum"} className="w-full max-w-[520px] bg-chai text-kohl border-4 border-kohl hard-lg" onClick={(e) => e.stopPropagation()}>
        <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} placeholder={lang === "en" ? "Type an action: style, undo, send" : "Kya karna hai? jaise: rang, wapas, bhejo"}
          aria-label={lang === "en" ? "Search actions" : "Hukum dhoondho"} aria-controls="dh-cmds" aria-activedescendant={list[hi] ? "cmd-" + list[hi].id : undefined}
          className="w-full min-h-[52px] px-3 text-[17px] bg-[var(--paper)] border-0 border-b-4 border-kohl outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); onClose(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(list.length - 1, h + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); pick(list[hi]); }
          }} />
        <ul id="dh-cmds" role="listbox" className="m-0 p-0 list-none max-h-[50svh] overflow-y-auto">
          {list.map((c, i) => (
            <li key={c.id} id={"cmd-" + c.id} role="option" aria-selected={i === hi}>
              <button className={`w-full min-h-[44px] text-left px-3 border-0 border-b border-kohl/15 cursor-pointer ${i === hi ? "bg-haldi" : "bg-transparent"} ${c.needsScenes && !made ? "opacity-50" : ""}`}
                onMouseEnter={() => setHi(i)} onClick={() => pick(c)}>
                {lang === "en" ? c.en : c.hi}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="px-3 py-3">{lang === "en" ? "Nothing matches" : "Aisa kuch nahi mila"}</li>}
        </ul>
        <p className="m-0 px-3 py-2 text-[13px] border-t-2 border-kohl">Ctrl/Cmd + K, ↑ ↓, Enter, Esc</p>
      </div>
    </div>
  );
}
