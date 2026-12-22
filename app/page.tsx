import { unstable_cache } from "next/cache";
import { Lane, type Demo } from "@/components/Lane";
import { db } from "@/lib/db";
import { withFreshQr } from "@/lib/qr";

export const dynamic = "force-dynamic";

// The examples change only when they are seeded again, so the home page keeps them for an hour instead of asking the
// database on every visit (a sleeping database adds seconds to the first page a stranger opens). A stale copy is
// served while a fresh one is fetched in the background; a failed fetch is not kept.
const demos = unstable_cache(
  async (): Promise<Demo[]> => db.query<Demo>(
    `select id, title, published_doc as doc, remix_count from projects
      where visibility = 'public' and featured and is_demo and deleted_at is null and hidden_at is null
      order by created_at asc limit 3`,
  ),
  ["home-demos-v1"],
  { revalidate: 3600, tags: ["demos"] },
);

export default async function Home() {
  const list = await demos().catch(() => [] as Demo[]);
  // the examples carry the QR their contact card shows, exactly as their share links do
  return <Lane demos={list.map((d) => ({ ...d, doc: withFreshQr(d.doc) }))} />;
}
