---
title: Ticket List Page-Scoped Selection - Plan
type: fix
date: 2026-11-30
topic: ticket-list-page-selection
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# Ticket List Page-Scoped Selection - Plan

## Goal Capsule

- **Objective:** On every ticket list board, the tickets a developer sees ticked on the page in view are exactly the tickets that are selected, counted and written. No ticket is ever selected without being visible.
- **Product authority:** This Product Contract. The requirements and decisions below were settled with the developer who owns the boards.
- **Not in scope, handed over in the Appendix:** (A) writes refused as "changed in Jira" with the check on: the cause is confirmed and fix requirements B1–B4 are written, ready for their own implementation plan; (B) slow loading of the cleanup board: measured, no fix decided.
- **Open blockers:** None for this work.

---

## Product Contract

### Summary

Selection on every ticket list board (cleanup board, a list opened with a Copilot-proposed move, and the plain filter or JQL list) is limited to the page in view. Nothing starts selected, any page change clears the ticks, and Select all, the selected count and the Apply button all cover exactly that page.

### Problem Frame

A cleanup of 134 tickets opens with all 134 selected across three pages. The action line reads "Move 50 tickets to Done" next to "134 selected", and the heading reads "134 ticket(s), 134 selected". Both numbers are correct for what they measure, but nothing on screen says why they differ. The board already writes only the page in view, a choice recorded as KL27 in `docs/known-limitations.md` so that "nothing is written to tickets the developer has not seen on the page". The selection undermines that safety in three ways:

- Every page starts selected.
- "Select all" covers every page.
- After an Apply, the next tickets move up already selected.

The plain filter or JQL list goes further: its "Select all" also covers every page, and its Apply writes every selected ticket, including tickets on pages the developer never opened.

### Key Decisions

