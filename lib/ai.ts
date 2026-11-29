// The two Gemini helpers share this: the key guard, the daily caps and one call with a fallback model.
// Server only. Nothing here stores what was said or written; only a count per actor per day is kept.
import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import type { Actor } from "./auth";
import { db } from "./db";
import { json } from "./http";

/** Both helpers switch on when GEMINI_API_KEY is set (a free Google AI Studio key) and stay hidden until then. */
export const aiOn = () => !!process.env.GEMINI_API_KEY;
export const aiOff = () => json({ error: "ai_off", message: "Ye suvidha abhi chalu nahi hai. Haath se bharo." }, 503);

// gemini-2.5-flash is not used: it routes to newer models from 1 December 2026. Both of these are free of charge
// on the free tier. Either can be swapped from the Vercel env without a deploy of new code.
const models = () => [process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", process.env.GEMINI_FALLBACK_MODEL || "gemini-3.6-flash"];

/** Uses a day per actor kind, and one ceiling for the whole site so a single day cannot spend the project's quota. */
export const DAILY = { guest: 5, member: 20, system: 50 } as const;
const siteCap = () => Math.max(1, Number(process.env.AI_DAILY_CAP) || 400);

type Taken = { ok: true; release: () => Promise<void> } | { ok: false; res: Response };
/**
 * Takes one use of a helper for this actor today (India time), inside the actor's cap and the site's cap.
 * The insert only counts when it stays under the cap, so two requests at once cannot both slip past it.
 * release() gives the use back when the model never answered.
 */
export async function takeUse(kind: "fill" | "translate", a: Actor): Promise<Taken> {
  const take = (key: string, cap: number) => db.query<{ day: string }>(
    `insert into ai_usage (key, day, n) values ($1, (now() at time zone 'Asia/Kolkata')::date, 1)
     on conflict (key, day) do update set n = ai_usage.n + 1 where ai_usage.n < $2
     returning day::text as day`,
    [key, cap],
  );
  const give = (key: string, day: string) => db.query("update ai_usage set n = greatest(0, n - 1) where key = $1 and day = $2::date", [key, day]).then(() => undefined);
  const key = `${kind}:${a.id}`;
  const cap = DAILY[a.kind];
  const mine = await take(key, cap);
  if (!mine[0]) {
    const what = kind === "fill" ? (a.kind === "guest" ? `Aaj ke ${cap} bharaai ho gaye. Account bana lo toh ${DAILY.member}, ya kal phir. Abhi haath se bharo.` : `Aaj ke ${cap} bharaai ho gaye. Kal phir, abhi haath se bharo.`)
      : (a.kind === "guest" ? `Aaj ke ${cap} anuvaad ho gaye. Account bana lo toh ${DAILY.member}, ya kal phir.` : `Aaj ke ${cap} anuvaad ho gaye. Kal phir try karo.`);
    return { ok: false, res: json({ error: "daily_cap", message: what }, 429, { "Retry-After": "3600" }) };
  }
  const site = await take("all", siteCap());
  if (!site[0]) {
    await give(key, mine[0].day);
    return { ok: false, res: json({ error: "site_cap", message: "Aaj sabne bahut use kar liya. Kal phir try karo, abhi haath se bharo." }, 429, { "Retry-After": "3600" }) };
  }
  const day = mine[0].day;
  return { ok: true, release: async () => { await give(key, day); await give("all", day); } };
}

export class AiFail extends Error {
  constructor(public code: "format" | "busy" | "empty", message: string) { super(message); }
}

/**
 * One JSON answer from Gemini. The first model gets one try; a quota, overload or missing-model answer moves on to
 * the fallback. No SDK retries: the default would back off for up to a minute while the shop owner waits.
 */
export async function askJson<T>(o: { system: string; parts: Part[]; schema: object; timeoutMs?: number; audio?: boolean }): Promise<T> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const timeout = o.timeoutMs ?? 20000;
  let last: unknown = null;
  for (const model of models()) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: o.parts }],
        config: {
          systemInstruction: o.system,
          responseMimeType: "application/json",
          responseJsonSchema: o.schema,
          temperature: 0.2,
          abortSignal: AbortSignal.timeout(timeout),
          httpOptions: { timeout, retryOptions: { attempts: 1 } },
        },
      });
      const text = res.text;
      if (!text) throw new AiFail("empty", "no text");
      return JSON.parse(text) as T;
    } catch (e) {
      last = e;
      const status = e instanceof ApiError ? e.status : 0;
      // a recording the model will not read is the caller's to fix (the studio retries it as WAV), not the fallback's.
      // Gemini often says only "invalid argument", and the prompt and schema are fixed, so with audio a 400 means the audio.
      if (status === 400 && (o.audio || /mime|audio|format|unsupported/i.test((e as Error).message))) throw new AiFail("format", (e as Error).message);
      if (status === 400 || status === 401 || status === 403) break;
    }
  }
  throw last instanceof AiFail ? last : new AiFail("busy", (last as Error)?.message || "no answer");
}

/** India's date today as YYYY-MM-DD, and the next two weeks with weekdays, so "Sunday tak" lands on a real date. */
export function istCalendar(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const today = day(ist);
  const next = Array.from({ length: 15 }, (_, i) => { const d = new Date(ist.getTime() + i * 86400000); return `${names[d.getUTCDay()]} ${day(d)}`; });
  return { today, weekday: names[ist.getUTCDay()], next };
}

/** Cuts a line to a limit at the last word that fits, never inside a word or a joined letter. */
export function cutText(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  const at = head.lastIndexOf(" ");
  if (at > max * 0.5) return head.slice(0, at).replace(/[\s,;:.-]+$/, "").trim();
  // one long word: stop at a whole letter (a Gujarati or Tamil letter can be several code points)
  let out = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(t)) {
    if ((out + segment).length > max) break;
    out += segment;
  }
  return out.trim();
}
