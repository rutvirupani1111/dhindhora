"use client";
import { useEffect, useRef, useState } from "react";
import type { Fill } from "@/lib/fill";
import { useShell } from "../Shell";

const MAX_S = 30;
/** Opus in WebM on Android Chrome and desktop, AAC in MP4 on iPhone Safari: whichever this browser records. */
const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

type Phase = "idle" | "starting" | "recording" | "sending" | "paste";

/**
 * "Bol ke bharo": hold the drum skin and say the offer, or paste the WhatsApp message already sent to customers.
 * The words go to /api/brief/fill and come back as a checked parchi; nothing is played back or kept on the server.
 */
export function BolKe({ onFill }: { onFill: (f: Fill, how: "voice" | "text") => void }) {
  const { toast, setDrum, beat, lang } = useShell();
  const en = lang === "en";
  const [phase, setPhaseS] = useState<Phase>("idle");
  const [secs, setSecs] = useState(0);
  const [tapMode, setTapMode] = useState(false);
  const [text, setText] = useState("");
  const [canRecord, setCanRecord] = useState(true);
  const phaseRef = useRef<Phase>("idle");
  const setPhase = (p: Phase) => { phaseRef.current = p; setPhaseS(p); };
  const skin = useRef<HTMLSpanElement>(null);
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; ctx: AudioContext | null; chunks: Blob[]; at: number; raf: number; tick: number; stopAt: number } | null>(null);
  const held = useRef(false);
  const pressAt = useRef(0);
  const tap = useRef(false);

  useEffect(() => {
    setCanRecord(typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia);
    return () => { teardown(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function teardown() {
    const r = rec.current; if (!r) return;
    cancelAnimationFrame(r.raf); clearInterval(r.tick); clearTimeout(r.stopAt);
    r.stream.getTracks().forEach((t) => t.stop());
    r.ctx?.close().catch(() => undefined);
    skin.current?.style.setProperty("--lvl", "0");
  }

  async function start() {
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      setPhase("idle");
      toast(en ? "The mic is not allowed. Turn it on in the browser's settings, or paste the message." : "Mic ki ijaazat nahi mili. Browser settings mein mic chalu karo, ya message chipkao.");
      return false;
    }
    const type = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    // the drum skin swells with the voice: a level meter, never a playback
    let ctx: AudioContext | null = null, raf = 0;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      // Safari opens an audio context paused when it is made after an await, as this one is
      ctx.resume().catch(() => undefined);
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
        skin.current?.style.setProperty("--lvl", Math.min(1, Math.sqrt(sum / buf.length) * 5).toFixed(3));
        raf = requestAnimationFrame(loop);
        if (rec.current) rec.current.raf = raf;
      };
      raf = requestAnimationFrame(loop);
    } catch { ctx = null; }
    const at = Date.now();
    setSecs(0);
    const tick = window.setInterval(() => setSecs(Math.min(MAX_S, Math.floor((Date.now() - at) / 1000))), 250);
    const stopAt = window.setTimeout(() => { void finish(); }, MAX_S * 1000);
    rec.current = { mr, stream, ctx, chunks, at, raf, tick, stopAt };
    mr.start(250);
    setPhase("recording");
    return true;
  }

  async function finish() {
    const r = rec.current; if (!r || phaseRef.current !== "recording") return;
    const stopped = new Promise<void>((ok) => { r.mr.onstop = () => ok(); });
    r.mr.stop();
    await stopped;
    teardown(); rec.current = null; setTapMode(false); tap.current = false;
    const ms = Date.now() - r.at;
    const blob = new Blob(r.chunks, { type: (r.mr.mimeType || "audio/webm").split(";")[0] });
    if (ms < 1200 || blob.size < 1500) {
      setPhase("idle");
      toast(en ? "Nothing heard. Hold the drum, speak, then let go." : "Kuch suna nahi. Dhol daba ke rakho, bolo, phir chhodo.");
      return;
    }
    await send({ audio: blob });
  }

  async function send(what: { audio: Blob } | { text: string }) {
    setPhase("sending");
    setDrum("drum", en ? "Filling the chit" : "Parchi bhar rahe hain");
    const beats = window.setInterval(beat, 420);
    const post = (body: unknown) => fetch("/api/brief/fill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) });
    let ok = false;
    try {
      let r: Response;
      if ("text" in what) r = await post({ text: what.text });
      else {
        r = await post({ audio: await b64(what.audio), mime: what.audio.type });
        // a model that will not read this recording's format gets the same words as a small WAV, once
        if (r.status === 415) { const wav = await toWav(what.audio); r = await post({ audio: await b64(wav), mime: "audio/wav" }); }
      }
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.fill) { ok = true; onFill(j.fill as Fill, "text" in what ? "text" : "voice"); if ("text" in what) setText(""); }
      else toast(j.message || (en ? "That did not work. Fill it by hand." : "Abhi nahi ho paaya, haath se bharo"));
    } catch {
      toast(en ? "That did not work. Fill it by hand." : "Abhi nahi ho paaya, haath se bharo");
    } finally {
      clearInterval(beats);
      setDrum(ok ? "nod" : "idle"); if (ok) setTimeout(() => setDrum("idle"), 700);
      setPhase(ok || !("text" in what) ? "idle" : "paste");
    }
  }

  // hold to talk; a quick tap (or a mic prompt that took the press) keeps it listening until the next tap
  const onDown = async (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (phaseRef.current === "recording") { if (tap.current) void finish(); return; }
    if (phaseRef.current !== "idle") return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    held.current = true; pressAt.current = Date.now();
    const started = await start();
    if (started && !held.current) { tap.current = true; setTapMode(true); }
  };
  const onUp = () => {
    held.current = false;
    if (phaseRef.current !== "recording" || tap.current) return;
    if (Date.now() - pressAt.current < 450) { tap.current = true; setTapMode(true); return; }
    void finish();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.key !== "Enter" && e.key !== " ") || e.repeat) return;
    e.preventDefault();
    if (phaseRef.current === "recording") void finish();
    else if (phaseRef.current === "idle") { tap.current = true; setTapMode(true); void start(); }
  };

  const recording = phase === "recording";
  const busy = phase === "sending" || phase === "starting";
  const left = MAX_S - secs;
  return (
    <div className="mt-3 border-2 border-kohl bg-chai px-3 pt-3 pb-2" data-fill-tools>
      <p className="m-0 font-display text-[19px] leading-tight">{en ? "Say it, or paste it" : "Bol ke bharo"}</p>
      <p className="m-0 text-[14px] text-[#4a3f2e]">{en ? "Say your offer in one breath, or paste the message you sent customers. The chit fills itself." : "Apna offer ek saans mein bolo, ya grahakon ko bheja message chipkao. Parchi khud bhar jaayegi."}</p>
      <div className="mt-2 flex items-center gap-3 flex-wrap">
        {canRecord && (
          <button type="button" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}
            disabled={phase === "sending" || phase === "paste"} aria-pressed={recording}
            aria-label={recording
              ? (en ? `Listening, ${left} seconds left. ${tapMode ? "Tap again to send." : "Let go to send."}` : `Sun rahe hain, ${left} second baaki. ${tapMode ? "Bhejne ke liye phir dabao." : "Chhodo toh bhej denge."}`)
              : (en ? "Bolo: hold and speak, let go to send" : "Bolo: daba ke rakho aur bolo, chhodo toh bhej denge")}
            className="bolo relative shrink-0 w-[92px] h-[92px] rounded-full border-[3px] border-kohl bg-haldi p-0 cursor-pointer select-none touch-none hard disabled:opacity-60"
            style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}>
            {/* the dhol's face: a laced haldi rim around a goat-skin centre that swells with the voice */}
            <svg aria-hidden viewBox="0 0 92 92" className="absolute inset-0 w-full h-full">
              {Array.from({ length: 12 }).map((_, i) => {
                const a = (i / 12) * Math.PI * 2, b = ((i + 0.5) / 12) * Math.PI * 2;
                return <path key={i} d={`M${46 + Math.cos(a) * 43} ${46 + Math.sin(a) * 43} L${46 + Math.cos(b) * 34} ${46 + Math.sin(b) * 34}`} stroke="#1B1A17" strokeWidth="2" />;
              })}
              {recording && <circle cx="46" cy="46" r="43" fill="none" stroke="#D7261E" strokeWidth="4" strokeDasharray={`${(secs / MAX_S) * 270} 270`} transform="rotate(-90 46 46)" />}
            </svg>
            <span ref={skin} className="bolo-skin absolute inset-[13px] rounded-full border-2 border-kohl grid place-items-center leading-none"
              style={{ background: "radial-gradient(circle at 40% 35%, #FBF3E3, #EADBC0 70%, #d9c6a2)" }}>
              <span className="flex flex-col items-center">
                <span className="font-display text-[22px] text-kohl">{busy ? "…" : recording ? `${left}s` : "Bolo"}</span>
                {recording && <span aria-hidden className="mt-0.5 w-2.5 h-2.5 rounded-full bg-mirchi" />}
              </span>
            </span>
          </button>
        )}
        <div className="flex-1 min-w-[170px] flex flex-col gap-1">
          <p className="m-0 text-[14px] font-bold leading-snug" role="status" aria-live="polite">
            {phase === "sending" ? (en ? "Reading what you said…" : "Sun ke bhar rahe hain…")
              : phase === "starting" ? (en ? "Opening the mic…" : "Mic khul raha hai…")
              : recording ? (tapMode ? (en ? "Listening. Tap the drum again to send." : "Sun rahe hain. Bhejne ke liye dhol phir dabao.") : (en ? "Listening. Let go to send." : "Sun rahe hain. Chhodo toh bhej denge."))
              : canRecord ? (en ? "Hold the drum, speak, let go. Up to 30 s." : "Dhol daba ke rakho, bolo, chhodo. 30 sec tak.") : (en ? "This browser cannot record. Paste the message instead." : "Is browser mein record nahi hota. Message chipkao.")}
          </p>
          {phase !== "paste" && (
            <button type="button" className="tin-btn chai self-start text-[15px]" disabled={busy || recording} onClick={() => setPhase("paste")}>
              <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" className="inline-block mr-1.5 -mt-0.5"><path d="M3 4h14v9H8l-4 3v-3H3z" fill="#3F8F3A" stroke="#1B1A17" strokeWidth="1.6" strokeLinejoin="round" /></svg>
              {en ? "Paste the WhatsApp message" : "WhatsApp message chipkao"}
            </button>
          )}
        </div>
      </div>
      {(phase === "paste" || (phase === "sending" && text)) && (
        <div className="mt-2">
          <label htmlFor="fill-paste" className="block text-[14px] font-bold text-[#4a3f2e]">{en ? "The offer message, as you sent it" : "Offer wala message, jaisa bheja tha"}</label>
          <textarea id="fill-paste" autoFocus value={text} maxLength={1000} rows={4} onChange={(e) => setText(e.target.value)} disabled={phase === "sending"}
            placeholder={en ? "Long-press here and Paste" : "Yahan der tak dabao aur Paste karo"}
            className="w-full mt-1 bg-[var(--paper)] border-2 border-kohl p-2 text-[16px] text-kohl outline-none focus:border-genda resize-y" />
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" className="tin-btn mirchi" disabled={phase === "sending" || text.trim().length < 3} onClick={() => void send({ text: text.trim() })}>{phase === "sending" ? (en ? "Filling…" : "Bhar rahe hain…") : (en ? "Fill the chit" : "Parchi bharo")}</button>
            <button type="button" className="chip" disabled={phase === "sending"} onClick={() => { setText(""); setPhase("idle"); }}>{en ? "Never mind" : "Rehne do"}</button>
            <span className="ml-auto mono text-[12px] text-[#5d5240]">{text.length}/1000</span>
          </div>
        </div>
      )}
      <p className="m-0 mt-2 text-[12px] leading-snug text-[#5d5240]">{en
        ? "Your voice or message goes to Google Gemini only to fill this in, and we do not keep it. On Gemini's free plan, Google may use it to improve its products."
        : "Awaaz ya message sirf bharne ke liye Google Gemini ko jaata hai, hum use rakhte nahi. Gemini ke muft plan pe Google ise apne products sudharne mein le sakta hai."}</p>
    </div>
  );
}

function b64(blob: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1] || "");
    fr.onerror = () => no(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** The same recording as 16-bit mono WAV at 11 kHz: about 22 KB a second, so 27 s stay under the 600 KB cap. */
async function toWav(blob: Blob): Promise<Blob> {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const src = await ctx.decodeAudioData(await blob.arrayBuffer());
  ctx.close().catch(() => undefined);
  const rate = 11025;
  const len = Math.min(Math.ceil(src.duration * rate), rate * 27);
  const off = new OfflineAudioContext(1, len, rate);
  const node = off.createBufferSource(); node.buffer = src; node.connect(off.destination); node.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([v], { type: "audio/wav" });
}
