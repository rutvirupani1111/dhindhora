"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Doc } from "@/packages/renderer/core";
import { RENDERER_VERSION } from "@/packages/renderer/core";
import { textOn } from "@/packages/renderer/styles";
import { idb, type Local } from "@/lib/client/idb";
import { newProjectId } from "@/lib/client/newdoc";
import type { StrKey } from "@/lib/strings";
import { DocCanvas } from "./DocCanvas";
import { useShell } from "./Shell";

type Row = { id: string; title: string; style: Doc["style"]; aspect: Doc["aspect"]; length_sec: number; status: string; visibility: string; version: number; cover_scene: Doc["scenes"][number] | null; colors: string[] | null; name: string | null; seed: string; deleted_at?: string | null };
export type Demo = { id: string; title: string; doc: Doc; remix_count: number };

function rowDoc(r: Row, local?: Local): Doc {
  if (local) return local.doc;
  return {
    schema: 1, renderer: RENDERER_VERSION, seed: Number(r.seed) || 1, style: r.style, aspect: r.aspect, lengthSec: 15,
    brief: { lang: "en", name: r.name || r.title, oneLiner: "", points: [], numbers: [], colors: r.colors || [], cta: { text: "" } },
    scenes: r.cover_scene ? [r.cover_scene] : [],
  };
}

/** The language switch: both names always shown, the current one marked, so anyone can find their way back. */
export function LangSwitch() {
  const { lang, setLang } = useShell();
  return (
    <div className="flex border-2 border-chai rounded-lg overflow-hidden" role="group" aria-label="Language / भाषा">
      <button className={`min-h-[40px] px-2.5 text-[15px] font-bold border-0 cursor-pointer ${lang === "en" ? "bg-chai text-kohl" : "bg-transparent text-chai"}`} aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
      {/* the phone's own Hindi font: two letters are not worth a 100 KB download on every visit */}
      <button className={`deva-ui min-h-[40px] px-2.5 text-[15px] font-bold border-0 cursor-pointer ${lang !== "en" ? "bg-chai text-kohl" : "bg-transparent text-chai"}`} aria-pressed={lang !== "en"} onClick={() => setLang("hi-Latn")} lang="hi">हिंदी</button>
    </div>
  );
}

/** Whether a preview plays: on its own only where asked (the top of the page), and never when the phone asks for less motion. */
function usePlaying(autoPlay: boolean) {
  const { calm } = useShell();
  const [playing, setPlaying] = useState(false);
  // reduce motion is known only after the first paint: a preview that started before then stops again
  useEffect(() => { setPlaying(autoPlay && !calm); }, [autoPlay, calm]);
  return [playing, () => setPlaying((p) => !p)] as const;
}

/** Play and Pause sit in the strip under a video, so nothing is ever drawn over the video itself. */
function PlayToggle({ playing, onToggle, label, onDark = false }: { playing: boolean; onToggle: () => void; label: string; onDark?: boolean }) {
  const { t } = useShell();
  return (
    <button type="button" onClick={onToggle} aria-label={`${playing ? t("pause") : t("play")}: ${label}`}
      className={`shrink-0 min-h-[44px] px-3 rounded-lg border-2 bg-transparent font-bold text-[15px] cursor-pointer flex items-center gap-1.5 ${onDark ? "border-chai text-chai" : "border-kohl text-kohl"}`}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 5v14l12-7z"} /></svg>
      {playing ? t("pause") : t("play")}
    </button>
  );
}

/** A video preview that stays still until asked. It is drawn only once it comes near the screen, so the examples
 *  further down cost a slow phone nothing while the top of the page loads. Tapping the video plays or pauses it too. */
