import { createHash } from "node:crypto";

// COMPAT(dsh-acp-history): added locally for DSH 0.2.1-rc.3 on 2026-11-12;
// review after 2027-01-01 and remove when the official bridge supplies session/load.
export const supportedHash = "9df25827fbf2ac7c0b168f22e5bea151153c1492ef118511be96688dc3039989";

const loadSession = `
        async loadSession(params, signal) {
            const response = await implementation.resumeSession(params, signal);
            try {
                // The native persistence reader owns v4 decoding and future-format refusal.
                const handle = await persistence.open(brandString(params.sessionId), "read", { signal });
                let events;
                try {
                    events = (await handle.read(0, Number.MAX_SAFE_INTEGER, { signal })).events;
                } finally {
                    await handle.close();
                }
                const record = requireSession(params.sessionId);
                for (const event of events) {
                    signal.throwIfAborted();
                    let updates = [];
                    if (event.type === "user/message" && event.data.source.kind === "user") {
                        for (const block of event.data.content) {
                            const content = await assistantBlockToAcp(ctx, block);
                            if (content !== undefined) updates.push({
                                sessionUpdate: "user_message_chunk",
                                messageId: event.data.id,
                                content,
                            });
                        }
                    } else if (event.type === "assistant/message") {
                        updates = await assistantUpdates(ctx, record.agent.session, event);
                    } else if (event.type === "tool/call") {
                        updates = [toolCallUpdate(event)];
                    } else if (event.type === "tool/result") {
                        updates = [await toolResultUpdate(ctx, event)];
                    }
                    for (const update of updates) {
                        await conn.notify(methods.client.session.update, { sessionId: params.sessionId, update });
                    }
                }
                return response;
            } catch (error) {
                await implementation.closeSession({ sessionId: params.sessionId });
                throw error;
            }
        },
`;

/** @param {string} source */
export function patchSource(source) {
  const hash = createHash("sha256").update(source).digest("hex");
  if (hash !== supportedHash) {
    throw new Error(
      "Paseo dsh history patch: the installed ACP module changed. Review this local patch before using the updated DSH; run the local manage script with rollback to restore the original provider command if needed.",
    );
  }
  return replaceOnce(
    replaceOnce(
      replaceOnce(source, "agentCapabilities: {", "agentCapabilities: { loadSession: true,"),
      "\t\tasync resumeSession(params, signal) {",
      loadSession + "\t\tasync resumeSession(params, signal) {",
    ),
    ".onRequest(methods.agent.session.resume,",
    ".onRequest(methods.agent.session.load, ({ params, signal }) => implementation.loadSession(params, signal)).onRequest(methods.agent.session.resume,",
  );
}

/** @param {string} source @param {string} anchor @param {string} replacement */
function replaceOnce(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw new Error("Unexpected DSH ACP patch anchor");
  return source.replace(anchor, replacement);
}
