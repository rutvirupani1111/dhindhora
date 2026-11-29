// "Bol ke bharo": what Gemini is asked for, and how its answer is checked before it reaches the parchi.
// Shared by the route (which checks) and the studio (which merges), so both read the same shape.
import type { NumberItem } from "@/packages/renderer/core";

/** What the route sends back. Every field is optional: a field nobody said is left out, never guessed. */
export type Fill = {
  lang?: "en" | "hi" | "hinglish";
  name?: string;
  oneLiner?: string;
  points?: string[];
  numbers?: { value: number; prefix: NumberItem["prefix"]; suffix: NumberItem["suffix"]; label: string }[];
  offer?: { oldPrice?: number; newPrice?: number; endsOn?: string };
  cta?: { text?: string; phone?: string; address?: string; url?: string };
};

export const PREFIXES: NumberItem["prefix"][] = ["", "₹", "Rs", "#"];
export const SUFFIXES: NumberItem["suffix"][] = ["", "+", "%", "k", "L", "x", " saal", " seats"];

/**
 * The answer's shape for Gemini's structured output. Gemini's JSON Schema takes no maxLength, so the limits are
 * in the descriptions and enforced again by the route.
 */
export const FILL_SCHEMA = {
  type: "object",
  properties: {
    heard: { type: "string", description: "Voice note only: the words exactly as spoken. Used to check the answer, then thrown away." },
    lang: { type: "string", enum: ["en", "hi", "hinglish"] },
    name: { type: "string", description: "The shop's name only, at most 40 characters." },
    oneLiner: { type: "string", description: "The news in one short line, at most 90 characters." },
    points: { type: "array", maxItems: 6, items: { type: "string", description: "One good thing or fact, at most 60 characters." } },
    numbers: {
      type: "array", maxItems: 4,
      items: {
        type: "object",
        properties: {
          value: { type: "number" },
          prefix: { type: "string", description: "One of: empty, ₹, Rs, #" },
          suffix: { type: "string", description: "One of: empty, +, %, k, L, x, ' saal', ' seats'" },
          label: { type: "string", description: "What the number counts, at most 24 characters." },
        },
        required: ["value", "label"],
      },
    },
    offer: {
      type: "object",
      properties: {
        oldPrice: { type: "number", minimum: 0, description: "The price before the offer, in rupees." },
        newPrice: { type: "number", minimum: 0, description: "The offer price, in rupees." },
        endsOn: { type: "string", description: "Last day of the offer, YYYY-MM-DD." },
      },
    },
    cta: {
      type: "object",
      properties: {
        text: { type: "string", description: "What the last board tells the customer, at most 40 characters." },
        phone: { type: "string", description: "Only digits that were really said or written." },
        address: { type: "string", description: "The address or landmark, at most 120 characters." },
        url: { type: "string", description: "Only a link that was written or spelled out." },
      },
    },
  },
} as const;

export const FILL_SYSTEM = `You fill the brief ("parchi") for a short silent promo video of a small Indian shop.
The owner either speaks a voice note (often Hinglish: Hindi in Latin letters mixed with English, or plain Hindi)
or pastes the offer message they already sent customers on WhatsApp. Answer with JSON only, in the given schema.

Rules:
- Use only what was said or written. Never invent a price, a phone number, a date, an address, a link or a number.
  When something was not said, leave that field out. An empty field is right; a guess is wrong.
- name: the shop's name only, as the owner says it ("Gupta Kirana"), never the street.
- oneLiner: the news in one short line: the occasion and the offer ("Diwali sale: Haldiram namkeen 200 ka 150").
- points: short good things or facts, each on its own ("Free home delivery"). Do not repeat the one-liner.
- numbers: only counts the owner gave about the shop (years open, customers, batches), never prices.
- offer.oldPrice and offer.newPrice: rupee amounts as plain numbers. "800 ki 640" and "200 ka 150" mean old price
  first, new price second. A percentage alone is not a price.
- offer.endsOn: the offer's last day as YYYY-MM-DD, worked out from the calendar given ("Sunday tak" is the coming
  Sunday, "kal tak" is tomorrow, "is hafte" is the coming Sunday). Leave it out if no end was said.
- cta.text: only when the owner says what to tell customers ("Aaj hi aaiye", "Call karo").
- cta.phone: only when a phone number was really said or written, digits exactly as given.
- cta.address: the address or landmark as said ("Station Road").
- cta.url: only a web link that was written, starting with https://.
- lang: "hinglish" for Hindi written or spoken in Latin letters or mixed with English, "hi" for Devanagari text,
  "en" for plain English. Write every field in the owner's own language. For a voice note in Hindi or Hinglish,
  write Hinglish in Latin letters.
- heard: for a voice note, write down the words exactly as spoken.`;
