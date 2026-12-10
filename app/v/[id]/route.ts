import { SHARE_CSP, escHtml, getShared, inlineJson } from "@/lib/share";
import { withFreshQr } from "@/lib/qr";
import { RENDERER_VERSION, normalizePhone } from "@/packages/renderer/core";

export const dynamic = "force-static";
export const dynamicParams = true;
export async function generateStaticParams() { return []; }

const ICON = '<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">';
/** The hashed player folder this build wrote (see scripts/build-player.mjs); a plain version folder if it is missing. */
const PLAYER = process.env.PLAYER_BUILD || RENDERER_VERSION;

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

type L = "en" | "hi";
const TX = {
  en: {
    call: "Call", wa: "WhatsApp", map: "Directions", web: "Website", play: "Play", pause: "Pause", replay: "Replay",
    time: "Video position", loading: "Loading video…", example: "Example video. On a real shop's link, these buttons call, message or guide the customer to the shop.",
    exCall: "On your link, this button calls your shop.", exWa: "On your link, this button opens a WhatsApp chat with your shop.",
    exMap: "On your link, this button opens directions to your shop.", exWeb: "On your link, this button opens your shop's website.", ok: "OK",
    made: "Made with Dhindhora. Make a free video for your shop", report: "Report this video", reason: "Reason", note: "Note (optional)", send: "Send report",
    r1: "Pretends to be another shop", r2: "False offer", r3: "Offensive", r4: "Spam", r5: "Something else",
    reported: "Thank you. A person will review it.", already: "This video was already reported.", wait: "Please wait a little and try again.", failed: "The report did not send. Please try again.",
    ended: "This offer ended on", contact: "Contact the shop", video: "promo video",
    gone: "This video link no longer works. Ask the shop for a new link.", own: "Make your own video",
  },
  hi: {
    call: "कॉल करें", wa: "WhatsApp", map: "रास्ता देखें", web: "वेबसाइट", play: "चलाएँ", pause: "रोकें", replay: "फिर से चलाएँ",
    time: "वीडियो का समय", loading: "वीडियो लोड हो रहा है…", example: "यह एक उदाहरण वीडियो है। असली दुकान के लिंक पर ये बटन दुकान को कॉल, मैसेज या रास्ता दिखाते हैं।",
    exCall: "आपके लिंक पर यह बटन आपकी दुकान को कॉल करता है।", exWa: "आपके लिंक पर यह बटन आपकी दुकान से WhatsApp चैट खोलता है।",
    exMap: "आपके लिंक पर यह बटन आपकी दुकान का रास्ता दिखाता है।", exWeb: "आपके लिंक पर यह बटन आपकी दुकान की वेबसाइट खोलता है।", ok: "ठीक है",
    made: "Dhindhora पर बना। अपनी दुकान का मुफ़्त वीडियो बनाएँ", report: "इस वीडियो की शिकायत करें", reason: "वजह", note: "नोट (ज़रूरी नहीं)", send: "शिकायत भेजें",
    r1: "किसी और दुकान के नाम से", r2: "झूठा ऑफ़र", r3: "आपत्तिजनक", r4: "स्पैम", r5: "कुछ और",
    reported: "धन्यवाद। कोई व्यक्ति इसे देखेगा।", already: "इस वीडियो की शिकायत पहले ही हो चुकी है।", wait: "थोड़ी देर बाद फिर कोशिश करें।", failed: "शिकायत नहीं गई। फिर कोशिश करें।",
    ended: "यह ऑफ़र ख़त्म हो गया:", contact: "दुकान से संपर्क करें", video: "प्रोमो वीडियो",
    gone: "यह वीडियो लिंक अब काम नहीं करता। दुकान से नया लिंक माँगें।", own: "अपना वीडियो बनाएँ",
  },
} as const;

