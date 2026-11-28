// Builds the share-page player into public/r/<version>/ as plain ES modules, for every version in RENDERERS.
// Uses the TypeScript compiler only (no bundler): each module is transpiled and relative imports get ".js".
// Older versions are rebuilt from today's source with their own version number baked in, so a link made
// with 1.0.0 keeps its layout locks valid while it gets every fix since. Runs on the build server only.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const core = fs.readFileSync(path.join(root, "packages/renderer/core.ts"), "utf8");
const current = core.match(/RENDERER_VERSION = "([^"]+)"/)[1];
const shipped = (core.match(/RENDERERS[^=]*=\s*\[([^\]]*)\]/)?.[1] || "").match(/"[^"]+"/g)?.map((s) => s.slice(1, -1)) || [];
const versions = [...new Set([...shipped, current])];

function build(out, srcRel, dstRel, version) {
  let src = fs.readFileSync(path.join(root, srcRel), "utf8");
  if (srcRel.endsWith("renderer/core.ts")) src = src.replace(/RENDERER_VERSION = "[^"]+"/, `RENDERER_VERSION = "${version}"`);
  let js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020, removeComments: true },
  }).outputText;
  js = js.replace(/(from\s+["'])(\.{1,2}\/[^"']+?)(["'])/g, (_, a, p, b) => a + (p.endsWith(".js") ? p : p + ".js") + b);
  fs.writeFileSync(path.join(out, dstRel), js);
  return js.length;
}

for (const v of versions) {
  const out = path.join(root, "public/r", v);
  fs.mkdirSync(path.join(out, "renderer"), { recursive: true });
  fs.mkdirSync(path.join(out, "player"), { recursive: true });
  let bytes = 0;
  for (const f of fs.readdirSync(path.join(root, "packages/renderer"))) {
    if (f.endsWith(".ts")) bytes += build(out, `packages/renderer/${f}`, `renderer/${f.replace(/\.ts$/, ".js")}`, v);
  }
  bytes += build(out, "packages/player/player.ts", "player/player.js", v);
  fs.writeFileSync(path.join(out, "player.js"), 'import "./player/player.js";\n');
  console.log(`player ${v}: ${(bytes / 1024).toFixed(1)} KB raw`);
}
