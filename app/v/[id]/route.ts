import { SHARE_CSP, escHtml, getShared, inlineJson } from "@/lib/share";
import { RENDERERS, RENDERER_VERSION } from "@/packages/renderer/core";

export const dynamic = "force-static";
export const dynamicParams = true;
export async function generateStaticParams() { return []; }

const ICON = '<link rel="icon" href="/icon.svg" type="image/svg+xml">';

/**
 * The site's public address for og:image. This page is rendered once and cached, outside any real request, so
 * req.url carries a build-time host (it printed http://localhost:3000, which no WhatsApp preview can fetch).
 */
function siteOrigin(req: Request) {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env && /^https:\/\/[^/]+$/.test(env.replace(/\/$/, ""))) return env.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return new URL(req.url).origin;
}

function notFoundPage() {
  return new Response(
    `<!doctype html><html lang="hi-Latn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yahan kuch nahi | Dhindhora</title>${ICON}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1B1A17;color:#F6E9D2;font:500 17px system-ui;background-image:radial-gradient(#F6E9D2 1px,transparent 1.5px);background-size:16px 16px}
main{background:#1B1A17;padding:28px;text-align:center;border:2px solid #F6E9D2}a{display:inline-block;margin-top:14px;background:#F2B705;color:#1B1A17;padding:12px 18px;min-height:44px;box-sizing:border-box;font-weight:700;text-decoration:none;box-shadow:4px 4px 0 #F6E9D2}</style></head>
<body><main><p>Ye dukaan band hai, ya yahan kabhi thi hi nahi.</p><a href="/">Gali mein wapas jao</a></main></body></html>`,
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": SHARE_CSP } },
  );
}

/** wa.me wants the full number with country code and nothing else; a bare 10-digit Indian mobile gets 91 in front. */
function waDigits(phone: string) {
  const d = phone.replace(/[^0-9]/g, "");
  return d.length === 10 ? "91" + d : d.replace(/^0+/, "");
}

/**
 * What the person holding the link can do about the shop, from the brief alone. `short` is the phone dock, where up to
 * four buttons share 360 px, so each one gets a one-word label under its sign.
 */
