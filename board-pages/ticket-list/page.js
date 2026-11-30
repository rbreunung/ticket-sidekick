import { h, startBoard } from '../shared/board.js';

// The ticket list board: the tickets of a query, a selection, and one change applied to the
// selected tickets with one click on Apply, which names what it writes. The board on show is the
// preview. Apply, Refresh, the check box and the selected count share one action line, since the
// header of this board draws none of them. Selection, change and sort belong to the session; the
// two text boxes of the change are only sent when "Set change" is pressed.

const COLUMNS = [
  ['key', 'Ticket'], ['summary', 'Summary'], ['status', 'Status'], ['issueType', 'Type'], ['assignee', 'Assignee'], ['priority', 'Priority'],
];
const RESULT_TEXT = { done: 'Done', failed: 'Failed', refused: 'Not written' };

// What the developer is typing into the change form; kept across repaints, sent on "Set change".
let draft;

const OPERATIONS = [['set', 'Set to'], ['add', 'Add value'], ['remove', 'Remove value']];

function describe(change) {
  if (!change) return 'No change chosen.';
  if (change.type === 'transition') return `Move to "${change.status}"${change.resolution ? ` with resolution "${change.resolution}"` : ''}.`;
  if (change.operation === 'add') return `Add "${change.value}" to ${change.field}.`;
  if (change.operation === 'remove') return `Remove "${change.value}" from ${change.field}.`;
  return `Set ${change.field} to "${change.value}".`;
}

/** How many tickets are selected. Ticks are only ever on the page in view, so a list of several pages says so. */
function selectedText(view) {
  return `${view.selectedCount} selected${view.pageCount > 1 ? ' on this page' : ''}`;
}

function input(id, label, value, onInput, size = 18) {
  return h('label', {}, label, h('input', { id, type: 'text', value, size, onInput: e => onInput(e.target.value) }));
}

/**
 * The action line: Apply (named by the board), Refresh, whether each ticket is read before it is
 * written, and how many are selected. Refresh stays on while the list is out of date, the only
 * thing it offers then; a request or an Apply in progress turns every control off.
 */
function actionLine(view, board, locked, busy, state) {
  const apply = view.applyButton ?? { label: 'Apply', enabled: false };
  const reading = state?.status !== 'ready' && state?.status !== 'failed';
  const check = state?.preferences?.checkBeforeWrite !== false;
  return [
    h('vscode-button', { id: 'apply-changes', disabled: locked || !apply.enabled, onClick: () => board.apply({ type: 'apply' }) }, apply.label),
    h('vscode-button', { id: 'refresh', secondary: true, disabled: busy || reading, onClick: () => board.refresh() }, 'Refresh'),
    h('label', { title: 'When this is off, Apply writes without reading each ticket first, so a change someone else made is overwritten without notice.' },
      h('input', { type: 'checkbox', id: 'check-before-write', checked: check, disabled: busy, onChange: e => board.setPreference('checkBeforeWrite', e.target.checked) }),
      ' Check each ticket before writing'),
    h('span', { id: 'selected-count', class: 'muted bar-end', role: 'status' }, selectedText(view)),
  ];
}

