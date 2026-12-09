"use client";
import { motion } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Doc, Scene } from "@/packages/renderer/core";
import { SCENE_LABEL } from "@/packages/renderer/core";
import { totalMs } from "@/packages/renderer/frame";
import { markEdited, rebrief, reshuffle } from "@/lib/client/edit";
import { useStudio } from "@/lib/client/store";
import { DocCanvas } from "../DocCanvas";
import { useShell } from "../Shell";

/** Every scene card shares one plain frame, so the eye compares the scenes, not the frames. */
const FRAME: Record<string, string> = {
  shutter: "border-4 border-kohl",
  meter: "border-4 border-kohl",
  kite: "border-4 border-kohl",
  magazine: "border-4 border-kohl",
  phone: "border-4 border-kohl",
  ladoo: "border-4 border-kohl",
  seal: "border-4 border-kohl",
  price: "border-4 border-kohl",
  countdown: "border-4 border-kohl",
  end: "border-4 border-kohl",
  photo: "border-4 border-kohl",
};

function sourceLabel(src: string, doc: Doc) {
  if (src === "name") return "Shop name";
  if (src === "oneLiner") return "Message";
  if (src === "cta") return "Last line";
  if (src === "offer") return "Offer";
  if (src.startsWith("photos.")) return "Photo " + ((doc.brief.photos || []).findIndex((p) => "photos." + p.hash.slice(0, 12) === src) + 1);
  if (src.startsWith("points.")) return "Thing " + (doc.brief.points.findIndex((p) => "points." + p.id === src) + 1);
  if (src.startsWith("numbers.")) return "Number " + (doc.brief.numbers.findIndex((p) => "numbers." + p.id === src) + 1);
  return src;
}

