import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/** The hashed player folder that scripts/build-player.mjs just wrote; the share page names it in its script tag. */
function playerBuild() {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/r/build.json"), "utf8")).build as string;
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { PLAYER_BUILD: playerBuild() },
  async headers() {
    return [
      // a hashed build folder never changes, so it may be kept for a year; the old version-only folders may change
      { source: "/r/:build([0-9.]+-[0-9a-f]+)/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }, { key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/r/:v([0-9.]+)/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=300, must-revalidate" }, { key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/f/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};
export default nextConfig;
