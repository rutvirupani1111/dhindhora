"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const post = (id: string | number, action: string) =>
  fetch(`/api/admin/reports/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });

export function AdminActions({ reportId, projectId, featured }: { reportId: number; projectId: string; featured: boolean }) {
  const router = useRouter();
  const act = async (id: string | number, action: string) => { await post(id, action); router.refresh(); };
  return (
    <div className="flex gap-2 mt-2 flex-wrap">
      <button className="tin-btn chai" onClick={() => act(reportId, "kept")}>Rakho</button>
      <button className="tin-btn" onClick={() => act(reportId, "hidden")}>Chhupao</button>
      <button className="tin-btn mirchi" onClick={() => act(reportId, "deleted")}>Hatao</button>
      <button className="tin-btn kohl" onClick={() => act(projectId, featured ? "unfeature" : "feature")}>{featured ? "Gallery se hatao" : "Gallery mein lagao"}</button>
    </div>
  );
}

export function AppealActions({ projectId }: { projectId: string }) {
  const router = useRouter();
  const act = async (action: string) => { await post(projectId, action); router.refresh(); };
  return (
    <div className="flex gap-2 mt-2 flex-wrap">
      <button className="tin-btn chai" onClick={() => act("reopen")}>Link wapas kholo</button>
      <button className="tin-btn kohl" onClick={() => act("stay_closed")}>Band hi rakho</button>
    </div>
  );
}

/** The key box for the review desk, for when no member account is listed in ADMIN_EMAILS. */
export function AdminKey() {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg("");
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) router.refresh(); else setMsg(j.message || "Nahi khula");
  };
  return (
    <form onSubmit={submit} className="w-[min(92vw,420px)] bg-chai text-kohl border-4 border-kohl hard-lg p-4 flex flex-col gap-3">
      <h1 className="m-0 font-display text-[26px]">Jaanch ki mez</h1>
      <p className="m-0 text-[15px]">Ye mez sirf Dhindhora chalane wale ke liye hai. Chaabi daalo.</p>
      <label className="block"><span className="text-[15px] font-bold">Chaabi</span>
        <input type="password" required autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} className="w-full min-h-[44px] px-2 bg-[var(--paper)] border-2 border-kohl text-[17px] outline-none focus:border-genda" /></label>
      {msg && <p className="m-0 text-mirchi font-bold" role="alert">{msg}</p>}
      <button type="submit" className="tin-btn">Kholo</button>
    </form>
  );
}
