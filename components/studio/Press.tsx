"use client";
import { animate, useMotionValue } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { REGIONAL, REGIONAL_LANGS, type RegionalLang } from "@/packages/renderer/core";
import { totalMs } from "@/packages/renderer/frame";
import { PRESETS, canShareFile, isDesktop, probeFormat, renderVideo, saveFile, shareFile, type Preset, type Probe } from "@/lib/client/export";
import { loadDocFonts } from "@/lib/client/fonts";
import { useStudio } from "@/lib/client/store";
import { assetsFor, assetsLoaded } from "../DocCanvas";
import { useShell } from "../Shell";

export function Press({ id, onOpenBooth, ai = false }: { id: string; onOpenBooth: () => void; ai?: boolean }) {
  const doc = useStudio((s) => s.doc)!;
  const version = useStudio((s) => s.version);
  const visibility = useStudio((s) => s.visibility);
  const publishedVersion = useStudio((s) => s.publishedVersion);
  const setMeta = useStudio((s) => s.setMeta);
  const { setDrum, beat, toast, lang } = useShell();
  const en = lang === "en";
  const [preset, setPreset] = useState<Preset>(() => PRESETS.find((p) => (doc.aspect === "1:1" ? p.id === "square" : doc.aspect === "16:9" ? p.id === "wide" : p.id === "status")) || PRESETS[0]);
  const [saved, setSaved] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [prog, setProg] = useState<{ done: number; total: number; eta: number } | null>(null);
  const [cut30, setCut30] = useState(false);
  const [me, setMe] = useState<{ kind: string } | null>(null);
  const [owns, setOwns] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  // reports can pull a link for review: the owner hears it here, and can ask for another look
  const [review, setReview] = useState<{ hidden: boolean; appealed: boolean } | null>(null);
  const [appealBusy, setAppealBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const router = useRouter();
  // the language being written for the Bhasha shelf, while the copy is made
  const [bhasha, setBhasha] = useState<RegionalLang | null>(null);
  const crank = useMotionValue(0);
  const lastBeat = useRef(0);
  const total = totalMs(doc);

  useEffect(() => { probeFormat().then(setProbe); fetch("/api/me").then((r) => r.json()).then(setMe).catch(() => null); }, []);
  useEffect(() => {
    fetch(`/api/projects/${id}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setReview({ hidden: !!j.hidden_at, appealed: !!j.appealed_at }); }).catch(() => null);
  }, [id]);
  const appeal = async () => {
    setAppealBusy(true);
    const r = await fetch(`/api/projects/${id}/appeal`, { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setAppealBusy(false);
    if (r.ok) { setReview({ hidden: true, appealed: true }); toast(en ? "Request sent. A person will look at it." : "Request bhej di. Koi insaan dekhega."); }
    else toast(j.message || (en ? "That did not work. Please try again." : "Nahi hua. Phir try kijiye."));
  };
  // the paper strip and the drummer stop if the person leaves mid-render
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    if (prog) { abort.current?.abort(); return; }
    if (!probe || probe.kind === "none") { toast(probe?.message || (en ? "This browser cannot make a video file." : "Is browser pe video file nahi banegi.")); return; }
    if (preset.id === "status" && total > 30000 && !cut30) { toast(en ? "WhatsApp Status shows 30 seconds at most. Pick \"First 30 seconds\" or Instagram Reel." : "WhatsApp Status 30 second tak. \"Pehle 30 second\" ya Instagram Reel chuniye."); return; }
    setFile(null); setSaved(false);
    await useStudio.getState().flush();
    // the style's fonts, any scene's own style, and the script a translated copy is written in
    await loadDocFonts(doc);
    // every photo and the logo must be in before frame 1, or the file would carry an empty parcel
    await assetsLoaded(doc);
    abort.current = new AbortController();
    setDrum("drum");
    lastBeat.current = 0;
    setProg({ done: 0, total: 1, eta: 0 });
    try {
      const out = await renderVideo(doc, preset, probe, {
        signal: abort.current.signal, assets: assetsFor(doc), maxMs: preset.id === "status" && cut30 ? 30000 : undefined,
        onProgress: (done, tot, eta) => {
          setProg({ done, total: tot, eta });
          crank.set((done / tot) * 360 * 6);
          // one stick beat per 10 frames encoded: his tempo is the real encode rate
          if (done - lastBeat.current >= 10) { lastBeat.current = done; beat(); }
        },
      });
      setProg(null); setDrum("wave"); setTimeout(() => setDrum("idle"), 1200);
      setFile(out);
      // a laptop gets the file in Downloads at once; a phone gets two fresh buttons (Save, Share on WhatsApp),
      // because a share sheet asked for after a long render is refused by the browser
      if (isDesktop()) { saveFile(out); setSaved(true); }
      await fetch(`/api/projects/${id}/exported`, { method: "POST" }).catch(() => null);
      setMeta({ status: "exported" });
    } catch (e) {
      setProg(null); setDrum("idle"); lastBeat.current = 0;
      animate(crank, 0, { duration: 0.3 });
      if ((e as Error).name !== "AbortError") toast((en ? "The video could not be made: " : "Video nahi bana: ") + (e as Error).message);
      else toast(en ? "Stopped. No file was made." : "Rok diya. Koi file nahi bani.");
    }
  };

  const publish = async (vis: "unlisted" | "public") => {
    setBusy(true);
    await useStudio.getState().flush();
    const r = await fetch(`/api/projects/${id}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visibility: vis, ownsOrPermitted: owns }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { toast(j.message || (r.status === 404 ? (en ? "The video is not saved to the server yet. Please wait a moment." : "Video abhi server pe save nahi hua. Thoda rukiye.") : (en ? "That did not work. Please try again." : "Nahi hua. Phir try kijiye."))); return; }
    setMeta({ visibility: vis, publishedVersion: j.version });
    const url = location.origin + `/v/${id}`;
    try { await navigator.clipboard.writeText(url); toast(en ? "Link ready and copied" : "Link taiyaar, copy ho gaya"); } catch { toast((en ? "Link ready: " : "Link taiyaar: ") + url); }
    setDrum("wave"); setTimeout(() => setDrum("idle"), 1200);
  };
  const unpublish = async () => {
    const r = await fetch(`/api/projects/${id}/unpublish`, { method: "POST" });
    if (r.ok) { setMeta({ visibility: "private", publishedVersion: null }); toast(en ? "Link closed. It no longer opens." : "Link band. Ab nahi khulega."); }
  };
  /** Bhasha: a copy of this promo in another language opens as its own shop. This one is only read, never changed. */
  const translate = async (l: RegionalLang) => {
    if (bhasha || prog) return;
    setBhasha(l);
    await useStudio.getState().flush();
    const st = useStudio.getState();
    if (!st.id || st.version === 0 || st.sync === "failed" || st.sync === "conflict") {
      setBhasha(null);
      toast(en ? "Please wait for the video to save, then pick a language." : "Video save hone dijiye, phir bhasha chuniye.");
      return;
    }
    setDrum("drum", en ? `Writing it in ${REGIONAL[l].en}` : `${REGIONAL[l].en} mein likh rahe hain`);
    const beats = window.setInterval(beat, 420);
    try {
      const r = await fetch(`/api/projects/${st.id}/translate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }), signal: AbortSignal.timeout(50000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.id) {
        setDrum("wave"); setTimeout(() => setDrum("idle"), 1200);
        toast(en ? `The ${REGIONAL[l].en} copy is ready. The original is unchanged.` : `${REGIONAL[l].native} wali copy taiyaar. Asli waisa hi hai.`);
        router.push(`/studio/${j.id}?at=board&bhasha=1`);
        return;
      }
      setDrum("idle");
      toast(j.message || (en ? "The copy could not be made. Try again in a while." : "Nakal nahi ban paayi. Thodi der mein phir try karo."));
    } catch {
      setDrum("idle");
      toast(en ? "The copy could not be made. Try again in a while." : "Nakal nahi ban paayi. Thodi der mein phir try karo.");
    } finally {
      clearInterval(beats);
      setBhasha(null);
    }
  };
  const copy = async (url: string) => { try { await navigator.clipboard.writeText(url); toast(en ? "Link copied" : "Link copy ho gaya"); } catch { toast(url); } };

  const pct = prog ? Math.round((prog.done / Math.max(1, prog.total)) * 100) : 0;
  const shareUrl = typeof location !== "undefined" ? `${location.origin}/v/${id}` : `/v/${id}`;
  const stale = visibility !== "private" && publishedVersion != null && publishedVersion !== version;
  const saving = useStudio((s) => s.sync === "local" || s.sync === "sending" || s.version === 0);
  const btn = "min-h-[48px] px-4 rounded-xl font-bold text-[16px] border-0 cursor-pointer inline-flex items-center justify-center no-underline";
  return (
    <div className="min-h-[calc(100svh-100px)] bg-dusk pb-40 pt-5 px-3 studio-page">
      <div className="mx-auto max-w-[900px] grid gap-5 md:grid-cols-2">
        <section className="bg-chai text-kohl rounded-2xl p-5" aria-labelledby="press-file">
          <h2 id="press-file" className="m-0 font-display text-[26px] leading-tight">{en ? "Download video" : "Video download kijiye"}</h2>
          <p className="m-0 mt-1 text-[16px]">{en ? "Post it on WhatsApp Status, Instagram or YouTube." : "WhatsApp Status, Instagram ya YouTube pe daaliye."}</p>
          {probe && probe.kind !== "mp4" && <p className="mt-3 mb-0 px-3 py-2 rounded-lg bg-[#FFE3A3] font-bold" role="status">{probe.message}</p>}
          <p className="m-0 mt-4 mb-2 font-bold" id="for-h">{en ? "For" : "Kiske liye"}</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="for-h">
            {PRESETS.map((pr) => (
              <button key={pr.id} role="radio" aria-checked={preset.id === pr.id} onClick={() => setPreset(pr)} disabled={!!prog}
                className={`min-h-[52px] px-2 rounded-xl border-2 font-bold cursor-pointer leading-tight ${preset.id === pr.id ? "bg-kohl text-chai border-kohl" : "bg-white text-kohl border-[#8C8273]"}`}>
                {pr.label}
              </button>
            ))}
          </div>
          {preset.id === "status" && total > 30000 && (
            <label className="mt-3 flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={cut30} onChange={(e) => setCut30(e.target.checked)} />{en ? "Use only the first 30 seconds (Status shows 30 seconds)" : "Sirf pehle 30 second (Status 30 second tak dikhata hai)"}</label>
          )}
          <div className="mt-4">
            {prog ? (
              <div role="status">
                <p className="m-0 font-bold">{en ? `Making your video: ${pct}%` : `Video ban raha hai: ${pct}%`}{prog.total > 1 && prog.eta > 0 ? ` (${Math.ceil(prog.eta)} ${en ? "seconds left" : "second baaki"})` : ""}</p>
                <div className="mt-2 h-3 rounded-full bg-white border border-[#8C8273] overflow-hidden"><div className="h-full bg-tota" style={{ width: `${pct}%` }} /></div>
                <button className={btn + " mt-3 bg-white text-kohl border-2 border-kohl"} onClick={start}>{en ? "Stop" : "Rokiye"}</button>
              </div>
            ) : (
              <button className={btn + " w-full bg-kohl text-chai disabled:opacity-60"} onClick={start} disabled={!probe || probe.kind === "none"}>{file ? (en ? "Make the video again" : "Video phir banaiye") : (en ? "Download video" : "Video download kijiye")}</button>
            )}
          </div>
          {file && !prog && (
            <div className="mt-4 rounded-xl bg-white border-2 border-[#8C8273] p-3" role="status">
              <p className="m-0 font-bold">{saved ? (en ? "Saved to your downloads." : "Downloads mein save ho gaya.") : (en ? "Your video is ready." : "Aapka video taiyaar hai.")}</p>
              <p className="m-0 mt-1 text-[14px] break-all text-[#4a3f2e]">{file.name} ({(file.size / 1048576).toFixed(1)} MB)</p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={btn + " bg-kohl text-chai"} onClick={() => { saveFile(file); setSaved(true); }}>{en ? "Save video" : "Video save kijiye"}</button>
                {canShareFile(file) && (
                  <button className={btn + " bg-[#0B6E5F] text-white"} onClick={async () => { const r = await shareFile(file); if (r === "failed") toast(en ? "Sharing did not open. Use Save video, then share it from your gallery." : "Share nahi khula. Save kijiye, phir gallery se bhejiye."); }}>{en ? "Share on WhatsApp" : "WhatsApp pe bhejiye"}</button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="bg-chai text-kohl rounded-2xl p-5" aria-labelledby="press-link">
          <h2 id="press-link" className="m-0 font-display text-[26px] leading-tight">{en ? "Share a link" : "Link bhejiye"}</h2>
          <p className="m-0 mt-1 text-[16px]">{en ? "Customers can watch the video and call or WhatsApp you from the page. Only people with the link can open it." : "Grahak video dekh sakte hain aur page se aapko call ya WhatsApp kar sakte hain. Sirf link wale hi khol payenge."}</p>
          {visibility !== "private" && review?.hidden && (
            <div className="mt-3 p-3 rounded-xl bg-[#FFE3A3]" role="status">
              <p className="m-0 font-bold">{en ? "The link is under review" : "Link review mein hai"}</p>
              <p className="m-0 mt-1 text-[15px]">{en ? "Some people reported this link, so it is closed for now. A person will look at it." : "Kuch logon ne is link ko report kiya, isliye ye abhi band hai. Koi insaan ise dekhega."}</p>
              {review.appealed
                ? <p className="m-0 mt-2 text-[15px] font-bold">{en ? "Your request is in. The link opens here again when it is cleared." : "Aapki request pahunch gayi. Theek nikla toh link yahin phir khulega."}</p>
                : <button className={btn + " mt-2 bg-kohl text-chai"} disabled={appealBusy} onClick={appeal}>{en ? "Ask for another look" : "Dobara dekhne ko kahiye"}</button>}
            </div>
          )}
          {visibility === "private" ? (
            <div className="mt-4">
              <button className={btn + " w-full bg-kohl text-chai disabled:opacity-60"} disabled={busy || saving} onClick={() => publish("unlisted")}>{en ? "Create link" : "Link banaiye"}</button>
              {saving && <p className="m-0 mt-2 text-[14px]">{en ? "Saving your video first. The button turns on in a moment." : "Pehle video save ho raha hai. Button thodi der mein chalu hoga."}</p>}
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-white border-2 border-[#8C8273] p-3">
              <a className="text-peacock font-bold break-all" href={`/v/${id}`} target="_blank" rel="noopener">{shareUrl}</a>
              {stale && <p className="m-0 mt-1 font-bold text-[#8A3B00]">{en ? "The link does not have your latest changes yet." : "Link pe abhi aapke naye badlaav nahi hain."}</p>}
              <div className="flex gap-2 mt-3 flex-wrap">
                {stale && <button className={btn + " bg-kohl text-chai"} disabled={busy} onClick={() => publish(visibility as "unlisted" | "public")}>{en ? "Update link" : "Link update kijiye"}</button>}
                <button className={btn + " bg-white text-kohl border-2 border-kohl"} onClick={() => copy(shareUrl)}>{en ? "Copy link" : "Link copy kijiye"}</button>
                <a className={btn + " bg-[#0B6E5F] text-white"} href={`https://wa.me/?text=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noopener">{en ? "Send on WhatsApp" : "WhatsApp pe bhejiye"}</a>
                <button className={btn + " bg-transparent text-kohl underline"} onClick={unpublish}>{en ? "Close link" : "Link band kijiye"}</button>
              </div>
            </div>
          )}
          <div className="mt-5 border-t border-[#8C8273] pt-4">
            <p className="m-0 font-bold">{en ? "Show it in the examples (optional)" : "Examples mein dikhaiye (zaroori nahi)"}</p>
            {me?.kind !== "member" ? (
              <p className="m-0 mt-1 text-[15px]"><Link href={`/signin?next=/studio/${id}?at=press`} className="text-peacock font-bold">{en ? "Sign in" : "Sign in kijiye"}</Link>{en ? " to keep your videos when you change phones, and to make a video public." : " taaki phone badalne pe video na khoyein, aur video sabke liye daal sakein."}</p>
            ) : (
              <>
                <label className="flex items-start gap-2 min-h-[44px] mt-1"><input type="checkbox" className="w-5 h-5 mt-1" checked={owns} onChange={(e) => setOwns(e.target.checked)} />{en ? "This is my shop, or I have the owner's permission." : "Ye meri dukaan hai, ya maalik ki ijaazat hai."}</label>
                <button className={btn + " mt-1 bg-kohl text-chai disabled:opacity-60"} disabled={!owns || busy} onClick={() => publish("public")}>{en ? "Make public" : "Sabke liye daaliye"}</button>
              </>
            )}
          </div>
        </section>
      </div>

      {ai && (
        <section className="mx-auto max-w-[900px] mt-6 bg-chai text-kohl border-4 border-kohl hard-lg p-4" aria-labelledby="press-bhasha" aria-busy={!!bhasha || undefined}>
          <h2 id="press-bhasha" className="m-0 font-display text-[24px] leading-tight">{en ? "Make a copy in another language" : "Doosri bhasha mein copy banaiye"}</h2>
          <p className="mt-1 mb-3 text-[15px]">{en
            ? "Pick a language: a copy of this promo opens with every line in it. Prices, phone, link and dates stay the same, and this one stays as it is."
            : "Bhasha chuniye: is video ki ek copy khulegi, har line us bhasha mein. Daam, phone, link aur tareekh wahi rahenge, aur ye video waisa hi rahega."}</p>
          {/* a shelf of painted tin boards, one per language, each named in its own script */}
          <div className="relative pb-3">
            <div className="grid grid-cols-2 min-[520px]:grid-cols-4 gap-x-3 gap-y-4" role="list">
              {REGIONAL_LANGS.filter((l) => l !== doc.brief.lang).map((l) => (
                <div role="listitem" key={l}>
                  <button type="button" onClick={() => translate(l)} disabled={!!bhasha || !!prog} aria-busy={bhasha === l || undefined}
                    aria-label={en ? `Make a ${REGIONAL[l].en} copy` : `${REGIONAL[l].en} mein nakal banao`}
                    className={`relative w-full min-h-[72px] px-2 pt-3 pb-2 border-2 border-kohl rounded-[6px] cursor-pointer flex flex-col items-center justify-center leading-tight hard disabled:cursor-not-allowed ${bhasha === l ? "bg-haldi" : "bg-[#F1E3C9]"} ${bhasha && bhasha !== l ? "opacity-50" : ""}`}>
                    <span aria-hidden className="absolute left-2 top-1.5 w-2 h-2 rounded-full bg-tin border border-kohl" />
                    <span aria-hidden className="absolute right-2 top-1.5 w-2 h-2 rounded-full bg-tin border border-kohl" />
                    <span lang={l} className="text-[21px] font-bold">{REGIONAL[l].native}</span>
                    <span className="text-[12px] font-bold text-[#4a3f2e]">{bhasha === l ? (en ? "Writing…" : "Likh rahe hain…") : REGIONAL[l].en}</span>
                  </button>
                </div>
              ))}
            </div>
            <div aria-hidden className="absolute -left-4 -right-4 bottom-0 h-3 border-y-2 border-kohl" style={{ background: "repeating-linear-gradient(90deg, #8a5a2b 0 46px, #7a4e24 46px 48px)" }} />
          </div>
          <p className="m-0 mt-2 text-[12px] text-[#4a3f2e]" role="status">{bhasha
            ? (en ? `Writing every line in ${REGIONAL[bhasha].en}. This takes a few seconds.` : `Har line ${REGIONAL[bhasha].native} mein likh rahe hain. Kuch second lagenge.`)
            : (en ? "The words go to Google Gemini to be translated. On its free plan Google may use them to improve its products." : "Shabd anuvaad ke liye Google Gemini ko jaate hain. Muft plan pe Google inhe apne products sudharne mein le sakta hai.")}</p>
        </section>
      )}

      <div className="studio-bar fixed inset-x-0 bottom-0 z-30 bg-kohl border-t-4 border-haldi">
        <div className="mx-auto max-w-[900px] flex items-center gap-3 px-3 py-2 min-h-[76px]">
          <p className="m-0 flex-1 min-w-0 text-chai text-[15px] leading-tight" role="status">
            {prog ? (en ? `Making your video: ${pct}%` : `Video ban raha hai: ${pct}%`)
              : visibility !== "private" && review?.hidden ? (en ? "Your link is under review." : "Aapka link review mein hai.")
              : visibility !== "private" ? (en ? "Your link is live." : "Aapka link chalu hai.")
              : (en ? "Download the video, share a link, or both." : "Video download kijiye, link bhejiye, ya dono.")}
          </p>
          {visibility !== "private" && !prog
            ? <a className="min-h-[48px] px-4 rounded-xl bg-[#0B6E5F] text-white font-bold no-underline flex items-center shrink-0" href={`https://wa.me/?text=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noopener">{en ? "Send on WhatsApp" : "WhatsApp pe bhejiye"}</a>
            : <button className="min-h-[48px] px-4 rounded-xl bg-haldi text-kohl font-bold border-0 cursor-pointer shrink-0 disabled:opacity-60" onClick={start} disabled={!probe || probe.kind === "none"}>{prog ? (en ? "Stop" : "Rokiye") : (en ? "Download video" : "Download")}</button>}
        </div>
      </div>
    </div>
  );
}