function Preview({ doc, label, playing, onToggle }: { doc: Doc; label: string; playing: boolean; onToggle: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return (
    <div ref={ref} className="w-full h-full bg-kohl grid place-items-center cursor-pointer" onClick={onToggle}>
      {/* a tall video fills the height of its box, a square or wide one its width: never cropped */}
      <div className={doc.aspect === "9:16" ? "h-full max-w-full" : "w-full max-h-full"} style={{ aspectRatio: doc.aspect.replace(":", "/") }}>
        {near && <DocCanvas doc={doc} t={0} playing={playing} detail={1} label={label} />}
      </div>
    </div>
  );
}

/** The example at the top of the page: it plays on its own, with its name and Pause under it. */
function HeroVideo({ demo }: { demo: Demo }) {
  const [playing, toggle] = usePlaying(true);
  return (
    <figure className="m-0 justify-self-center w-[min(100%,300px)] md:w-[min(100%,340px)]">
      <div className="rounded-2xl overflow-hidden border-4 border-kohl" style={{ aspectRatio: demo.doc.aspect.replace(":", "/") }}>
        <Preview doc={demo.doc} label={demo.title} playing={playing} onToggle={toggle} />
      </div>
      <figcaption className="mt-2 flex items-center justify-between gap-3">
        <span className="min-w-0 text-[15px] text-chai/85 break-words">{demo.title}</span>
        <PlayToggle playing={playing} onToggle={toggle} label={demo.title} onDark />
      </figcaption>
    </figure>
  );
}

/** One example in the list: the same size box for every shape of video, then its name, Play, Watch and Use this example. */
function ExampleCard({ demo, onUse }: { demo: Demo; onUse: () => void }) {
  const { t } = useShell();
  const [playing, toggle] = usePlaying(false);
  return (
    <li className="bg-chai text-kohl rounded-xl overflow-hidden flex flex-col">
      <div className="aspect-[4/5] bg-kohl overflow-hidden"><Preview doc={demo.doc} label={demo.title} playing={playing} onToggle={toggle} /></div>
      <div className="p-3 flex flex-col gap-3 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 font-bold min-w-0 break-words">{demo.title}</p>
          <PlayToggle playing={playing} onToggle={toggle} label={demo.title} />
        </div>
        <div className="flex gap-2 flex-wrap mt-auto">
          <a className="flex-1 min-h-[44px] rounded-lg border-2 border-kohl text-kohl font-bold no-underline flex items-center justify-center px-3" href={`/v/${demo.id}`}>{t("watchLink")}</a>
          <button className="flex-1 min-h-[44px] rounded-lg bg-kohl text-chai font-bold border-0 cursor-pointer px-3" onClick={onUse}>{t("useExample")}</button>
        </div>
      </div>
    </li>
  );
}

/** A shop's card picture, pinned inside its square so it can never stretch the card: the first frame of the video,
 *  or, before the video is made, the shop's name on its own colour. */
function Thumb({ doc, label }: { doc: Doc; label: string }) {
  if (!doc.scenes.length) {
    const bg = doc.brief.colors?.[0] || "#1B1A17";
    return (
      <div className="absolute inset-0 grid place-items-center p-4 text-center" style={{ background: bg }} role="img" aria-label={label}>
        <span className="font-display text-[22px] leading-tight break-words line-clamp-4" style={{ color: textOn("#F6E9D2", bg) }}>{doc.brief.name || label}</span>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 bg-kohl grid place-items-center">
      <div className={doc.aspect === "16:9" ? "w-full" : "h-full"} style={{ aspectRatio: doc.aspect.replace(":", "/") }}><DocCanvas doc={doc} t={0} detail={1} label={label} /></div>
    </div>
  );
}

export function Lane({ demos }: { demos: Demo[] }) {
  const { t, lang, toast } = useShell();
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [closed, setClosed] = useState<Row[]>([]);
  const [locals, setLocals] = useState<Local[]>([]);
  const [sheet, setSheet] = useState<Row | null>(null);
  const [me, setMe] = useState<{ kind: string; name: string | null } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const en = lang === "en";

  const load = useCallback(async () => {
    const [a, b, l, m] = await Promise.all([
      fetch("/api/projects").then((r) => r.json()).catch(() => ({ items: [] })),
      fetch("/api/projects?deleted=1").then((r) => r.json()).catch(() => ({ items: [] })),
      idb.allDocs(),
      fetch("/api/me").then((r) => r.json()).catch(() => null),
    ]);
    setRows(a.items || []); setClosed(b.items || []); setMe(m);
    setLocals(l || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const newShop = () => router.push(`/studio/${newProjectId()}?at=parchi&new=1`);
  /** Copies an example into a draft on this phone, with no server call: it saves like any new video once edited. */
  const copyExample = async (d: Demo) => {
    const id = newProjectId();
    // the example's own phone and link are left behind, and so is the blanked phone line on its contact card
    const scenes = d.doc.scenes.map((sc) => {
      if (sc.type !== "end" || sc.text.phone === undefined) return sc;
      const { phone: _drop, ...text } = sc.text; void _drop;
      return { ...sc, text, edited: sc.edited.filter((k) => k !== "text.phone"), lock: undefined };
    });
    const doc: Doc = { ...d.doc, scenes, brief: { ...d.doc.brief, cta: { ...d.doc.brief.cta, url: "", phone: "" } } };
    await idb.putDoc({ id, doc, version: 0, base: null, dirty: true, updatedAt: Date.now() });
    router.push(`/studio/${id}?at=parchi`);
  };
  const watchExample = () => {
    const el = document.getElementById("examples");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    (el?.querySelector("button") as HTMLButtonElement | null)?.click();
  };
  const del = async (r: Row) => {
    setSheet(null);
    const res = await fetch(`/api/projects/${r.id}`, { method: "DELETE" });
    if (!res.ok) { toast(en ? "Could not delete. Please try again." : "Delete nahi hua. Phir try karo."); load(); return; }
    setRows((xs) => (xs || []).filter((x) => x.id !== r.id));
    toast(en ? `Deleted: ${r.title}` : `Delete hua: ${r.title}`, { label: en ? "Undo" : "Wapas lao", run: async () => { await fetch(`/api/projects/${r.id}/restore`, { method: "POST" }); load(); } });
    load();
  };
  const dup = async (r: Row) => {
    setSheet(null);
    const res = await fetch(`/api/projects/${r.id}/duplicate`, { method: "POST" });
    const j = await res.json().catch(() => ({}));
    if (res.ok) router.push(`/studio/${j.id}?at=parchi`); else toast(j.message || (en ? "Could not copy. Please try again." : "Copy nahi bani. Phir try karo."));
  };
  const rename = async (r: Row, raw: string) => {
    const name = raw.trim().slice(0, 40);
    setSheet(null); setRenaming(null);
    if (!name || name === r.title) return;
    setRows((xs) => (xs || []).map((x) => (x.id === r.id ? { ...x, title: name } : x)));
    const g = await fetch(`/api/projects/${r.id}`).then((x) => x.json());
    const scenes = (g.doc.scenes as Doc["scenes"]).map((s) => { if (!s.source.includes("name")) return s; const { lock: _old, ...rest } = s; void _old; return rest; });
    const doc = { ...g.doc, brief: { ...g.doc.brief, name }, scenes };
    const res = await fetch(`/api/projects/${r.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseVersion: g.version, doc }) });
    if (res.ok) { const j = await res.json(); await idb.putDoc({ id: r.id, doc, version: j.version, base: doc, dirty: false, updatedAt: Date.now() }); toast(en ? `Renamed: ${name}` : `Naam badla: ${name}`); }
    else toast(en ? "Could not rename. Please try again." : "Naam nahi badla. Phir try karo.");
    load();
  };
  const signOut = async () => {
    const r = await fetch("/api/auth", { method: "DELETE" });
    if (r.ok) { toast(en ? "Signed out. Your videos stay in your account." : "Sign out ho gaye. Video account mein surakshit hain."); load(); }
  };
  const restore = async (r: Row) => {
    const res = await fetch(`/api/projects/${r.id}/restore`, { method: "POST" });
    if (!res.ok) { const j = await res.json().catch(() => ({})); toast(j.message || (en ? "Could not restore." : "Wapas nahi aaya.")); }
    load();
  };

  const byId = new Map((rows || []).map((r) => [r.id, r]));
  // videos made on this phone that never reached the server: shown, never hidden, with a way to send them
  const unsaved = locals.filter((l) => !byId.has(l.id) && l.version === 0 && l.doc.brief.name.trim());
  const status = (r: Row) => t(("st_" + (r.visibility !== "private" ? r.visibility : r.status)) as StrKey) || r.status;
  const hero = demos[0];

  return (
    <div className="min-h-svh bg-dusk text-chai">
      <header className="flex items-center justify-between gap-2 px-4 py-3 max-w-[1180px] mx-auto">
        <Link href="/" className="font-display text-chai no-underline min-h-[44px] flex items-center gap-1.5 min-[420px]:gap-2 whitespace-nowrap" aria-label="Dhindhora home"><span lang="hi" className="text-[20px] min-[420px]:text-[24px]">ढिंढोरा</span><span className="font-body font-bold text-[15px] min-[420px]:text-[18px]">Dhindhora</span></Link>
        <div className="flex items-center gap-2">
          <LangSwitch />
          {me?.kind === "member"
            ? <button className="min-h-[40px] px-2.5 rounded-lg border-2 border-chai bg-transparent text-chai font-bold cursor-pointer whitespace-nowrap" onClick={signOut}>{t("signout")}</button>
            : <Link href="/signin" className="min-h-[40px] px-2.5 rounded-lg border-2 border-chai text-chai font-bold no-underline flex items-center whitespace-nowrap">{t("signin")}</Link>}
        </div>
      </header>

      <main className="px-4 pb-16 max-w-[1180px] mx-auto">
        <section className="grid gap-8 md:grid-cols-[1.1fr_0.9fr] items-center pt-4 md:pt-10">
          <div>
            <h1 className="m-0 font-display text-[clamp(32px,6.4vw,56px)] leading-[1.08] [text-wrap:balance]">{t("hero")}</h1>
            <p className="mt-4 mb-6 text-[clamp(17px,2.2vw,20px)] leading-snug max-w-[34em] text-chai/90">{t("heroSub")}</p>
            <div className="flex flex-wrap gap-3">
              <button className="min-h-[52px] px-6 rounded-xl bg-haldi text-kohl font-bold text-[18px] border-0 cursor-pointer" onClick={newShop}>{t("make")}</button>
              {hero && <button className="min-h-[52px] px-6 rounded-xl bg-transparent text-chai font-bold text-[18px] border-2 border-chai cursor-pointer" onClick={watchExample}>{t("watch")}</button>}
            </div>
          </div>
          {hero && <HeroVideo demo={hero} />}
        </section>

        <section className="mt-12" aria-labelledby="how">
          <h2 id="how" className="font-display text-[26px] m-0 mb-4">{t("how")}</h2>
          <ol className="m-0 p-0 list-none grid gap-3 md:grid-cols-3">
            {(["how1", "how2", "how3"] as const).map((k, i) => (
              <li key={k} className="bg-chai text-kohl rounded-xl p-4 flex gap-3 items-start">
                <span className="font-poster text-[28px] leading-none text-mirchi" aria-hidden>{i + 1}</span>
                <span className="text-[17px] leading-snug">{t(k)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-12" aria-labelledby="yours">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <h2 id="yours" className="font-display text-[26px] m-0">{t("yours")}</h2>
            {(rows?.length || unsaved.length) ? <button className="min-h-[48px] px-5 rounded-xl bg-haldi text-kohl font-bold border-0 cursor-pointer" onClick={newShop}>{t("newVideo")}</button> : null}
          </div>
          {me?.kind === "guest" && !!rows?.length && <p className="m-0 mb-4 text-[15px] leading-snug text-chai/90 max-w-[46em]">{t("guestKeep")} <Link href="/signin" className="text-chai font-bold underline">{t("keepSignin")}</Link></p>}
          {rows === null ? <p className="text-chai/80">…</p> : (rows.length === 0 && unsaved.length === 0) ? (
            <div className="bg-chai text-kohl rounded-xl p-5 max-w-[520px]">
              <p className="m-0 mb-3 text-[17px]">{t("empty")}</p>
              <button className="min-h-[48px] px-5 rounded-xl bg-kohl text-chai font-bold border-0 cursor-pointer" onClick={newShop}>{t("make")}</button>
            </div>
          ) : (
            <ul className="m-0 p-0 list-none grid gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {unsaved.map((l) => (
                <li key={l.id} className="bg-chai text-kohl rounded-xl overflow-hidden flex flex-col">
                  <Link href={`/studio/${l.id}?at=parchi`} className="relative block bg-kohl aspect-square overflow-hidden no-underline" aria-label={`${t("open")}: ${l.doc.brief.name}`}><Thumb doc={l.doc} label={l.doc.brief.name} /></Link>
                  <div className="p-3 flex flex-col gap-2">
                    <p className="m-0 font-bold leading-tight break-words">{l.doc.brief.name}</p>
                    <span className="self-start text-[13px] font-bold bg-[#FFE3A3] text-kohl rounded px-2 py-0.5">{t("notSaved")}</span>
                    <Link href={`/studio/${l.id}?at=parchi`} className="min-h-[44px] rounded-lg bg-kohl text-chai font-bold no-underline flex items-center justify-center">{t("open")}</Link>
                  </div>
                </li>
              ))}
              {rows.map((r) => {
                const local = locals.find((x) => x.id === r.id);
                return (
                  <li key={r.id} className="bg-chai text-kohl rounded-xl overflow-hidden flex flex-col">
                    <Link href={`/studio/${r.id}?at=booth`} className="relative block bg-kohl aspect-square overflow-hidden no-underline" aria-label={`${t("open")}: ${r.title}`}>
                      <Thumb doc={rowDoc(r, local)} label={r.title} />
                    </Link>
                    <div className="p-3 flex flex-col gap-2 flex-1">
                      <p className="m-0 font-bold leading-tight break-words">{r.title}</p>
                      <span className="text-[14px] text-[#5C5346]">{status(r)}</span>
                      <div className="mt-auto flex gap-2">
                        <Link href={`/studio/${r.id}?at=booth`} className="flex-1 min-h-[44px] rounded-lg bg-kohl text-chai font-bold no-underline flex items-center justify-center">{t("open")}</Link>
                        <button className="min-h-[44px] px-3 rounded-lg border-2 border-kohl bg-transparent font-bold cursor-pointer" onClick={() => { setRenaming(null); setSheet(r); }} aria-label={`${t("more")}: ${r.title}`}>{t("more")}</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {demos.length > 0 && (
          <section id="examples" className="mt-12 scroll-mt-4" aria-labelledby="ex-h">
            <h2 id="ex-h" className="font-display text-[26px] m-0">{t("examples")}</h2>
            <p className="mt-1 mb-4 text-chai/85">{t("exampleNote")}</p>
            <ul className="m-0 p-0 list-none grid gap-4 md:grid-cols-3">
              {demos.map((d) => <ExampleCard key={d.id} demo={d} onUse={() => copyExample(d)} />)}
            </ul>
          </section>
        )}

        {closed.length > 0 && (
          <section className="mt-12" aria-labelledby="del-h">
            <h2 id="del-h" className="font-display text-[22px] m-0 mb-3">{t("deleted")}</h2>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-3">
              {closed.map((r) => (
                <li key={r.id} className="flex items-center gap-3 bg-chai text-kohl rounded-lg pl-3 pr-1 py-1">
                  <span className="font-bold">{r.title}</span>
                  <button className="min-h-[44px] px-3 rounded-lg bg-kohl text-chai font-bold border-0 cursor-pointer" onClick={() => restore(r)}>{t("restore")}</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-14 border-t border-chai/25 pt-5 text-[15px] text-chai/85">
          <p className="m-0">{t("terms")}</p>
        </footer>
      </main>

      {sheet && (
        <div className="fixed inset-0 z-50 bg-kohl/60" onClick={() => setSheet(null)}>
          <div role="dialog" aria-modal="true" aria-label={sheet.title} className="absolute inset-x-0 bottom-0 bg-chai text-kohl rounded-t-2xl p-4 pb-8 flex flex-col gap-3 max-w-[560px] mx-auto" onClick={(e) => e.stopPropagation()}>
            <p className="m-0 font-bold text-[20px]">{sheet.title}</p>
            {renaming === null ? (
              <button className="min-h-[48px] rounded-lg border-2 border-kohl bg-transparent font-bold cursor-pointer" onClick={() => setRenaming(sheet.title)}>{t("rename")}</button>
            ) : (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); rename(sheet, renaming); }}>
                <input autoFocus value={renaming} maxLength={40} onChange={(e) => setRenaming(e.target.value)} aria-label={t("rename")}
                  className="flex-1 min-w-0 min-h-[48px] px-3 text-[17px] bg-white border-2 border-kohl rounded-lg outline-none focus:border-genda" />
                <button type="submit" className="min-h-[48px] px-4 rounded-lg bg-kohl text-chai font-bold border-0 cursor-pointer">{t("save")}</button>
              </form>
            )}
            <button className="min-h-[48px] rounded-lg border-2 border-kohl bg-transparent font-bold cursor-pointer" onClick={() => dup(sheet)}>{t("duplicate")}</button>
            <button className="min-h-[48px] rounded-lg bg-mirchi text-white font-bold border-0 cursor-pointer" onClick={() => del(sheet)}>{t("del")}</button>
            <button className="min-h-[48px] rounded-lg bg-transparent font-bold border-0 cursor-pointer underline" onClick={() => setSheet(null)}>{t("close")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
