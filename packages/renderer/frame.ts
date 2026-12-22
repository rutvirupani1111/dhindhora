import type { Doc, LayoutLock, Scene, StyleId } from "./core";
import { LAYOUT_EPOCH, RENDERERS, clamp, easeInOut, fnv1a, istToday, mulberry32 } from "./core";
import { defaultMeasure, dims, layoutScene, lockSig, safeArea, type Measure } from "./layout";
import { SCENES, background, border, revealMs, type Assets, type Ctx, type R, type Trace } from "./scenes";
import { palette, STYLES } from "./styles";

export const TRANSITION_MS = 400;
/** Every scene holds still for at least this long after it has moved in, so it can be read. */
export const HOLD_MS = 1000;

export function totalMs(doc: Doc) { return doc.scenes.reduce((a, s) => a + s.durMs, 0); }
export function starts(doc: Doc) {
  const out: number[] = []; let acc = 0;
  for (const s of doc.scenes) { out.push(acc); acc += s.durMs; }
  return out;
}
export function sceneIndexAt(doc: Doc, t: number) {
  const st = starts(doc);
  for (let i = st.length - 1; i >= 0; i--) if (t >= st[i]) return i;
  return 0;
}

export type FrameOpts = {
  width: number; height: number; detail?: 0 | 1 | 2; assets?: Assets; styleOverride?: StyleId; measure?: Measure;
  /** The viewer's date in India, YYYY-MM-DD. Without it, today's date in India is used. */
  todayISO?: string; trace?: Trace;
};

// a lock from an older layout (or another style or size) is laid out once and kept, never once per frame
const lockCache = new WeakMap<Scene, Map<string, LayoutLock>>();
function lockFor(scene: Scene, doc: Doc, st: StyleId, measure?: Measure): LayoutLock {
  const l = scene.lock;
  if (l && l.ep === LAYOUT_EPOCH && RENDERERS.includes(l.rv) && l.style === st && l.aspect === doc.aspect && l.sig === lockSig({ ...scene, style: st }, doc)) return l;
  let m = lockCache.get(scene);
  if (!m) { m = new Map(); lockCache.set(scene, m); }
  const key = st + doc.aspect + fnv1a(JSON.stringify(doc.brief));
  let hit = m.get(key);
  if (!hit) {
    hit = layoutScene({ ...scene, style: st }, doc, measure || defaultMeasure);
    // the QR matrix was frozen by the studio; a fresh layout keeps it when the words it encodes did not change
    if (!hit.qr && l?.qr && scene.type === "end") hit.qr = l.qr;
    m.set(key, hit);
  }
  return hit;
}

/** The animation clock of a scene: its reveal is squeezed so it always ends HOLD_MS before the scene does. */
function sceneClock(scene: Scene, doc: Doc, localMs: number, first: boolean) {
  const rv = revealMs(scene, doc.brief);
  const avail = Math.max(300, scene.durMs - HOLD_MS - (first ? TRANSITION_MS : 0));
  const k = Math.max(1, rv / avail);
  const t = (scene.inMs + Math.max(0, localMs) * scene.speed) * k;
  // the first scene starts fully drawn, so the first frame (and every thumbnail) shows the shop's name
  return first ? t + rv : t;
}

/** Draws one scene at its own local time into a canvas already scaled to logical units. */
export function drawSceneLocal(ctx: Ctx, doc: Doc, scene: Scene, localMs: number, o: { detail: 0 | 1 | 2; assets: Assets; styleOverride?: StyleId; measure?: Measure; today?: string; trace?: Trace; first?: boolean }) {
  const [W, H] = dims(doc.aspect);
  const st = o.styleOverride || scene.style || doc.style;
  const lock = lockFor(scene, doc, st, o.measure);
  const R: R = {
    ctx, W, H, S: safeArea(doc.aspect), p: palette(st, doc.brief), scene, brief: doc.brief, lock,
    t: sceneClock(scene, doc, localMs, !!o.first), dur: scene.durMs * scene.speed,
    detail: o.detail, assets: o.assets, rng: mulberry32(fnv1a(scene.id) ^ doc.seed), seed: doc.seed,
    today: o.today || istToday(), trace: o.trace,
  };
  ctx.save();
  background(R);
  SCENES[scene.type](R);
  border(R);
  ctx.restore();
}