function changeForm(view, board, locked, busy, state) {
  draft ??= view.change
    ? { type: view.change.type, status: view.change.status ?? '', resolution: view.change.resolution ?? '', field: view.change.field ?? '', value: view.change.value ?? '', operation: view.change.operation ?? 'set' }
    : { type: 'transition', status: '', resolution: '', field: '', value: '', operation: 'set' };
  const kind = h('select', { id: 'change-type', onChange: () => { draft.type = kind.value; board.repaint(); } },
    h('option', { value: 'transition', selected: draft.type === 'transition' }, 'Move to status'),
    h('option', { value: 'field', selected: draft.type === 'field' }, 'Set field'));
  const fields = draft.type === 'transition'
    ? [input('change-status', 'Status', draft.status, v => { draft.status = v; }), input('change-resolution', 'Resolution (optional)', draft.resolution, v => { draft.resolution = v; })]
    : [
      input('change-field', 'Field', draft.field, v => { draft.field = v; }),
      h('label', {}, 'How', h('select', { id: 'change-operation', onChange: e => { draft.operation = e.target.value; } },
        OPERATIONS.map(([value, text]) => h('option', { value, selected: draft.operation === value }, text)))),
      input('change-value', 'Value', draft.value, v => { draft.value = v; }, 30),
    ];
  const send = () => {
    const change = draft.type === 'transition'
      ? { type: 'transition', status: draft.status, ...(draft.resolution.trim() ? { resolution: draft.resolution } : {}) }
      : { type: 'field', field: draft.field, value: draft.value, ...(draft.operation !== 'set' ? { operation: draft.operation } : {}) };
    draft = undefined;
    return board.act({ type: 'change', change });
  };
  return h('section', { 'aria-label': 'Change' },
    h('h2', {}, 'Change for the selected tickets'),
    h('p', { id: 'change-now', role: 'status' }, describe(view.change), view.proposed ? h('strong', {}, ' Proposed by Copilot; check it before you apply.') : null),
    h('div', { class: 'bar' },
      h('label', {}, 'Change', kind), fields,
      h('vscode-button', { id: 'set-change', secondary: true, disabled: locked, onClick: send }, 'Set change'),
      h('vscode-button', { id: 'clear-change', secondary: true, disabled: locked || !view.change, onClick: () => { draft = undefined; return board.act({ type: 'change', change: null }); } }, 'Remove change'),
      actionLine(view, board, locked, busy, state)));
}

function cleanupPanel(view, board, locked, busy, state) {
  const info = view.cleanup;
  const subtasks = info.subtaskTargetState ? ` Open subtasks move to "${info.subtaskTargetState}" first; a parent whose subtask was not moved stays as it is.` : '';
  const select = info.needsResolution
    ? h('label', {}, 'Resolution', h('select', {
      id: 'cleanup-resolution', disabled: locked,
      onChange: e => board.act({ type: 'resolution', resolution: e.target.value === '__unset' ? null : e.target.value }),
    },
    h('option', { value: '__unset', selected: info.resolution === null }, 'Choose…'),
    h('option', { value: '', selected: info.resolution === '' }, 'No resolution'),
    info.resolutions.map(name => h('option', { value: name, selected: info.resolution === name }, name))))
    : null;
  return h('section', { 'aria-label': 'Cleanup' },
    h('h2', {}, `Cleanup rule "${info.rule}"`),
    h('p', {}, `Selected tickets move to "${info.targetState}"${info.scope ? `, in ${info.scope}` : ''}.${subtasks}`),
    info.warnings.map(w => h('p', { class: 'banner' }, w)),
    h('div', { class: 'bar' }, select, actionLine(view, board, locked, busy, state)));
}

function resultText(result) {
  return result ? `${RESULT_TEXT[result.outcome]}${result.reason ? `: ${result.reason}` : ''}` : '';
}

function sortHeader(view, board, column, text, locked) {
  const active = view.sort?.column === column;
  return h('th', { scope: 'col', 'aria-sort': active ? (view.sort.descending ? 'descending' : 'ascending') : 'none' },
    h('button', { class: 'sort', id: `sort-${column}`, disabled: locked, onClick: () => board.act({ type: 'sort', column }) }, text, active ? (view.sort.descending ? ' ▼' : ' ▲') : ''));
}

function outOfDateBanner(view) {
  if (!view.outOfDate) return null;
  const { changed, gone, added, queryChanged } = view.outOfDate;
  const parts = [
    queryChanged ? 'The saved filter\'s query changed in Jira' : null,
    changed.length ? `${changed.length} changed in Jira (${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ', …' : ''})` : null,
    gone.length ? `${gone.length} no longer match the query` : null,
    added ? `${added} new ticket(s) match` : null,
  ].filter(Boolean);
  return h('section', { class: 'banner', role: 'alert', 'aria-label': 'Out of date' },
    h('p', {}, h('strong', {}, 'This list is out of date. '), `${parts.join('; ')}. Press Refresh to see the tickets as they are now; until then nothing can be changed here.`));
}

