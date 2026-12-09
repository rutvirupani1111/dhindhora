import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://dhindhora.vercel.app";
  return [{ url: `${base}/`, changeFrequency: "weekly", priority: 1 }, { url: `${base}/signin`, changeFrequency: "yearly", priority: 0.3 }];
}
