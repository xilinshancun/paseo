import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pino from "pino";
import { createTestPaseoDaemon } from "../packages/server/src/server/test-utils/paseo-daemon.js";
import { CodexAppServerAgentClient } from "../packages/server/src/server/agent/providers/codex-app-server-agent.js";
import { DaemonClient } from "../packages/server/src/server/test-utils/daemon-client.js";
import { AccountStore } from "../../paseo-plugin-account-switcher/server/store.ts";
import { POOL_LAUNCHER_SOURCE } from "../../paseo-plugin-account-switcher/server/codex-pool/launcher-artifact.ts";

const folder = await mkdtemp(join(tmpdir(), "paseo-pool-real-"));
const home = join(folder, ".paseo");
const poolRoot = join(home, "account-switcher"),
  configPath = join(home, "config.json");
const launcher = join(poolRoot, "bin", "codex-pool-launcher");
await mkdir(join(poolRoot, "bin"), { recursive: true });
await writeFile(launcher, POOL_LAUNCHER_SOURCE, { mode: 0o700 });
const store = new AccountStore(poolRoot);
await store.initialize({ codex: join(folder, "e"), claude: join(folder, "claude") });
const fixture = resolve(".tmp/model-account-fixture.mjs");
const providers = {};
for (const account of ["E", "F"]) {
  const id = "pool-" + account.toLowerCase(),
    accountHome = join(folder, account);
  await mkdir(accountHome);
  providers[id] = {
    extends: "codex",
    label: "Codex · 账号" + account,
    command: [launcher, "--root", poolRoot, "--provider", id, "--config", configPath, "--"],
    env: {
      CODEX_HOME: accountHome,
      PASEO_CODEX_ACCOUNT_POOL: JSON.stringify({
        pool: "isolated",
        home: accountHome,
        command: [process.execPath, fixture],
      }),
    },
  };
}
await writeFile(
  configPath,
  JSON.stringify({
    version: 1,
    agents: { providers },
    daemon: { listen: "127.0.0.1:0" },
    pluginsEnabled: true,
    plugins: {},
  }),
);
process.env.PASEO_CLI ??= resolve("packages/cli/bin/paseo");
process.env.PASEO_HOME = home;
const logger = pino(
  { level: "info" },
  pino.destination({ dest: join(folder, "daemon.log"), sync: true }),
);
const daemon = await createTestPaseoDaemon({
  paseoHomeRoot: folder,
  cleanup: false,
  daemonVersion: "0.12.0-beta.3",
  logger,
  mcpEnabled: false,
  agentClients: { codex: new CodexAppServerAgentClient(logger) },
  providerOverrides: providers,
  pluginsEnabled: true,
});
const client = new DaemonClient({
  url: `ws://127.0.0.1:${daemon.port}/ws`,
  appVersion: "0.12.0-beta.3",
});
console.log(JSON.stringify({ folder, port: daemon.port }));
try {
  await client.connect();
  await client.fetchAgents({ subscribe: {} });
  await client.installDirectoryPlugin(resolve("../paseo-plugin-account-switcher"));
  const persisted = JSON.parse(await readFile(configPath, "utf8"));
  persisted.daemon = { ...persisted.daemon, listen: `127.0.0.1:${daemon.port}` };
  await writeFile(configPath, JSON.stringify(persisted));
  const agent = await client.createAgent({
    provider: "pool-e",
    model: "gpt-6.1-sol",
    cwd: folder,
    modeId: "auto",
    title: "Model menu guarded switch proof",
  });
  const rpc = (name, input = {}) =>
    client.invokePluginRpc("account-switcher", "codex-pool.account." + name, {
      agentId: agent.id,
      ...input,
    });
  async function until(read, ok, limit = 45000) {
    let last;
    const end = Date.now() + limit;
    do {
      last = await read();
      if (ok(last)) return last;
      await new Promise((r) => setTimeout(r, 250));
    } while (Date.now() < end);
    throw Error("Timed out: " + JSON.stringify(last));
  }
  const before = await until(
    () => rpc("read"),
    (v) => v?.current?.label === "E" && v.canSwitch === true,
  );
  console.log("eligible", before);
  await client.sendMessage(agent.id, "First fixture turn");
  await until(
    () => client.fetchAgent(agent.id),
    (v) => v.agent.status === "running",
  );
  await rpc("select", { accountId: "pool-f" });
  const queued = await rpc("read");
  if (queued.pending?.phase !== "queued" || queued.current.label !== "E")
    throw Error("Premature confirmation");
  await rpc("cancel");
  if ((await rpc("read")).pending) throw Error("Cancellation was lost");
  await rpc("select", { accountId: "pool-f" });
  const held = await client.fetchAgent(agent.id);
  if (held.agent.status !== "running") throw Error("Switch interrupted the active turn");
  const confirmed = await until(
    () => rpc("read"),
    (v) => v?.current?.label === "F" && !v.pending,
    65000,
  );
  const after = (await client.fetchAgent(agent.id)).agent;
  for (const [label, item] of Object.entries({ held: held.agent, after }))
    console.log(
      label,
      JSON.stringify({
        provider: item.provider,
        status: item.status,
        lastUserMessageAt: item.lastUserMessageAt,
        persistence: item.persistence,
      }),
    );
  if (
    after.provider !== "pool-e" ||
    after.persistence.nativeHandle !==
      (held.agent.persistence.nativeHandle ?? held.agent.persistence.sessionId) ||
    after.lastUserMessageAt !== held.agent.lastUserMessageAt ||
    after.status === "running"
  )
    throw Error("Agent identity or paused/idle task changed");
  const targetEvents = (await readFile(join(folder, "F/operations.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map(JSON.parse);
  if (
    !targetEvents.some(
      (e) => e.method === "thread/resume" && e.id === after.persistence.nativeHandle,
    ) ||
    targetEvents.some((e) => e.method === "turn/start")
  )
    throw Error("Wrong native thread or unsolicited prompt");
  await client.sendMessage(agent.id, "Second fixture turn");
  await until(
    async () =>
      JSON.parse(
        (await readFile(join(folder, "F/operations.jsonl"), "utf8")).trim().split("\n").at(-1),
      ),
    (v) => v.method === "turn/start" && v.id === after.persistence.nativeHandle,
  );
  console.log(
    JSON.stringify({
      passed: true,
      heldTurnFinished: true,
      queueCancel: true,
      original: confirmed.origin,
      current: confirmed.current,
      sameThread: true,
      noUnsolicitedPrompt: true,
      nextTurnOnTarget: true,
    }),
  );
} finally {
  await client.close();
  await daemon.close();
}
