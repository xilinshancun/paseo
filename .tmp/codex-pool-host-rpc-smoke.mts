import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pino from "pino";
import { createPaseoDaemon } from "../packages/server/src/server/bootstrap.js";
import { createTestAgentClients } from "../packages/server/src/server/test-utils/fake-agent-client.js";
import { BuiltinPluginLoader } from "../packages/server/src/server/plugins/builtin/index.js";
import { hostRpc } from "../../paseo-plugin-account-switcher/server/codex-pool/host-rpc.ts";
for (const mode of ["tcp", "unix"]) {
  const folder = await mkdtemp(join(tmpdir(), "pool-rpc-")),
    home = join(folder, ".paseo"),
    staticDir = join(folder, "static");
  await mkdir(home);
  await mkdir(staticDir);
  process.env.PASEO_HOME = home;
  const listen = mode === "tcp" ? "127.0.0.1:0" : join(folder, "paseo.sock");
  const daemon = await createPaseoDaemon(
    {
      listen,
      paseoHome: home,
      corsAllowedOrigins: [],
      hostnames: true,
      mcpEnabled: false,
      staticDir,
      mcpDebug: false,
      agentClients: createTestAgentClients(),
      agentStoragePath: join(home, "agents"),
      relayEnabled: false,
    },
    pino({ level: "silent" }),
    { builtinPlugins: new BuiltinPluginLoader(undefined, []) },
  );
  try {
    await daemon.start();
    const bound = daemon.getListenTarget();
    await writeFile(
      join(home, "config.json"),
      JSON.stringify({
        version: 1,
        daemon: { listen: bound?.type === "tcp" ? `127.0.0.1:${bound.port}` : listen },
      }),
    );
    const root = join(home, "account-switcher");
    const before = await hostRpc(root, { type: "get_daemon_config_request" });
    let refused = false;
    try {
      await hostRpc(
        root,
        { type: "set_daemon_config_request", config: { appendSystemPrompt: "DO_NOT_APPLY" } },
        { guard: async () => false },
      );
    } catch {
      refused = true;
    }
    const after = await hostRpc(root, { type: "get_daemon_config_request" });
    if (!refused || JSON.stringify(before.config) !== JSON.stringify(after.config))
      throw Error("Guard allowed a mutation");
    console.log(JSON.stringify({ mode, passed: true, guardRefused: true, folder }));
  } finally {
    await daemon.stop();
  }
}