/** One poster: repaints only when its own lock signature, style or brief pins change. */
const Poster = memo(function Poster({ doc, scene }: { doc: Doc; scene: Scene }) {
  const counter = useRef(0);
  const [, force] = useState(0);
  const one = useMemo<Doc>(() => ({ ...doc, scenes: [scene] }), [scene.lock?.sig, scene.style, scene.variant, doc.style, doc.aspect, doc.brief.colors.join(), doc.brief.logo?.hash, (doc.brief.photos || []).map((p) => p.hash).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // a one-scene video starts fully drawn, so its first frame is the finished scene
  const t = 0;
  return (
    <div data-draws={counter.current} data-poster={scene.id}>
      <DocCanvas doc={one} t={t} detail={1} onDraw={() => { counter.current++; (document.querySelector(`[data-poster="${scene.id}"]`) as HTMLElement | null)?.setAttribute("data-draws", String(counter.current)); void force; }} label={SCENE_LABEL[scene.type].hi} />
    </div>
  );
}, (a, b) => a.scene.lock?.sig === b.scene.lock?.sig && a.scene.style === b.scene.style && a.scene.variant === b.scene.variant && a.doc.style === b.doc.style && a.doc.aspect === b.doc.aspect && a.doc.brief.colors.join() === b.doc.brief.colors.join() && a.doc.brief.logo?.hash === b.doc.brief.logo?.hash && a.scene.durMs === b.scene.durMs
  && (a.doc.brief.photos || []).map((p) => p.hash).join() === (b.doc.brief.photos || []).map((p) => p.hash).join());

export function Board({ rects, onClearRects, onOpenBooth, onOpenParchi }: { rects: Record<string, DOMRect> | null; onClearRects: () => void; onOpenBooth: () => void; onOpenParchi: () => void }) {
  const doc = useStudio((s) => s.doc)!;
  const commit = useStudio((s) => s.commit);
  const { calm, toast, lang } = useShell();
  const en = lang === "en";
  const [sel, setSel] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<Record<string, DOMRect>>({});
  // long-press a poster to lift it off its nail, drag it to another slot, let go to hang it there
  const [lift, setLift] = useState<{ id: string; dx: number; dy: number; tilt: number } | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => {
    if (!rects || !gridRef.current) return;
    const s: Record<string, DOMRect> = {};
    gridRef.current.querySelectorAll<HTMLElement>("[data-slot]").forEach((el) => (s[el.dataset.slot!] = el.getBoundingClientRect()));
    setSlots(s);
    const id = setTimeout(onClearRects, 1600 + 90 * doc.scenes.length);
    return () => clearTimeout(id);
  }, [rects]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!doc.scenes.length) {
    return (
      <div className="rangoli min-h-[70svh] grid place-items-center p-6 text-center">
        <div className="bg-kohl text-chai p-4 border-2 border-chai max-w-[360px]"><p className="m-0 mb-3">{en ? "No scenes yet. Fill in your shop details and press Make video." : "Abhi koi scene nahi. Dukaan ki details bhariye aur Make video dabaiye."}</p><button className="tin-btn" onClick={onOpenParchi}>{en ? "Fill in details" : "Details bhariye"}</button></div>
      </div>
    );
  }
  const selScene = doc.scenes.find((s) => s.id === sel);
  const startPress = (id: string, e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let lifted = false, lastX = x0, lastT = performance.now();
    const timer = window.setTimeout(() => { lifted = true; setLift({ id, dx: 0, dy: 0, tilt: 0 }); (navigator as Navigator & { vibrate?: (n: number) => boolean }).vibrate?.(8); }, 450);
    const mv = (ev: PointerEvent) => {
      if (!lifted) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cleanup(); return; }
      const v = (ev.clientX - lastX) / Math.max(1, performance.now() - lastT);
      lastX = ev.clientX; lastT = performance.now();
      setLift({ id, dx: ev.clientX - x0, dy: ev.clientY - y0, tilt: Math.max(-6, Math.min(6, v * 12)) });
    };
    const tm = (ev: TouchEvent) => { if (lifted && ev.cancelable) ev.preventDefault(); };
    const up = (ev: PointerEvent) => {
      cleanup();
      if (!lifted) return;
      suppressClick.current = true; window.setTimeout(() => { suppressClick.current = false; }, 80);
      const from = useStudio.getState().doc!.scenes.findIndex((x) => x.id === id);
      let to = from, best = Infinity;
      gridRef.current?.querySelectorAll<HTMLElement>("[data-index]").forEach((el) => {
        const r = el.getBoundingClientRect();
        const d = Math.hypot(r.left + r.width / 2 - ev.clientX, r.top + r.height / 2 - ev.clientY);
        if (d < best) { best = d; to = Number(el.dataset.index); }
      });
      setLift(null);
      if (from >= 0 && to !== from) {
        commit(`Scene ${from + 1} moved to ${to + 1}`, (d) => { const a = d.scenes.slice(); const [m] = a.splice(from, 1); a.splice(to, 0, markEdited(m, "order")); return { ...d, scenes: a }; });
        toast(en ? `Scene ${from + 1} moved to ${to + 1}` : `Scene ${from + 1} ko ${to + 1} pe rakha`, { label: "Undo", run: () => useStudio.getState().undo() });
      }
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      window.removeEventListener("touchmove", tm);
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    window.addEventListener("touchmove", tm, { passive: false });
  };
  /** Moves a scene one place earlier or later: the keyboard and one-tap way to reorder, beside hold-and-drag. */
  const moveBy = (from: number, by: -1 | 1) => {
    const to = from + by;
    if (to < 0 || to >= doc.scenes.length) return;
    commit(`Scene ${from + 1} moved to ${to + 1}`, (d) => { const a = d.scenes.slice(); const [m] = a.splice(from, 1); a.splice(to, 0, markEdited(m, "order")); return { ...d, scenes: a }; });
    announceMove(to);
  };
  const announceMove = (to: number) => { window.setTimeout(() => gridRef.current?.querySelector<HTMLElement>(`[data-index="${to}"] [data-move="${to === 0 ? 1 : -1}"]`)?.focus(), 60); };
  const shuffle = () => {
    commit("Another design", (d) => reshuffle(d));
    toast(en ? "New design" : "Naya design", { label: "Undo", run: () => useStudio.getState().undo() });
  };

  return (
    <div className="plaster min-h-[calc(100svh-100px)] pb-40 pt-4 px-3">
      <div className="mx-auto max-w-[1100px]">
        {/* what am I looking at: one plain notice pasted on the wall */}
        <div className="mb-5 bg-chai text-kohl border-2 border-kohl hard px-3 py-2 max-w-[640px] mx-auto">
          <p className="m-0 font-bold">{en ? `Your video: ${doc.scenes.length} scenes, ${(totalMs(doc) / 1000).toFixed(0)} seconds, playing in this order.` : `Aapki video: ${doc.scenes.length} scene, ${(totalMs(doc) / 1000).toFixed(0)} second, isi kram mein chalenge.`}</p>
          <p className="m-0 text-[15px]">{en ? "Tap a scene to change its words. Use the arrows under a scene, or hold and drag it, to change the order." : "Kisi scene pe tap karke uske shabd badliye. Kram badalne ke liye scene ke neeche ke teer dabaiye, ya use daba ke kheenchiye."}</p>
          <div className="flex gap-2 mt-2 flex-wrap items-center">
            <button className="tin-btn" onClick={shuffle}>{en ? "Try another design" : "Doosra design try kijiye"}</button>
          </div>
        </div>
        <div ref={gridRef} className="grid gap-x-4 gap-y-8 grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(var(--n),minmax(0,200px))] lg:justify-center" style={{ "--n": Math.min(5, doc.scenes.length) } as React.CSSProperties}>
          {doc.scenes.map((s, i) => {
            const from = rects?.[s.source[0]] || rects?.[s.source[0] === "cta" ? "cta" : "name"];
            const slot = slots[s.id];
            const init = from && slot && !calm ? { x: from.left - slot.left, y: from.top - slot.top, scale: Math.max(0.2, from.width / slot.width), rotate: 0, opacity: 0.6 } : false;
            return (
              <motion.div key={s.id} layout={!calm} data-slot={s.id} data-index={i}
                initial={init as any} animate={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 460, damping: 32, delay: init ? i * 0.09 : 0, rotate: { duration: 0.9, delay: init ? i * 0.09 + 0.3 : 0 } }}
                className={`relative ${lift?.id === s.id ? "z-20" : ""}`} style={{ transformOrigin: "50% 0%" }}>
              <button type="button" onClick={() => { if (suppressClick.current) return; setSel(sel === s.id ? null : s.id); }}
                onPointerDown={(e) => startPress(s.id, e)} onContextMenu={(e) => e.preventDefault()}
                className={`relative block w-full text-left bg-transparent border-0 p-0 cursor-pointer select-none [-webkit-touch-callout:none] ${sel === s.id ? "outline outline-4 outline-genda outline-offset-4" : ""}`}
                aria-pressed={sel === s.id}
                aria-label={`${i + 1}. ${SCENE_LABEL[s.type].hi}, ${(s.durMs / 1000).toFixed(1)} second, ${s.source.map((x) => sourceLabel(x, doc)).join(", ")}`}>
                <span aria-hidden className="absolute -top-3 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-kohl z-10" />
                <div style={lift?.id === s.id ? { transform: `translate(${lift.dx}px, ${lift.dy}px) rotate(${lift.tilt}deg) scale(1.06)`, transformOrigin: "50% 0%" } : undefined}>
                <div className={`poster-frame bg-kohl ${lift?.id === s.id ? "hard-lg" : "hard"} ${FRAME[s.type]}`} style={{ "--ar": doc.aspect === "9:16" ? 0.5625 : doc.aspect === "1:1" ? 1 : 1.7778 } as React.CSSProperties}><Poster doc={doc} scene={s} /></div>
                <div className="mt-2 bg-chai text-kohl border-2 border-kohl px-2 py-1">
                  <span className="block font-bold text-[15px] leading-tight">{SCENE_LABEL[s.type].hi}</span>
                  <span className="mono text-[13px]">{(s.durMs / 1000).toFixed(1)}s</span>
                  <span className="text-[13px] ml-2 bg-haldi px-1">{sourceLabel(s.source[0], doc)}</span>
                </div>
                </div>
              </button>
              <div className="flex gap-1 mt-1">
                <button type="button" data-move={-1} className="chip flex-1 !px-1 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed" title={en ? "Move earlier" : "Pehle karo"} disabled={i === 0} onClick={() => moveBy(i, -1)} aria-label={en ? `Move scene ${i + 1} earlier` : `Scene ${i + 1} pehle karo`}><span aria-hidden>←</span></button>
                <button type="button" data-move={1} className="chip flex-1 !px-1 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed" title={en ? "Move later" : "Baad mein karo"} disabled={i === doc.scenes.length - 1} onClick={() => moveBy(i, 1)} aria-label={en ? `Move scene ${i + 1} later` : `Scene ${i + 1} baad mein karo`}><span aria-hidden>→</span></button>
              </div>
              </motion.div>
            );
          })}
        </div>
      </div>
      {selScene && <SourceDrawer scene={selScene} onClose={() => setSel(null)} />}
      <div className="studio-bar fixed inset-x-0 bottom-0 z-30 bg-kohl border-t-4 border-haldi">
        <div className="mx-auto max-w-[1100px] flex items-center gap-3 px-3 py-2 min-h-[76px]">
          <p className="m-0 flex-1 min-w-0 text-chai text-[15px] leading-tight">{en ? "Next: watch it play." : "Aage: video chala ke dekhiye."}</p>
          <button className="tin-btn shrink-0" onClick={onOpenBooth}>{en ? "Next: Preview" : "Aage: Preview"}</button>
        </div>
      </div>
    </div>
  );
}