function pager(view, board, busy) {
  if (view.pageCount <= 1) return null;
  const go = page => board.act({ type: 'page', page });
  return h('nav', { class: 'bar', 'aria-label': 'Pages' },
    h('vscode-button', { id: 'page-previous', secondary: true, disabled: busy || view.page === 0, onClick: () => go(view.page - 1) }, 'Previous page'),
    h('span', { role: 'status' }, `Page ${view.page + 1} of ${view.pageCount}`),
    h('vscode-button', { id: 'page-next', secondary: true, disabled: busy || view.page >= view.pageCount - 1, onClick: () => go(view.page + 1) }, 'Next page'));
}

function ticketRow(view, board, row, locked, subtask) {
  const select = subtask
    ? h('td', { class: 'muted' }, 'follows parent')
    : h('td', {}, h('input', {
      type: 'checkbox', id: `select-${row.key}`, checked: row.selected, disabled: locked || Boolean(row.blocked), 'aria-label': `Select ${row.key}`,
      onChange: e => board.act({ type: 'select', key: row.key, on: e.target.checked }),
    }));
  const key = row.url ? h('a', { href: row.url, target: '_blank', rel: 'noreferrer' }, row.key) : row.key;
  const status = row.target ? `${row.status} → ${row.target}${row.resolution ? ` (${row.resolution})` : ''}` : row.status;
  const note = row.blocked ? `Cannot be moved: ${row.blocked}` : resultText(row.result);
  return h('tr', {},
    select,
    h('td', {}, subtask ? ['↳ ', key] : key),
    h('td', {}, row.summary), h('td', {}, status), h('td', {}, row.issueType), h('td', {}, row.assignee), h('td', {}, row.priority),
    view.columns.map(column => h('td', {}, row.extra?.[column.id] || 'Not set')),
    h('td', { class: row.blocked || (row.result && row.result.outcome !== 'done') ? 'flag-overdue' : undefined }, note));
}

function render(view, board, busy, state) {
  // An out-of-date board, or one whose last check failed, offers paging and Refresh only.
  const locked = busy || Boolean(view.outOfDate) || Boolean(state?.writesBlocked);
  const table = h('table', { 'aria-label': 'Tickets' },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col' }, 'Select'),
      COLUMNS.map(([column, text]) => sortHeader(view, board, column, text, locked)),
      view.columns.map(column => sortHeader(view, board, `extra:${column.id}`, column.name, locked)),
      h('th', { scope: 'col' }, 'Last result'))),
    h('tbody', {}, view.rows.map(row => [ticketRow(view, board, row, locked, false), (row.subtasks ?? []).map(sub => ticketRow(view, board, sub, locked, true))])));

  return h('div', {},
    h('div', { class: 'bar' },
      h('span', { class: 'muted' }, view.jql),
      view.queryUnread ? h('span', { class: 'muted' }, '(the query the board opened with: the filter\'s current query could not be read; the tickets are the filter\'s current ones)') : null,
      view.jiraUrl ? h('a', { id: 'view-in-jira', class: 'button-link', href: view.jiraUrl, target: '_blank', rel: 'noreferrer' }, 'View in Jira') : null),
    outOfDateBanner(view),
    view.truncated ? h('p', { class: 'banner' }, `More tickets match than are listed; showing the first ${view.totalRows}. Narrow the query to see the rest.`) : null,
    view.cleanup ? cleanupPanel(view, board, locked, busy, state) : changeForm(view, board, locked, busy, state),
    h('p', { class: 'muted' }, 'This board moves tickets a page at a time: Apply writes the selected tickets of the page in view.'),
    h('h2', {}, `${view.totalRows} ticket(s), ${selectedText(view)}`),
    h('div', { class: 'bar' },
      h('vscode-button', { id: 'select-all', secondary: true, disabled: locked || view.totalRows === 0, onClick: () => board.act({ type: 'select-all' }) }, 'Select all'),
      h('vscode-button', { id: 'select-none', secondary: true, disabled: locked || view.selectedCount === 0, onClick: () => board.act({ type: 'select-none' }) }, 'Select none')),
    pager(view, board, busy),
    view.totalRows === 0 ? h('p', {}, 'No tickets match.') : table,
    pager(view, board, busy));
}

startBoard({ root: document.getElementById('root'), render });
