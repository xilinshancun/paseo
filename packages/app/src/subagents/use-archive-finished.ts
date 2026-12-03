import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useArchiveAgent } from "@/hooks/use-archive-agent";
import { useSessionStore } from "@/stores/session-store";
import {
  createArchiveFinishedSubagents,
  type ArchiveFinishedOutcome,
  type ArchiveFinishedState,
  type ArchiveFinishedSubagents,
} from "./archive-finished";
import { hydrateProviderSubagents, useProviderSubagentStore } from "./provider-store";
import type { SubagentRow } from "./select";
import { getSubagentActivity, managedSubtreeIds } from "./activity";

const EMPTY_PENDING_ARCHIVE_IDS = new Set<string>();

export type { ArchiveFinishedStatus } from "./archive-finished";

export interface UseArchiveFinishedSubagentsInput {
  serverId: string;
  parentAgentId: string;
  rows: readonly SubagentRow[];
}

export interface ArchiveFinishedSubagentsCapability extends ArchiveFinishedState {
  archiveFinished: () => Promise<ArchiveFinishedOutcome>;
}

export function useArchiveFinishedSubagents({
  serverId,
  parentAgentId,
  rows,
}: UseArchiveFinishedSubagentsInput): ArchiveFinishedSubagentsCapability {
  const { archiveAgent } = useArchiveAgent();
  const archiveFinished = useMemo<ArchiveFinishedSubagents>(
    () =>
      createArchiveFinishedSubagents([], {
        parentAgentId,
        hydrateActivity: async () => {
          const session = useSessionStore.getState().sessions[serverId];
          if (!session?.client || session.serverInfo?.features?.providerSubagents !== true) return;
          const activity = getSubagentActivity({
            serverId,
            agents: session.agents,
            descriptors: useProviderSubagentStore.getState().descriptors,
            hiddenFromTrack: useProviderSubagentStore.getState().hiddenFromTrack,
            pendingArchiveIds: EMPTY_PENDING_ARCHIVE_IDS,
            supported: true,
            nestingSupported: session.serverInfo.features.providerSubagentNesting === true,
          });
          await hydrateProviderSubagents(
            session.client,
            serverId,
            managedSubtreeIds(activity, parentAgentId),
          );
        },
        getManagedSubagent: (id) => {
          const session = useSessionStore.getState().sessions[serverId];
          const agent = session?.agents.get(id);
          if (!agent) return undefined;
          const activity = getSubagentActivity({
            serverId,
            agents: session.agents,
            descriptors: useProviderSubagentStore.getState().descriptors,
            hiddenFromTrack: useProviderSubagentStore.getState().hiddenFromTrack,
            pendingArchiveIds: EMPTY_PENDING_ARCHIVE_IDS,
            supported: session.serverInfo?.features?.providerSubagents === true,
            nestingSupported: session.serverInfo?.features?.providerSubagentNesting === true,
          });
          return { ...agent, hasActiveDescendants: activity.managed.has(id) };
        },
        archiveManagedSubagent: (id) => archiveAgent({ serverId, agentId: id }),
        dismissProviderSubagents: (ids) => {
          useProviderSubagentStore.getState().hideFromTrack(serverId, parentAgentId, ids);
        },
      }),
    [archiveAgent, parentAgentId, serverId],
  );
  const state = useSyncExternalStore(
    archiveFinished.subscribe,
    archiveFinished.getState,
    archiveFinished.getState,
  );

  useEffect(() => {
    archiveFinished.setRows(rows);
  }, [archiveFinished, rows]);

  return { ...state, archiveFinished: archiveFinished.archiveFinished };
}
