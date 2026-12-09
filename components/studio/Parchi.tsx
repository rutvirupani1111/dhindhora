"use client";
import { Reorder, useAnimate, useDragControls } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Brief, Doc, NumberItem } from "@/packages/renderer/core";
import { REGIONAL, isRegional, nanoid, photoKey } from "@/packages/renderer/core";
import { LIMITS, fieldValue, glen, make, mergeFill, rebrief, todayISO, validateBrief, withLang } from "@/lib/client/edit";
import type { Fill } from "@/lib/fill";
import { logoColours, processLogo, processPhoto } from "@/lib/client/logo";
import { useStudio } from "@/lib/client/store";
import { useShell } from "../Shell";
import { BolKe } from "./BolKe";
import { lengthFits } from "@/packages/renderer/director";

const TIN_LIDS = ["#D7261E", "#F07F13", "#F2B705", "#3F8F3A", "#00707A", "#E0218A", "#1B1A17", "#7A3E9D"];
const PREFIX: NumberItem["prefix"][] = ["", "₹", "Rs", "#"];
const SUFFIX: NumberItem["suffix"][] = ["", "+", "%", "k", "L", "x", " saal", " seats"];
const PLACEHOLDER = "Aapki dukaan ka naam";

/** A worked example, so a first-timer can see the whole thing move before typing a word. */
const EXAMPLE = (b: Brief, en: boolean): Brief => ({
  ...b,
  lang: en ? "en" : "hinglish",
  name: "Gupta Sweets",
  oneLiner: en ? "Diwali sale: 20% off till Sunday" : "Diwali sale: 20% off, Sunday tak",
  points: en
    ? [{ id: "p1", text: "Pure desi ghee sweets" }, { id: "p2", text: "Made fresh every morning" }, { id: "p3", text: "Free home delivery" }]
    : [{ id: "p1", text: "Desi ghee ki mithai" }, { id: "p2", text: "Roz subah taaza" }, { id: "p3", text: "Ghar tak free delivery" }],
  colors: ["#D7261E", "#F2B705"],
  cta: { ...b.cta, text: en ? "Visit today" : "Aaj hi aaiye", address: b.cta.address || "Station Road, Indore" },
  offer: { oldPrice: 480, newPrice: 384 },
});

function Line({ label, err, children, hl, id, ok, hint, filled }: { label: string; err?: string; children: React.ReactNode; hl?: boolean; id?: string; ok?: boolean; hint?: string; filled?: boolean }) {
  return (
    <div data-field={id} className={`py-2 ${hl ? "bg-haldi/40" : ""}`}>
      <label className="flex items-center gap-2 text-[15px] font-bold text-[#4a3f2e] mb-0.5">
        {ok && <span aria-hidden className="inline-grid place-items-center w-5 h-5 rounded-full bg-tota text-chai text-[12px] leading-none">✓</span>}
        {label}
      </label>
      {hint && <p className="m-0 text-[14px] text-[#4a3f2e]">{hint}</p>}
      {/* a line Gemini filled carries a haldi underline until the owner changes it: check it once */}
      <div className={err ? "border-b-[3px] border-mirchi" : filled ? "border-b-[3px] border-haldi" : ""}>{children}</div>
      {filled && !err && <span className="sr-only">Filled for you: please check it once</span>}
      {err && <p className="m-0 text-[15px] text-mirchi font-bold" role="alert">{err}</p>}
    </div>
  );
}
/** One point line that can be lifted by its grip and dropped elsewhere; the grip also moves it with the arrow keys. */
function PointRow({ p, children }: { p: { id: string; text: string }; children: (grip: (e: React.PointerEvent) => void) => React.ReactNode }) {
  const controls = useDragControls();
  return (
    <Reorder.Item as="div" value={p} dragListener={false} dragControls={controls} className="relative bg-[var(--paper)]"
      whileDrag={{ scale: 1.02, rotate: -0.6 }} transition={{ type: "spring", stiffness: 460, damping: 34 }}>
      {children((e) => controls.start(e))}
    </Reorder.Item>
  );
}
const Grip = () => (
  <svg aria-hidden viewBox="0 0 12 18" width="12" height="18"><g fill="currentColor">{[3, 9, 15].map((y) => <g key={y}><circle cx="3" cy={y} r="1.8" /><circle cx="9" cy={y} r="1.8" /></g>)}</g></svg>
);
const inputCls = "w-full min-h-[48px] bg-white border-2 border-[#8C8273] rounded-lg px-3 text-[17px] text-kohl outline-none focus:border-kohl placeholder:text-[#6d6354]";