- **Selection belongs to the page in view.** The developer can tick only tickets on the current page. (session-settled: user-directed — chosen over applying every selected ticket across pages, over a cross-page apply guarded by a confirmation, and over only rewording the count and button: no ticket may be selected invisibly.) Governs R1, R6, R7, R8, R9.
- **Nothing selected by default.** (session-settled: user-directed — chosen over today's "every row starts selected" for cleanups and proposed moves: a write needs a deliberate tick on the visible page.) Governs R2, R4.
- **The rule covers every ticket list board.** (session-settled: user-directed — chosen over the cleanup board only and over only the two lists that already apply per page: one rule means no list can write to tickets the developer never saw.) Governs R1, R9.
- **A page change clears the selection.** (session-settled: user-directed — chosen over remembering ticks per page: what is visible is always all that is selected.) Governs R3, R4.
- **Refresh keeps ticks on tickets still on the page in view.** A re-read is not a page change, so ticks on tickets still shown survive, also when the board moves to the last page because its page no longer exists. (session-settled: user-directed — chosen over clearing on every Refresh and over clearing when a shrinking re-read moves the board to the last page.) Governs R5.
- **A restored board opens with nothing selected.** A board stored before this change, or restored after a restart, does not bring back a selection that may span pages. (session-settled: user-approved — proposed in the scoping synthesis over restoring the stored selection; the developer confirmed.) Governs R2.

### Requirements

**Selection scope**

- R1. On every ticket list board, only selectable tickets on the page in view can be selected. Blocked tickets stay unselectable, and subtasks keep following their parent.
- R2. A list opens with nothing selected. This holds for a cleanup, a list opened with a Copilot-proposed move, a list asked for again with a new proposed move, and a board restored from storage.
- R3. Any change of the page in view clears the selection: Next page, Previous page, and a sort change (which returns to page 1).
- R4. After an Apply, nothing is selected. Tickets that move up onto the page after a cleanup's moved tickets leave the query arrive unselected.
- R5. Refresh keeps the ticks of tickets that are still on the page in view after the re-read and drops all others. This holds when a shrinking list moves the board to the last page because its page no longer exists.

**Count and controls**

- R6. Select all selects every selectable ticket on the page in view; Select none clears the page.
- R7. The selected count on the action line and in the heading counts only selected tickets on the page in view. The total number of tickets in the list stays shown separately.
- R8. The number the Apply button names always equals the selected count shown.

**Apply**

- R9. Apply writes only selected tickets on the page in view, on every ticket list board. The plain filter or JQL list changes from writing across pages to writing one page at a time.
- R10. A stored selection that names tickets not on the page in view is never planned or written, even when the stored state still carries such keys.

**Documentation**

- R11. The user manual, the domain docs and the KL27 entry describe the page rule for all three lists. The note saying a board moves tickets a page at a time shows on every list, the cleanup board included.

### Acceptance Examples

- AE1. **Covers R2, R6, R7, R8.** Given a cleanup rule matching 134 tickets, when the board opens, then 0 are selected and Apply is disabled. When the developer presses Select all, then the count shows "50 selected", the heading still shows 134 tickets in total, and the button reads "Move 50 tickets to Done".
- AE2. **Covers R3.** Given 3 tickets ticked on page 1, when the developer opens page 2, then 0 are selected. When they return to page 1, then 0 are selected there too.
- AE3. **Covers R3.** Given ticks on page 2, when the developer sorts by a column, then the board shows page 1 with nothing selected.
- AE4. **Covers R4.** Given a cleanup with 50 tickets ticked on page 1, when Apply moves them and they leave the query, then the next 50 tickets fill page 1 with nothing selected and the count shows 0.
- AE5. **Covers R2.** Given Copilot opens a list with a proposed move, when the board shows, then the move is filled in, marked as proposed, and no row is ticked.
- AE6. **Covers R6, R9.** Given a plain filter list of 120 tickets, when the developer presses Select all on page 1 and applies a field change, then exactly the 50 tickets of page 1 are written, and pages 2 and 3 are untouched.
- AE7. **Covers R5.** Given 5 tickets ticked on page 1, when Refresh finds that one of them left the query, then the 4 still on page 1 stay ticked.
- AE8. **Covers R2, R10.** Given a board stored before this change with every ticket selected, when it is restored, then nothing is selected and Apply is disabled.

### Success Criteria

- On every ticket list board, the selected count, the heading's selected number and the Apply button's number are always the same, and Apply attempts to write exactly those tickets. A ticket that Jira refuses or fails to write is reported as not written and does not count against this criterion; the refused-writes bug in Appendix A is such a case.

### Scope Boundaries

- Applying across several pages in one run, with or without a confirmation, is deferred. KL27 stays a known limitation and now covers all three lists.
- Remembering ticks per page is rejected per the Key Decisions.
- A page size other than 50, and a "select the whole list" control, are out of scope.
- The refused-writes bug and the slow loading are separate work; see Appendix A and B.

### Dependencies / Assumptions

- The board's session state carries the page in view, the selection and the results, and an update that changes the stored format can rebuild a board from its stored recipe (`revalidate`). The planner decides whether R2's restore rule needs a stored-format bump.

### Outstanding Questions

**Deferred to Planning**

- Whether the selection is stored as "these keys on this page" or keeps its current all-but/only shape restricted to the page; R1, R3 and R10 govern the outcome, not the shape.
- The exact wording of the count and heading. Any wording passes R7 and R8 as long as it never shows a selected number above the page's ticks.

### Sources / Research

- `src/boards/ticketList/kind.ts`: `selectedRows` (a cleanup, or a list opened with a proposed status move, writes the page, because `isCleanup` follows the rule source or the cleanup column set; every other list, a proposed field change included, writes every selected row), `view` (`selectedCount` counts every page), `applyButton`, `initialWorking` (cleanup and proposed move start with `{ mode: 'all' }`), `reopen` (a new proposed move selects all), `reduce` cases `page`, `select`, `select-all`, `select-none`, sort, `reconcile` (refresh keeps keys still in the list), and `apply` (a cleanup keeps its selection after Apply so the next tickets arrive selected).
- `board-pages/ticket-list/page.js`: the action-line count, the heading "N ticket(s), M selected", Select all/none, and the page-at-a-time note shown only when `pageOnly && !cleanup`.
- `docs/known-limitations.md` KL27; `docs/manual/boards.md` (ticket list and Cleanup sections, "every row selected" for proposed moves, "still selected" after Apply); `docs/jira-flows.md` (cleanup Apply paragraph); `docs/manual/jira-templates-and-cleanup-rules.md`; `CONCEPTS.md` "Cleanup board".
- Tests to extend: `src/test/ticketListBoard.test.ts`, `src/test/ticketListCleanup.test.ts`.
- Prior plans: `docs/plans/2026-11-14-1257-feat-ticket-list-parity-and-step1-removal-plan.md` (KTD6, the page in view as working state), `docs/plans/2026-11-27-1422-feat-cleanup-board-apply-flow-plan.md`.

---

<!-- ce-section: work-relationships -->
## How This Work Fits Together

This plan covers page-scoped selection on the ticket list boards. The breakdown below is the current understanding, not a committed roadmap.

- Appendix A, refused writes with the check on: a bug in the same board's `apply`. The cause is confirmed and B1–B4 define the fix, so it can be planned and shipped independently. It is the more urgent of the two, because with the check on no cleanup can write at all.
  - It shares `apply` in `src/boards/ticketList/kind.ts` and its tests with this plan. Whichever lands second rebases onto the first.
- Appendix B, slow loading: measured, nothing decided. It needs per-page timing and a choice by the developer before it can be planned. Its direction 4 would interact with A's B2.

---

## Appendix

Two further findings on the same boards. Neither is part of this plan's requirements; each is ready to be planned on its own. Everything below is reproducible from `main`. The measurements came from a throwaway instrumented build that is not in the repository.

**Target environment for both.** The lowest Jira version to support is Jira Data Center 11.3. On Data Center the board's search is `GET /rest/api/2/search` and the single-ticket read is `GET /rest/api/2/issue/{key}`.

### A. Writes refused as "changed in Jira" with the check on (bug, cause confirmed)

**Symptom.** A cleanup Apply with "Check each ticket before writing" on refused every ticket with "changed in Jira since the board read it". Nothing was written, and the board was never marked out of date. A subtask was refused because its parent was not moved.

**Cause (confirmed on Jira Data Center, 2026-11-30).** The two reads report `updated` at different precision. On one ticket that had not changed for two weeks:

| Read | `updated` |
| --- | --- |
| Search (the board's reading) | `2026-11-13T21:15:36.000+0100` |
| Single ticket (Apply's check) | `2026-11-13T21:15:36.063+0100` |
| Search again, right after the refusal | `2026-11-13T21:15:36.000+0100` |

The search cuts the time to whole seconds; the single-ticket read keeps the milliseconds. `sameUpdatedTime` (`src/utils/updatedTime.ts`) compares instants exactly, so every ticket whose real time has milliseconds other than `.000` is refused. Two searches always agree, so the background check never marks the board out of date.

**Code path.**

1. The reading stores each row's `updated` from a search: `search` in `src/boards/ticketList/jiraDeps.ts` → `TicketService.searchTicketsRaw`.
2. `plan`/`planCleanup` in `src/boards/ticketList/kind.ts` copy it into each target.
3. With the check on, `apply` → `verified` → `deps.readTicket` (`jiraDeps.ts`, which calls `JiraApiClient.getIssue`, the single-ticket read) → `sameUpdatedTime`. A mismatch logs a warn line with `{ key, stored, current }` and refuses.
4. After a write, `writeOne` stores the time read back through `readTicket` as the board's own write (`results[key].updated`).
5. The background check (`reconcile` → `differences` in `kind.ts`) compares search with search, and uses `results[key].updated` to recognise the board's own writes.

**Second symptom, same cause (from the code, not observed yet).** Step 4 stores a time with milliseconds, and step 5 compares it with a search time in whole seconds. So a ticket the board wrote that stays in the list (a field change, or a move on a plain list) counts as changed by someone else, and the board marks itself out of date after its own Apply. A cleanup move mostly hides this, because a moved ticket leaves the rule's list.

**Pattern to follow.** The import board already compares like with like: `updatedTimes` in `src/boards/import/jiraDeps.ts` reads the current times through search (`searchTicketsRaw` with `['updated']`).

**Fix requirements.**

- B1. The check before a write, and the read after it, get `updated` through a search, as the board's reading does, so both sides have the same precision. The comparison stays exact. Do not loosen `sameUpdatedTime` to whole seconds, because that would let a change within the same second through.
- B2. A ticket the board wrote is recognised as its own write at the next check (the second symptom).
- B3. A test reproduces the observed strings and fails on current `main`: the board's search returns `….000+0100`, a single-ticket read returns `….063+0100`, the check is on, and the ticket is written, not refused. A second test covers B2. Tests: `src/test/ticketListBoard.test.ts`, `src/test/ticketListCleanup.test.ts`.
- B4. The check still refuses a ticket whose search time changed after the board read it.

**Open for planning.**

- Search each target on its own (`key = "<KEY>"`, as close to its write as now) or read a batch before the run (fewer calls, but a longer gap between check and write).
- Whether a search can lag behind a write (Jira's index), which matters for the read after a write in B2. Check on a Data Center 11.3 instance before choosing.
- `readTicket` also returns the status, which a move does not use, so it can probably be replaced entirely. Confirm before removing it.
- Optional, for the developer to decide: show the refusal's reason on the board (for example both times), so a report no longer depends on the output channel.

### B. The cleanup board loads slowly (measured, nothing decided)

**Measured (Jira Data Center, 2026-11-30)**, two readings of cleanup boards:

| Reading | Total | Search calls | Search time | Slowest search | Everything else |
| --- | --- | --- | --- | --- | --- |
| 1 row | 1.3 s | 2 | 1.14 s | 0.99 s (1 page, 1 row) | about 0.2 s (field list 0.2 s; workflow and done statuses from the cache, a few ms) |
| 151 rows (148 parents + subtasks) | 5.0 s | 3 | 4.96 s | 4.30 s (2 pages of 100, 148 rows) | about 0.04 s |

- **Established:** almost all the time is spent in the search calls, and the rule's multi-page search dominates the slow reading. Workflow discovery did not run, because the workflows came from the cache.
- **Not established:** a fixed cost per request (a one-row search took 0.99 s, but calls ranged from under 0.2 s to 4.3 s); how the 4.30 s splits between its two pages; how the time splits between the network, Jira's query and the response size; and whether it varies for the same board (the two readings had different row counts and may come from different rules).

**What one reading does, in order** (`readCleanup` in `src/boards/ticketList/kind.ts`; calls in `src/boards/ticketList/jiraDeps.ts`). Every step waits for the one before it.

1. `extraColumns`: Jira's field list, once per window, when extra columns are configured.
2. The rule's search: up to 300 tickets (`MAX_LIST_ROWS`), 100 per request (`PAGE_SIZE` in `jiraDeps.ts`), one request after another. The query always has `status != …` and `resolution is EMPTY`. Depending on the rule, it also has `fixVersion in releasedVersions()`/`unreleasedVersions()` and the rule's own JQL.
3. When the rule closes subtasks: one search per 100 parents (`parent in (…)`), each up to 1,500 rows (`MAX_SUBTASK_ROWS`), paged the same way.
4. `workflowGraph` per issue type, from the workspace's workflow cache. On a cache miss the workflow is discovered: one search per status over the whole project, plus one transitions read per status. A discovery that finds no transitions is not cached (`discoverAndCacheWorkflow` in `src/services/WorkflowService.ts`), so it runs again on every reading. Not seen in the measurement.
5. `resolutions`, only when a move closes a ticket and the rule names no resolution.

Every Refresh and every Apply reads the whole list again.

**Before choosing a fix:** time each search page on its own, with its row count, and repeat the same board's reading 3 to 5 times. This needs temporary timing around `search` in `jiraDeps.ts`, logged through `onDiag` with no queries or keys.

**Directions (not decided; the developer chooses):**

1. Show that the board is reading, with the page count when there is more than one page. This is the cheapest option and helps however slow Jira is.
2. Request pages 2 and later at the same time (`startAt`; on Data Center the first page returns the total). It saves at most the later pages' time, which is unknown until pages are timed one by one.
3. Request only the fields the board uses. The search also asks for labels, fix versions, reporter and subtasks. Measure before relying on it; it may not make Jira's query faster.
4. Avoid reading the whole list again after Apply, or reread only the written tickets. This is a product decision, because the reread shows the board as it now is in Jira. It would also interact with fix A's B2.

The speed of a rule's own JQL on the server is outside the extension's control. The user manual can suggest keeping a rule's extra JQL narrow.
