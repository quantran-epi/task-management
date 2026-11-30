---
phase: quick
plan: 261130-hqp
status: active
owner: coordinator
scope: unified-ai-engine
created: 2026-11-30
---

# GOAL — Unified AI Engine

## Goal

One engine drives every AI flow in TaskMate. Three surfaces consume that single engine; none of them owns a separate runtime, prompt path, storage contract, or review standard. Outcome measured by objective gates below, not by how complete things feel.

## Surfaces

- **AI chat drawer** — a team with exactly one anonymous agent: `one anonymous agent`. Not a separate engine.
- **AI chat team** — many named agents plus leader, roster, and team transcript.
- **in-game modal** — the AI interaction opened from the office game surface.

All three use the same engine, the same capability set, and the same gates.

## Capabilities (full scope)

Ten capabilities, each a line. Full scope now — no v1/v2 split, no "làm sau", no simplified version.

1. agent-to-agent routing
2. agent-to-leader routing
3. tools
4. context compaction
5. reply
6. seen
7. queue-while-running
8. history/search
9. persistence
10. background lifecycle

## Parts

Work splits along the ten capabilities above. Each part covers one capability and one surface slice as needed; first wire the capability through all three surfaces, then close the part.

Every part ends with **cross-review toàn team**: every agent that participated in the part reviews the part's output. Cross-review means all participating agents together, not one reviewer standing in for the team. A part is not closed until that team cross-review is done and its findings are fixed.

After all parts are complete, the next gate is **3 consecutive zero-finding review passes**, counted separately: pass 1, pass 2, pass 3. Each pass must find zero findings. A pass with any finding resets the count; fix the finding, then restart review from pass 1. No self-approval, no merging of passes, no treating a fixed finding as if the pass were clean.

## Review gates

- Per part: cross-review toàn team, every participating agent, findings fixed before the part closes.
- After all parts: 3 consecutive zero-finding review passes, each pass counted and recorded separately. Any finding resets the sequence.
- Review evidence is the gate. "Looks done" is not evidence.

## UAT gate

**Automatic UAT with real data and real LLM. No human intervention.**

- Real data: actual app data, not fixtures, mocks, or hand-written samples.
- Real LLM: actual provider calls, not stubbed or simulated replies.
- No human intervention: no manual clicking, no manual approval, no human-written pass judgment. The run decides pass/fail on its own checks.
- Mock UAT, fixture UAT, or a human rubber-stamp does not satisfy this gate.

## Production-ready definition

Production ready means ALL of the following hold at once:

- All parts delivered.
- Cross-review toàn team completed for every part.
- 3 consecutive zero-finding review passes recorded, pass by pass.
- Automatic UAT passed with real data, real LLM, no human intervention.
- Targeted tests, typecheck, and lint clean. Project rule: no full `npm test` (over one hour).
- No push.
- No LLM credentials in the repository, in planning artifacts, in logs, or in commits.

Only when every condition is true may the work be confirmed production ready. Missing any one condition means not production ready.

## Non-negotiables

- Production ready before claiming done. No "xong" without the gate evidence.
- No push. Commit locally, coordinate delivery explicitly.
- No LLM credentials, API keys, tokens, passphrases, or secret values stored in the repo or in any planning artifact. Principles only; never literal values.
- Single engine across all three surfaces. No second engine for the drawer.
- Full ten-capability scope. No deferral, no v1/v2 narrowing, no simplified substitute.

## Baseline

Already done; do not rewrite their scope here:

- `.planning/quick/261130-hhd-phase-1-unified-engine-foundation-db-own/261130-hhd-PLAN.md` — Phase 1 foundation: one DB owner, post-condition chat row to log row in one transaction, `replyToId` normalization/validation, backup round-trip.
- `.planning/quick/261130-frt-implement-a-v2-acceptance-replytoid-and-/261130-frt-PLAN.md` — A+ v2 acceptance locked: atomic `chatMessages`/`teamMessages` dual-write, same-thread reply validation, backup rebuild of participants with seq/cursor normalization.

This artifact coordinates the engine above that baseline. It adds no implementation scope to either plan.
