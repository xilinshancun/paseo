import assert from "node:assert/strict";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const hostClient = path.join(
  "/Applications/Paseo.app/Contents/Resources/app.asar",
  "node_modules/@getpaseo/cli/dist/utils/client.js",
);
const { connectToDaemon } = await import(pathToFileURL(hostClient).href);

const directory = path.dirname(fileURLToPath(import.meta.url));
const home = path.join(os.homedir(), ".paseo");
const backupDirectory = path.join(directory, "backup");
const backupFile = path.join(backupDirectory, "provider-command.json");
const patchedCommand = [path.join(directory, "dsh"), "--profile", "acp"];
const action = process.argv[2] ?? "status";
assert.ok(["status", "apply", "rollback"].includes(action), "Use status, apply, or rollback");
const client = await connectToDaemon({ target: { kind: "instance", home } });
try {
  const { config } = await client.getDaemonConfig();
  const provider = config.providers.dsh;
  assert.equal(provider.extends, "acp");
  if (action === "status") {
    console.log(JSON.stringify({ provider: "dsh", command: provider.command }));
  } else if (action === "apply") {
    assert.ok(
      Array.isArray(provider.command) && provider.command.length,
      "Set an explicit original command for rollback before applying this patch",
    );
    assert.notDeepEqual(provider.command, patchedCommand, "Already applied");
    await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
    const previous = { command: provider.command };
    try {
      await writeFile(backupFile, JSON.stringify(previous, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      assert.deepEqual(JSON.parse(await readFile(backupFile, "utf8")), previous);
    }
    await client.patchDaemonConfig({ providers: { dsh: { command: patchedCommand } } });
    const after = await client.getDaemonConfig();
    assert.deepEqual(after.config.providers.dsh.command, patchedCommand);
    console.log("Applied dsh launcher through the daemon config API; daemon was not restarted.");
  } else if (action === "rollback") {
    assert.deepEqual(
      provider.command,
      patchedCommand,
      "Command was changed elsewhere; inspect before rolling back",
    );
    const previous = JSON.parse(await readFile(backupFile, "utf8"));
    await client.patchDaemonConfig({ providers: { dsh: { command: previous.command } } });
    console.log(
      "Restored original dsh command; daemon was not restarted. Existing sessions use it on their next reload.",
    );
    await unlink(backupFile);
  }
} finally {
  await client.close();
}
