import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const directory = path.dirname(fileURLToPath(import.meta.url));
export const appDist =
  process.env.PASEO_RENDERER_DIST || "/Applications/Paseo.app/Contents/Resources/app-dist";
export const target = path.join(
  appDist,
  "_expo/static/js/web/index-24ad270f1b3215bffd4f01859c9656f9.js",
);
export const originalHash = "1f7ef9007c95f12dbe1df9f50e01de2c7645e864366d95448516c63dd8c35aa0";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const backup = path.join(directory, "original.js");
const staged = path.join(directory, "patched.js");
const metadata = path.join(directory, "state.json");

export async function prepare() {
  const { build } = await import("esbuild");
  const source = await readFile(target, "utf8");
  assert.equal(
    hash(source),
    originalHash,
    "Installed bundle changed; do not apply this version-specific patch.",
  );
  const compiled = await build({
    entryPoints: [path.join(directory, "math.ts")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "__paseoLocalMath",
    target: "es2022",
  });
  let patched = source;
  function replaceOnce(before, after) {
    assert.equal(patched.split(before).length, 2, `Expected one patch anchor: ${before}`);
    patched = patched.replace(before, after);
  }
  replaceOnce(
    "E={latexMath:!1,hardSoftBreaks:!0,admonitions:!0}",
    "E={latexMath:!0,hardSoftBreaks:!0,admonitions:!0}",
  );
  replaceOnce(
    "md4cFlags:E,linkRecognition:U",
    "md4cFlags:__paseoLocalMath.hasMath(t.source)?E:{...E,latexMath:!1},linkRecognition:U",
  );
  replaceOnce(
    "markdownStyle:{paragraph:h,h1:b(1.6)",
    'markdownStyle:{math:{...h,color:h.color,backgroundColor:"transparent",padding:4},inlineMath:{color:h.color},paragraph:h,h1:b(1.6)',
  );
  replaceOnce(
    "},4116,[",
    ";const localPrepare=e.prepareMarkdownSource;e.prepareMarkdownSource=function(source,...args){const masked=__paseoLocalMath.protect(source,c.fromMarkdown);const prepared=localPrepare(masked.source,...args);const render=prepared.render;return {...prepared,render(...renderArgs){return masked.restore(render(...renderArgs));}}};},4116,[",
  );
  patched = compiled.outputFiles[0].text + "\n" + patched;
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(backup, source, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    assert.equal(hash(await readFile(backup)), originalHash);
  }
  await writeFile(staged, patched, { mode: 0o600 });
  await writeFile(
    metadata,
    JSON.stringify({ target, originalHash, patchedHash: hash(patched) }, null, 2) + "\n",
  );
  console.log("Prepared backup and candidate; installed app unchanged.");
}

async function install(rollback) {
  const state = JSON.parse(await readFile(metadata, "utf8"));
  assert.equal(state.originalHash, originalHash);
  const expected = rollback ? state.patchedHash : originalHash;
  assert.equal(
    hash(await readFile(target)),
    expected,
    "Installed app differs; refusing to overwrite another update or patch.",
  );
  const replacement = await readFile(rollback ? backup : staged);
  assert.equal(hash(replacement), rollback ? originalHash : state.patchedHash);
  const temporary = target + ".local-math-tmp";
  await writeFile(temporary, replacement, { mode: 0o644, flag: "wx" });
  await rename(temporary, target);
  console.log(
    rollback
      ? "Original renderer restored. Reload the app window."
      : "Local math patch installed. Reload the app window; daemon unchanged.",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const action = process.argv[2] ?? "status";
  if (action === "prepare") await prepare();
  else if (action === "apply") await install(false);
  else if (action === "rollback") await install(true);
  else if (action === "status") {
    const current = hash(await readFile(target));
    const state = await readFile(metadata, "utf8")
      .then(JSON.parse)
      .catch((error) => {
        if (error.code === "ENOENT") return {};
        throw error;
      });
    let status = "app changed";
    if (current === originalHash) status = "original";
    else if (current === state.patchedHash) status = "patched";
    console.log(status);
  } else throw new Error("Use prepare, apply, rollback, or status");
}