function actions(doc: { brief: { cta: { phone?: string; address?: string; url?: string } } }, short = false) {
  const c = doc.brief.cta;
  const out: string[] = [];
  const a = (cls: string, href: string, rel: string, sign: string, long: string, word: string) =>
    `<a class="act ${cls}" href="${href}"${rel}${short ? ` aria-label="${long}"` : ""}><span aria-hidden="true">${sign}</span> ${short ? `<b aria-hidden="true">${word}</b>` : long}</a>`;
  const ext = ' rel="noopener noreferrer" target="_blank"';
  if (c.phone && /[0-9]{8,}/.test(c.phone.replace(/\s/g, ""))) {
    out.push(a("call", `tel:${escHtml(c.phone.replace(/[^0-9+]/g, ""))}`, "", "&#9742;", "Call karo", "Call"));
    out.push(a("wa", `https://wa.me/${waDigits(c.phone)}`, ext, "&#9993;", "WhatsApp karo", "WhatsApp"));
  }
  if (c.address && c.address.trim()) {
    out.push(a("map", `https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(c.address.trim())}`, ext, "&#10148;", "Raasta dekho", "Raasta"));
  }
  if (c.url && /^https?:\/\//.test(c.url)) {
    out.push(a("link", escHtml(c.url), ' rel="nofollow ugc noopener noreferrer" target="_blank"', "&#8599;", "Dukaan ka link", "Link"));
  }
  return out.join("");
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getShared(id);
  if (!p) return notFoundPage();
  const doc = p.doc;
  // the player version goes into a script URL: only a version that was really shipped, else today's
  const rv = RENDERERS.includes(doc.renderer) ? doc.renderer : RENDERER_VERSION;
  const [aw, ah] = doc.aspect === "9:16" ? [9, 16] : doc.aspect === "1:1" ? [1, 1] : [16, 9];
  const title = escHtml(p.title);
  const desc = escHtml(doc.brief.oneLiner || "Dhindhora pe bana dhindhora");
  const origin = siteOrigin(req);
  const og = `${origin}/api/og/${p.id}?v=${p.published_version}`;
  const canRemix = p.visibility === "public";
  const acts = actions(doc);
  const dock = acts ? actions(doc, true) : "";
  // a tall or square video sits beside the shop card on a wide screen, so Call and WhatsApp are in view at once
  const side = doc.aspect !== "16:9";
  const addr = (doc.brief.cta.address || "").trim();
  const bulbs = Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join("");
  const maxW = doc.aspect === "16:9" ? "min(92vw, 880px)" : doc.aspect === "1:1" ? "min(92vw, 560px)" : "min(86vw, 400px, calc((100svh - 220px) * 9 / 16))";
  const html = `<!doctype html><html lang="hi-Latn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Dhindhora</title><meta name="description" content="${desc}">${ICON}
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${og}"><meta property="og:type" content="video.other">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${og}"><meta name="theme-color" content="#2B1E2F">
<link rel="preload" href="/r/${rv}/renderer/frame.js" as="script" crossorigin>
<style>
@font-face{font-family:"Yatra One";src:url(/f/YatraOne-400-latin.woff2) format("woff2");font-display:swap}
@font-face{font-family:"Baloo 2";font-weight:700;src:url(/f/Baloo2-700-latin.woff2) format("woff2");font-display:swap}
:root{--kohl:#1B1A17;--chai:#F6E9D2;--haldi:#F2B705;--genda:#F07F13;--mirchi:#D7261E;--rani:#E0218A;--dusk:#2B1E2F;--tota:#3F8F3A;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;min-height:100svh;background:var(--dusk);color:var(--chai);font:700 16px "Baloo 2",system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;overflow-x:hidden;padding-bottom:calc(10vh + 16px)}
.ground{position:fixed;left:0;right:0;bottom:0;height:10vh;z-index:-1;pointer-events:none;background:repeating-linear-gradient(90deg,#3a2a3f 0 46px,#33243a 46px 48px);border-top:3px solid var(--kohl)}
.tank{position:fixed;z-index:-1;right:6vw;top:7vh;width:92px;height:150px;pointer-events:none}
@media (max-width:1099px){.tank{display:none}}
.stage{width:100%;display:flex;flex-direction:column;align-items:center}
.watch,.side{display:flex;flex-direction:column;align-items:center}
@media (min-width:900px){
.stage.two{flex-direction:row;justify-content:center;align-items:flex-start;gap:48px}
.stage.two .side{width:min(380px,34vw);align-items:stretch;margin-top:8px}
.stage.two .side>*{width:100%}
.stage.two .side .acts{grid-template-columns:1fr}
}
.dock{display:none}
@media (max-width:899px){
body.docked{padding-bottom:calc(92px + env(safe-area-inset-bottom))}
.dock{position:fixed;left:0;right:0;bottom:0;z-index:5;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:var(--kohl);border-top:3px solid var(--haldi)}
.dock .act{flex-direction:column;gap:0;min-height:58px;padding:4px 2px;font-size:15px;line-height:1.1;box-shadow:none;border-color:var(--chai)}
.dock .act b{font-weight:700}
body.docked .shop .acts,body.docked .end .acts{display:none}
}
header{position:relative;width:100%;display:flex;justify-content:space-between;align-items:center;padding:12px 16px}
header a{color:var(--chai);font-family:"Yatra One",serif;font-size:22px;text-decoration:none;min-height:44px;display:flex;align-items:center}
.demo{background:var(--haldi);color:var(--kohl);padding:4px 10px;font-size:14px;box-shadow:3px 3px 0 var(--kohl)}
.hoarding{position:relative;margin-top:8px;width:${maxW};padding:16px;background:#3a2a3f;border:3px solid var(--kohl);box-shadow:6px 6px 0 var(--kohl)}
.bulbs{position:absolute;inset:-9px;display:flex;justify-content:space-between;pointer-events:none}
.bulbs i{position:relative;width:12px;height:12px;border-radius:50%;background:#5b5346;border:2px solid var(--kohl)}
.bulbs i:after{content:"";position:absolute;inset:-2px;border-radius:50%;background:var(--haldi);opacity:0;transition:opacity .18s calc(var(--i) * 55ms)}
body.ready .bulbs i:after{opacity:1}
.face{position:relative;width:100%;aspect-ratio:${aw}/${ah};background:var(--kohl)}
canvas{display:block;width:100%;height:100%;cursor:pointer}
.pole{width:18px;height:28px;background:#3a2a3f;border:3px solid var(--kohl);border-top:0}
.ctrl{display:flex;gap:10px;align-items:center;width:${maxW};margin-top:10px;flex-wrap:wrap}
button,.btn{min-height:44px;min-width:44px;padding:8px 16px;border:2px solid var(--kohl);background:var(--haldi);color:var(--kohl);font:700 16px "Baloo 2",sans-serif;box-shadow:4px 4px 0 var(--kohl);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
#pp{width:104px;justify-content:center}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--genda);outline-offset:2px}
input[type=range]{flex:1;min-width:80px;height:44px;accent-color:var(--rani)}
.tc{font:400 14px ui-monospace,monospace;font-variant-numeric:tabular-nums;white-space:nowrap}
.shop{width:${maxW};margin-top:14px;background:var(--chai);color:var(--kohl);padding:12px 14px;border:2px solid var(--kohl);box-shadow:4px 4px 0 var(--kohl)}
.shop h1{margin:0;font:400 24px "Yatra One",serif;line-height:1.15;overflow-wrap:anywhere}
.shop p{margin:4px 0 0;font-weight:500;overflow-wrap:anywhere}
.acts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px}
.act{min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;padding:8px 12px;border:2px solid var(--kohl);box-shadow:4px 4px 0 var(--kohl);text-decoration:none;font:700 17px "Baloo 2",sans-serif;color:var(--kohl);background:var(--haldi)}
.act.call{background:var(--tota);color:var(--chai)}.act.wa{background:#1F6B3A;color:var(--chai)}.act.map{background:var(--genda)}.act.link{background:var(--chai)}
.end{width:${maxW};margin-top:12px;background:var(--chai);color:var(--kohl);padding:12px 14px;border:2px solid var(--kohl);box-shadow:4px 4px 0 var(--kohl)}
.end p{margin:0 0 8px}
details{width:${maxW};margin:14px 0 0;font-weight:500}summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:#cdbfa8}
form{display:grid;gap:8px;margin-top:6px}select,textarea{font:500 16px "Baloo 2",sans-serif;padding:8px;border:2px solid var(--kohl);background:var(--chai);color:var(--kohl);min-height:44px}
#rmsg{color:var(--chai)}
[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body${dock ? ' class="docked"' : ""}>
<div class="ground" aria-hidden="true"></div>
<svg class="tank" aria-hidden="true" viewBox="0 0 92 150"><path d="M14 62 L10 148 M78 62 L82 148 M14 92 H78 M12 122 H80" stroke="#3c2d42" stroke-width="5" fill="none"/><path d="M70 64 v84 M64 74 h12 M64 88 h12 M64 102 h12 M64 116 h12 M64 130 h12" stroke="#4a3a50" stroke-width="3" fill="none"/><path d="M30 64 v20 h-18 v64" stroke="#4a3a50" stroke-width="5" fill="none"/><rect x="6" y="14" width="80" height="50" rx="6" fill="#3c2d42" stroke="#1B1A17" stroke-width="3"/><path d="M6 30 H86 M6 46 H86" stroke="#33243a" stroke-width="3"/><ellipse cx="46" cy="14" rx="40" ry="7" fill="#4a3a50" stroke="#1B1A17" stroke-width="3"/><rect x="38" y="2" width="16" height="7" fill="#4a3a50" stroke="#1B1A17" stroke-width="2"/></svg>
<header><a href="/">ढिंढोरा Dhindhora</a>${p.is_demo ? '<span class="demo">Demo: kaalpanik dukaan</span>' : ""}</header>
<main class="stage${side ? " two" : ""}"><div class="watch"><div class="hoarding"><div class="bulbs" aria-hidden="true">${bulbs}</div>
<div class="face"><canvas id="stage" role="img" aria-label="${title}: bina awaaz ki promo video"></canvas></div></div>
<div class="pole" aria-hidden="true"></div>
<div class="ctrl"><button id="pp" type="button" aria-label="Play">Chalao</button>
<input id="scrub" type="range" min="0" step="1" value="0" aria-label="Video ka samay"><span id="tc" class="tc">0:00.0</span></div></div>
<div class="side"><section class="shop" aria-label="Dukaan"><h1>${title}</h1>${doc.brief.oneLiner ? `<p>${desc}</p>` : ""}${addr ? `<p>${escHtml(addr)}</p>` : ""}${acts ? `<div class="acts">${acts}</div>` : ""}</section>
<div id="endtag" class="end" hidden><p>Ye video Dhindhora pe bana. Apna banao</p>
${acts ? `<div class="acts" style="margin:0 0 12px">${acts}</div>` : ""}<a class="btn" href="/">Apna banao</a> <button id="remix" type="button" hidden>Remix karo${p.remix_count >= 1 ? ` (${p.remix_count} remix)` : ""}</button></div>
<details><summary>Report karo</summary><form id="report"><select name="reason" aria-label="Wajah"><option value="impersonation">Kisi aur ki dukaan ban ke</option><option value="misleading">Jhootha offer</option><option value="offensive">Gandi baat</option><option value="spam">Spam</option><option value="other">Kuch aur</option></select>
<textarea name="note" maxlength="500" rows="2" aria-label="Note (optional)" placeholder="Note (optional)"></textarea><button type="submit">Bhejo</button><span id="rmsg" role="status"></span></form></details></div></main>
${dock ? `<nav class="dock" aria-label="Dukaan se baat karo">${dock}</nav>` : ""}
<script type="application/json" id="doc">${inlineJson({ id: p.id, doc, canRemix })}</script>
<script type="module" src="/r/${escHtml(rv)}/player.js"></script>
</body></html>`;
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": SHARE_CSP,
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (p.visibility === "unlisted") headers["X-Robots-Tag"] = "noindex";
  return new Response(html, { headers });
}
