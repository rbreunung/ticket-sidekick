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
- **Also built on this branch, outside the requirements:** Appendix A, writes refused as "changed in Jira" with the check on: the check and the read after a write now go through a search, like the board's own reading.
- **Also built on this branch, outside the requirements:** Appendix B directions 1 and 3, chosen by the user: the board says how far a long reading has come, and the search asks Jira only for the fields the board shows. The effect on load time is unmeasured; the output channel now logs each page's time so it can be measured. Directions 2 and 4 are not built.
- **Means:** The selection becomes a list of ticket keys on the page in view, cleared by every page change, every Apply and every restore (KTD1, KTD2, KTD3).
- **Execution profile:** One pull request, type `fix`. Code, tests and docs ship together. `ce-work` implements the units, then commits, pushes and finishes the work.
- **Stop conditions:** Stop and ask if a requirement cannot be met without writing across pages, or if a requirement turns out to need a change to how sessions restore (KTD3).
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
- Parallel page reads and skipping the re-read after Apply (Appendix B directions 2 and 4) are not built. The refused-writes bug (Appendix A) and Appendix B directions 1 and 3 were built on the same branch because the user asked for them.

### Dependencies / Assumptions

- The board's session state carries the page in view, the selection and the results, and an update that changes the stored format can rebuild a board from its stored recipe (`revalidate`).

### Sources / Research

