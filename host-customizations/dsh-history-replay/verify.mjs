import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, copyFile, appendFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { zstdDecompressSync, zstdCompressSync } from "node:zlib";

const [command, configuredCwd, ...sessionIds] = process.argv.slice(2);
const example = configuredCwd === undefined;
assert.ok(
  command && (example || (path.isAbsolute(configuredCwd) && sessionIds.length)),
  "Usage: node verify.mjs ./dsh [/absolute/workspace SESSION_ID ...]",
);
assert.ok(
  sessionIds.every((id) => /^[a-zA-Z0-9_-]+$/.test(id)),
  "Invalid session ID",
);
const scratch = await mkdtemp(path.join(os.tmpdir(), "paseo-dsh-replay-test-"));
const sourceHome = example
  ? path.join(scratch, "fixture-home")
  : process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
const sourceCwd = example ? path.join(scratch, "project") : configuredCwd;
function transcriptPath(id) {
  return path.join(
    "sessions",
    "--" + sourceCwd.replace(/^\/+/, "").replaceAll("/", "-") + "--",
    id,
    "session.v4.jsonl.zstd",
  );
}

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function connect(home = scratch) {
  const child = spawn(command, ["--profile", "acp"], {
    env: { ...process.env, DSH_HOME: home },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map();
  const updates = [];
  let buffer = "";
  let nextId = 0;
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-2000);
  });
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      if (message.method === "session/update") updates.push(message.params);
      if (message.id !== undefined && pending.has(message.id)) {
        const waiter = pending.get(message.id);
        pending.delete(message.id);
        clearTimeout(waiter.timeout);
        if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
        else waiter.resolve(message.result);
      }
    }
  });
  const exit = new Promise((resolve) =>
    child.once("exit", (code) => {
      for (const waiter of pending.values()) {
        clearTimeout(waiter.timeout);
        waiter.reject(new Error(`ACP process exited (${code}): ${stderr}`));
      }
      pending.clear();
      resolve(code);
    }),
  );
  function request(method, params) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out: ${stderr}`));
      }, 40000);
      pending.set(id, { resolve, reject, timeout });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  async function close() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill("SIGTERM"), 5000);
    await exit;
    clearTimeout(timer);
  }
  return { request, updates, close };
}

function verifyEvents(rows, updates) {
  const expectedUsers = rows.filter(
    (row) => row.type === "user/message" && row.data.source.kind === "user",
  );
  const expectedUserText = expectedUsers.flatMap((row) =>
    row.data.content
      .filter((block) => block.type === "text" && block.text.length)
      .map((block) => [row.data.id, block.text]),
  );
  const actualUserText = updates
    .filter((item) => item.sessionUpdate === "user_message_chunk" && item.content.type === "text")
    .map((item) => [item.messageId, item.content.text]);
  assert.equal(
    digest(actualUserText),
    digest(expectedUserText),
    "Original user messages must be restored exactly; injected context must be excluded",
  );
  for (const [blockType, updateType] of [
    ["text", "agent_message_chunk"],
    ["reasoning", "agent_thought_chunk"],
  ]) {
    const expected = rows
      .filter((row) => row.type === "assistant/message")
      .flatMap((row) =>
        row.data.message.content
          .filter((block) => block.type === blockType && block.text.length)
          .map((block) => [row.data.message.id, block.text]),
      );
    const actual = updates
      .filter((item) => item.sessionUpdate === updateType && item.content.type === "text")
      .map((item) => [item.messageId, item.content.text]);
    assert.equal(digest(actual), digest(expected), `${updateType} must be restored exactly`);
  }
  for (const [recordType, updateType] of [
    ["tool/call", "tool_call"],
    ["tool/result", "tool_call_update"],
  ]) {
    const expected = rows
      .filter((row) => row.type === recordType)
      .map((row) => row.data.callId ?? row.data.message.toolCallId);
    const actual = updates
      .filter((item) => item.sessionUpdate === updateType)
      .map((item) => item.toolCallId);
    assert.equal(
      digest(actual),
      digest(expected),
      `${updateType} must retain tool identities and order`,
    );
  }
}

async function createExample() {
  await mkdir(sourceCwd);
  await mkdir(sourceHome);
  const client = await connect(sourceHome);
  try {
    await client.request("initialize", { protocolVersion: 1, clientCapabilities: {} });
    const { sessionId } = await client.request("session/new", { cwd: sourceCwd, mcpServers: [] });
    await client.request("session/close", { sessionId });
    const file = path.join(sourceHome, transcriptPath(sessionId));
    const lines = zstdDecompressSync(await readFile(file))
      .toString()
      .trim()
      .split("\n");
    const last = JSON.parse(lines.at(-1));
    const user = {
      type: "user/message",
      seq: last.seq + 1,
      time: last.time,
      surfaceOp: "append",
      data: {
        id: "example-note",
        role: "user",
        source: { kind: "user" },
        content: [{ type: "text", text: "Example note" }],
      },
    };
    await appendFile(file, zstdCompressSync(Buffer.from(JSON.stringify(user) + "\n")));
    return sessionId;
  } finally {
    await client.close();
  }
}

const originals = [];
try {
  if (example) sessionIds.push(await createExample());
  for (const sessionId of sessionIds) {
    const relative = transcriptPath(sessionId);
    const source = path.join(sourceHome, relative);
    const bytes = await readFile(source);
    const rows = zstdDecompressSync(bytes).toString().trim().split("\n").map(JSON.parse);
    const destination = path.join(scratch, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
    originals.push({ source, hash: digest(bytes), rows, sessionId });
  }

  for (let pass = 1; pass <= 2; pass++) {
    const client = await connect();
    try {
      const init = await client.request("initialize", {
        protocolVersion: 1,
        clientInfo: { name: "paseo-local-history-verification", version: "1.0.0" },
        clientCapabilities: {},
      });
      assert.equal(init.agentCapabilities.loadSession, true, "loadSession must be advertised");
      for (const [index, original] of originals.entries()) {
        const params = { sessionId: original.sessionId, cwd: sourceCwd, mcpServers: [] };
        client.updates.length = 0;
        await client.request("session/load", params);
        assert.ok(client.updates.every((entry) => entry.sessionId === params.sessionId));
        const updates = client.updates.map((entry) => entry.update);
        verifyEvents(original.rows, updates);
        console.log(
          JSON.stringify({
            pass,
            session: index + 1,
            counts: Object.fromEntries(
              [...new Set(updates.map((item) => item.sessionUpdate))].map((kind) => [
                kind,
                updates.filter((item) => item.sessionUpdate === kind).length,
              ]),
            ),
          }),
        );
        await client.request("session/close", { sessionId: params.sessionId });
        client.updates.length = 0;
        await client.request("session/resume", params);
        assert.equal(
          client.updates.filter((item) =>
            /message_chunk|thought_chunk|tool_call/.test(item.update.sessionUpdate),
          ).length,
          0,
          "Ordinary resume must retain its no-replay semantics",
        );
        await client.request("session/close", { sessionId: params.sessionId });
      }
      await assert.rejects(
        client.request("session/load", {
          sessionId: "missing-paseo-replay-test",
          cwd: sourceCwd,
          mcpServers: [],
        }),
        /not resumable/,
      );
    } finally {
      await client.close();
    }
  }
  for (const original of originals)
    assert.equal(
      digest(await readFile(original.source)),
      original.hash,
      "Production history files must remain unchanged",
    );
  console.log(
    "PASS: exact history across two fresh processes, resume unchanged, missing session fails, originals unchanged; no model prompts sent.",
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
