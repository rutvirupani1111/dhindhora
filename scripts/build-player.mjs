// Builds the share-page player into public/r/<version>-<hash>/ as plain ES modules. Runs on the build server only.
// Uses the TypeScript compiler only (no bundler): each module is transpiled and relative imports get ".js".
//
// The folder name carries a hash of the built files, so every build that changes a byte gets a new address. That is
// what lets /r/ be cached as immutable: a phone that opened a link last week fetches the new folder the first time a
// share page names it, and can never mix last week's modules with this week's. The share page reads the folder name
// from public/r/build.json (through next.config.ts). The old unhashed folders (/r/1.0.0/ and the rest) get a copy of
// the same build, served with a short cache, for any page that still names them.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const core = fs.readFileSync(path.join(root, "packages/renderer/core.ts"), "utf8");
const current = core.match(/RENDERER_VERSION = "([^"]+)"/)[1];
const shipped = (core.match(/RENDERERS[^=]*=\s*\[([^\]]*)\]/)?.[1] || "").match(/"[^"]+"/g)?.map((s) => s.slice(1, -1)) || [];

function transpile(srcRel) {
  const src = fs.readFileSync(path.join(root, srcRel), "utf8");
  let js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020, removeComments: true },
  }).outputText;
  return js.replace(/(from\s+["'])(\.{1,2}\/[^"']+?)(["'])/g, (_, a, p, b) => a + (p.endsWith(".js") ? p : p + ".js") + b);
}

const files = {};
for (const f of fs.readdirSync(path.join(root, "packages/renderer"))) {
  if (f.endsWith(".ts")) files[`renderer/${f.replace(/\.ts$/, ".js")}`] = transpile(`packages/renderer/${f}`);
}
files["player/player.js"] = transpile("packages/player/player.ts");
files["player.js"] = 'import "./player/player.js";\n';

const hash = crypto.createHash("sha256");
for (const k of Object.keys(files).sort()) hash.update(k + "\0" + files[k] + "\0");
const build = `${current}-${hash.digest("hex").slice(0, 10)}`;

const outRoot = path.join(root, "public/r");
fs.rmSync(outRoot, { recursive: true, force: true });
for (const dir of [build, ...new Set([...shipped, current])]) {
  for (const [rel, js] of Object.entries(files)) {
    const out = path.join(outRoot, dir, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, js);
  }
}
fs.writeFileSync(path.join(outRoot, "build.json"), JSON.stringify({ build, version: current }) + "\n");
const bytes = Object.values(files).reduce((a, s) => a + s.length, 0);
console.log(`player ${build}: ${(bytes / 1024).toFixed(1)} KB raw`);