- `src/boards/ticketList/kind.ts`: `selectedRows` (a cleanup, or a list opened with a proposed status move, writes the page, because `isCleanup` follows the rule source or the cleanup column set; every other list, a proposed field change included, writes every selected row), `view` (`selectedCount` counts every page), `applyButton`, `initialWorking` (cleanup and proposed move start with `{ mode: 'all' }`), `reopen` (a new proposed move selects all), `reduce` cases `page`, `select`, `select-all`, `select-none`, sort, `reconcile` (refresh keeps keys still in the list), and `apply` (a cleanup keeps its selection after Apply so the next tickets arrive selected).
- `board-pages/ticket-list/page.js`: the action-line count, the heading "N ticket(s), M selected", Select all/none, and the page-at-a-time note shown only when `pageOnly && !cleanup`.
- `docs/known-limitations.md` KL27; `docs/manual/boards.md` (ticket list and Cleanup sections, "every row selected" for proposed moves, "still selected" after Apply); `docs/jira-flows.md` (cleanup Apply paragraph); `docs/manual/jira-templates-and-cleanup-rules.md`; `CONCEPTS.md` "Cleanup board".
- Tests to extend: `src/test/ticketListBoard.test.ts`, `src/test/ticketListCleanup.test.ts`, `src/test/boardColumnPages.test.ts` (the page's count text and note), `src/test/sessionManager.test.ts` (restore).
- `src/sessions/sessionManager.ts` and `src/boards/boardPanels.ts`: a stored session of another `formatVersion` is rebuilt through `revalidate`, and a restart restore of a `freshOnOpen` board calls `startOver`. `src/test/boardPanels.test.ts` ("reads the list again when VS Code brings its tab back after a restart") already proves the restart path.
- Prior plans: `docs/plans/2026-11-14-1257-feat-ticket-list-parity-and-step1-removal-plan.md` (KTD6, the page in view as working state), `docs/plans/2026-11-27-1422-feat-cleanup-board-apply-flow-plan.md`.

---

<!-- ce-section: work-relationships -->
## How This Work Fits Together

This plan covers page-scoped selection on the ticket list boards. The breakdown below is the current understanding, not a committed roadmap.

- Appendix A, refused writes with the check on: a bug in the same board's `apply`. Fixed on this branch at the user's request: `readTicket` in `src/boards/ticketList/jiraDeps.ts` reads through a search, so the check and the read after a write spell the time like the board's own reading. Tests: `src/test/ticketListJira.test.ts`.
- Appendix B, slow loading: directions 1 and 3 were built on this branch at the user's request; directions 2 and 4 stay open and need the per-page timing the output channel now logs. Direction 4 would interact with the refused-writes fix.

---

## Planning Contract

**Product Contract preservation:** Product Contract unchanged except for the Outstanding Questions section and one sentence of Dependencies / Assumptions, both removed because planning answered them: the selection shape and the count wording are KTD1 and KTD4, and whether a format bump is needed is KTD3.

### Key Technical Decisions

- KTD1. **The selection is a list of ticket keys on the page in view.** `Selection` in `src/boards/ticketList/kind.ts` becomes `{ keys: string[] }` and the "all but these" form is removed, so a ticket selected out of view cannot be stored. Every reader still intersects the keys with the page rows, so a stale or hand-edited stored selection is harmless (R10). Chosen over keeping the all/only shape with a page filter: that shape can say "everything" and stays correct only if every reader remembers the filter. Serves R1, R6, R10.
- KTD2. **The reducer, the Refresh path and Apply own every change to the selection.** `page` (only when the clamped page differs from the current one), `sort` and a finished Apply set `keys: []`. Refresh recomputes the page in view from the fresh reading, with the working sort, and keeps the keys of selectable tickets on it. The page script only displays what the view reports, because the session owns the selection. Serves R3, R4, R5.
- KTD3. **Restore needs no new mechanism: the stored format moves from 2 to 3 and the existing restart path does the rest.** A tab VS Code brings back after a restart starts the board over (`startOver`, called by `openStored` and `deserializeWebviewPanel` in `src/boards/boardPanels.ts` for a `freshOnOpen` board), which rebuilds it from its recipe with an empty selection. The format bump sends a session stored with the old selection shape through `revalidate`, which rebuilds it the same way with the existing notice. A same-format session whose tab is still waiting to be restored keeps its ticks, which can only be keys on the page in view (KTD1, R10). (session-settled: user-approved — chosen over restoring the stored selection and over keeping an interrupted Apply's remaining tickets selected; the developer confirmed both effects in the scoping synthesis.) Serves R2, R10 and instantiates the Key Decision "A restored board opens with nothing selected".
- KTD4. **The count adds "on this page" only when the list has more than one page.** The view's `selectedCount` counts the page in view, and the action line and the heading both use it, so they never differ. A one-page list reads as it does today. (session-settled: user-approved — proposed in the scoping synthesis over a bare "50 selected" next to "134 tickets"; the developer confirmed.) Serves R7, R8.

### High-Level Technical Design

Every event that can touch the selection, and what it leaves behind:

| Event | Selection afterwards | Where |
| --- | --- | --- |
| Open, or ask again with a new proposed move | Empty | `initialWorking`, `reopen` |
| Tab restored after a restart, or a session stored in the old format | Empty: the board starts over from its recipe | `startOver`, `formatVersion` 3 |
| Tick one ticket | Adds the key when the ticket is selectable and on the page in view | `reduce` `select` |
| Select all, Select none | Every selectable key of the page in view, or empty | `reduce` |
| Next or Previous page to another page | Empty | `reduce` `page` |
| Sort | Empty | `reduce` `sort` |
| Refresh | Keys still on the page in view after the re-read, the page clamped first | `reconcile` (refresh) |
| Background check | Unchanged | `reconcile` (background) |
| Each ticket written by Apply | Key removed as it is written and saved | `apply` progress |
| Apply finished | Empty | `apply` |

### Risks & Dependencies

- A board whose tab is restored after an interrupted Apply starts over, so it shows neither the earlier results nor the unfinished tickets selected; the developer ticks the rest again. This is how a restored list already behaves, and it is the confirmed effect of R2.
- A stored session of format 2 is rebuilt from its query, so its last-result column is lost once. Boards open fresh anyway (`freshOnOpen`), so little is lost.

### Considered and not built

- A confirmation on Select all: the page rule already limits what it can reach, and nobody asked for one.
- A notice for ticks cleared by a page change: the cleared ticks and the count on screen already show it.
- A board-kind hook that clears the selection when a session is read from the cache: every restart restore already starts the board over, so the hook would add shared session code for no case a developer can reach.

---

## Implementation Units

One pull request. The units run in this order because U3 reads the view that U1 changes.

### U1. Page-scoped selection in the ticket list kind

- **Goal:** The selection, the count, the Apply button and the plan cover only selectable tickets on the page in view, on every list, and every page change, Refresh and Apply treat the ticks as the table in the design above says.
- **Requirements:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10. AE1 to AE8. Implements the Key Decisions "Selection belongs to the page in view", "Nothing selected by default", "The rule covers every ticket list board", "A page change clears the selection" and "Refresh keeps ticks on tickets still on the page in view", through KTD1, KTD2, KTD3 and KTD4.
- **Dependencies:** None.
- **Files:**
  - Modify: `src/boards/ticketList/kind.ts`
  - Modify (test): `src/test/ticketListBoard.test.ts`, `src/test/ticketListCleanup.test.ts`
- **Approach:**
  1. Replace the `Selection` union with `{ keys: string[] }`, update `isSelected`, and raise `formatVersion` to 3.
  2. `initialWorking` and `reopen` start with no keys, for every source and for a proposed move. Update their comments, which say every row starts selected.
  3. In `reduce`, `select` refuses a ticket that is not on the page in view, with a reason that names the page, and keeps its two existing refusals (subtask, blocked). `select-all` takes the selectable rows of the page in view. `select-none` empties. `page` clears the keys only when the clamped page differs from the current clamped page. `sort` clears them.
  4. `selectedRows` takes the page rows for every list, and the `isCleanup` fork goes. `view.selectedCount` counts from the same rows, `view.pageOnly` is removed from `TicketListView`, `applyButton` counts the same rows, and the empty-plan refusal reads "Select at least one ticket on this page." everywhere.
  5. `reconcile` on Refresh builds the page in view from the fresh reading with the working sort and the clamped page, and keeps the keys of selectable tickets on it. The background check leaves the selection alone.
  6. In `apply`, the progress report removes each written key, and the finished working state has no keys for every source. Remove the rule-source branch and its comment about the next tickets arriving selected.
- **Patterns to follow:** The `open`, `act` and `apply` helpers at the top of each test file. The page-in-view helpers `orderedRows`, `pageRows` and `clampPage` in `kind.ts`; for Refresh, build the page from the fresh reading by passing `pageRows` a session whose `derived` is the fresh reading.
- **Test scenarios:**
  - Covers AE1. A cleanup of 134 tickets opens with `selectedCount` 0 and a disabled Apply. After `select-all`, `selectedCount` is 50, `totalRows` is 134 and the button reads "Move 50 tickets to Done".
  - Covers AE2. With 3 tickets ticked on page 0, paging to page 1 leaves nothing selected, and paging back to page 0 leaves nothing selected.
  - Covers AE3. With a tick on page 1, sorting by status shows page 0 with nothing selected. Sorting while already on page 0 also clears a tick.
  - Asking for page 9 on a three-page list moves to page 2 and clears the ticks. Asking for page 9 again, already on page 2, keeps the ticks made there.
  - Covers AE4. A cleanup of 120 tickets with 50 selected moves them, the 70 left show page 0 starting at the 51st ticket with `selectedCount` 0, and a plan without a new selection is refused with "Select at least one ticket on this page."
  - Covers AE5. A list opened with a proposed status move and one with a proposed field change both open with the change filled in, `proposed` true and `selectedCount` 0. Asking again with a new proposed change leaves `selectedCount` 0.
  - Covers AE6. A plain filter list of 120 tickets: `select-all` on page 0, then a field change and Apply, writes exactly 50 tickets, and `deps.fields` names none of PROJ-51 to PROJ-120.
  - `select` of a ticket on page 2 while page 0 is in view is refused with a reason naming the page. A blocked ticket and a subtask keep their refusals. `select-all` skips a blocked ticket on the page.
  - R10. A working state built by hand with `{ keys: ['PROJ-60', 'PROJ-3'] }` while page 0 is in view shows `selectedCount` 1, plans only PROJ-3, and the Apply button names 1 ticket.
  - R8. For a one-ticket, a 50-ticket and a sorted selection, the number in the Apply button label equals `selectedCount` and the number of plan lines.
  - Covers AE7. Five tickets ticked on page 0, one leaves the query, Refresh: the four left stay ticked and the fifth is gone. A background check at the same moment leaves all five keys as they were.
  - Refresh on a shrinking list: tickets ticked on page 2 of 3, 60 earlier tickets leave the query, Refresh moves the board to page 1 and the ticked tickets that now sit on it stay ticked while ticks on tickets that are not shown are dropped.
  - Refresh with a sort active keeps ticks according to the sorted page, not the original row order.
  - An Apply interrupted after 2 of 5 saved tickets leaves the 3 unfinished keys in the last progress report. After a finished Apply the selection is empty on a cleanup, on a list with a proposed move and on a plain list.
  - Covers AE8. A session stored at format 2 with a selection in the old `{ mode: 'all', except: [] }` shape is rebuilt from its query when opened through the `SessionManager` (extend "a stored ticket list of an older format"): the view shows the rebuilt-after-an-update notice, `selectedCount` 0 and a disabled Apply.
  - The existing restart tests in `src/test/boardPanels.test.ts` keep passing unchanged: the board restored after a restart reads 0 selected, and a tab waiting to be restored keeps its ticks.
  - Update every existing test that assumes the old default. A cleanup or a list with a proposed move now opens with nothing selected, so each test in `ticketListCleanup.test.ts` and `ticketListBoard.test.ts` that counts the Apply button or applies from such a board needs an explicit `select-all` first. Add a small `openSelected` helper to each file for this. The main groups are the cleanup tests "choosing tickets on a cleanup" and "applying a cleanup", plus "applies only the selected tickets of the page in view". The tests that state the old rule in their titles are also rewritten: "opens with a proposed change filled in and every row selected", "lays a newly proposed change over the session and selects every row", "keeps the selection across pages and plans every selected ticket", "loads the rule's tickets, every one selected", "brings the next tickets onto the page in view after an Apply, still selected", and "applies per page on a list opened with a proposed move too".
- **Verification:** Both test files pass, `npm run compile` finds no remaining use of the removed `mode`, `except` or `pageOnly`, and no test reaches a ticket selected out of view.

### U3. The page's count text and the page-at-a-time note

- **Goal:** The board says what its count covers and tells every list's user that Apply writes the page in view.
- **Requirements:** R7, R8, R11 (the note). Implements KTD4.
- **Dependencies:** U1 (the view no longer carries `pageOnly`).
- **Files:**
  - Modify: `board-pages/ticket-list/page.js`
  - Modify (test): `src/test/boardColumnPages.test.ts`
- **Approach:**
  1. Add one helper that returns "N selected", with " on this page" appended when `view.pageCount > 1`, and use it in the action line and in the heading, so the two always match.
  2. Show the note "This board moves tickets a page at a time: Apply writes the selected tickets of the page in view." on every list, above the heading, for the change form and for the cleanup panel. It no longer depends on `pageOnly`.
  3. Drop `pageOnly` from the view fixtures in the page tests.
- **Patterns to follow:** The existing `must('selected-count')` assertions and the `view()` fixture in `src/test/boardColumnPages.test.ts`.
- **Test scenarios:**
  - Covers AE1. With `pageCount` 3, `totalRows` 134 and `selectedCount` 50, the action line reads "50 selected on this page" and the heading reads "134 ticket(s), 50 selected on this page".
  - With `pageCount` 1 and `selectedCount` 2, the action line still reads "2 selected" (the existing assertion).
  - The note shows for a plain list, for a list with a proposed change, and in the cleanup panel.
- **Verification:** The page tests pass, and the wording matches the one the user manual quotes in U4.

### U4. Documentation

- **Goal:** The manual, the domain docs and the known-limitation entry describe the page rule for all three lists.
- **Requirements:** R11.
- **Dependencies:** U1, U3 (the wording to quote).
- **Files:**
  - Modify: `docs/manual/boards.md`, `docs/jira-flows.md`, `docs/known-limitations.md`, `docs/architecture/manual-checklist.md`, `docs/architecture/migration-status.md`, `CONCEPTS.md`
- **Approach:**
  1. `docs/manual/boards.md`, ticket list: replace "The selection holds across pages" with the page rule (tick tickets on the page in view, a page change clears the ticks), and say a proposed move opens with nothing selected. In the Refresh bullet, say Refresh keeps the ticks of tickets still on the page in view. In the closing bullet, say a restored board opens with nothing selected. Mention that a plain list applies a page at a time.
  2. `docs/manual/boards.md`, Cleanup: replace "Every ticket starts selected" and "still selected" with the new behavior (nothing starts selected, the next tickets arrive unselected, Select all covers the page).
  3. `docs/jira-flows.md`, the cleanup Apply paragraph: the next tickets move up onto the page unselected.
  4. `docs/known-limitations.md` KL27: it now covers all three lists, and its description says applying across pages stays out.
  5. `docs/architecture/manual-checklist.md`: the line saying the selection holds across pages becomes the page rule. `docs/architecture/migration-status.md`: the KL27 mention says KL27 now covers every ticket list.
  6. `CONCEPTS.md` "Cleanup board": add that nothing starts selected, and refine "applies only the selected rows of the page being viewed" for every ticket list board.
- **Test expectation:** none -- documentation only. `src/test/userDocsSync.test.ts` still has to pass, and a search of `docs/manual/`, `docs/jira-flows.md` and `docs/architecture/` for "holds across pages", "every row selected", "still selected" and "every ticket starts selected" returns nothing about the ticket list (the import docs use some of these words for another board).
- **Verification:** The search above finds nothing about the ticket list, and the quoted button and count wording matches U3.

---

## Verification Contract

| Check | Command | Applies to |
| --- | --- | --- |
| Type check | `npm run compile` | Every unit |
| Unit tests | `npm test` (Vitest; the project requires it green before every commit) | Every unit |
| Focused runs while working | `npx vitest run src/test/ticketListBoard.test.ts src/test/ticketListCleanup.test.ts src/test/boardColumnPages.test.ts src/test/boardPanels.test.ts` | U1, U3 |
| Docs sync | `src/test/userDocsSync.test.ts`, run as part of `npm test` | U4 |

The e2e smoke suite (`npm run test:e2e`) is not needed: no tool, command or setting changes.

## Definition of Done

- Every requirement R1 to R11 traces to a unit above, and every acceptance example AE1 to AE8 has a named test scenario.
- `npm run compile` and `npm test` pass.
- No `mode: 'all'`, `except` or `pageOnly` remains in `src/boards/ticketList/`, `board-pages/ticket-list/` or their tests, and the docs named in U4 no longer say the selection holds across pages or that every row starts selected.
- The user manual, `docs/jira-flows.md`, KL27 and the `CONCEPTS.md` entry describe the page rule.
- Appendix B directions 2 and 4 are not implemented. Appendix A is fixed through `readTicket`, and Appendix B directions 1 and 3 through the reading note and the field list, each with tests.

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
