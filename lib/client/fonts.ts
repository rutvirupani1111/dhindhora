"use client";
import type { Doc, Script, StyleId } from "@/packages/renderer/core";
import { SCRIPT_MANIFEST, docScripts, fontFiles, scriptFamilies } from "@/packages/renderer/styles";

type Manifest = Record<string, { file: string; weight: string; unicodeRange: string }[]>;
let manifest: Promise<Manifest> | null = null;
let scriptManifest: Promise<Manifest> | null = null;
const loaded = new Map<string, Promise<void>>();
/** Scripts whose families have finished loading (or failed for good), as opposed to merely asked for. */
const ready = new Set<Script>();

function addFaces(m: Manifest, families: string[]) {
  const loads: Promise<unknown>[] = [];
  for (const fam of families) {
    for (const f of m[fam] || []) {
      const key = fam + f.file;
      if (loaded.has(key)) { loads.push(loaded.get(key)!); continue; }
      const ff = new FontFace(fam, `url(/f/${f.file})`, { weight: f.weight, unicodeRange: f.unicodeRange });
      document.fonts.add(ff);
      const lp = ff.load().then(() => undefined).catch(() => undefined);
      loaded.set(key, lp); loads.push(lp);
    }
  }
  return Promise.all(loads).then(() => undefined);
}

/** Loads a style's video fonts (self-hosted OFL woff2) before any frame is drawn. */
export function loadStyleFonts(style: StyleId): Promise<void> {
  const hit = loaded.get(style); if (hit) return hit;
  manifest ??= fetch("/f/fonts.json").then((r) => r.json()).catch(() => ({}));
  const p = manifest.then((m) => addFaces(m, fontFiles(style)));
  loaded.set(style, p);
  return p;
}

/** Loads one regional script's families (about 30 to 130 KB each). Only scripts the doc really uses are asked for. */
export function loadScriptFonts(scripts: Script[]): Promise<void> {
  return Promise.all(scripts.map((sc) => {
    const key = "script:" + sc;
    const hit = loaded.get(key); if (hit) return hit;
    scriptManifest ??= fetch(SCRIPT_MANIFEST).then((r) => r.json()).catch(() => ({}));
    const p = scriptManifest.then((m) => addFaces(m, scriptFamilies(sc))).then(() => { ready.add(sc); });
    loaded.set(key, p);
    return p;
  })).then(() => undefined);
}
export const scriptFontsReady = (sc: Script) => ready.has(sc);

/** Everything a doc draws with: its style, any scene's own style, and the scripts its words are written in. */
export function loadDocFonts(doc: Pick<Doc, "style" | "scenes" | "brief">): Promise<void> {
  const styles = Array.from(new Set([doc.style, ...doc.scenes.map((s) => s.style).filter((s): s is StyleId => !!s)]));
  return Promise.all([...styles.map(loadStyleFonts), loadScriptFonts(docScripts(doc))]).then(() => undefined);
}

export async function loadAllFonts() {
  await Promise.all((["truck", "cinema", "kirana", "akhbaar", "neon"] as StyleId[]).map(loadStyleFonts));
}
