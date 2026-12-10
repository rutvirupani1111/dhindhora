"use client";
import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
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
import { eq, merge3, useStudio } from "@/lib/client/store";
import { DocCanvas } from "../DocCanvas";
import { useShell } from "../Shell";
import { Board } from "./Board";
import { Parchi } from "./Parchi";

// the editor and the video maker (with its MP4 encoder) load only when opened, so the form appears fast on a slow phone
const Loading = () => <div className="min-h-[50svh] grid place-items-center text-chai" role="status">Loading…</div>;
const Booth = dynamic(() => import("./Booth").then((m) => m.Booth), { ssr: false, loading: Loading });
const Press = dynamic(() => import("./Press").then((m) => m.Press), { ssr: false, loading: Loading });

export type At = "parchi" | "board" | "booth" | "press";
/** Four numbered steps, each named for what you do there. */
const PLACES: { at: At; hi: string; en: string }[] = [
  { at: "parchi", hi: "Details", en: "Details" },
  { at: "board", hi: "Scenes", en: "Scenes" },
  { at: "booth", hi: "Preview", en: "Preview" },
  { at: "press", hi: "Share", en: "Share" },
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
  const [lost, setLost] = useState<{ copy: Doc | null; why: "not_yours" | "not_found" } | null>(null);
  const retryAt = useStudio((s) => s.retryAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!retryAt) return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [retryAt]);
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
      if ((r?.status === 404 || r?.status === 403) && sp.get("new") !== "1" && (!local || local.version > 0)) {
        const pub = local ? null : await fetch(`/v/${id}/data.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (!alive) return;
        setLost({ copy: local ? local.doc : pub ? migrate(pub) : null, why: r.status === 403 ? "not_yours" : "not_found" });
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
        else {
          useStudio.getState().setMeta(meta);
          if (local.dirty && j.version > local.version) {
            // another tab or phone saved since this copy was made: merge here, and ask only when both changed the same thing
            const { doc: merged, conflicts } = merge3(local.base ? migrate(local.base) : migrate(j.doc), migrate(local.doc), migrate(j.doc));
            if (conflicts.length) useStudio.setState({ conflict: { mine: migrate(local.doc), theirs: migrate(j.doc), version: j.version }, sync: "conflict" });
            else { await useStudio.getState().load(id, merged, j.version, j.doc, meta); useStudio.setState({ sync: "local" }); useStudio.getState().flush(); }
          } else if (local.dirty) { useStudio.setState({ sync: "local" }); useStudio.getState().flush(); }
        }
      } else if (!local) {
        await useStudio.getState().load(id, blankDoc(), 0, null);
      } else if (local.dirty) { useStudio.setState({ sync: "local" }); useStudio.getState().flush(); }
    })();
    return () => { alive = false; };
  }, [id]);

  useEffect(() => {
    const ok = () => { setDrum("nod"); setTimeout(() => setDrum("idle"), 600); };
    const off = () => { setDrum("shrug", lang === "en" ? "Saved on this phone. It will upload when you are online." : "Is phone pe save hai. Net aate hi upload hoga."); setTimeout(() => setDrum("idle"), 2400); };
    const srv = () => toast(lang === "en" ? "The server did not answer. Trying again shortly." : "Server ne jawab nahi diya. Thodi der mein phir try karenge.");
    const rejected = (e: Event) => {
      const d = (e as CustomEvent<{ message: string; code: string }>).detail;
      toast(d.message || (lang === "en" ? "This change was not accepted. Your edits are kept on this phone." : "Ye badlaav server ne nahi liya. Aapka kaam is phone pe surakshit hai."));
    };
    const forked = (e: Event) => {
      const d = (e as CustomEvent<{ from: string; to: string }>).detail;
      router.replace(`/studio/${d.to}?at=${at}`, { scroll: false });
      toast(lang === "en" ? "That link belonged to another video, so this one got its own new link." : "Wo link kisi aur video ka tha, isliye is video ko naya link mila.");
    };
    const lostIt = () => setLost({ copy: useStudio.getState().doc, why: "not_yours" });
    // the first save names the shop on the server: the address bar follows quietly, nothing for the owner to do
    const moved = (e: Event) => router.replace(`/studio/${(e as CustomEvent<{ to: string }>).detail.to}?at=${at}`, { scroll: false });
    window.addEventListener("dh-moved", moved);
    window.addEventListener("dh-saved", ok); window.addEventListener("dh-offline", off); window.addEventListener("dh-server-error", srv);
    window.addEventListener("dh-rejected", rejected); window.addEventListener("dh-forked", forked); window.addEventListener("dh-lost", lostIt);
    return () => {
      window.removeEventListener("dh-saved", ok); window.removeEventListener("dh-offline", off); window.removeEventListener("dh-server-error", srv);
      window.removeEventListener("dh-rejected", rejected); window.removeEventListener("dh-forked", forked); window.removeEventListener("dh-lost", lostIt);
      window.removeEventListener("dh-moved", moved);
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
  // the save state in words: a video that was never saved does not claim "saved". s is the short form for narrow phones.
  const sign = version === 0 && (sync === "idle" || sync === "sent")
    ? { t: en ? "Not saved yet" : "Abhi save nahi", s: en ? "Not saved" : "Save nahi", c: "bg-dusk text-chai" }
    : sync === "sent" || sync === "idle" ? { t: en ? "Saved" : "Save ho gaya", s: en ? "Saved" : "Saved", c: "bg-tota text-chai" }
    : sync === "sending" ? { t: en ? "Saving…" : "Save ho raha…", s: en ? "Saving…" : "Saving…", c: "bg-chai text-kohl" }
    : sync === "failed" ? { t: en ? "Not saved. Retry" : "Save nahi hua. Phir try karo", s: en ? "Retry" : "Retry", c: "bg-mirchi text-chai" }
    : sync === "conflict" ? { t: en ? "Two versions" : "Do version", s: en ? "Two versions" : "Do version", c: "bg-genda text-kohl" }
    : { t: en ? "Not saved yet. Press Make video to save" : "Abhi save nahi hua. Video banao dabaiye", s: en ? "Not saved yet" : "Save nahi hua", c: "bg-haldi text-kohl" };
  const waitS = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;

  const lostSheet = lost && (
    <div className="fixed inset-0 z-[60] bg-kohl/70 flex items-end sm:items-center justify-center p-3">
      <div role="dialog" aria-modal="true" aria-labelledby="lost-h" className="w-full max-w-[480px] bg-chai text-kohl border-4 border-kohl hard-lg p-4 flex flex-col gap-3">
        {lost.why === "not_yours" ? (
          <>
            <h2 id="lost-h" className="m-0 font-display text-[24px] leading-tight">{en ? "This video belongs to another account" : "Ye video kisi aur account ka hai"}</h2>
            <p className="m-0 text-[15px]">{en ? "This browser cannot save to it. Sign in with the account that made it, or start a new video." : "Is browser se ismein save nahi hoga. Jis account se bana tha usse sign in kijiye, ya naya video banaiye."}{lost.copy ? (en ? " The copy keeps everything written so far." : " Copy mein ab tak ka sab likha rahega.") : ""}</p>
            <a className="tin-btn" href={`/signin?next=${encodeURIComponent(`/studio/${id}?at=${at}`)}`}>{en ? "Sign in" : "Sign in kijiye"}</a>
          </>
        ) : (
          <>
            <h2 id="lost-h" className="m-0 font-display text-[24px] leading-tight">{en ? "We can't find this video" : "Ye video nahi mila"}</h2>
            <p className="m-0 text-[15px]">{en ? "It may not have been saved yet. Open it on the phone where you made it, or start a new one." : "Shayad ye abhi save nahi hua. Jis phone pe banaya tha wahan kholiye, ya naya banaiye."}</p>
          </>
        )}
        <button className="tin-btn chai" onClick={() => startOver(lost.copy)}>{lost.copy ? (en ? "Make a new video from a copy" : "Iski copy se naya video banao") : (en ? "Start a new video" : "Naya video banao")}</button>
        <Link href="/" className="text-peacock font-bold min-h-[44px] flex items-center">{en ? "Back to home" : "Home pe wapas"}</Link>
      </div>
    </div>
  );

  if (!doc) {
    return (
      <div className="min-h-svh tent grid place-items-center p-4">
        <div className="w-[min(92vw,420px)] aspect-[9/16] bg-kohl rounded-xl grid place-items-center text-chai font-bold" role="status">{en ? "Opening…" : "Khul raha hai…"}</div>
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
          <Link href="/" className="text-chai no-underline min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label={en ? "Back to home" : "Home pe wapas"}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M12 3 2 12h3v8h6v-5h2v5h6v-8h3z" /></svg>
          </Link>
          <h1 className="m-0 font-display text-[clamp(18px,4.6vw,24px)] truncate flex-1 min-w-0" style={{ viewTransitionName: `title-${id}` }}>{doc.brief.name || (en ? "New video" : "Naya video")}{isRegional(doc.brief.lang) && <span className="text-haldi text-[0.8em]" lang={doc.brief.lang}> ({REGIONAL[doc.brief.lang].native})</span>}</h1>
          {/* on a short screen the four steps move up into this row, which gives the work 52 px back */}
          <Steps compact at={at} made={made} en={en} go={setAt} />
          <button className={`min-h-[44px] px-2 border-2 border-chai text-[14px] leading-tight font-bold max-w-[42vw] shrink-0 ${sign.c}`} onClick={() => { if (sync === "failed") useStudio.getState().flush(); else setBahi(true); }} aria-label={`${sign.t}. ${en ? "Open undo history" : "Undo history kholo"}`}>
            <span className="sign-long">{sign.t}</span><span className="sign-short" aria-hidden>{sign.s}</span>
          </button>
        </div>
        <Steps at={at} made={made} en={en} go={setAt} />
        {retryAt && (
          <p className="m-0 px-3 py-2 bg-[#FFE3A3] text-kohl text-[15px] font-bold" role="status">
            {en ? `We couldn't save to the server yet. Your video is safe on this phone. Trying again in ${waitS} seconds.` : `Server pe abhi save nahi hua. Aapka video is phone pe surakshit hai. ${waitS} second mein phir try karenge.`}
          </p>
        )}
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
      {conflict && <ConflictSheet mine={conflict.mine} theirs={conflict.theirs} onPick={(k) => { useStudio.getState().resolveConflict(k); toast(k === "mine" ? (en ? "Kept this phone's version" : "Is phone wala rakha") : (en ? "Kept the saved version" : "Saved wala rakha")); }} />}
      {lostSheet}
    </div>
  );
}

