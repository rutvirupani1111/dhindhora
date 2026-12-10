"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LangSwitch } from "@/components/Lane";
import { useShell } from "@/components/Shell";

const TX = {
  en: {
    signin: "Sign in", signup: "Create account", why: "Sign in to keep your videos when you change phones. Videos you made on this phone move into your account.",
    name: "Your name", email: "Email", pw: "Password (at least 8 characters)", toSignup: "New here? Create an account", toSignin: "Already have an account? Sign in",
    failed: "That did not work. Please check your email and password.", back: "Back to home",
    noReset: "There is no password reset yet, so keep your password somewhere safe.",
    forgot: "Forgot your password? Password reset is not available yet, so it cannot be recovered. You can still make videos without signing in, or create a new account.",
  },
  "hi-Latn": {
    signin: "Sign in", signup: "Account banaiye", why: "Sign in kijiye taaki phone badalne pe bhi video na khoyein. Is phone pe bane video aapke account mein aa jayenge.",
    name: "Aapka naam", email: "Email", pw: "Password (kam se kam 8 akshar)", toSignup: "Naye hain? Account banaiye", toSignin: "Account hai? Sign in kijiye",
    failed: "Nahi hua. Email aur password dobara dekhiye.", back: "Home pe wapas",
    noReset: "Abhi password reset nahi hai, isliye password sambhaal ke rakhiye.",
    forgot: "Password bhool gaye? Abhi reset nahi hota, isliye woh wapas nahi mil sakta. Aap bina sign in ke video bana sakte hain, ya naya account banaiye.",
  },
} as const;

export default function SignIn() {
  const router = useRouter();
  const { lang } = useShell();
  const t = TX[lang];
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg("");
    const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, name: name || undefined, mode }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg(j.message || t.failed); return; }
    const next = new URLSearchParams(location.search).get("next");
    router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  };
  const field = "w-full min-h-[48px] px-3 mt-1 bg-white border-2 border-[#8C8273] rounded-lg text-[17px] text-kohl outline-none focus:border-kohl";
  return (
    <div className="min-h-svh bg-dusk text-chai">
      <header className="flex items-center justify-between gap-3 px-4 py-3 max-w-[1180px] mx-auto">
        <Link href="/" className="font-display text-[24px] text-chai no-underline min-h-[44px] flex items-center gap-2 whitespace-nowrap" aria-label={t.back}><span lang="hi">ढिंढोरा</span><span className="font-body font-bold text-[18px]">Dhindhora</span></Link>
        <LangSwitch />
      </header>
      <main className="px-4 pb-16 grid place-items-center">
        <form onSubmit={submit} className="w-[min(100%,440px)] bg-chai text-kohl rounded-2xl p-5 mt-6">
          <h1 className="m-0 font-display text-[30px]">{mode === "signin" ? t.signin : t.signup}</h1>
          <p className="mt-2 mb-4 text-[16px] leading-snug">{t.why}</p>
          {mode === "signup" && <label className="block mb-3"><span className="text-[15px] font-bold">{t.name}</span><input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" /></label>}
          <label className="block mb-3"><span className="text-[15px] font-bold">{t.email}</span><input type="email" required className={field} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
          <label className="block mb-3"><span className="text-[15px] font-bold">{t.pw}</span><input type="password" required minLength={8} className={field} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} /></label>
          {mode === "signup" && <p className="m-0 mb-3 text-[14px] leading-snug">{t.noReset}</p>}
          {msg && <p className="m-0 mb-3 text-[#B3140C] font-bold" role="alert">{msg}</p>}
          <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-kohl text-chai font-bold text-[18px] border-0 cursor-pointer disabled:opacity-70">{busy ? "…" : mode === "signin" ? t.signin : t.signup}</button>
          {mode === "signin" && <p className="m-0 mt-3 text-[14px] leading-snug">{t.forgot}</p>}
          <button type="button" className="w-full min-h-[48px] mt-3 bg-transparent border-0 font-bold underline cursor-pointer text-kohl" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMsg(""); }}>{mode === "signin" ? t.toSignup : t.toSignin}</button>
        </form>
      </main>
    </div>
  );
}
