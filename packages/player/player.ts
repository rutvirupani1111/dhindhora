// Vanilla share-page player. No React. Plays the video live from the inlined JSON doc.
import { frameAt, totalMs, coverTime } from "../renderer/frame";
import { fontsChanged } from "../renderer/scenes";
import { istToday, migrate, type Doc } from "../renderer/core";
import { relayout } from "../renderer/layout";
import { FONT_MANIFEST, SCRIPT_MANIFEST, covers, docChars, docScripts, fontFiles } from "../renderer/styles";
import { dims } from "../renderer/layout";

const $ = (id: string) => document.getElementById(id);
type Face = { file: string; weight: string; unicodeRange: string };

/** Loads only the font files the doc's letters need: a Latin-only video downloads no Devanagari file. */
async function loadFonts(doc: Doc) {
  const scripts = docScripts(doc);
  const get = (u: string) => fetch(u).then((r) => r.json()).catch(() => ({}));
  const [base, extra] = await Promise.all([get(FONT_MANIFEST), scripts.length ? get(SCRIPT_MANIFEST) : Promise.resolve({})]);
  const manifest: Record<string, Face[]> = { ...base, ...extra };
  const styles = new Set([doc.style, ...doc.scenes.map((s) => s.style).filter(Boolean)]);
  const fams = new Set<string>();
  styles.forEach((s) => fontFiles(s as Doc["style"], scripts).forEach((f) => fams.add(f)));
  const chars = docChars(doc);
  const loads: Promise<unknown>[] = [];
  fams.forEach((fam) => {
    for (const f of manifest[fam] || []) {
      if (f.unicodeRange && !covers(f.unicodeRange, chars)) continue;
      const ff = new FontFace(fam, `url(/f/${f.file})`, { weight: f.weight, unicodeRange: f.unicodeRange });
      document.fonts.add(ff);
      loads.push(ff.load().catch(() => null));
    }
  });
  const all = Promise.all(loads).then(() => undefined);
  // on a slow line the video starts after 4 s with stand-in letters, and is laid out again once the real fonts are in
  const inTime = await Promise.race([all.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
  return inTime ? null : { done: all };
}

/** m:ss, rounded down to the whole second, so the last frame of a 60 s video reads 0:59 / 1:00, never 0:60. */
function fmt(ms: number) {
  const secs = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

const ICON = {
  play: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/></svg>',
  replay: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" fill="currentColor"/></svg>',
};

async function main() {
  const raw = JSON.parse(($("doc") as HTMLScriptElement).textContent || "{}");
  const T: Record<string, string> = raw.t || {};
  let doc = migrate(raw.doc);
  const canvas = $("stage") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const [W, H] = dims(doc.aspect);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = () => {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round((r.width * H / W) * dpr));
  };
  size();
  const assets: { logo?: HTMLImageElement; photos: Record<string, HTMLImageElement> } = { photos: {} };
  const pic = async (hash: string) => { const img = new Image(); img.src = "/api/logos/" + hash; await img.decode().catch(() => null); return img; };
  const fonts = loadFonts(doc);
  await Promise.all([
    doc.brief.logo?.hash ? pic(doc.brief.logo.hash).then((img) => { assets.logo = img; }) : null,
    ...(doc.brief.photos || []).map((ph) => pic(ph.hash).then((img) => { assets.photos[ph.hash] = img; })),
    fonts,
  ]);
  const late = await fonts;
  // a link published before a layout fix is laid out again here, with the real fonts, so it shows the fix too
  doc = relayout(doc);
  const today = istToday();
  // the page is cached for everyone, so whether the offer has ended is worked out here, on the viewer's own date
  const ended = $("ended");
  if (ended && (ended.dataset.ends || "") < today) ended.hidden = false;
  const total = totalMs(doc);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || (() => { try { return localStorage.getItem("dh.calm") === "1"; } catch { return false; } })();
  let t = coverTime(doc), playing = false, last = 0;
  const btn = $("pp") as HTMLButtonElement;
  const bar = $("scrub") as HTMLInputElement;
  const tc = $("tc")!;
  bar.max = String(total);
  const setBtn = (k: "play" | "pause" | "replay") => {
    btn.innerHTML = ICON[k] + `<span>${T[k] || k}</span>`;
    btn.setAttribute("aria-label", T[k] || k);
  };
  const draw = () => {
    frameAt(ctx, doc, t, { width: canvas.width, height: canvas.height, assets, todayISO: today });
    bar.value = String(t);
    bar.setAttribute("aria-valuetext", `${fmt(t)} / ${fmt(total)}`);
    tc.textContent = `${fmt(t)} / ${fmt(total)}`;
  };
  const loop = (now: number) => {
    if (!playing) return;
    t += now - last; last = now;
    if (t >= total) { t = total - 1; playing = false; setBtn("replay"); }
    draw();
    if (playing) requestAnimationFrame(loop);
  };
  const play = () => {
    if (t >= total - 1) t = 0;
    playing = true; last = performance.now(); setBtn("pause");
    requestAnimationFrame(loop);
  };
  const pause = () => { playing = false; setBtn("play"); };
  btn.onclick = () => (playing ? pause() : play());
  bar.oninput = () => { t = Number(bar.value); pause(); draw(); };
  canvas.onclick = () => (playing ? pause() : play());
  window.addEventListener("resize", () => { size(); draw(); });

  // an example shop's buttons explain what they do on a real shop's link, instead of dialling a made-up number
  const sheet = $("explain") as HTMLDialogElement | null;
  document.querySelectorAll<HTMLElement>("[data-explain]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      if (!sheet) return;
      ($("explain-text") as HTMLElement).textContent = el.dataset.explain || "";
      sheet.showModal();
    });
  });
  $("explain-close")?.addEventListener("click", () => sheet?.close());

  const form = $("report") as HTMLFormElement | null;
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const r = await fetch(`/api/v/${raw.id}/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: fd.get("reason"), note: String(fd.get("note") || "") || undefined }) });
    $("rmsg")!.textContent = r.ok ? T.reported : r.status === 409 ? T.already : r.status === 429 ? T.wait : T.failed;
  };
  document.body.classList.add("ready");
  setBtn("play");
  draw();
  // the words were measured with stand-in letters: once the real fonts arrive, every scene is laid out again with them,
  // so no word can run past its card
  late?.done.then(() => {
    fontsChanged();
    doc = relayout({ ...doc, scenes: doc.scenes.map((s) => (s.lock ? { ...s, lock: { ...s.lock, ep: -1 } } : s)) });
    draw();
  });
  if (!calm) { t = 0; play(); }
}
main();