/** The four numbered steps. Full: a row of tabs under the title. Compact (short screens only): inside the title row.
 *  Before the video is made, the later steps are greyed out and say why, instead of a toast after a tap. */
function Steps({ compact, at, made, en, go }: { compact?: boolean; at: At; made: boolean; en: boolean; go: (a: At) => void }) {
  return (
    <nav className={compact ? "steps-compact" : "steps-full grid grid-cols-4"} aria-label={en ? "Steps" : "Kadam"}>
      {PLACES.map((p, i) => {
        const locked = i > 0 && !made;
        const here = at === p.at;
        return (
          <button key={p.at} aria-current={here ? "step" : undefined} disabled={locked}
            title={locked ? (en ? "Fill in your shop details and press Make video first" : "Pehle details bhariye aur Video banao dabaiye") : undefined}
            onClick={() => go(p.at)}
            className={compact
              ? `min-h-[44px] min-w-[44px] px-2 border-2 border-dusk cursor-pointer flex items-baseline justify-center gap-1 leading-none ${here ? "bg-haldi text-kohl" : locked ? "bg-kohl text-chai/45" : "bg-kohl text-chai"}`
              : `min-h-[52px] min-w-0 px-1 py-1 border-0 border-r-2 last:border-r-0 border-dusk cursor-pointer flex flex-col items-center justify-center leading-tight ${here ? "bg-haldi text-kohl" : locked ? "bg-kohl text-chai/45" : "bg-kohl text-chai"}`}>
            <span className="flex items-baseline gap-1"><span className="step-n">{i + 1}</span><span className="font-bold text-[15px] step-verb">{en ? p.en : p.hi}</span></span>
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
        <p className="m-0 mb-3">{en ? "Nothing here yet. Fill in your shop details and press Make video first." : "Yahan abhi kuch nahi. Pehle details bhariye aur Video banao dabaiye."}</p>
        <button className="tin-btn" onClick={onOpenParchi}>{en ? "1. Details" : "1. Details"}</button>
      </div>
    </div>
  );
}

/** Undo history: every named edit; tap one to go back to it. */
function Bahi({ onClose }: { onClose: () => void }) {
  const { lang } = useShell();
  const en = lang === "en";
  const past = useStudio((s) => s.past);
  const future = useStudio((s) => s.future);
  const sync = useStudio((s) => s.sync);
  return (
    <div className="fixed inset-0 z-50 bg-kohl/60" onClick={onClose}>
      <div role="dialog" aria-label={en ? "Undo history" : "Undo history"} onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 max-h-[70svh] overflow-y-auto bg-chai rounded-t-2xl p-3">
        <div className="p-2 text-kohl">
          <div className="flex items-center justify-between mb-2"><h2 className="m-0 font-display text-[24px]">{en ? "Undo history" : "Undo history"}</h2><button className="tin-btn chai" onClick={onClose}>{en ? "Close" : "Band karo"}</button></div>
          <p className="m-0 mb-2 text-[15px]">{en ? "Tap a step to go back to it." : "Kisi step pe tap karke wahan wapas jaiye."}</p>
          {past.length === 0 && <p className="m-0">{en ? "No changes yet." : "Abhi koi badlaav nahi."}</p>}
          <ol className="m-0 p-0 list-none">
            {past.map((e, i) => (
              <li key={i} className="flex items-center gap-2 border-b border-[rgba(0,112,122,.25)]">
                <button className="flex-1 min-h-[44px] text-left bg-transparent border-0 cursor-pointer" onClick={() => { useStudio.getState().jump(i); onClose(); }}>
                  <span className="mono text-[13px] mr-2">{String(i + 1).padStart(3, "0")}</span>{e.label}
                </button>
                {e.confirmed ? <span className="text-[13px] font-bold text-[#1F6B3A]">{en ? "Saved" : "Saved"}</span> : e.failed ? <button className="chip text-mirchi" onClick={() => useStudio.getState().flush()}>{en ? "Retry" : "Phir try karo"}</button> : <span className="text-[13px]">{sync === "sending" ? (en ? "Saving…" : "Saving…") : (en ? "On this phone" : "Is phone pe")}</span>}
              </li>
            ))}
            <li className="min-h-[44px] flex items-center font-bold">{en ? "You are here" : "Aap yahan hain"}</li>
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
      <div role="dialog" aria-label="Two versions" className="absolute inset-x-0 bottom-0 bg-chai text-kohl border-t-4 border-kohl p-4">
        <p className="m-0 mb-3 font-bold">This video was changed in two places. Which one do you want to keep?</p>
        <div className="grid grid-cols-2 gap-3">
          {([["mine", mine, "Keep this phone's version"], ["theirs", theirs, "Keep the saved version"]] as const).map(([k, d, l]) => (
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
  const styles = STYLE_ORDER.map((st): Cmd => ({ id: "style-" + st, hi: `Design: ${STYLES[st].label}`, en: `Design: ${STYLES[st].label}`, needsScenes: true, run: () => { loadStyleFonts(st).then(() => commit(`Design: ${STYLES[st].label}`, (d) => ({ ...d, style: st }))); } }));
  const aspects = (["9:16", "1:1", "16:9"] as const).map((a): Cmd => ({ id: "aspect-" + a, hi: `Video size ${a}`, en: `Video size ${a}`, run: () => commit(`Video size ${a}`, (d) => ({ ...d, aspect: a })) }));
  const all: Cmd[] = [
    { id: "parchi", hi: "1. Details", en: "1. Details", run: () => go("parchi") },
    { id: "board", hi: "2. Scenes", en: "2. Scenes", needsScenes: true, run: () => go("board") },
    { id: "booth", hi: "3. Preview", en: "3. Preview", needsScenes: true, run: () => go("booth") },
    { id: "press", hi: "4. Download & share", en: "4. Download & share", needsScenes: true, run: () => go("press") },
    { id: "shuffle", hi: "Doosra design try karo", en: "Try another design", needsScenes: true, run: () => commit("Another design", (d) => reshuffle(d)) },
    { id: "play", hi: "Chalao / roko", en: "Play / pause", needsScenes: true, run: () => { go("booth"); setTimeout(() => window.dispatchEvent(new Event("dh-play")), 350); } },
    { id: "undo", hi: "Undo", en: "Undo", run: () => useStudio.getState().undo() },
    { id: "redo", hi: "Redo", en: "Redo", run: () => useStudio.getState().redo() },
    { id: "bahi", hi: "Undo history", en: "Undo history", run: openBahi },
    ...styles, ...aspects,
    { id: "calm", hi: calm ? "Kam motion band" : "Kam motion", en: calm ? "Reduce motion: off" : "Reduce motion", run: () => setCalm(!calm) },
    { id: "lang", hi: "English", en: "हिंदी (Hinglish)", run: () => setLang(lang === "en" ? "hi-Latn" : "en") },
    { id: "home", hi: "Home pe wapas", en: "Back to home", run: () => { location.href = "/"; } },
  ];
  const needle = q.trim().toLowerCase();
  const list = all.filter((c) => !needle || c.hi.toLowerCase().includes(needle) || c.en.toLowerCase().includes(needle));
  const pick = (c: Cmd | undefined) => {
    if (!c) return;
    if (c.needsScenes && !made) { toast(lang === "en" ? "Fill in your shop details and press Make video first" : "Pehle details bhariye aur Video banao dabaiye"); return; }
    onClose(); c.run();
  };
  return (
    <div className="fixed inset-0 z-[70] bg-kohl/70 flex items-start justify-center pt-[12vh] px-4" onClick={onClose}>
      <div role="dialog" aria-label={lang === "en" ? "Actions" : "Actions"} className="w-full max-w-[520px] bg-chai text-kohl border-4 border-kohl hard-lg" onClick={(e) => e.stopPropagation()}>
        <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} placeholder={lang === "en" ? "Type an action: design, undo, share" : "Kya karna hai? jaise: design, undo, share"}
          aria-label={lang === "en" ? "Search actions" : "Action dhoondho"} aria-controls="dh-cmds" aria-activedescendant={list[hi] ? "cmd-" + list[hi].id : undefined}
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
