import { PARENT_AGENT_ID_LABEL } from "@getpaseo/protocol/agent-labels";
import { expect } from "@playwright/test";
import { test } from "../support/fixtures";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";
import {
  archiveFinishedSubagents,
  expectArchiveFinishedInProgress,
  expectArchiveFinishedRetry,
  expectManagedSubagentArchived,
  expectManagedSubagentUnarchived,
  expectSubagentRowGone,
  expectSubagentRowVisible,
  holdManagedSubagentArchiveRequest,
  openSubagentsTrack,
  rejectNextManagedSubagentArchiveRequest,
  seedParentWithSubagent,
  seedSubagent,
} from "../support/helpers/subagents";

test.describe("Archive finished subagents", () => {
  let workspace: SeededWorkspace;

  test.beforeAll(async () => {
    workspace = await seedWorkspace({ repoPrefix: "archive-finished-subagents-" });
  });

  test.afterAll(async () => {
    await workspace?.cleanup();
  });

  test("keeps an idle child's active subtree working and out of Archive finished", async ({
    page,
  }, testInfo) => {
    const agents = await seedParentWithSubagent(workspace, {
      parentTitle: "Active subtree parent",
      childTitle: "Idle child with delegated work",
    });
    const sibling = await seedSubagent(workspace, {
      parentId: agents.parent.id,
      title: "Finished sibling",
    });
    const grandchild = await workspace.client.createAgent({
      provider: "mock",
      cwd: workspace.repoPath,
      workspaceId: workspace.workspaceId,
      title: "Running grandchild",
      modeId: "load-test",
      model: "five-minute-stream",
      initialPrompt: "stay running",
      labels: { [PARENT_AGENT_ID_LABEL]: agents.child.id },
    });
    await workspace.client.waitForAgentUpsert(grandchild.id, (agent) => agent.status === "running");
    await openAgentRoute(page, { workspaceId: agents.workspaceId, agentId: agents.parent.id });
    const pill = page.getByTestId("subagents-track-header");
    await expect(pill).toHaveAttribute("aria-label", "1 working");
    const parentTab = page.getByTestId(`workspace-tab-agent_${agents.parent.id}`);
    await expect(parentTab.getByRole("progressbar", { name: "Agent running" })).toBeVisible();
    await openSubagentsTrack(page);
    const childRow = page.getByTestId(`subagents-track-row-${agents.child.id}`);
    await expect(childRow.getByRole("progressbar", { name: "Agent running" })).toBeVisible();
    const screenshotPath = testInfo.outputPath("active-descendant-track-and-tab.png");
    await page.screenshot({ path: screenshotPath });
    await testInfo.attach("active-descendant-track-and-tab", {
      path: screenshotPath,
      contentType: "image/png",
    });
    await archiveFinishedSubagents(page);
    await expectManagedSubagentArchived(workspace, sibling.id);
    await expectManagedSubagentUnarchived(workspace, agents.child.id);
    await expectManagedSubagentUnarchived(workspace, grandchild.id);
    await expectSubagentRowVisible(page, agents.child.id);
    await expect(page.getByTestId("subagents-track-archive-finished")).toHaveCount(0);
    await workspace.client.cancelAgent(grandchild.id);
    await workspace.client.waitForAgentUpsert(grandchild.id, (agent) => agent.status === "idle");
    await expect(pill).toHaveAttribute("aria-label", "1 subagent");
    await expect(parentTab.getByRole("progressbar", { name: "Agent running" })).toHaveCount(0);
    await expect(childRow.getByRole("progressbar", { name: "Agent running" })).toHaveCount(0);
    await archiveFinishedSubagents(page);
    await expectManagedSubagentArchived(workspace, agents.child.id);
    await expectManagedSubagentArchived(workspace, grandchild.id);
  });

  test("archives a finished managed child from the track", async ({ page }) => {
    const agents = await seedParentWithSubagent(workspace, {
      parentTitle: "Archive parent",
      childTitle: "Finished child",
    });
    await workspace.client.waitForAgentUpsert(
      agents.child.id,
      (snapshot) => snapshot.status === "idle",
    );

    const archiveGate = await holdManagedSubagentArchiveRequest(page, agents.child.id);
    await openAgentRoute(page, { workspaceId: agents.workspaceId, agentId: agents.parent.id });
    await openSubagentsTrack(page);
    await expectSubagentRowVisible(page, agents.child.id);

    await archiveFinishedSubagents(page);
    await archiveGate.waitForRequest();

    await expectSubagentRowGone(page, agents.child.id);
    await expectArchiveFinishedInProgress(page, 0, 1);
    await expectManagedSubagentUnarchived(workspace, agents.child.id);
    archiveGate.release();
    await expectManagedSubagentArchived(workspace, agents.child.id);
  });

  test("restores a failed child and retries the archive", async ({ page }) => {
    const agents = await seedParentWithSubagent(workspace, {
      parentTitle: "Retry parent",
      childTitle: "Retry child",
    });
    await workspace.client.waitForAgentUpsert(
      agents.child.id,
      (snapshot) => snapshot.status === "idle",
    );

    const rejection = await rejectNextManagedSubagentArchiveRequest(page, agents.child.id);
    await openAgentRoute(page, { workspaceId: agents.workspaceId, agentId: agents.parent.id });
    await openSubagentsTrack(page);
    await expectSubagentRowVisible(page, agents.child.id);

    await archiveFinishedSubagents(page);
    await rejection.waitForRejection();

    await expectSubagentRowVisible(page, agents.child.id);
    await expectArchiveFinishedRetry(page, 1, 1);
    await archiveFinishedSubagents(page);

    await expectSubagentRowGone(page, agents.child.id);
    await expectManagedSubagentArchived(workspace, agents.child.id);
  });
});
