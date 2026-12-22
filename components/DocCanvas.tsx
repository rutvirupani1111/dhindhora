"use client";
import { useEffect, useRef } from "react";
import type { Doc } from "@/packages/renderer/core";
import { frameAt, totalMs } from "@/packages/renderer/frame";
import { dims } from "@/packages/renderer/layout";
import { loadPreviewFonts } from "@/lib/client/fonts";

const imgCache = new Map<string, HTMLImageElement>();
function image(hash: string) {
  let img = imgCache.get(hash);
  if (!img) { img = new Image(); img.src = "/api/logos/" + hash; imgCache.set(hash, img); }
  return img;
}
const ready = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
export function logoFor(doc: Doc | null): HTMLImageElement | null {
  const h = doc?.brief.logo?.hash; if (!h) return null;
  const img = image(h);
  return ready(img) ? img : null;
}
/** Everything a frame of this doc may draw: the logo and each product photo, once decoded. */
export function assetsFor(doc: Doc | null): { logo: HTMLImageElement | null; photos: Record<string, HTMLImageElement | null> } {
  const photos: Record<string, HTMLImageElement | null> = {};
  for (const ph of doc?.brief.photos || []) { const img = image(ph.hash); photos[ph.hash] = ready(img) ? img : null; }
  return { logo: logoFor(doc), photos };
}
/** Resolves when every image the doc names has loaded (or failed), so a still frame can be drawn again. */
export function assetsLoaded(doc: Doc): Promise<unknown> {
  const hashes = [...(doc.brief.photos || []).map((p) => p.hash), ...(doc.brief.logo ? [doc.brief.logo.hash] : [])];
  return Promise.all(hashes.map((h) => { const img = image(h); return ready(img) ? null : img.decode().catch(() => null); }));
}

/** A canvas that draws a doc at a fixed time, or plays it on a loop. */
export function DocCanvas({ doc, t = 0, playing = false, className, detail = 1, label, onDraw }: {
  doc: Doc; t?: number; playing?: boolean; className?: string; detail?: 0 | 1 | 2; label?: string; onDraw?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // where a playing preview is: Pause keeps that frame on screen and Play goes on from it, instead of jumping to the start
  const pos = useRef<number | null>(null);
  const [W, H] = dims(doc.aspect);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    let raf = 0, alive = true, start = 0;
    const draw = (time: number) => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round((r.width * H / W) * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      frameAt(c.getContext("2d")!, doc, time, { width: w, height: h, detail, assets: assetsFor(doc) });
      onDraw?.();
    };
    // only the faces this video's own letters need: an English preview downloads no Devanagari file
    loadPreviewFonts(doc).then(() => {
      if (!alive) return;
      // a still frame paints at once, then once more when its photos and logo have arrived
      if (!playing) { const at = pos.current ?? t; draw(at); assetsLoaded(doc).then(() => { if (alive) draw(at); }); return; }
      const total = totalMs(doc) || 1;
      const from = pos.current ?? 0;
      const loop = (now: number) => {
        if (!alive) return;
        if (!start) start = now - from;
        pos.current = (now - start) % total;
        draw(pos.current); raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [doc, t, playing, W, H, detail, onDraw]);
  return <canvas ref={ref} className={className} style={{ aspectRatio: `${W}/${H}`, width: "100%", display: "block" }} role="img" aria-label={label || doc.brief.name} />;
}
