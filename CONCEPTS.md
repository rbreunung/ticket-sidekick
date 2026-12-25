# Concepts

Shared domain vocabulary for this project — entities, named processes, and status concepts with project-specific meaning. Seeded with core domain vocabulary, then accretes as ce-compound and ce-compound-refresh process learnings; direct edits are fine. Glossary only, not a spec or catch-all.

## OSS Report Import

### OSS Report
An external open-source-dependency vulnerability scan export (from Waltz or a compatible SCA tool) that this project imports and turns into Jira tickets, one per vulnerable dependency. Distinct from a generic "report" — the name refers specifically to this import source format.

### Component
A single open-source dependency (name + version) named in an OSS Report, together with its worst reported vulnerability rating, affected artifact locations, and known CVEs. An OSS Report describes many Components; each included Component becomes at most one Jira ticket.
*Avoid:* using "Component" for a Jira issue's built-in "Components" field — that is an unrelated concept that happens to share the name (see Flagged ambiguities).

### Already-ticketed
The state of a Component for which a prior import already created a matching Jira ticket, detected by a dedup lookup rather than by re-scanning every ticket by hand. An already-ticketed Component is excluded from ticket creation by default on a later import run, so re-running an import against the same report is safe and only acts on genuinely new Components. Applies to Veracode findings too. An already-ticketed item can still have a change — a finding or rating none of its tickets record yet — which the user can add to an existing ticket or split into a Follow-up ticket.

