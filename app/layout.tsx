import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Baloo_2, Martian_Mono, Rozha_One, Yatra_One } from "next/font/google";
import "./globals.css";
import { Shell } from "@/components/Shell";

// Only the Latin files are preloaded. The Devanagari ones (70 to 115 KB each) are still declared, and a phone fetches one
// only when a page really shows Hindi letters in that face, so a cheap phone on a slow line is not made to wait for them.
const yatra = Yatra_One({ weight: "400", subsets: ["latin"], display: "swap", variable: "--f-yatra", adjustFontFallback: true });
const rozha = Rozha_One({ weight: "400", subsets: ["latin"], display: "swap", variable: "--f-rozha", adjustFontFallback: true });
const baloo = Baloo_2({ weight: ["500", "700"], subsets: ["latin"], display: "swap", variable: "--f-baloo", adjustFontFallback: true });
// the mono face only numbers the undo history in the studio
const martian = Martian_Mono({ weight: "400", subsets: ["latin"], display: "swap", variable: "--f-martian", adjustFontFallback: true, preload: false });

export const metadata: Metadata = {
  title: { default: "Dhindhora: free promo videos for your shop", template: "%s | Dhindhora" },
  description: "Type your shop name and offer. Get a free 15-second promo video for WhatsApp Status, and a link your customers can open to call or WhatsApp you.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://dhindhora.vercel.app"),
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/favicon.ico", sizes: "32x32" }, { url: "/icon.svg", type: "image/svg+xml" }], apple: "/apple-touch-icon.png" },
  openGraph: {
    type: "website", siteName: "Dhindhora", url: "/", title: "Make a free promo video for your shop",
    description: "A 15-second video for WhatsApp Status, and a link with Call and WhatsApp buttons. Free.",
    images: [{ url: "/og-home.png", width: 1200, height: 630, alt: "Make a free promo video for your shop" }],
  },
  twitter: { card: "summary_large_image", images: ["/og-home.png"] },
};
export const viewport: Viewport = { themeColor: "#2B1E2F", width: "device-width", initialScale: 1 };

// Reading the request makes every route render per request, so Next stamps the CSP nonce on its own scripts.
// A statically prerendered page (sign-in, 404) would ship nonce-less scripts that the CSP then blocks.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await headers();
  return (
    <html lang="en" className={`${yatra.variable} ${rozha.variable} ${baloo.variable} ${martian.variable}`} suppressHydrationWarning>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