function notFoundPage(lang: L = "en") {
  const t = TX[lang];
  return new Response(
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Video not found | Dhindhora</title>${ICON}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F7F1E6;color:#1B1A17;font:500 18px/1.45 system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:420px;text-align:center}h1{font-size:24px;margin:0 0 8px}a{display:inline-flex;align-items:center;min-height:48px;margin-top:16px;background:#1B1A17;color:#fff;padding:0 20px;border-radius:10px;font-weight:700;text-decoration:none}a:focus-visible{outline:3px solid #F07F13;outline-offset:2px}</style></head>
<body><main><h1>${lang === "hi" ? "वीडियो नहीं मिला" : "Video not found"}</h1><p>${t.gone}</p><a href="/">${t.own}</a></main></body></html>`,
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": SHARE_CSP, "Cache-Control": "no-store" } },
  );
}

const SVG = {
  call: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>',
  wa: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.25-.12-1.47-.72-1.7-.8s-.39-.12-.56.12-.64.8-.78.97-.29.18-.54.06a6.7 6.7 0 0 1-3.3-2.9c-.25-.43.25-.4.71-1.33a.45.45 0 0 0-.02-.42c-.06-.12-.56-1.34-.76-1.84s-.4-.42-.56-.43h-.48a.92.92 0 0 0-.66.31 2.8 2.8 0 0 0-.87 2.07 4.85 4.85 0 0 0 1 2.58 11.1 11.1 0 0 0 4.27 3.77c1.59.69 2.21.75 3 .63a2.57 2.57 0 0 0 1.69-1.19 2.1 2.1 0 0 0 .15-1.19c-.06-.1-.23-.16-.48-.28z"/></svg>',
  map: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  web: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14V3zM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/></svg>',
};

/** What the person holding the link can do about the shop, from the brief alone. A demo's buttons explain instead. */
function actions(doc: { brief: { cta: { phone?: string; address?: string; url?: string } } }, t: (typeof TX)[L], demo: boolean) {
  const c = doc.brief.cta;
  const out: string[] = [];
  const ext = ' rel="noopener noreferrer" target="_blank"';
  const a = (cls: string, href: string, rel: string, icon: string, label: string, explain: string) =>
    `<a class="act ${cls}" href="${demo ? "#" : href}"${demo ? ` data-explain="${escHtml(explain)}"` : rel}>${icon}<span>${label}</span></a>`;
  const phone = normalizePhone(c.phone);
  if (phone.length >= 8) {
    out.push(a("call", `tel:+${phone}`, "", SVG.call, t.call, t.exCall));
    out.push(a("wa", `https://wa.me/${phone}`, ext, SVG.wa, t.wa, t.exWa));
  }
  if (c.address && c.address.trim()) {
    out.push(a("map", `https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(c.address.trim())}`, ext, SVG.map, t.map, t.exMap));
  }
  if (c.url && /^https?:\/\//.test(c.url)) {
    out.push(a("link", escHtml(c.url), ' rel="nofollow ugc noopener noreferrer" target="_blank"', SVG.web, t.web, t.exWeb));
  }
  return out.join("");
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getShared(id);
  if (!p) return notFoundPage();
  const doc = withFreshQr(p.doc);
  const lang: L = doc.brief.lang === "hi" ? "hi" : "en";
  const t = TX[lang];
  const [aw, ah] = doc.aspect === "9:16" ? [9, 16] : doc.aspect === "1:1" ? [1, 1] : [16, 9];
  const title = escHtml(doc.brief.name || p.title);
  const desc = escHtml(doc.brief.oneLiner || p.title);
  const origin = siteOrigin(req);
  const url = `${origin}/v/${p.id}`;
  const og = `${origin}/api/og/${p.id}?v=${p.published_version}`;
  const acts = actions(doc, t, p.is_demo);
  const addr = (doc.brief.cta.address || "").trim();
  const ends = doc.brief.offer?.endsOn || "";
  const blang = doc.brief.lang === "hinglish" ? "hi-Latn" : doc.brief.lang;
  // the video fills the height that is left after the header, the controls and (on a phone) the button dock
  const maxW = doc.aspect === "16:9" ? "880px" : doc.aspect === "1:1" ? "600px" : "460px";
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Dhindhora</title><meta name="description" content="${desc}">${ICON}<link rel="canonical" href="${url}">
<meta property="og:site_name" content="Dhindhora"><meta property="og:url" content="${url}"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<meta property="og:image" content="${og}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:type" content="video.other">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${og}"><meta name="theme-color" content="#F7F1E6">
<link rel="preload" href="/r/${PLAYER}/renderer/frame.js" as="script" crossorigin>
<style>
:root{--ink:#1B1A17;--paper:#F7F1E6;--card:#FFFFFF;--line:#DDD3C2;--muted:#5C5346;--green:#1F6B3A;--teal:#0B6E5F;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;min-height:100svh;background:var(--paper);color:var(--ink);font:500 16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:hidden}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 16px;max-width:1200px;margin:0 auto}
.brand{display:flex;align-items:center;min-height:44px;color:var(--ink);font-weight:800;font-size:18px;text-decoration:none;white-space:nowrap}
.own{color:var(--ink);font-weight:600;font-size:15px;white-space:nowrap;min-height:44px;display:flex;align-items:center;text-underline-offset:3px}
main{max-width:1200px;margin:0 auto;padding:4px 16px 24px;display:flex;flex-direction:column;align-items:center;gap:16px}
.watch{width:100%;display:flex;flex-direction:column;align-items:center}
.face{position:relative;width:min(100%,${maxW},calc((100svh - 320px) * ${aw} / ${ah}));min-width:min(100%,240px);aspect-ratio:${aw}/${ah};background:#2a2622;border-radius:14px;overflow:hidden;box-shadow:0 8px 28px rgba(27,26,23,.18)}
canvas{display:block;width:100%;height:100%;cursor:pointer}
.loading{position:absolute;inset:0;display:grid;place-items:center;color:#F6E9D2;font-weight:700}
body.ready .loading{display:none}
.ctrl{display:flex;gap:10px;align-items:center;width:min(100%,${maxW});margin-top:10px}
button,.btn{min-height:48px;padding:0 16px;border:0;border-radius:10px;background:var(--ink);color:#fff;font:700 16px system-ui,sans-serif;cursor:pointer;display:inline-flex;align-items:center;gap:8px;text-decoration:none}
#pp{min-width:112px;justify-content:center}
input[type=range]{flex:1;min-width:60px;height:44px;accent-color:var(--ink)}
.tc{font:500 14px ui-monospace,monospace;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--muted)}
.note{margin:10px 0 0;color:var(--muted);font-size:14px;max-width:min(100%,${maxW});text-align:center}
.ended{margin:0 0 10px;background:#FFF1D6;border:1px solid #E9C77B;color:var(--ink);border-radius:10px;padding:10px 14px;font-weight:600}
.shop{width:min(100%,${maxW});background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}
.shop h1{margin:0;font-size:24px;line-height:1.2;overflow-wrap:anywhere}
.shop p{margin:6px 0 0;overflow-wrap:anywhere}.shop .addr{color:var(--muted)}
.acts{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px}
.act{min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;padding:8px 12px;border-radius:10px;text-decoration:none;font:700 17px system-ui,sans-serif;color:#fff;background:var(--ink)}
.act.call{background:var(--green)}.act.wa{background:var(--teal)}.act.map,.act.link{background:#fff;color:var(--ink);border:2px solid var(--ink)}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid #F07F13;outline-offset:2px}
.dock{display:none}
/* a laptop, or any screen wider than it is tall: the video beside the shop card, both fully in view */
@media (min-width:900px),(min-width:600px) and (orientation:landscape){
main{flex-direction:row;justify-content:center;align-items:flex-start;gap:40px;padding-top:12px}
.watch{width:auto;flex:0 1 auto}
.face,.ctrl{width:min(${maxW},calc((100svh - 190px) * ${aw} / ${ah}),calc(100vw - 480px))}
.face{min-width:min(100%,160px)}
.side{width:360px;flex:none}.shop{width:100%}.acts{grid-template-columns:1fr}
}
@media (max-width:899px) and (orientation:portrait),(max-width:599px){
body.docked{padding-bottom:calc(84px + env(safe-area-inset-bottom))}
body.docked .shop .acts{display:none}
.side{width:100%;display:flex;justify-content:center}
.dock{position:fixed;left:0;right:0;bottom:0;z-index:5;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:var(--paper);border-top:1px solid var(--line)}
.dock .act{flex-direction:column;gap:2px;min-height:58px;padding:4px 2px;font-size:14px;line-height:1.1}
}
footer{max-width:1200px;margin:0 auto;padding:8px 16px 28px;display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;justify-content:center;color:var(--muted);font-size:14px}
footer a,footer summary{color:var(--ink);display:inline-flex;align-items:center;min-height:44px;padding:0 4px;cursor:pointer}
details{max-width:420px}summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--ink);text-decoration:underline;text-underline-offset:3px}
form{display:grid;gap:8px;margin-top:6px}select,textarea{font:500 16px system-ui,sans-serif;padding:10px;border:1px solid #8C8273;border-radius:8px;background:#fff;color:var(--ink);min-height:48px}
dialog{border:0;border-radius:14px;padding:20px;max-width:min(92vw,380px);color:var(--ink)}dialog::backdrop{background:rgba(27,26,23,.5)}dialog p{margin:0 0 14px;font-size:17px}
[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body${acts ? ' class="docked"' : ""}>
<header><a class="brand" href="/" lang="hi">ढिंढोरा&nbsp;<span lang="en">Dhindhora</span></a><a class="own" href="/">${t.own}</a></header>
<main><div class="watch">
${ends ? `<p id="ended" class="ended" data-ends="${escHtml(ends)}" hidden>${t.ended} ${escHtml(ends)}</p>` : ""}
<div class="face"><canvas id="stage" role="img" aria-label="${title}: ${t.video}"></canvas><div class="loading" aria-live="polite">${t.loading}</div></div>
<div class="ctrl"><button id="pp" type="button" aria-label="${t.play}">${t.play}</button>
<input id="scrub" type="range" min="0" step="1" value="0" aria-label="${t.time}"><span id="tc" class="tc">0:00</span></div>
${p.is_demo ? `<p class="note">${t.example}</p>` : ""}</div>
<div class="side"><section class="shop" aria-label="${t.contact}"><h1 lang="${escHtml(blang)}">${title}</h1>${doc.brief.oneLiner ? `<p lang="${escHtml(blang)}">${desc}</p>` : ""}${addr ? `<p class="addr">${escHtml(addr)}</p>` : ""}${acts ? `<div class="acts">${acts}</div>` : ""}</section></div></main>
${acts ? `<nav class="dock" aria-label="${t.contact}">${acts}</nav>` : ""}
<footer><a href="/">${t.made}</a>
<details><summary>${t.report}</summary><form id="report"><select name="reason" aria-label="${t.reason}"><option value="impersonation">${t.r1}</option><option value="misleading">${t.r2}</option><option value="offensive">${t.r3}</option><option value="spam">${t.r4}</option><option value="other">${t.r5}</option></select>
<textarea name="note" maxlength="500" rows="2" aria-label="${t.note}" placeholder="${t.note}"></textarea><button type="submit">${t.send}</button><span id="rmsg" role="status"></span></form></details></footer>
${p.is_demo ? `<dialog id="explain"><p id="explain-text"></p><button id="explain-close" type="button">${t.ok}</button></dialog>` : ""}
<script type="application/json" id="doc">${inlineJson({ id: p.id, doc, t: { play: t.play, pause: t.pause, replay: t.replay, reported: t.reported, already: t.already, wait: t.wait, failed: t.failed } })}</script>
<script type="module" src="/r/${escHtml(PLAYER)}/player.js"></script>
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
