import type { Part } from "@google/genai";
import { z } from "zod";
import { AiFail, aiOff, aiOn, askJson, cutText, istCalendar, takeUse } from "@/lib/ai";
import { FILL_SCHEMA, FILL_SYSTEM, PREFIXES, SUFFIXES, type Fill } from "@/lib/fill";
import { actorOrGuest, bad, checkOrigin, json, rateLimit } from "@/lib/http";
import { PHONE_RE, URL_RE } from "@/lib/schema";

// a voice note takes Gemini a few seconds; the fallback model may need a second try inside the same request
export const maxDuration = 45;

const AUDIO_TYPES = ["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/aac"] as const;
const MAX_AUDIO = 600 * 1024;
const Body = z.union([
  z.object({ text: z.string().trim().min(3).max(1000) }),
  // base64 of at most 600 KB is at most 819,200 characters
  z.object({ audio: z.string().min(100).max(819_200).regex(/^[A-Za-z0-9+/]+={0,2}$/), mime: z.enum(AUDIO_TYPES) }),
]);

const FAILED = "Abhi nahi ho paaya, haath se bharo";

/**
 * POST /api/brief/fill: { text } or { audio, mime } in, a checked partial brief out. The audio, the pasted text, the
 * words heard and the model's answer are never stored or logged; only the actor's count for the day is written.
 */
export async function POST(req: Request) {
  const o = checkOrigin(req); if (o) return o;
  if (!aiOn()) return aiOff();
  const raw = await req.json().catch(() => null);
  const p = Body.safeParse(raw);
  if (!p.success) {
    const long = raw && typeof raw.text === "string" && raw.text.length > 1000;
    return bad(long ? "too_long" : "invalid", { message: long ? "1000 akshar tak ka message chipkao" : "Ye bharaai samajh nahi aayi" });
  }
  const body = p.data;
  let audio: Buffer | null = null;
  if ("audio" in body) {
    audio = Buffer.from(body.audio, "base64");
    if (audio.length > MAX_AUDIO) return json({ error: "too_big", message: "30 second tak bolo" }, 413);
  }

  const g = await actorOrGuest(req); if (!g.ok) return g.res;
  const rl = await rateLimit("fill:" + g.actor.id, 6, 60); if (rl) return rl;
  const use = await takeUse("fill", g.actor); if (!use.ok) return use.res;

  const cal = istCalendar();
  const lead = `Today in India is ${cal.weekday}, ${cal.today}. The next two weeks: ${cal.next.join(", ")}.`;
  const parts: Part[] = "text" in body
    ? [{ text: `${lead}\n\nThe owner's message, as pasted:\n"""\n${body.text}\n"""` }]
    : [{ text: `${lead}\n\nThe owner's voice note is attached.` }, { inlineData: { mimeType: body.mime, data: body.audio } }];

  let ans: Fill & { heard?: string };
  try {
    ans = await askJson<Fill & { heard?: string }>({ system: FILL_SYSTEM, parts, schema: FILL_SCHEMA, audio: "audio" in body });
  } catch (e) {
    await use.release();
    // the studio then sends the same words once more as WAV; a WAV the model refuses is a plain failure
    if (e instanceof AiFail && e.code === "format" && "audio" in body && body.mime !== "audio/wav") return json({ error: "audio_format", message: FAILED }, 415);
    return json({ error: "ai_failed", message: FAILED }, 502);
  }
  // what the answer may be checked against: the pasted text, or the words the model says it heard
  const said = "text" in body ? body.text : String(ans.heard || "");
  const fill = clean(ans, said, cal.today);
  if (!Object.keys(fill).length) return json({ error: "nothing_heard", message: "Kuch samajh nahi aaya. Dukaan ka naam aur offer bolo, ya haath se bharo." }, 422);
  return json({ fill });
}

const digits = (s: string) => s.replace(/[^0-9]/g, "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e8 ? Math.round(v * 100) / 100 : undefined);

/** Trims every line to the parchi's limits and drops anything that was not really said. */
function clean(a: Fill, said: string, today: string): Fill {
  const out: Fill = {};
  // a figure must be in what was said. A voice note heard all in words ("do sau") has no digits to hold it to,
  // so then the prompt's rule is what keeps prices honest.
  const heardDigits = digits(said);
  const grounded = (v: number) => !heardDigits || heardDigits.includes(String(Math.trunc(Math.abs(v))));
  if (a.lang === "en" || a.lang === "hi" || a.lang === "hinglish") out.lang = a.lang;
  const name = cutText(a.name, 40); if (name) out.name = name;
  const one = cutText(a.oneLiner, 90); if (one) out.oneLiner = one;
  const pts = (Array.isArray(a.points) ? a.points : []).map((x) => cutText(x, 60)).filter(Boolean).slice(0, 6);
  if (pts.length) out.points = pts;
  const nums = (Array.isArray(a.numbers) ? a.numbers : [])
    .map((n) => ({
      value: typeof n?.value === "number" && Number.isFinite(n.value) && Math.abs(n.value) <= 1e9 ? n.value : NaN,
      prefix: PREFIXES.includes(n?.prefix as never) ? n.prefix : "",
      suffix: SUFFIXES.includes(n?.suffix as never) ? n.suffix : "",
      label: cutText(n?.label, 24),
    }))
    .filter((n) => Number.isFinite(n.value) && n.label && grounded(n.value))
    .slice(0, 4) as Fill["numbers"];
  if (nums?.length) out.numbers = nums;

  const offer: NonNullable<Fill["offer"]> = {};
  const op = num(a.offer?.oldPrice), np = num(a.offer?.newPrice);
  if (op !== undefined && grounded(op)) offer.oldPrice = op;
  if (np !== undefined && grounded(np)) offer.newPrice = np;
  // an offer is a lower price: a pair that went up (or did not move) is dropped, never drawn struck out
  if (offer.oldPrice !== undefined && offer.newPrice !== undefined && !(offer.newPrice < offer.oldPrice && offer.oldPrice <= 1e8)) {
    delete offer.oldPrice; delete offer.newPrice;
  }
  // an end date must be a real day from today to a year out; "Sunday tak" said on a Sunday is today
  const end = typeof a.offer?.endsOn === "string" ? a.offer.endsOn.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(end) && !Number.isNaN(Date.parse(end + "T00:00:00Z")) && end >= today && Date.parse(end) - Date.parse(today) <= 366 * 86400000) offer.endsOn = end;
  if (Object.keys(offer).length) out.offer = offer;

  const cta: NonNullable<Fill["cta"]> = {};
  const text = cutText(a.cta?.text, 40); if (text) cta.text = text;
  const address = cutText(a.cta?.address, 120); if (address) cta.address = address;
  // a phone number is kept only when its digits were really in what was said or pasted, and it reads as a phone
  const ph = String(a.cta?.phone ?? "").replace(/[^0-9+ ]/g, " ").replace(/\s+/g, " ").trim();
  const pd = digits(ph);
  // the model may write a +91 the owner never said: the last ten digits are the number itself
  if (ph && PHONE_RE.test(ph) && pd.length >= 8 && heardDigits.includes(pd.length > 10 ? pd.slice(-10) : pd)) cta.phone = ph;
  const url = String(a.cta?.url ?? "").trim();
  if (url && url.length <= 120 && URL_RE.test(url) && said.toLowerCase().includes(url.replace(URL_RE, "").replace(/\/$/, "").toLowerCase())) cta.url = url;
  if (Object.keys(cta).length) out.cta = cta;
  return out;
}
