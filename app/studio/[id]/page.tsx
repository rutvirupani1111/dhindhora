import { Suspense } from "react";
import type { Metadata } from "next";
import { Studio, type At } from "@/components/studio/Studio";

export const metadata: Metadata = { title: "Make your video", robots: { index: false } };

export default async function StudioPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ at?: string }> }) {
  const { id } = await params;
  const { at } = await searchParams;
  const a: At = at === "board" || at === "booth" || at === "press" ? at : "parchi";
  return (
    <Suspense fallback={<div className="min-h-svh tent" />}>
      {/* the voice fill and the language copies show only once the Gemini key is set */}
      <Studio id={id} initialAt={a} ai={!!process.env.GEMINI_API_KEY} />
    </Suspense>
  );
}
