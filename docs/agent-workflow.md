# Agent workflow

Use this workflow for non-trivial feature work. It combines the Superpowers phases with Paseo's repository contracts. Once Superpowers is installed for the coding agent, the workflow is selected automatically; you do not need to type a command for every feature.

## Choose the flow

- A small bug fix or one-file change can use the normal agent flow. Keep the PR review and QA checklist.
- A feature that changes behavior, crosses packages, or adds a new user workflow automatically uses `/paseo-feature`.
- A completed branch automatically uses `/paseo-pr-review` before the PR is ready for merge.
- A protocol, permission, persistence, lifecycle, performance, or cross-platform change gets an independent review in a fresh context.

Do not run the full feature flow for every edit. The extra gates are for changes where a wrong design is expensive to undo.

## Feature phases

### 1. Explore

Read the root instructions, list `docs/`, and open the docs that own the affected area. Inspect the existing implementation, callers, tests, and recent history before proposing a design.

State the user-visible behavior, affected packages, constraints, and open questions. Do not write product code during this phase.

### 2. Design

Present the behavior and two or three viable approaches with their trade-offs. Include:

- the user journey and acceptance criteria;
- the state, data, and protocol changes;
- failure and recovery behavior;
- platform and provider impact;
- tests and QA evidence;
- non-goals and decisions that need approval.

Wait for approval before implementation. Store durable architecture decisions in the owning doc. Keep feature-specific design in the PR description or a temporary plan unless it needs to become project knowledge.

### 3. Plan

Break the approved design into small vertical slices. Each slice names the files, behavior, test, and verification command. Prefer the smallest change that proves the behavior end to end.

Use the existing TDD guidance in [testing.md](testing.md). Do not write a large imagined test suite before the implementation shape is known.

### 4. Implement

Work one slice at a time. Before editing a slice, restate its expected result. After editing it, run the narrowest meaningful test and read the complete output. Keep protocol changes backward-compatible and follow the package-specific docs.

Do not expand scope when a nearby cleanup appears. Record a follow-up instead.

### 5. Verify

Run the checks required by the affected packages. Follow [qa.md](qa.md) for platform coverage, UI evidence, real dependencies, and regression coverage. Report what was actually run and what remains untested.

For UI changes, use the real browser or device harness where the change can fail. For daemon or provider changes, exercise the real boundary or an existing integration harness.

### 6. Review and teach-back

Run `/paseo-pr-review` automatically in a fresh context with the PR description, design, diff, and relevant docs. Review findings must cite evidence and a file or design location. The reviewer does not edit code. Use the slash command only to force or rerun the review.

After the findings, the reviewer asks one understanding question at a time. Answer each question before the next one. The final report records unclear behavior, accepted risks, and the merge recommendation.

## Review focus

Reviewers check these in order:

1. User-visible behavior and acceptance criteria.
2. Data ownership, lifecycle, failure recovery, and concurrency.
3. Protocol compatibility and capability gating.
4. Platform, provider, permission, and security boundaries.
5. Performance and resource teardown on hot paths.
6. Tests, QA evidence, and missing scenarios.

Style comments are observations unless they hide a correctness or maintenance problem. Do not report a preference as a blocker.

## Merge gate

Merge requires all of the following:

- design intent and non-goals are recorded;
- the required checks and QA evidence are complete;
- independent review findings are resolved or explicitly accepted;
- the author can explain the changed behavior and its failure modes;
- required CI checks and repository protections pass.

Skills guide the conversation. CI, branch protection, and human approval enforce the merge boundary.

## Upstream Superpowers

When the upstream Superpowers plugin is available, use its `brainstorming`, `writing-plans`, `executing-plans`, `requesting-code-review`, and `finishing-a-development-branch` skills for the matching phases. Keep this document as the Paseo-specific overlay: it owns the repository docs, compatibility rules, platform matrix, and QA evidence bar.
