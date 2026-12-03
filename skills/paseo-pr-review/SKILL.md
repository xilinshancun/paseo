---
name: paseo-pr-review
description: Automatically review a completed Paseo PR or branch against its design, acceptance criteria, repository docs, and QA evidence. Read-only. After findings, ask one understanding question at a time and wait for each answer.
user-invocable: true
argument-hint: "[PR URL, branch, or commit range]"
---

# Paseo PR review

This is a read-only review. Do not edit files, apply fixes, commit, push, post GitHub comments, or merge unless the user explicitly asks in a later request.

## Establish the review scope

Resolve the exact commits under review and the target branch. Read:

- the PR description, linked issue, design, and non-goals;
- the changed files and their callers and callees;
- the owning docs in `docs/`;
- the relevant tests and the commands actually run;
- `AGENTS.md`, package instructions, and repository conventions.

If the scope or design is missing, ask one short question before reviewing. Do not invent requirements.

## Review order

1. Restate the intended user-visible behavior and acceptance criteria in plain language.
2. Trace the changed behavior through state, data, protocol, lifecycle, and error paths.
3. Compare the implementation with the design. Call out deliberate deviations and unrecorded decisions.
4. Check protocol compatibility, capability gates, platform/provider boundaries, permissions, teardown, and hot-path performance when applicable.
5. Check tests and QA evidence against the behavior that can actually fail. A green typecheck or lint run is not a behavioral test.

Report findings first, ordered by severity. Each finding must contain:

- severity: blocker, high, medium, or low;
- the exact file/line or design section;
- the trigger or affected scenario;
- the concrete impact;
- the evidence that proves it;
- a focused fix or test direction.

Do not report style preferences as blockers. If there are no findings, say so and list residual risks and unverified areas.

## Teach-back

After presenting findings, ask the user one question at a time. Questions must test understanding of the changed behavior, invariants, failure handling, or design trade-offs. Cite the relevant file, line, test, or design section. Wait for the user's answer before asking the next question.

When the answer is wrong or incomplete, explain the correction from repository evidence and mark that topic as unresolved until the user can restate it accurately. Do not continue to fixes during this phase.

Finish with:

```text
Review verdict: merge / merge after changes / do not merge
Confirmed findings: ...
Open design decisions: ...
QA and verification gaps: ...
Teach-back topics still unclear: ...
```
