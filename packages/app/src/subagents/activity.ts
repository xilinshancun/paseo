import type { ProviderSubagentDescriptorPayload } from "@getpaseo/protocol/messages";
import type { Agent } from "@/stores/session-store";

export function providerSubagentKey(
  serverId: string,
  parentAgentId: string,
  subagentId: string,
): string {
  return `${serverId}\0${parentAgentId}\0${subagentId}`;
}

/** Each ancestor is visited once, including malformed cycles. */
function activeAncestors(
  parents: ReadonlyMap<string, string | null>,
  active: readonly string[],
): Set<string> {
  const ancestors = new Set<string>();
  for (const id of active) {
    let parent = parents.get(id);
    while (parent && parents.has(parent) && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = parents.get(parent);
    }
  }
  return ancestors;
}

export function providerRunningDescendants(
  descriptors: ReadonlyMap<string, ProviderSubagentDescriptorPayload>,
): Set<string> {
  const parents = new Map<string, string | null>();
  const running: string[] = [];
  for (const [key, descriptor] of descriptors) {
    const prefix = key.slice(0, key.lastIndexOf("\0") + 1);
    parents.set(
      key,
      descriptor.parentSubagentId ? `${prefix}${descriptor.parentSubagentId}` : null,
    );
    if (descriptor.status === "running") running.push(key);
  }
  return activeAncestors(parents, running);
}

interface SubagentActivityStatusInput {
  status: Agent["status"];
  isSelfActive: boolean;
  hasActiveDescendants: boolean;
}

export function subagentActivityStatus({
  status,
  isSelfActive,
  hasActiveDescendants,
}: SubagentActivityStatusInput): Agent["status"] {
  if (isSelfActive) return "running";
  if (status === "error") return "error";
  return hasActiveDescendants ? "running" : status;
}

export interface SubagentActivityInput {
  serverId: string;
  agents: ReadonlyMap<string, Agent> | undefined;
  descriptors: ReadonlyMap<string, ProviderSubagentDescriptorPayload>;
  hiddenFromTrack: ReadonlySet<string>;
  pendingArchiveIds: ReadonlySet<string>;
  supported: boolean;
  nestingSupported: boolean;
}

export interface SubagentActivity {
  managed: ReadonlySet<string>;
  provider: ReadonlySet<string>;
  children: ReadonlyMap<string, readonly string[]>;
}

const EMPTY_AGENTS = new Map<string, Agent>();

// Track and tab consumers share one index. Timeline-only updates never rebuild it.
const cachedActivity = new Map<
  string,
  { input: SubagentActivityInput; activity: SubagentActivity }
>();

function sameActivitySources(left: SubagentActivityInput, right: SubagentActivityInput): boolean {
  return (
    left.agents === right.agents &&
    left.descriptors === right.descriptors &&
    left.hiddenFromTrack === right.hiddenFromTrack &&
    left.pendingArchiveIds === right.pendingArchiveIds &&
    left.supported === right.supported &&
    left.nestingSupported === right.nestingSupported
  );
}

export function getSubagentActivity(input: SubagentActivityInput): SubagentActivity {
  const previous = cachedActivity.get(input.serverId);
  if (previous && sameActivitySources(previous.input, input)) return previous.activity;

  const activity = deriveSubagentActivity(input);
  cachedActivity.set(input.serverId, {
    input: {
      serverId: input.serverId,
      agents: input.agents,
      descriptors: input.descriptors,
      hiddenFromTrack: input.hiddenFromTrack,
      pendingArchiveIds: input.pendingArchiveIds,
      supported: input.supported,
      nestingSupported: input.nestingSupported,
    },
    activity,
  });
  return activity;
}

function deriveSubagentActivity(input: SubagentActivityInput): SubagentActivity {
  const parents = new Map<string, string | null>();
  const children = new Map<string, string[]>();
  const active: string[] = [];
  const agents = input.agents ?? EMPTY_AGENTS;
  for (const agent of agents.values()) {
    if (agent.archivedAt || input.pendingArchiveIds.has(agent.id)) continue;
    const key = `managed\0${agent.id}`;
    parents.set(key, agent.parentAgentId ? `managed\0${agent.parentAgentId}` : null);
    if (agent.turn.phase === "open" || agent.status === "initializing") active.push(key);
    if (agent.parentAgentId) {
      const siblings = children.get(agent.parentAgentId) ?? [];
      siblings.push(agent.id);
      children.set(agent.parentAgentId, siblings);
    }
  }
  if (input.supported) {
    const prefix = `${input.serverId}\0`;
    for (const [key, descriptor] of input.descriptors) {
      if (!key.startsWith(prefix) || input.hiddenFromTrack.has(key)) continue;
      const parent =
        input.nestingSupported && descriptor.parentSubagentId
          ? `provider\0${providerSubagentKey(
              input.serverId,
              descriptor.parentAgentId,
              descriptor.parentSubagentId,
            )}`
          : `managed\0${descriptor.parentAgentId}`;
      const nodeKey = `provider\0${key}`;
      parents.set(nodeKey, parent);
      if (descriptor.status === "running") active.push(nodeKey);
    }
  }
  const ancestors = activeAncestors(parents, active);
  const managed = new Set<string>();
  const provider = new Set<string>();
  for (const key of ancestors) {
    if (key.startsWith("managed\0")) managed.add(key.slice("managed\0".length));
    else provider.add(key.slice("provider\0".length));
  }
  return { managed, provider, children };
}

export function managedSubtreeIds(activity: SubagentActivity, parentAgentId: string): string[] {
  const ids = new Set([parentAgentId]);
  for (const id of ids) {
    for (const child of activity.children.get(id) ?? []) ids.add(child);
  }
  return [...ids];
}