/** The local time at which a scene has fully moved in: what a poster or a still of that scene should show. */
export function sceneCoverMs(scene: Scene, doc: Doc) {
  const rv = revealMs(scene, doc.brief);
  const avail = Math.max(300, scene.durMs - HOLD_MS);
  return Math.min(scene.durMs, rv / Math.max(1, rv / avail) + 50);
}

/** frameAt(doc, t): the whole video is a pure function of time. */
export function frameAt(ctx: Ctx, doc: Doc, t: number, o: FrameOpts) {
  const [W, H] = dims(doc.aspect);
  const detail = o.detail ?? 2;
  const assets = o.assets || {};
  ctx.save();
  ctx.setTransform(o.width / W, 0, 0, o.height / H, 0, 0);
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
  if (!doc.scenes.length) {
    ctx.fillStyle = STYLES[doc.style].ground; ctx.fillRect(0, 0, W, H); ctx.restore(); return;
  }
  const total = totalMs(doc);
  t = clamp(t, 0, Math.max(0, total - 1));
  const st = starts(doc);
  const i = sceneIndexAt(doc, t);
  const s = doc.scenes[i];
  const local = (k: number) => t - st[k] + (k > 0 ? TRANSITION_MS : 0);
  const today = o.todayISO || istToday();
  const sub = { detail, assets, styleOverride: o.styleOverride, measure: o.measure, today, trace: o.trace };
  const end = st[i] + s.durMs;
  const next = doc.scenes[i + 1];
  // A dip, not a crossfade: this scene's words and cards fade down to the bare board, then the next scene's fade
  // up from it. Only one scene is ever drawn, so a paused or scrubbed frame never shows one scene's words or cards
  // across the other's. Without OffscreenCanvas it is a plain cut at the midpoint.
  const p = next && t > end - TRANSITION_MS ? clamp((t - (end - TRANSITION_MS)) / TRANSITION_MS) : -1;
  const into = p >= 0.5;
  if (into) drawSceneLocal(ctx, doc, next!, t - (end - TRANSITION_MS), sub);
  else drawSceneLocal(ctx, doc, s, local(i), { ...sub, first: i === 0 });
  if (p >= 0) {
    const veil = into ? 1 - easeInOut((p - 0.5) * 2) : easeInOut(p * 2);
    const board = boardPlate(doc, o.styleOverride || (into ? next! : s).style || doc.style, o.width, o.height, detail);
    if (board && veil > 0) {
      ctx.save();
      ctx.globalAlpha = veil;
      ctx.drawImage(board as unknown as CanvasImageSource, 0, 0, W, H);
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * The bare board of a style: its ground, texture and border, drawn exactly as a scene draws them. Laid over a scene
 * at some opacity it fades that scene's words and cards, and leaves the board itself unchanged.
 */
const plates = new Map<string, OffscreenCanvas>();
function boardPlate(doc: Doc, st: StyleId, w: number, h: number, detail: 0 | 1 | 2): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === "undefined") return null;
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const key = [st, doc.aspect, (doc.brief.colors || []).join(","), w, h, detail].join("|");
  const hit = plates.get(key);
  if (hit) return hit;
  const [W, H] = dims(doc.aspect);
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext("2d") as OffscreenCanvasRenderingContext2D | null;
  if (!x) return null;
  x.setTransform(w / W, 0, 0, h / H, 0, 0);
  const R = { ctx: x, W, H, p: palette(st, doc.brief), detail } as unknown as R;
  background(R);
  border(R);
  if (plates.size >= 6) plates.clear();
  plates.set(key, c);
  return c;
}

/** The project's cover: the first frame, where the first scene is already fully drawn. */
export function coverTime(_doc: Doc) { void _doc; return 0; }

/** Text boxes of the scene at time t for hit testing (scenes settle into their locked boxes). */
export function boxesAt(doc: Doc, t: number) {
  const i = sceneIndexAt(doc, t);
  const s = doc.scenes[i];
  const out: { key: string; box: [number, number, number, number]; sceneIndex: number }[] = [];
  if (!s?.lock) return out;
  for (const [key, b] of Object.entries(s.lock.blocks)) if (!key.startsWith("_")) out.push({ key, box: b.box, sceneIndex: i });
  return out;
}