export function Parchi({ onMade, ai = false }: { onMade: (rects: Record<string, DOMRect>) => void; ai?: boolean }) {
  const doc = useStudio((s) => s.doc)!;
  const commit = useStudio((s) => s.commit);
  const { setDrum, beat, calm, toast, lang } = useShell();
  const en = lang === "en";
  const [scope, animate] = useAnimate();
  const [busy, setBusy] = useState(false);
  const [folding, setFolding] = useState<false | { done: (natural?: boolean) => void }>(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  // errors show only for lines the person has left, or after they press Banao: never on an empty chit
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const b = doc.brief;
  const { errors: allErrors, missing } = validateBrief(b, lang);
  const errors = Object.fromEntries(Object.entries(allErrors).filter(([k]) => tried || touched[k] || touched[k.split(".")[0]])) as Record<string, string>;
  const touch = (k: string) => () => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
  // fields the last voice or message fill wrote, with the value it wrote: the underline stays while they still match,
  // so Undo or a hand edit takes it away by itself
  const [marks, setMarks] = useState<Record<string, string>>({});
  const filled = (key: string, now: string | undefined) => marks[key] !== undefined && marks[key] === (now ?? "");
  const onFill = (f: Fill, how: "voice" | "text") => {
    const cur = useStudio.getState().doc; if (!cur) return;
    const { brief, marks: m } = mergeFill(cur.brief, f, PLACEHOLDER);
    if (!Object.keys(m).length) { toast(en ? "Everything it heard is already on the chit." : "Jo suna woh pehle se parchi pe hai."); return; }
    commit(how === "voice" ? "Awaaz se bhara" : "Message se bhara", (d) => rebrief(d, brief));
    setMarks(m); setTouched({});
    const n = Object.keys(m).length;
    toast(en ? `${n} lines filled. Check the yellow-lined ones once.` : `${n} khaane bhar gaye. Peeli line wale ek baar dekh lo.`, { label: en ? "Undo" : "Wapas", run: () => useStudio.getState().undo() });
  };

  const setBrief = (label: string, fn: (b: Brief) => Brief, key: string) => commit(label, (d) => rebrief(d, withLang(fn(d.brief), lang)), { coalesce: key });
  const setDoc = (label: string, fn: (d: Doc) => Doc) => commit(label, fn);

  const pts = b.points;
  const filledPts = pts.filter((p) => p.text.trim()).length;
  const need = [
    { k: "name", ok: !!b.name.trim() && !allErrors.name },
    { k: "oneLiner", ok: !!b.oneLiner.trim() && !allErrors.oneLiner },
    { k: "points", ok: filledPts >= 3 },
  ];
  const done = need.filter((n) => n.ok).length;
  // words the video had to cut, by the form field they came from: said here before anyone exports
  const cut = new Set<string>();
  for (const sc of doc.scenes) for (const [k, bl] of Object.entries(sc.lock?.blocks || {})) {
    if (!bl.overflow) continue;
    if (k === "name" || (k === "head" && (sc.source[0] === "name" || sc.type === "price")) || k === "title" || k === "_pn") cut.add(en ? "Shop name" : "Dukaan ka naam");
    else if (k === "sub" || k === "head" || k === "line") cut.add(en ? "Message" : "Message");
    else if (/^p\d$/.test(k) || k === "cap") cut.add(en ? "Things customers love" : "Khaas baatein");
    else if (k === "cta" || k === "_pc") cut.add(en ? "Last line" : "Aakhri line");
    else if (k === "address") cut.add(en ? "Address" : "Pata");
    else if (/^lab\d$/.test(k)) cut.add(en ? "Number labels" : "Number ke naam");
  }
  const fresh = !b.name.trim() && !b.oneLiner.trim() && filledPts === 0;

  const banao = async () => {
    if (busy) return;
    if (missing) {
      setTried(true);
      const first = need.find((n) => !n.ok)?.k || Object.keys(allErrors)[0]?.split(".")[0];
      const el = first ? scope.current?.querySelector(`[data-field^="${first}"] input`) as HTMLInputElement | null : null;
      el?.focus(); el?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      return;
    }
    setBusy(true);
    const rects: Record<string, DOMRect> = {};
    scope.current?.querySelectorAll("[data-field]").forEach((el: Element) => { rects[(el as HTMLElement).dataset.field!] = el.getBoundingClientRect(); });
    let finished = false;
    // natural: the chit has landed and the drum is still beating, so the drummer stops on his own a moment later
    const skip = (natural = false) => {
      if (finished) return; finished = true;
      document.documentElement.classList.remove("folding");
      setFolding(false); if (!natural) setDrum("idle");
      commit(en ? "Video made" : "Video bana", (d) => make(d)); setBusy(false); onMade(rects);
    };
    // a short fade, then the scenes: no folding chit to wait through
    await animate(scope.current, { opacity: 0 }, { duration: calm ? 0.01 : 0.2 }); skip(); return;
    document.documentElement.classList.add("folding");
    // the long form steps back and a chit the size of a real parchi takes its place, so the fold and the
    // drop into the dhol happen where the eye already is, whatever the person had scrolled to
    animate(scope.current, { opacity: 0 }, { duration: 0.12 });
    setFolding({ done: skip });
  };

  const onLogo = async (f: File | undefined) => {
    if (!f) return;
    setLogoBusy(true);
    try {
      const { blob, w, h } = await processLogo(f, false);
      const r = await fetch("/api/logos", { method: "PUT", headers: { "Content-Type": "image/webp" }, body: blob });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || (en ? "The logo did not upload" : "Logo upload nahi hua"));
      setBrief(en ? "Logo added" : "Logo lagaya", (x) => ({ ...x, logo: { hash: j.hash, w, h, tint: false } }), "logo");
    } catch (e) { toast((e as Error).message); }
    setLogoBusy(false);
  };
  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    setPhotoBusy(true);
    try {
      const { blob, w, h } = await processPhoto(f);
      const r = await fetch("/api/logos?kind=photo", { method: "PUT", headers: { "Content-Type": "image/webp" }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || (en ? "The photo did not upload" : "Photo nahi gayi"));
      setBrief(en ? "Photo added" : "Photo lagayi", (x) => ({ ...x, photos: [...(x.photos || []).filter((p) => p.hash !== j.hash), { hash: j.hash, w, h }].slice(0, 3) }), "photo");
    } catch (e) { toast((e as Error).message); }
    setPhotoBusy(false);
    if (photoRef.current) photoRef.current.value = "";
  };
  const dropPhoto = (hash: string) => commit(en ? "Photo removed" : "Photo hatayi", (d) => {
    const nd = rebrief(d, { ...d.brief, photos: (d.brief.photos || []).filter((p) => p.hash !== hash) });
    // a photo scene added by hand for this photo goes with it, rather than staying as an empty frame
    return { ...nd, scenes: nd.scenes.filter((s) => !(s.type === "photo" && s.source[0] === photoKey(hash))) };
  });
  const fromLogo = async () => {
    if (!b.logo) { fileRef.current?.click(); return; }
    const img = new Image(); img.src = "/api/logos/" + b.logo.hash; await img.decode().catch(() => null);
    const cs = logoColours(img);
    if (cs.length) setBrief(en ? "Colours from logo" : "Logo se rang", (x) => ({ ...x, colors: cs }), "colors"); else toast(en ? "No colours found in the logo" : "Logo mein rang nahi mile");
  };

  const sectionHead = "m-0 mt-3 mb-1 flex items-baseline gap-2 font-display text-[20px] text-kohl";
  return (
    <div className="plank min-h-[calc(100svh-100px)] pb-40 pt-5 px-3">
      <div className="mx-auto max-w-[560px]" style={{ perspective: 1600 }}>
        {/* while it folds, the faded form takes no taps and no focus */}
        <div ref={scope} className="relative" style={{ transformStyle: "preserve-3d" }} inert={busy || undefined}>
          {/* torn top edge */}
          <svg aria-hidden viewBox="0 0 100 6" preserveAspectRatio="none" className="block w-full h-3"><path d="M0 6 L0 3 L4 1 L8 4 L13 0 L18 3 L24 1 L29 4 L35 0 L41 3 L47 1 L53 4 L58 0 L64 3 L70 1 L76 4 L82 0 L88 3 L94 1 L100 4 L100 6Z" fill="var(--paper)" /></svg>
          <div data-third="1" className="paper-lines px-4 pt-2 border-x-2 border-kohl text-kohl" style={{ transformOrigin: "bottom", backfaceVisibility: "hidden" }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="m-0 font-display text-[28px] leading-tight">{en ? "Your shop details" : "Dukaan ki details"}</h2>
                <p className="m-0 text-[15px] text-[#4a3f2e]">{en ? "Fill in the first 3 things, then press Make video. Everything else is optional." : "Pehli 3 cheezein bhariye, phir Video banao dabaiye. Baaki sab zaroori nahi."}</p>
              </div>
              <button type="button" onClick={() => (b.logo ? fromLogo() : fileRef.current?.click())} className="relative shrink-0 min-w-[84px] min-h-[64px] px-2 rounded-lg bg-white border-2 border-dashed border-[#8C8273] text-kohl text-[14px] font-bold cursor-pointer overflow-hidden" aria-label={b.logo ? (en ? "Change logo" : "Logo badlo") : (en ? "Add logo (optional)" : "Logo lagao (zaroori nahi)")}>
                {b.logo ? <img src={`/api/logos/${b.logo.hash}`} alt="" className="w-[60px] h-[60px] object-contain" /> : logoBusy ? "…" : (en ? "+ Add logo" : "+ Logo")}
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} onChange={(e) => onLogo(e.target.files?.[0])} aria-label="Logo file" />
            </div>
            {ai && !isRegional(b.lang) && <BolKe onFill={onFill} />}
            {fresh && (
              <div className="mt-3 flex items-center gap-3 flex-wrap bg-chai border-2 border-dashed border-kohl px-3 py-2">
                <span className="text-[15px] flex-1 min-w-[160px]">{en ? "Not sure what to write? Start from an example and change it." : "Kya likhein, samajh nahi aa raha? Example se shuru kijiye, phir badal dijiye."}</span>
                <button type="button" className="tin-btn chai" onClick={() => { commit(en ? "Example filled" : "Example bhara", (d) => rebrief(d, EXAMPLE(d.brief, en))); setTouched({}); }}>{en ? "Fill with an example" : "Example se bhariye"}</button>
              </div>
            )}

            <p className={sectionHead}>{en ? "Needed" : "Zaroori"}</p>
            <Line label={`${en ? "Shop name" : "Dukaan ka naam"} (${glen(b.name)}/${LIMITS.name})`} err={errors.name} id="name" hl={b.name === PLACEHOLDER} ok={need[0].ok} filled={filled("name", b.name)}>
              <input id="f-name" className={inputCls} value={b.name} placeholder={en ? "e.g. Sharma Sweets" : "jaise: Sharma Sweets"} onBlur={touch("name")} onChange={(e) => setBrief(en ? "Name" : "Naam", (x) => ({ ...x, name: e.target.value }), "name")} onFocus={(e) => { if (b.name === PLACEHOLDER) e.currentTarget.select(); }} />
            </Line>
            <Line label={en ? "What do you want to tell customers?" : "Grahakon ko kya batana hai?"} err={errors.oneLiner} id="oneLiner" ok={need[1].ok} filled={filled("oneLiner", b.oneLiner)}>
              <input id="f-line" className={inputCls} value={b.oneLiner} placeholder={en ? "e.g. Diwali sale: 20% off till Sunday" : "jaise: Diwali sale, 20% off, Sunday tak"} onBlur={touch("oneLiner")} onChange={(e) => setBrief(en ? "Message" : "Message", (x) => ({ ...x, oneLiner: e.target.value }), "oneLiner")} />
            </Line>
            <div data-field="points" className="pt-2">
              <p className="m-0 flex items-center gap-2 text-[15px] font-bold text-[#4a3f2e]">
                {need[2].ok && <span aria-hidden className="inline-grid place-items-center w-5 h-5 rounded-full bg-tota text-chai text-[12px] leading-none">✓</span>}
                {en ? `3 things customers love (${Math.min(filledPts, 3)}/3)` : `3 baatein jo grahakon ko pasand hain (${Math.min(filledPts, 3)}/3)`}
              </p>
            </div>
            <Reorder.Group as="div" axis="y" values={pts} onReorder={(next) => setBrief(en ? "Points reordered" : "Baaton ka kram badla", (x) => ({ ...x, points: next.map((n) => x.points.find((q) => q.id === n.id) || n) }), "reorder")}>
            {pts.map((p, i) => (
              <PointRow key={p.id} p={p}>{(grip) => (
              <Line label={`${en ? "Thing" : "Baat"} ${i + 1}${i >= 3 ? (en ? " (optional)" : " (zaroori nahi)") : ""}`} err={errors["points." + p.id]} id={"points." + p.id} filled={filled("points." + p.id, p.text)}>
                <div className="flex items-center gap-1">
                  <button type="button" className="chip touch-none cursor-grab shrink-0 grid place-items-center !px-0 w-[44px]" onPointerDown={grip}
                    onKeyDown={(e) => {
                      const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
                      if (to < 0 || to >= pts.length) return;
                      e.preventDefault();
                      setBrief(`Point ${i + 1} ${to < i ? "upar" : "neeche"}`, (x) => { const a = x.points.slice(); const [m] = a.splice(i, 1); a.splice(to, 0, m); return { ...x, points: a }; }, "mv");
                    }}
                    aria-label={`${en ? "Move thing" : "Baat"} ${i + 1}: ${en ? "drag, or use the up and down arrow keys" : "kheenchiye, ya upar neeche wali arrow keys"}`}><Grip /></button>
                  <input className={inputCls} value={p.text} aria-label={`${en ? "Thing" : "Baat"} ${i + 1}`} placeholder={(en ? ["e.g. Pure desi ghee", "e.g. Fresh every morning", "e.g. Free home delivery"] : ["jaise: Shuddh desi ghee", "jaise: Roz subah taaza", "jaise: Free home delivery"])[i] || (en ? "One more thing" : "Aur ek baat")} onBlur={touch("points." + p.id)} onChange={(e) => setBrief(`Point ${i + 1} badla`, (x) => ({ ...x, points: x.points.map((q) => (q.id === p.id ? { ...q, text: e.target.value } : q)) }), "pt" + p.id)} />
                  {pts.length > 3 && <button type="button" className="chip shrink-0" onClick={() => setBrief("Point hataya", (x) => ({ ...x, points: x.points.filter((q) => q.id !== p.id) }), "rm")} aria-label={`${en ? "Remove thing" : "Hataiye: baat"} ${i + 1}`}>×</button>}
                </div>
              </Line>
              )}</PointRow>
            ))}
            </Reorder.Group>
            {pts.length < 6 && <button type="button" className="chip my-2" onClick={() => setBrief(en ? "Thing added" : "Baat jodi", (x) => ({ ...x, points: [...x.points, { id: "p" + nanoid(5), text: "" }] }), "add")}>+ {en ? "Add another (up to 6)" : "Aur jodiye (6 tak)"}</button>}
            <Line label={en ? "Phone / WhatsApp number (optional)" : "Phone / WhatsApp number (zaroori nahi)"} err={errors.phone} id="phone" filled={filled("phone", b.cta.phone)}>
              <input className={inputCls} type="tel" inputMode="tel" value={b.cta.phone || ""} placeholder={en ? "e.g. 98765 43210" : "jaise: 98765 43210"} onBlur={touch("phone")} onChange={(e) => setBrief("Phone", (x) => ({ ...x, cta: { ...x.cta, phone: e.target.value } }), "ph")} />
            </Line>
          </div>
          <div data-third="2" className="paper-lines px-4 border-x-2 border-kohl text-kohl">
            <p className={sectionHead + " border-t-2 border-dashed border-kohl/40 pt-3"}>{en ? "More options (optional)" : "Aur options (zaroori nahi)"}</p>
            <Line label={en ? "Last line of the video (e.g. Visit today)" : "Video ki aakhri line (jaise: Aaj hi aaiye)"} err={errors.cta} id="cta" filled={filled("cta", b.cta.text)}>
              <input className={inputCls} value={b.cta.text} placeholder={en ? "e.g. Visit today" : "jaise: Aaj hi aaiye"} onBlur={touch("cta")} onChange={(e) => setBrief(en ? "Last line" : "Aakhri line", (x) => ({ ...x, cta: { ...x.cta, text: e.target.value } }), "cta")} />
            </Line>
            <div className="py-2">
              <p className="m-0 text-[15px] font-bold text-[#4a3f2e]">{en ? "Numbers (up to 4), like years in business" : "Number (4 tak), jaise kitne saal se dukaan hai"}</p>
              {b.numbers.map((n, i) => (
                <div key={n.id} data-field={"numbers." + n.id} className={`flex flex-wrap items-center gap-1 py-1 ${filled("numbers." + n.id, fieldValue.number(n)) ? "border-b-[3px] border-haldi" : "border-b border-kohl/10"}`}>
                  <select className="chip" value={n.prefix} aria-label={en ? "Before the number" : "Aage"} onChange={(e) => setBrief("Number badla", (x) => ({ ...x, numbers: x.numbers.map((q) => (q.id === n.id ? { ...q, prefix: e.target.value as NumberItem["prefix"] } : q)) }), "np" + n.id)}>{PREFIX.map((p) => <option key={p} value={p}>{p || (en ? "before" : "aage")}</option>)}</select>
                  <input type="number" inputMode="decimal" min={-1e9} max={1e9} className={inputCls + " !w-32"} value={n.value} aria-label={`Number ${i + 1}`} onChange={(e) => setBrief("Number", (x) => ({ ...x, numbers: x.numbers.map((q) => (q.id === n.id ? { ...q, value: Number(e.target.value) || 0 } : q)) }), "nv" + n.id)} />
                  <select className="chip" value={n.suffix} aria-label={en ? "After the number" : "Peeche"} onChange={(e) => setBrief("Number badla", (x) => ({ ...x, numbers: x.numbers.map((q) => (q.id === n.id ? { ...q, suffix: e.target.value as NumberItem["suffix"] } : q)) }), "ns" + n.id)}>{SUFFIX.map((p) => <option key={p} value={p}>{p.trim() || (en ? "after" : "peeche")}</option>)}</select>
                  <input className={inputCls + " !w-36 flex-1"} value={n.label} placeholder={en ? "e.g. years in business" : "jaise: saal se dukaan"} aria-label={`Number ${i + 1} ${en ? "label" : "ka naam"}`} onBlur={touch("numbers." + n.id)} onChange={(e) => setBrief("Number ka naam", (x) => ({ ...x, numbers: x.numbers.map((q) => (q.id === n.id ? { ...q, label: e.target.value } : q)) }), "nl" + n.id)} />
                  <button type="button" className="chip" onClick={() => setBrief("Number hataya", (x) => ({ ...x, numbers: x.numbers.filter((q) => q.id !== n.id) }), "nr")} aria-label={en ? "Remove number" : "Number hatao"}>×</button>
                </div>
              ))}
              {b.numbers.length < 4 && <button type="button" className="chip mt-2" onClick={() => setBrief(en ? "Number added" : "Number joda", (x) => ({ ...x, numbers: [...x.numbers, { id: "n" + nanoid(5), value: 10, prefix: "", suffix: "+", label: "", sample: false }] }), "nadd")}>+ {en ? "Add a number" : "Number jodiye"}</button>}
              {errors[Object.keys(errors).find((k) => k.startsWith("numbers.")) || ""] && <p className="m-0 text-[15px] text-mirchi font-bold" role="alert">{errors[Object.keys(errors).find((k) => k.startsWith("numbers.")) || ""]}</p>}
            </div>
            <div className="py-2" data-field="photos">
              <p className="m-0 text-[15px] font-bold text-[#4a3f2e]">{en ? "Product photos (up to 3)" : "Saaman ki photo (3 tak)"}</p>
              <div className="flex flex-wrap gap-3 mt-2 items-start">
                {(b.photos || []).map((ph, i) => (
                  <div key={ph.hash} className="flex flex-col items-center gap-1">
                    <img src={`/api/logos/${ph.hash}`} alt={`${en ? "Product photo" : "Saaman ki photo"} ${i + 1}`} className="w-[72px] h-[72px] object-cover border-2 border-kohl bg-chai hard" />
                    <button type="button" className="chip !px-2 text-[13px]" onClick={() => dropPhoto(ph.hash)} aria-label={`${en ? "Remove photo" : "Photo hatao"} ${i + 1}`}>× {en ? "Remove" : "Hatao"}</button>
                  </div>
                ))}
                {(b.photos || []).length < 3 && (
                  <button type="button" className="chip w-[72px] h-[72px] !p-0 grid place-items-center text-[15px] leading-tight border-dashed" onClick={() => photoRef.current?.click()} disabled={photoBusy} aria-label={en ? "Add a product photo" : "Saaman ki photo lagao"}>{photoBusy ? "..." : <span>+<br />Photo</span>}</button>
                )}
              </div>
              <input ref={photoRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => onPhoto(e.target.files?.[0])} aria-label={en ? "Photo file" : "Photo file"} />
            </div>
            <Line label={en ? "Offer (optional)" : "Offer (zaroori nahi)"} id="offer" err={allErrors.offer} filled={filled("offer", fieldValue.offer(b.offer))}>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col text-[14px] font-bold">{en ? "Regular price ₹" : "Purana daam ₹"}
                  <input type="number" inputMode="decimal" min={0} max={100000000} className={inputCls} value={b.offer?.oldPrice ?? ""} onChange={(e) => setBrief(en ? "Regular price" : "Purana daam", (x) => ({ ...x, offer: { ...x.offer, oldPrice: e.target.value === "" ? undefined : Number(e.target.value) } }), "op")} /></label>
                <label className="flex flex-col text-[14px] font-bold">{en ? "Offer price ₹" : "Naya daam ₹"}
                  <input type="number" inputMode="decimal" min={0} max={100000000} className={inputCls} value={b.offer?.newPrice ?? ""} onChange={(e) => setBrief(en ? "Offer price" : "Naya daam", (x) => ({ ...x, offer: { ...x.offer, newPrice: e.target.value === "" ? undefined : Number(e.target.value) } }), "np")} /></label>
                <label className="col-span-2 flex flex-col text-[14px] font-bold">{en ? "Offer ends on (adds a countdown)" : "Offer kab tak (countdown banega)"}
                  <input type="date" className={inputCls} value={b.offer?.endsOn ?? ""} onChange={(e) => setBrief(en ? "Offer end date" : "Offer ki tareekh", (x) => ({ ...x, offer: { ...x.offer, endsOn: e.target.value || undefined } }), "oe")} /></label>
              </div>
            </Line>
          </div>
          <div data-third="3" className="paper-lines px-4 pb-4 border-x-2 border-b-2 border-kohl text-kohl" style={{ transformOrigin: "top", backfaceVisibility: "hidden" }}>
            <Line label={en ? "Brand colours (up to 3)" : "Brand ke rang (3 tak)"} err={errors["colors.0"] || errors["colors.1"] || errors["colors.2"]} id="colors">
              <div className="flex flex-wrap gap-2 items-center">
                {TIN_LIDS.map((c) => {
                  const on = b.colors.includes(c);
                  return <button key={c} type="button" aria-pressed={on} aria-label={`${en ? "Colour" : "Rang"} ${c}`} onClick={() => setBrief(en ? "Colours" : "Rang", (x) => ({ ...x, colors: on ? x.colors.filter((y) => y !== c) : [...x.colors, c].slice(-3) }), "col")}
                    className="w-[44px] h-[44px] rounded-full border-2 border-kohl cursor-pointer" style={{ background: c, boxShadow: on ? "0 0 0 3px var(--paper), 0 0 0 6px var(--kohl)" : "2px 2px 0 var(--kohl)" }} />;
                })}
                {b.logo && <button type="button" className="chip" onClick={fromLogo}>{en ? "Use logo colours" : "Logo ke rang"}</button>}
              </div>
            </Line>
            <Line label={en ? "Address" : "Pata"} id="address" err={allErrors.address} filled={filled("address", b.cta.address)}>
              <input className={inputCls} value={b.cta.address || ""} placeholder={en ? "e.g. Station Road, Indore" : "jaise: Station Road, Indore"} onChange={(e) => setBrief(en ? "Address" : "Pata", (x) => ({ ...x, cta: { ...x.cta, address: e.target.value } }), "ad")} />
            </Line>
            <Line label={en ? "Website (optional)" : "Website (zaroori nahi)"} err={errors.url} id="url" filled={filled("url", b.cta.url)}>
              <input className={inputCls} type="url" value={b.cta.url || ""} maxLength={120} placeholder="https://" onBlur={touch("url")} onChange={(e) => setBrief("Website", (x) => ({ ...x, cta: { ...x.cta, url: e.target.value } }), "url")} />
            </Line>
            {isRegional(b.lang) && (
              <Line label={en ? "Shop name in English letters" : "Dukaan ka naam angrezi akshar mein"} id="nameLatin"
                hint={en ? `Link previews on WhatsApp cannot draw ${REGIONAL[b.lang].en} letters well, so they show this name.` : `WhatsApp ke link preview mein ${REGIONAL[b.lang].en} akshar theek nahi bante, isliye wahan ye naam dikhega.`}>
                <input className={inputCls} value={b.nameLatin || ""} maxLength={40} placeholder="Sharma Mithai Bhandar" lang="en" onChange={(e) => setBrief(en ? "Latin name" : "Angrezi naam", (x) => ({ ...x, nameLatin: e.target.value || undefined }), "nameLatin")} />
              </Line>
            )}
            <div className="py-2">
              <p className="m-0 text-[15px] font-bold text-[#4a3f2e]">{en ? "Video size" : "Video size"}</p>
              <div className="flex gap-3 items-end">
                {([["9:16", en ? "WhatsApp Status" : "WhatsApp Status"], ["1:1", en ? "Square post" : "Square post"], ["16:9", "YouTube"]] as const).map(([a, use]) => (
                  <button key={a} type="button" aria-pressed={doc.aspect === a} onClick={() => setDoc(`${en ? "Video size" : "Video size"} ${a}`, (d) => ({ ...d, aspect: a }))} aria-label={`${use}, ${a}`}
                    className="flex flex-col items-center gap-1 bg-transparent border-0 p-0 cursor-pointer min-h-[44px]">
                    <span className={`border-2 border-kohl grid place-items-center text-[13px] font-bold ${doc.aspect === a ? "bg-kohl text-haldi" : "bg-chai text-kohl"}`}
                      style={{ width: a === "16:9" ? 78 : a === "1:1" ? 54 : 44, height: a === "9:16" ? 78 : a === "1:1" ? 54 : 44 }}>{a}</span>
                    <span className="text-[14px] leading-tight text-center max-w-[90px]">{use}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="py-2">
              <p className="m-0 text-[15px] font-bold text-[#4a3f2e]" id="len-h">{en ? "Length" : "Length"}</p>
              <div className="grid grid-cols-5 border-2 border-kohl rounded-lg overflow-hidden" role="group" aria-labelledby="len-h">
                {([10, 15, 30, 45, 60] as const).map((l) => { const fits = l === doc.lengthSec || lengthFits(b, l, todayISO()); return <button key={l} type="button" disabled={!fits} className={`min-h-[48px] border-0 border-r-2 last:border-r-0 border-kohl font-bold text-[15px] whitespace-nowrap ${doc.lengthSec === l ? "bg-kohl text-chai cursor-pointer" : fits ? "bg-white text-kohl cursor-pointer" : "bg-[#ECE6DA] text-[#6B6458] cursor-not-allowed"}`} aria-pressed={doc.lengthSec === l} onClick={() => setDoc(`${l} sec`, (d) => rebrief({ ...d, lengthSec: l }, d.brief))}>{l} {en ? "sec" : "sec"}</button>; })}
              </div>
              {([30, 45, 60] as const).some((l) => l !== doc.lengthSec && !lengthFits(b, l, todayISO())) && <p className="m-0 mt-1 text-[14px] text-[#4a3f2e]">{en ? "Add more highlights, numbers or photos to make a longer video." : "Lambe video ke liye aur khoobiyan, numbers ya photos daalo."}</p>}
              {doc.lengthSec > 30 && <p className="m-0 mt-1 text-[14px]">{en ? "WhatsApp Status shows 30 seconds at most." : "WhatsApp Status pe 30 second tak hi chalta hai."}</p>}
            </div>
          </div>
        </div>
      </div>

      {folding && <FoldChit brief={b} onDone={folding.done} />}
      <div className="studio-bar fixed inset-x-0 bottom-0 z-30 bg-kohl border-t-4 border-haldi">
        <div className="mx-auto max-w-[560px] flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 min-h-[76px]">
          <div className="flex-1 min-w-[150px] text-chai leading-tight" role="status" aria-live="polite">
            {busy
              ? <span className="block font-bold text-[15px]">{en ? "Making your video…" : "Video ban raha hai…"}</span>
              : missing
              ? <><span className="block text-[14px] opacity-90">{en ? `${done} of 3 ready` : `3 mein se ${done} taiyaar`}</span><span className="block font-bold text-[15px]">{missing}</span></>
              : cut.size
              ? <span className="block font-bold text-[15px] text-[#FFD66B]">{en ? `Too long for this video size, some words are cut: ${[...cut].join(", ")}. Shorten it, or pick another size.` : `Is size ke liye bahut lamba, kuch shabd kat rahe hain: ${[...cut].join(", ")}. Chhota kijiye, ya doosra size chuniye.`}</span>
              : <span className="block font-bold text-[15px]">{doc.scenes.length ? (en ? "Changes show in the video right away." : "Badlaav video mein turant dikhte hain.") : (en ? "Ready. Press Make video." : "Taiyaar. Video banao dabaiye.")}</span>}
          </div>
          <button type="button" onClick={banao} disabled={busy} aria-disabled={!!missing || undefined} aria-busy={busy || undefined}
            className={`min-h-[52px] px-6 rounded-xl border-0 font-bold text-[18px] shrink-0 cursor-pointer ${missing || busy ? "bg-[#cfc6b4] text-kohl" : "bg-haldi text-kohl"}`}>
            {busy ? (en ? "Making…" : "Ban raha hai…") : doc.scenes.length ? (en ? "Make again" : "Phir banao") : (en ? "Make video" : "Video banao")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** What the folding chit shows: the brief as it was written, in the hand of the parchi. */
function ChitFace({ brief }: { brief: Brief }) {
  const pts = brief.points.filter((p) => p.text.trim()).slice(0, 4);
  return (
    <div className="paper-lines h-full px-4 pt-3 text-kohl">
      <p className="m-0 font-display text-[24px] leading-[1.15] truncate">{brief.name}</p>
      <p className="m-0 mt-1 text-[15px] leading-snug line-clamp-2">{brief.oneLiner}</p>
      <ul className="m-0 mt-3 p-0 list-none flex flex-col gap-1.5">
        {pts.map((p, i) => <li key={p.id} className="text-[15px] leading-snug truncate"><span className="font-poster text-mirchi mr-2">{i + 1}.</span>{p.text}</li>)}
      </ul>
      <p className="m-0 mt-3 inline-block bg-haldi border-2 border-kohl px-2 font-bold text-[15px]">{brief.cta.text}</p>
    </div>
  );
}

/**
 * Banao, made visible: a parchi-sized chit folds in thirds on paper hinges (bottom flap up, then top flap down,
 * each 220 ms at perspective 1600), then drops along a short toss arc into the drummer's dhol while he beats
 * three times. Any tap or key skips straight to the wall.
 */
function FoldChit({ brief, onDone }: { brief: Brief; onDone: (natural?: boolean) => void }) {
  const [scope, animate] = useAnimate();
  const { setDrum, beat } = useShell();
  const [W] = useState(() => Math.min(320, window.innerWidth - 48));
  const T = 128;
  useEffect(() => {
    let alive = true;
    const off = () => { window.removeEventListener("keydown", end); window.removeEventListener("pointerdown", end); };
    function end(natural: unknown = false) { if (!alive) return; alive = false; off(); onDone(natural === true); }
    window.addEventListener("keydown", end); window.addEventListener("pointerdown", end);
    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    (async () => {
      await wait(20);
      await animate("[data-flap='3']", { rotateX: -180 }, { duration: 0.18, ease: [0.65, 0, 0.35, 1] });
      if (!alive) return;
      await animate("[data-flap='1']", { rotateX: 180 }, { duration: 0.18, ease: [0.65, 0, 0.35, 1] });
      if (!alive || !scope.current) return;
      const box = (scope.current as HTMLElement).getBoundingClientRect();
      const dhol = document.querySelector(".drum-dock .d-dhol")?.getBoundingClientRect();
      const tx = dhol ? dhol.left + dhol.width / 2 : 44, ty = dhol ? dhol.top + dhol.height / 2 : window.innerHeight - 40;
      const dx = tx - (box.left + box.width / 2), dy = ty - (box.top + box.height / 2);
      setDrum("beat");
      // x glides out fast, y first lifts and then falls: two eases on two axes draw the arc
      animate(scope.current, { x: dx }, { duration: 0.38, ease: [0.25, 0.1, 0.4, 1] });
      animate(scope.current, { y: dy }, { duration: 0.38, ease: [0.45, -0.55, 0.85, 0.6] });
      animate(scope.current, { scale: 0.25, rotate: -24 }, { duration: 0.38, ease: [0.4, 0, 0.6, 1] });
      // the chit is nearly in the dhol: the first beat lands and the wall starts pinning posters while the other two
      // beats play over it, so there is no empty stretch between the drop and the first poster
      await wait(290);
      if (!alive) return;
      beat();
      window.setTimeout(beat, 120); window.setTimeout(beat, 240); window.setTimeout(() => setDrum("idle"), 620);
      end(true);
    })();
    return () => { alive = false; off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-[35] pointer-events-none" aria-hidden>
      <div className="absolute left-1/2 top-[46%]" style={{ width: W, height: 3 * T, marginLeft: -W / 2, marginTop: -1.5 * T }}>
        <div ref={scope} className="relative w-full h-full" style={{ perspective: 1600 }}>
          {[1, 2, 3].map((i) => (
            <div key={i} data-flap={i} className="absolute inset-x-0" style={{ top: (i - 1) * T, height: T, transformOrigin: i === 1 ? "50% 100%" : "50% 0%", transformStyle: "preserve-3d", zIndex: i === 2 ? 1 : i === 3 ? 2 : 3 }}>
              {/* the torn top edge rides on the top flap's front */}
              {i === 1 && <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="absolute left-0 right-0 -top-3 w-full h-3" style={{ backfaceVisibility: "hidden" }}><path d="M0 6 L0 3 L4 1 L8 4 L13 0 L18 3 L24 1 L29 4 L35 0 L41 3 L47 1 L53 4 L58 0 L64 3 L70 1 L76 4 L82 0 L88 3 L94 1 L100 4 L100 6Z" fill="var(--paper)" /></svg>}
              <div className={`absolute inset-0 overflow-hidden border-x-2 border-kohl ${i === 3 ? "border-b-2" : ""}`} style={{ backfaceVisibility: "hidden" }}>
                <div className="absolute inset-x-0" style={{ top: -(i - 1) * T, height: 3 * T }}><ChitFace brief={brief} /></div>
              </div>
              {i !== 2 && <div className="absolute inset-0 border-2 border-kohl bg-[#efe1c3] bg-[repeating-linear-gradient(180deg,transparent_0_21px,rgba(0,112,122,.14)_21px_22px)]" style={{ backfaceVisibility: "hidden", transform: "rotateX(180deg)" }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
