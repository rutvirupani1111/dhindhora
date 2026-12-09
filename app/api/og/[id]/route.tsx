import { ImageResponse } from "next/og";
import { getShared } from "@/lib/share";
import { hasIndic } from "@/packages/renderer/core";
import { STYLES } from "@/packages/renderer/styles";

type Font = { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" };
let fontCache: Promise<Font[]> | null = null;

/**
 * Latin faces as full TrueType files, which Satori reads. Satori places letters one by one and cannot join Indic ones,
 * so the card never typesets Devanagari: the ढिंढोरा wordmark is a picture made with a real text engine
 * (public/brand/wordmark.png), and a shop name in an Indic script shows its Latin name, or none.
 */
function cardFonts(): Promise<Font[]> {
  if (!fontCache) {
    fontCache = (async () => {
      const ctl = AbortSignal.timeout(4000);
      const get = async (family: string, weight: 400 | 700) => {
        const css = await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@${weight}`, { signal: ctl }).then((r) => r.text());
        const url = css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.(?:ttf|otf|woff))\)/)?.[1];
        if (!url) throw new Error("no font url");
        return { name: family.replace(/\+/g, " "), data: await fetch(url, { signal: ctl }).then((r) => r.arrayBuffer()), weight, style: "normal" as const };
      };
      return Promise.all([get("Yatra+One", 400), get("Baloo+2", 700)]);
    })().catch(() => { fontCache = null; return []; });
  }
  return fontCache;
}

/** The wordmark as a data URL: the card renderer refuses to fetch images itself from some hosts, so it never has to. */
let markCache: Promise<string> | null = null;
function wordmarkData(origin: string): Promise<string> {
  if (!markCache) {
    markCache = fetch(new URL("/brand/wordmark.png", origin), { signal: AbortSignal.timeout(4000) })
      .then((r) => { if (!r.ok) throw new Error("wordmark " + r.status); return r.arrayBuffer(); })
      .then((b) => "data:image/png;base64," + Buffer.from(b).toString("base64"))
      .catch(() => { markCache = null; return ""; });
  }
  return markCache;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getShared(id);
  // a missing, private, hidden or closed video has no preview at all, and the answer is never kept for long
  if (!p) return new Response("not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const [fonts, wordmark] = await Promise.all([cardFonts(), wordmarkData(req.url)]);
  const st = STYLES[(p.doc.style || "truck") as keyof typeof STYLES];
  const pins = p.doc.brief.colors?.length ? p.doc.brief.colors : st.accents;
  const b = p.doc.brief;
  const latin = (s: string | undefined) => (s && !hasIndic(s) ? s : "");
  const title = (latin(b.nameLatin) || latin(b.name) || latin(p.title) || "Promo video").slice(0, 40);
  const line = latin(b.oneLiner).slice(0, 90);
  const titlePx = title.length > 26 ? 72 : title.length > 16 ? 88 : 108;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", background: st.ground, padding: "0 90px", position: "relative", fontFamily: fonts.length ? "Baloo 2" : undefined }}>
        <div style={{ display: "flex", gap: 14, marginBottom: 34 }}>
          {pins.slice(0, 3).map((c, i) => (<div key={i} style={{ width: 120, height: 14, borderRadius: 7, background: c, display: "flex" }} />))}
        </div>
        <div style={{ color: st.ink, fontSize: titlePx, lineHeight: 1.08, display: "flex", flexWrap: "wrap", fontFamily: fonts.length ? "Yatra One" : undefined, maxWidth: 1000 }}>{title}</div>
        {line ? <div style={{ color: st.ink, fontSize: 36, lineHeight: 1.3, marginTop: 24, display: "flex", maxWidth: 960 }}>{line}</div> : null}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {wordmark ? (
          <div style={{ position: "absolute", left: 76, bottom: 30, background: "#2B1E2F", borderRadius: 12, padding: "4px 14px", display: "flex" }}>
            <img src={wordmark} width={280} height={60} alt="" />
          </div>
        ) : null}
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "Cache-Control": "public, max-age=300, s-maxage=60, stale-while-revalidate=60" } },
  );
}
