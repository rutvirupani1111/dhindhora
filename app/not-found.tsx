import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-svh bg-dusk text-chai grid place-items-center p-4">
      <title>Page not found | Dhindhora</title>
      <main className="max-w-[420px] text-center">
        <h1 className="m-0 mb-2 font-display text-[30px]">Page not found</h1>
        <p className="m-0 mb-5 text-[17px]">This page does not exist. It may have been moved, or the address has a typo.</p>
        <Link href="/" className="inline-flex items-center min-h-[48px] px-5 rounded-xl bg-haldi text-kohl font-bold no-underline">Go to home</Link>
      </main>
    </div>
  );
}