/** Tapping a poster slides the parchi down with only that poster's source lines, highlighted. */
function SourceDrawer({ scene, onClose }: { scene: Scene; onClose: () => void }) {
  const doc = useStudio((s) => s.doc)!;
  const commit = useStudio((s) => s.commit);
  const b = doc.brief;
  const set = (label: string, fn: (x: typeof b) => typeof b, key: string) => commit(label, (d) => rebrief(d, fn(d.brief)), { coalesce: key });
  const fields = scene.source.slice(0, 6);
  return (
    <motion.div initial={{ y: "-100%" }} animate={{ y: 0 }} transition={{ type: "spring", stiffness: 420, damping: 34 }}
      role="dialog" aria-label="Words in this scene" className="fixed inset-x-0 top-0 z-40 max-h-[40svh] overflow-y-auto paper-lines border-b-4 border-kohl text-kohl px-4 py-3">
      <div className="mx-auto max-w-[560px]">
        <div className="flex justify-between items-center"><p className="m-0 font-display text-[20px]">{SCENE_LABEL[scene.type].en}: words</p><button className="tin-btn chai" onClick={onClose}>Close</button></div>
        {fields.map((f) => {
          const cls = "w-full min-h-[44px] bg-transparent border-0 border-b-[3px] border-haldi px-1 text-[17px] outline-none";
          if (f === "name") return <label key={f} className="block py-1"><span className="text-[15px] font-bold">Shop name</span><input className={cls} value={b.name} onChange={(e) => set("Naam badla", (x) => ({ ...x, name: e.target.value }), "name")} /></label>;
          if (f === "oneLiner") return <label key={f} className="block py-1"><span className="text-[15px] font-bold">Message</span><input className={cls} value={b.oneLiner} onChange={(e) => set("Ek line badli", (x) => ({ ...x, oneLiner: e.target.value }), "oneLiner")} /></label>;
          if (f === "cta") return <label key={f} className="block py-1"><span className="text-[15px] font-bold">Last line</span><input className={cls} value={b.cta.text} onChange={(e) => set("Bulawa badla", (x) => ({ ...x, cta: { ...x.cta, text: e.target.value } }), "cta")} /></label>;
          if (f.startsWith("points.")) {
            const idx = b.points.findIndex((p) => "points." + p.id === f); const p = b.points[idx]; if (!p) return null;
            return <label key={f} className="block py-1"><span className="text-[15px] font-bold">Thing {idx + 1}</span><input className={cls} value={p.text} onChange={(e) => set(`Point ${idx + 1} badla`, (x) => ({ ...x, points: x.points.map((q) => (q.id === p.id ? { ...q, text: e.target.value } : q)) }), "pt" + p.id)} /></label>;
          }
          if (f.startsWith("numbers.")) {
            const idx = b.numbers.findIndex((p) => "numbers." + p.id === f); const n = b.numbers[idx]; if (!n) return null;
            return <label key={f} className="block py-1"><span className="text-[15px] font-bold">Number {idx + 1}: {n.label}</span><input type="number" className={cls} value={n.value} onChange={(e) => set("Number badla", (x) => ({ ...x, numbers: x.numbers.map((q) => (q.id === n.id ? { ...q, value: Number(e.target.value) || 0 } : q)) }), "nv" + n.id)} /></label>;
          }
          if (f.startsWith("photos.")) return <p key={f} className="m-0 py-1 text-[15px]">Photo: change or remove it in step 1, Details</p>;
          return <p key={f} className="m-0 py-1 text-[15px]">Offer: change it in step 1, Details</p>;
        })}
      </div>
    </motion.div>
  );
}
