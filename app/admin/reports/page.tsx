import { getActor, isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { AdminActions, AdminKey, AppealActions } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports", robots: { index: false } };

const REASON: Record<string, string> = { impersonation: "Kisi aur ki dukaan ban ke", misleading: "Jhootha offer", offensive: "Gandi baat", spam: "Spam", other: "Kuch aur" };

/** The review desk: every open report, and every hidden link whose owner asked for another look. */
export default async function Reports() {
  const a = await getActor();
  if (!(await isAdmin(a))) {
    return (
      <div className="min-h-svh bg-dusk text-chai p-4 grid place-items-center">
        <AdminKey />
      </div>
    );
  }
  const [rows, appeals] = await Promise.all([
    db.query<{ id: number; project_id: string; reason: string; note: string | null; created_at: string; title: string; visibility: string; hidden_at: string | null; appealed_at: string | null; featured: boolean; trusted: boolean; n: number }>(
      `select r.id, r.project_id, r.reason, r.note, r.created_at, r.trusted, p.title, p.visibility, p.hidden_at, p.appealed_at, p.featured,
              (select count(distinct x.reporter_key)::int from reports x where x.project_id = r.project_id and x.resolved_at is null) as n
         from reports r join projects p on p.id = r.project_id
        where r.resolved_at is null and p.deleted_at is null order by r.created_at desc limit 100`,
    ),
    db.query<{ id: string; title: string; visibility: string; hidden_at: string; appealed_at: string }>(
      `select id, title, visibility, hidden_at, appealed_at from projects
        where hidden_at is not null and appealed_at is not null and deleted_at is null order by appealed_at asc limit 50`,
    ),
  ]);
  return (
    <div className="min-h-svh bg-dusk text-chai p-4">
      <h1 className="font-display text-[28px] m-0 mb-3">Report ki kataar</h1>
      {appeals.length > 0 && (
        <section className="mb-6 max-w-[760px]" aria-labelledby="appeals">
          <h2 id="appeals" className="font-display text-[22px] m-0 mb-2">Maalik ne dobara jaanch maangi</h2>
          <ul className="list-none p-0 m-0 flex flex-col gap-3">
            {appeals.map((p) => (
              <li key={p.id} className="bg-haldi text-kohl border-2 border-kohl p-3 hard">
                <p className="m-0 font-bold"><a href={`/studio/${p.id}`} className="text-kohl">{p.title}</a> ({p.visibility === "public" ? "sabke liye" : "link wale"}), band: {new Date(p.hidden_at).toLocaleString("en-IN")}</p>
                <p className="m-0 text-[15px]">Arzi: {new Date(p.appealed_at).toLocaleString("en-IN")}. Link band hone ki wajah se share page abhi nahi khulta; neeche ki reports dekho.</p>
                <AppealActions projectId={p.id} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {rows.length === 0 && <p>Koi report baaki nahi.</p>}
      <ul className="list-none p-0 flex flex-col gap-3 max-w-[760px]">
        {rows.map((r) => (
          <li key={r.id} className="bg-chai text-kohl border-2 border-kohl p-3 hard">
            <p className="m-0 font-bold"><a href={`/v/${r.project_id}`} className="text-peacock">{r.title}</a> ({r.n} network se report, {r.visibility === "public" ? "sabke liye" : "link wale"}) {r.hidden_at ? "chhupa hua" : ""}{r.appealed_at ? ", maalik ne jaanch maangi" : ""}</p>
            <p className="m-0">{REASON[r.reason] || r.reason}{r.note ? `: ${r.note}` : ""} <span className="text-[13px]">({r.trusted ? "purana ya member reporter" : "naya reporter"})</span></p>
            <AdminActions reportId={r.id} projectId={r.project_id} featured={r.featured} />
          </li>
        ))}
      </ul>
    </div>
  );
}
