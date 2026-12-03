---
name: paseo-feature
description: Automatically develop a non-trivial Paseo feature through design approval, a small vertical-slice plan, implementation, verification, independent review, and a final understanding check. Use when a conversation starts a new feature or cross-package behavior change; do not wait for a slash command.
user-invocable: true
argument-hint: "<feature request>"
---

# Paseo feature workflow

Run the feature workflow in `docs/agent-workflow.md`. This is a Paseo-specific overlay for the Superpowers methodology.

## Before changing code

1. Read `AGENTS.md` and `docs/`.
2. Select the docs that own the affected behavior. Read protocol, routing, platform, provider, performance, or security docs when the change touches those areas.
3. Inspect the current implementation, callers, tests, and recent history.
4. Classify the request as a small fix, a normal feature, or a high-risk cross-cutting change. Use this workflow for normal and high-risk features.

Present:

- the user-visible behavior and acceptance criteria;
- the files and packages likely to change;
- two or three approaches and their trade-offs;
- failure recovery, compatibility, platform, and provider implications;
- tests and QA evidence;
- non-goals and open decisions.

Stop and wait for the user's design approval. Do not write product code before approval.

## Plan and implement

After approval, write a short plan with vertical slices. Every slice must name:

- the behavior it proves;
- the files it may change;
- the test or evidence it adds;
- the verification command;
- the condition that marks it complete.

Implement one slice at a time. Follow `docs/testing.md`, use real boundaries where the repository has a harness, and run the narrowest meaningful checks after each slice. Do not broaden scope to include unrelated cleanup.

Before declaring the feature complete, run the checks required by `docs/qa.md` and record actual evidence. For UI changes, cover every affected platform that can be exercised and include screenshots or video when the PR requires them.

## Review and teach-back

Invoke `$paseo-pr-review` in a fresh context after implementation. Pass the PR description or design, the diff, and the relevant docs. Review-only means no edits, commits, pushes, or merge actions.

The review must:

1. explain the intended behavior and the actual data/control flow;
2. compare the implementation with the design and acceptance criteria;
3. report only evidence-backed findings with severity and file/line or design references;
4. identify missing tests, QA gaps, and residual risks;
5. ask one understanding question at a time and wait for the answer;
6. finish with a merge recommendation and unresolved decisions.

Do not treat passing tests as proof that the design is correct. Do not fix findings until the user explicitly asks for fixes.
