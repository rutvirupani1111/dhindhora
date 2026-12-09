// Seeds the three example shops under a system user. Idempotent: re-running replaces them.
// Usage: node scripts/build-player.mjs && node --env-file=.env.local scripts/seed-demos.mjs
//
// The examples are made-up shops, and the share page says so once, under the video. Their Call and WhatsApp buttons
// open a small sheet that explains what the button does on a real link, so nothing dials. The phone is kept off the
// video itself (the end card's phone line is blanked), and the QR and the Website button open the example's own page.
import fs from "node:fs";
import { Pool } from "@neondatabase/serverless";

const { build } = JSON.parse(fs.readFileSync(new URL("../public/r/build.json", import.meta.url), "utf8"));
const { director } = await import(`../public/r/${build}/renderer/director.js`);
const { RENDERER_VERSION, istToday } = await import(`../public/r/${build}/renderer/core.js`);

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const SYSTEM = "u_system_demos";
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://dhindhora.vercel.app";
const PHONE = "98765 43210";

const demos = [
  {
    id: "demoAchaar", style: "truck", aspect: "1:1", lengthSec: 15,
    brief: {
      lang: "hinglish", name: "Ammi ka Achaar", oneLiner: "Ghar jaisa achaar, ab poore shehar mein",
      points: [{ id: "p1", text: "Sarson ke tel mein bana" }, { id: "p2", text: "Koi preservative nahi" }, { id: "p3", text: "Aam, nimbu aur mirchi" }],
      numbers: [], colors: ["#D7261E", "#F2B705"],
      cta: { text: "Aaj hi order kijiye", phone: PHONE, address: "Sadar Bazaar, Indore", url: `${SITE}/v/demoAchaar` },
      offer: { oldPrice: 240, newPrice: 199 },
    },
  },
  {
    id: "demoSitara", style: "cinema", aspect: "9:16", lengthSec: 15,
    brief: {
      lang: "en", name: "Sitara Tuition Centre", oneLiner: "Admissions open for the new batch",
      points: [{ id: "p1", text: "Classes 6 to 12" }, { id: "p2", text: "Small batches of 20" }, { id: "p3", text: "Weekly tests and feedback" }],
      numbers: [{ id: "n1", value: 14, prefix: "", suffix: " saal", label: "of teaching", sample: false }],
      colors: ["#D7261E", "#00707A"],
      cta: { text: "Book a free class", phone: PHONE, address: "Station Road, Bhopal", url: `${SITE}/v/demoSitara` },
    },
  },
  {
    id: "demoHisaab", style: "kirana", aspect: "9:16", lengthSec: 15,
    brief: {
      lang: "hi", name: "राजू टेलर्स", nameLatin: "Raju Tailors", oneLiner: "शादी के कपड़े, समय पर सिलाई",
      points: [{ id: "p1", text: "घर आकर नाप लेते हैं" }, { id: "p2", text: "तीन दिन में तैयार" }, { id: "p3", text: "पुराने कपड़ों की मरम्मत भी" }],
      numbers: [], colors: ["#F2B705", "#D7261E"],
      cta: { text: "आज ही आइए", phone: PHONE, address: "गांधी चौक, जयपुर", url: `${SITE}/v/demoHisaab` },
      offer: { oldPrice: 1200, newPrice: 999 },
    },
  },
];

await pool.query("insert into users (id, kind, name) values ($1, 'system', 'Dhindhora demos') on conflict (id) do nothing", [SYSTEM]);
for (const d of demos) {
  const scenes = director(d.brief, 1, d.lengthSec, istToday());
  // the example's phone number never appears in the video itself
  for (const s of scenes) if (s.type === "end") { s.text.phone = ""; s.edited.push("text.phone"); }
  const doc = { schema: 1, renderer: RENDERER_VERSION, brief: d.brief, seed: 1, style: d.style, aspect: d.aspect, lengthSec: d.lengthSec, scenes };
  await pool.query(
    `insert into projects (id, owner_id, title, doc, published_doc, published_version, renderer_version, style, aspect, length_sec, visibility, featured, is_demo, published_at)
     values ($1, $2, $3, $4, $4, 1, $8, $5, $6, $7, 'public', true, true, now())
     on conflict (id) do update set doc = excluded.doc, published_doc = excluded.published_doc, title = excluded.title, style = excluded.style, aspect = excluded.aspect,
       length_sec = excluded.length_sec, renderer_version = excluded.renderer_version, published_version = projects.published_version + 1,
       featured = true, is_demo = true, visibility = 'public', hidden_at = null, deleted_at = null`,
    [d.id, SYSTEM, d.brief.nameLatin || d.brief.name, JSON.stringify(doc), d.style, d.aspect, d.lengthSec, RENDERER_VERSION],
  );
  console.log("seeded", d.id, scenes.map((s) => `${s.type}:${s.durMs}`).join(","));
}
await pool.end();
