import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { patchSource } from "./patch.mjs";

const acpPath =
  "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-acp/lib/index.js";
const acpUrl = pathToFileURL(acpPath).href;
const patched = patchSource(readFileSync(acpPath, "utf8"));

registerHooks({
  load(url, context, nextLoad) {
    if (url === acpUrl) return { format: "module", source: patched, shortCircuit: true };
    return nextLoad(url, context);
  },
});
