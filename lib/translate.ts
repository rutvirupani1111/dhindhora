// "Apni bhasha mein": the words of a promo into one regional language. Only words go to Gemini: prices, numbers,
// the phone, the link, the address and the dates are never sent, so they cannot change.
import { DEFAULT_LABELS, REGIONAL, type RegionalLang } from "@/packages/renderer/core";
import { askJson, cutText } from "./ai";
import type { DocIn } from "./schema";

type Item = { text: string; max: number; what: string };
/** Scene keys that hold no words to translate: the countdown's day count, the emphasis word, the phone and address. */
const KEEP_KEYS = new Set(["days", "em", "phone", "address"]);
const hasLetters = (s: string) => /\p{L}/u.test(s);

/** Every line of a doc that is words, keyed by where it goes back, with the parchi's limit for each. */
export function wordsOf(doc: DocIn): Record<string, Item> {
  const b = doc.brief;
  const out: Record<string, Item> = {};
  const put = (key: string, text: string | undefined, max: number, what: string) => {
    const t = (text || "").trim();
    if (t && hasLetters(t) && !/^https?:\/\//i.test(t)) out[key] = { text: t, max, what };
  };
  put("name", b.name, 40, "the shop's name");
  put("oneLiner", b.oneLiner, 90, "the headline: the news or the offer");
  put("cta", b.cta.text, 40, "what the last board tells customers to do");
  b.points.forEach((p) => put("p." + p.id, p.text, 60, "one good thing about the shop"));
  b.numbers.forEach((n) => put("n." + n.id, n.label, 24, "the label under a number, what it counts"));
  put("l.priceTag", b.labels?.priceTag || DEFAULT_LABELS.priceTag, 24, "a tag before the new price, meaning 'now only'");
  put("l.countdown", b.labels?.countdown || DEFAULT_LABELS.countdown, 40, "a heading above a days-left counter, meaning 'offer ends in'");
  put("l.daysLeft", b.labels?.daysLeft || DEFAULT_LABELS.daysLeft, 24, "the words under the number of days, meaning 'days left'");
  for (const s of doc.scenes) {
    for (const [k, v] of Object.entries(s.text)) if (!KEEP_KEYS.has(k)) put(`s.${s.id}.${k}`, v, 120, "a line written on one scene");
  }
  return out;
}

const SYSTEM = (lang: RegionalLang) => {
  const L = REGIONAL[lang];
  return `You translate the words of a short silent promo video for a small Indian shop into ${L.en} (${L.native}),
written in ${L.en === "Marathi" ? "Devanagari" : L.en === "Punjabi" ? "Gurmukhi" : L.en} script. The input is usually Hinglish (Hindi in
Latin letters mixed with English), Hindi or English, sometimes another Indian language. Each key holds the text, its
"max" length in characters and "what" it is on the video. Answer with JSON only: the same keys, each holding only its
translation as a string.

Rules:
- Everyday ${L.en} the shop's own customers speak, short and warm like a painted shop sign. Not formal, not literary.
- The shop's name and brand names (Haldiram, Amul) are written in ${L.en} letters as they sound, not translated.
- Every number, price, percentage, phone number, date and link stays exactly as written, in the digits 0 to 9.
  Never switch to ${L.en} digits and never change a figure.
- Each value must fit in its "max" characters. Shorter is better than longer.
- Add nothing that is not in the original, and drop no offer, price or time limit.`;
};

const digitsOf = (s: string) => (s.match(/[0-9]+/g) || []).sort().join(",");

/**
 * Translates the items. A line that comes back too long, or with its figures changed, gets a second pass with the
 * reason; one still too long is cut at a word, and one whose figures still differ keeps its original words.
 */
export async function translateWords(items: Record<string, Item>, lang: RegionalLang): Promise<Record<string, string>> {
  const keys = Object.keys(items);
  const ask = async (ks: string[], note?: Record<string, string>) => {
    const ids = ks.map((_, i) => "k" + i);
    const input = Object.fromEntries(ks.map((k, i) => [ids[i], { ...items[k], ...(note?.[k] ? { fix: note[k] } : {}) }]));
    const schema = { type: "object", properties: Object.fromEntries(ids.map((id, i) => [id, { type: "string", description: `At most ${items[ks[i]].max} characters.` }])), required: ids };
    const got = await askJson<Record<string, unknown>>({ system: SYSTEM(lang), parts: [{ text: JSON.stringify(input) }], schema, timeoutMs: 18000 });
    return Object.fromEntries(ks.map((k, i) => [k, typeof got[ids[i]] === "string" ? (got[ids[i]] as string).replace(/\s+/g, " ").trim() : ""]));
  };
  const out = await ask(keys);
  const problem = (k: string, v: string) => !v ? "empty" : v.length > items[k].max ? `too long: at most ${items[k].max} characters` : digitsOf(v) !== digitsOf(items[k].text) ? "the figures changed: keep every number exactly as in the original" : "";
  const bad = keys.filter((k) => problem(k, out[k]));
  if (bad.length) {
    const note = Object.fromEntries(bad.map((k) => [k, `${problem(k, out[k])}. Your first try was: ${out[k] || "(nothing)"}`]));
    const again = await ask(bad, note).catch(() => ({} as Record<string, string>));
    for (const k of bad) if (again[k] && (!problem(k, again[k]) || problem(k, again[k]).startsWith("too long"))) out[k] = again[k];
  }
  for (const k of keys) {
    const v = out[k];
    if (!v || digitsOf(v) !== digitsOf(items[k].text)) out[k] = items[k].text;
    else if (v.length > items[k].max) out[k] = cutText(v, items[k].max);
  }
  return out;
}

const isLatin = (s: string) => [...s].every((c) => c.charCodeAt(0) < 0x250);

/** The copy: same look, scenes and figures, the words in the new language, every layout to be redone in its script. */
export function translatedDoc(doc: DocIn, lang: RegionalLang, t: Record<string, string>): DocIn {
  const b = doc.brief;
  const tr = (key: string, fallback: string) => t[key] ?? fallback;
  const brief = {
    ...b,
    lang,
    name: tr("name", b.name),
    oneLiner: tr("oneLiner", b.oneLiner),
    points: b.points.map((p) => ({ ...p, text: tr("p." + p.id, p.text) })),
    numbers: b.numbers.map((n) => ({ ...n, label: tr("n." + n.id, n.label) })),
    cta: { ...b.cta, text: tr("cta", b.cta.text) },
    labels: { priceTag: tr("l.priceTag", DEFAULT_LABELS.priceTag), countdown: tr("l.countdown", DEFAULT_LABELS.countdown), daysLeft: tr("l.daysLeft", DEFAULT_LABELS.daysLeft) },
    // the link preview cannot join Indic letters, so it shows the shop's name as it was written in Latin letters
    nameLatin: b.nameLatin || (b.name.trim() && isLatin(b.name) ? b.name.trim() : undefined),
  };
  const scenes = doc.scenes.map((s) => {
    const text: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.text)) {
      if (k === "em") continue; // the emphasised word was a word of the old language
      text[k] = KEEP_KEYS.has(k) ? v : tr(`s.${s.id}.${k}`, v);
    }
    const { lock: _old, ...rest } = s;
    return { ...rest, text };
  });
  return { ...doc, brief, scenes } as DocIn;
}