### Follow-up ticket
A ticket an import creates for an already-ticketed item that holds only the findings its existing tickets don't record yet, linked "relates to" the item's newest ticket. Used when the existing ticket is resolved or shouldn't take more work. Distinct from a re-created ticket, which repeats the item's full content. For Waltz it is a full ticket (the component's whole current content and dates, with the title suffix `(follow-up to KEY)`), shown to the user as `new ticket`, and it is the default when every existing ticket of the component is resolved.

### Remediation dates
The dates by which a Waltz Component must be fixed, read from the OSS Report: the **policy date** (Expected Remediation), the **planned date** (Remediation Target Date, only on rows with action Remediate) and the **attestation date** (Attested Rem Plan Due By), plus the report's own **plan status** (for example Overdue or Unplanned), shown as written with the date of the report it came from. They appear in the ticket description, and the Jira Due Date follows the planned date, else the policy date; a folded or merged ticket takes the earliest of its members. A later import compares the reported dates with those recorded in the ticket's description and offers a Rewrite when they differ. No overdue-days number is kept anywhere: the report's own overrun count is 0 for a component without a plan, so it would hide the ones that need attention most.

### SLA days
The number of calendar days the company's policy allows, per Veracode severity, between the date Veracode first found a flaw and its fix, kept in `ticketSidekick.veracode.slaDays` (Very High 14 and High 28 by default; 0 means no due date). A flaw's **due date** is its first-found date plus its severity's SLA days, and a ticket's Jira Due Date is the earliest due date of its flaws. The Due Date is set once: later imports do not recalculate it, and flaws that join a ticket can only move it earlier. The Veracode counterpart of Remediation dates.

### Fold
A group of findings or components that an import turns into one review row and one ticket instead of one per finding. Veracode folds flaws that share a file and CWE, or a file and a line, automatically; in both importers the user can fold more with **Merge selected** on the import board's New tab. A ticket created from a fold is a **Folded ticket**: its title says what it folds by count, and its description opens with a banner and an overview table so the fold is visible. A merge lasts until it is undone or its ticket is created, and only for the import it was made on; the findings it folded stay recorded on the ticket as labels.

### Ticket merge
An import action that combines related tickets: several **source** tickets are cancelled as duplicates of one **survivor**. The survivor is rewritten from the report rows of all of them, each source is linked as a duplicate, marked as merged (a `[Merged into KEY]` title prefix and a banner above its text, original text kept) and closed with resolution Duplicate. Nothing is stored about it: the survivor carries the combined labels, so a later import targets it and leaves the resolved source alone. Distinct from a **Fold** (several findings in one row and one new ticket) and from a **Rewrite** (one ticket rebuilt, no ticket cancelled). This is the Waltz mode; a Veracode merge closes the sources without renaming them and rebuilds the survivor only when a source has flaws it lacks. On the import board a merge runs in a tab of its own and survives a restart.

### Rewrite
An import action that rebuilds an existing ticket's title, description and labels from the report as if the ticket had always been one fold, and posts a comment naming the findings it added and any it dropped. Offered when adding rows to a ticket (**Add selected to ticket** as a rewrite, as an alternative to a plain comment) and on Already-ticketed rows, where it covers all the rows that point to the ticket or none. Distinct from a re-created ticket, which is a new ticket, and from an update, which only adds labels and a comment.

### Stale ticket
An open Jira ticket carrying an importer's marker label whose findings are all gone from the current report or no longer match the importer's remediation filter. Applies to both Veracode and Waltz imports. A stale ticket is only offered for a transition, never moved automatically, and a ticket moved to a non-final status stays stale on later imports because it is still open.

## Copilot Chat Surfaces

### Chat participant (removed)
`@jira` and `@bitbucket`: the chat entry points the extension started with, replaced by extension tools, the `/ts-jira` and `/ts-bitbucket` commands and boards. `@jira` was removed on 2026-11-16, once the email import moved to the import board, and `@bitbucket` on 2026-11-23, once the pull request review had its board. The extension declares no chat participant.

### Security report
A project's unresolved Veracode and Waltz tickets grouped by Fix Version, with Due Date flags (overdue, due before release), shown by the security report board and saved as CSV or Excel; the import board saves the same overview for one report. Code and developer docs call the same thing the "security overview".

## Bitbucket Review

### Findings funnel
The ordered stages a raw LLM finding passes through before appearing in final review output — dedup (the same issue surfaced by more than one chunk or pass collapsed to one), outside-PR drops (a finding naming a file that isn't in the PR diff), Pass 2 retractions (a first-pass finding the whole-file second pass explicitly retracted), and, in deep mode, critic confirmation. A finding whose quoted line can't be located is not dropped: it stays in the final count as *location unverified*, and the funnel reports how many. "Funnel" refers to this sequence of stages and the per-stage counts it produces, not to any single filter. Logged as one summary line at the end of every review (see `docs/review-process.md`).

### Review background
What the reviewer is told the pull request is meant to do: a Jira ticket's text, trimmed by the developer, or the developer's own text, chosen on the review board's first step. Every review call receives it, and a change that goes against it is marked "against goal". It replaces the separate goal and upfront question; there is no requirements coverage check alongside it. A ticket's text is sent as data, the developer's own text as instructions (`docs/review-process.md` "The background").

## Template Generation

### Template-shaped field
A ticket field whose value is usually the same across many tickets of a kind — priority, labels, components, and team/sprint-type custom fields — as opposed to a field that is always specific to one ticket (summary, description, comments, status, reporter, dates, the ticket key). Only template-shaped fields are copied when `/ts-jira-template` builds a `.jira-templates.json` template from a reference ticket.

## Boards

### Board
A page in an editor tab (a VS Code webview) that shows a session and sends the developer's actions to the extension over the tab's message channel; the page holds no state. Also called an editor view. The ticket list, cleanup and import boards write on one click, with the Apply button naming what it writes: the board on show is the preview. Merge start, add to ticket and the email model check keep one preview, and a Bitbucket post also needs a VS Code confirmation. Built: the security report (no writes), the ticket list (search, bulk move, bulk field update, cleanup), the sessions board, the import board (Veracode, Waltz, emails) and the PR review board.
*Avoid:* "canvas" — VS Code canvases were tried and removed; a board is never one.

### Cleanup board
A ticket list board loaded from a `cleanupRules` rule, or opened with a proposed transition (an ad-hoc bulk close). It shows the `cleanupFields` columns, lists each parent's open subtasks beneath it (they follow the parent's selection), and starts with nothing selected: like every ticket list, it lets you select only rows on the page being viewed, applies only those, and clears the selection on a page change and after Apply. It has no Close button and opens fresh when asked for with no tab open; an optional "check each ticket before writing" box on its action line is on by default.

### Import board
The board that imports a Veracode or Waltz report, or a batch of `.eml` emails, into Jira, one session per report file or per set of email files. It shows the review's groups as tabs (New, Already ticketed, Stale, and Accepted for Waltz), each with its own actions, and gives a running ticket merge a tab of its own. A tab whose rows changed while it holds unfinished choices is marked out of date and offers only Refresh, which keeps every choice whose rows still exist. An email import has only the New tab, after a boilerplate cleanup stage whose model check runs only as a previewed, applied step (its consent). It replaced the `@jira` imports with the same rules and results.

### Session
The extension's record of one piece of board work: the recipe (what was asked for), the data derived from Jira, Bitbucket, a report file or a model run, and the developer's working state. There is one per source, it is cached on disk so a restart continues it, and it is never the truth: the sources are. Not the same as the old `@jira`/`@bitbucket` multi-turn session kept in `workspaceState`.

### Extension tool
A Jira or Bitbucket tool registered with VS Code as a language model tool, which Copilot's agent calls. It is the only way Copilot reaches Ticket Sidekick's tools; the Jira ones come from one catalog (`src/tools/jiraTools/`). An earlier MCP server offering the same tools was removed.

## Migration

### Parity ledger
The list of everything a surface being replaced can do, built from that surface's own code and specification rather than from memory, with each entry mapped to the rule or action that keeps it on the replacement, or marked as deliberately dropped. A test holds the list, so a capability with no mapped entry fails the build, and the guard outlives the removed surface. The chat participants' replacement by boards and tools was checked this way, once for the imports and once for the pull request review.

### Managed machine
The maintainer's work computer, where organisation policy, proxies and Copilot limits decide which VS Code and Copilot surfaces actually work. A capability confirmed from source code or on another machine counts as open until it has been run there; a manual probe on it is the last gate before a feature that depends on such a capability is released.

## Flagged ambiguities

- "Component" is used exclusively for an OSS-dependency entry from a scanned report, never for Jira's own issue-level "Components" categorization field — these are unrelated concepts that happen to share a name.
