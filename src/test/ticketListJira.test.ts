import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ticketListJiraDeps } from '../boards/ticketList/jiraDeps';
import { ticketListKind, type TicketListData, type TicketListRecipe, type TicketListWorking } from '../boards/ticketList/kind';
import type { Session } from '../sessions/sessionTypes';
import type { IJiraClient, JiraIssue } from '../jira/IJiraClient';
import type { JiraAccess } from '../tools/jiraTools/jiraAccess';
import { MockJiraClient } from './mocks/MockJiraClient';
import { makeTempDir, removeTempDirs } from './helpers/gitRepo';

// What the ticket list board reads from and writes to Jira, against a stub client.

function issue(n: number, status = 'Open'): JiraIssue {
  return { id: String(n), key: `PROJ-${n}`, fields: { summary: `Ticket ${n}`, status: { name: status }, issuetype: { name: 'Bug' }, assignee: { displayName: 'Ada' }, priority: { name: 'High' }, updated: `t${n}` } } as unknown as JiraIssue;
}

function deps(client: Partial<IJiraClient>, configured = true, settings: { searchFields?: string[]; cleanupFields?: string[] } = {}, warnings: string[] = [], folder?: string) {
  const access = (configured
    ? { configured: true, config: { baseUrl: 'https://jira.example.com', token: 'x', searchFields: settings.searchFields ?? [], cleanupFields: settings.cleanupFields ?? [] }, client }
    : { configured: false, config: {} }) as unknown as JiraAccess;
  return ticketListJiraDeps({ getJira: async () => access, workspaceFolder: () => folder, now: () => 1, onDiag: (_l, message) => { warnings.push(message); } });
}

describe('reading a ticket list from Jira', () => {
  it('reads page after page up to the limit and says when more match', async () => {
    const calls: number[] = [];
    const d = deps({
      searchJql: async (_jql: string, max?: number, startAt?: number) => {
        calls.push(startAt ?? 0);
        const from = startAt ?? 0;
        return { issues: Array.from({ length: Math.min(max ?? 50, 250 - from) }, (_, i) => issue(from + i + 1)), total: 250 };
      },
    } as never);
    const all = await d.search('project = PROJ', 300, []);
    expect(all.rows).toHaveLength(250);
    expect(all.truncated).toBe(false);
    expect(all.rows[0]).toEqual({ key: 'PROJ-1', summary: 'Ticket 1', status: 'Open', issueType: 'Bug', assignee: 'Ada', priority: 'High', updated: 't1' });
    const capped = await d.search('project = PROJ', 120, []);
    expect(capped.rows).toHaveLength(120);
    expect(capped.truncated).toBe(true);
    expect(calls.slice(0, 3)).toEqual([0, 100, 200]);
  });

  it('reports each page of a list of several pages, and none for a list of one page, and logs how long each took', async () => {
    const logs: Array<[string, Record<string, unknown> | undefined]> = [];
    const access = { configured: true, config: { baseUrl: 'https://jira.example.com', token: 'x', searchFields: [], cleanupFields: [] }, client: {
      searchJql: async (_jql: string, max?: number, startAt?: number) => {
        const from = startAt ?? 0;
        return { issues: Array.from({ length: Math.min(max ?? 50, 250 - from) }, (_, i) => issue(from + i + 1)), total: 250 };
      },
    } } as unknown as JiraAccess;
    let clock = 0;
    const d = ticketListJiraDeps({ getJira: async () => access, workspaceFolder: () => undefined, now: () => (clock += 40), onDiag: (_l, message, details) => { logs.push([message, details]); } });
    const reported: unknown[] = [];
    await d.search('project = PROJ', 300, [], progress => reported.push(progress));
    expect(reported).toEqual([
      { page: 1, pages: 3, read: 100, total: 250 },
      { page: 2, pages: 3, read: 200, total: 250 },
      { page: 3, pages: 3, read: 250, total: 250 },
    ]);
    const timed = logs.filter(([message]) => message.includes('read a page of tickets'));
    expect(timed.map(([, details]) => details)).toEqual([{ page: 1, rows: 100, ms: 40 }, { page: 2, rows: 100, ms: 40 }, { page: 3, rows: 50, ms: 40 }]);
    const few: unknown[] = [];
    const small = deps({ searchJql: async () => ({ issues: [issue(1)], total: 1 }) } as never);
    await small.search('project = PROJ', 300, [], progress => few.push(progress));
    expect(few).toEqual([]);
  });

  it('asks Jira only for the fields the board shows, plus the extra columns', async () => {
    const asked: unknown[][] = [];
    const d = deps({
      getFields: async () => [],
      searchJql: async (...args: unknown[]) => { asked.push(args); return { issues: [issue(1)], total: 1 }; },
    } as never);
    await d.search('project = PROJ', 50, ['customfield_1']);
    const [, , , extra, , only] = asked[0] as [string, number, number, string[], unknown, string[]];
    expect(extra).toEqual(['customfield_1']);
    expect([...only].sort()).toEqual(['assignee', 'issuetype', 'parent', 'priority', 'status', 'summary', 'updated']);
  });

  it('words a failed search as status and short reason, without Jira\'s response body', async () => {
    const d = deps({ searchJql: async () => { throw Object.assign(new Error('<html>secret</html>'), { status: 400 }); } } as never);
    await expect(d.search('nonsense', 10, [])).rejects.toThrow(/^Jira answered HTTP 400/);
  });

  it('reads a ticket as it is now through a search, and reports one that is gone as gone', async () => {
    const queries: string[] = [];
    const d = deps({
      searchJql: async (jql: string) => {
        queries.push(jql);
        if (jql.includes('PROJ-9')) throw Object.assign(new Error('Jira answered HTTP 400'), { status: 400, body: '{"errorMessages":["An issue with key \'PROJ-9\' does not exist for field \'key\'."]}' });
        return { issues: [issue(1, 'In Review')], total: 1 };
      },
      getIssue: async () => { throw new Error('the single-ticket read spells the update time with milliseconds'); },
    } as never);
    expect(await d.readTicket('PROJ-1')).toEqual({ status: 'In Review', updated: 't1' });
    expect(await d.readTicket('PROJ-9')).toBeUndefined();
    expect(queries).toEqual(['key = "PROJ-1"', 'key = "PROJ-9"']);
  });

  it('reports a ticket the search no longer returns as gone, and fails on any other refusal', async () => {
    const empty = deps({ searchJql: async () => ({ issues: [], total: 0 }) } as never);
    expect(await empty.readTicket('PROJ-1')).toBeUndefined();
    const refused = deps({ searchJql: async () => { throw Object.assign(new Error('x'), { status: 403 }); } } as never);
    await expect(refused.readTicket('PROJ-1')).rejects.toThrow(/^Jira answered HTTP 403/);
  });

  it('puts only a ticket key into the query', async () => {
    const d = deps({ searchJql: async () => { throw new Error('must not search'); } } as never);
    await expect(d.readTicket('PROJ-1" OR project = X')).rejects.toThrow('is not a ticket key');
  });
});

describe('the check before writing, against the way Jira spells update times', () => {
  const searched = '2026-11-13T21:15:36.000+0100';
  const single = '2026-11-13T21:15:36.063+0100';
  const at = (updated: string) => ({ ...issue(1, 'Open'), fields: { ...issue(1, 'Open').fields, updated } });

  async function board(client: Partial<IJiraClient>) {
    const d = deps(client as never);
    const validated = await ticketListKind.validate({ jql: 'project = PROJ', change: { type: 'transition', status: 'Closed' } }, d);
    if (!validated.ok) throw new Error(validated.reason);
    const base = { id: 'a'.repeat(24), kind: 'ticket-list', formatVersion: 3, revision: 1, createdAt: 0, lastUsedAt: 0, recipe: validated.recipe, derived: await ticketListKind.read(validated.recipe, d) };
    const opened = { ...base, working: ticketListKind.initialWorking(validated.recipe) } as Session<TicketListRecipe, TicketListData, TicketListWorking>;
    const selected = ticketListKind.reduce(opened, { type: 'select-all' });
    if (!selected.ok) throw new Error(selected.reason);
    const session = { ...opened, working: selected.working };
    const planned = ticketListKind.plan!(session, { type: 'apply' });
    if (!planned.ok) throw new Error(planned.reason);
    return { d, session, plan: planned.plan };
  }

  it('writes a ticket whose real update time has milliseconds, and does not call its own write a change by someone else', async () => {
    const executed: unknown[] = [];
    const { d, session, plan } = await board({
      searchJql: async () => ({ issues: [at(searched)], total: 1 }),
      getIssue: async () => at(single),
      getTransitions: async () => [{ id: '31', name: 'Close', to: { name: 'Closed' } }],
      executeTransition: async (...args: unknown[]) => { executed.push(args); },
    });
    const applied = await ticketListKind.apply!(session, plan, d);
    expect(applied.results).toEqual([{ target: 'PROJ-1', outcome: 'done' }]);
    expect(executed).toHaveLength(1);
    const checked = ticketListKind.reconcile({ ...session, derived: applied.derived, working: applied.working }, await ticketListKind.read(session.recipe, d), 'background');
    expect(checked.working.outOfDate).toBeNull();
  });

  it('still refuses a ticket whose search time changed after the board read it', async () => {
    let reads = 0;
    const executed: unknown[] = [];
    const { d, session, plan } = await board({
      searchJql: async () => ({ issues: [at(reads++ === 0 ? searched : '2026-11-13T21:15:37.000+0100')], total: 1 }),
      getIssue: async () => at(single),
      getTransitions: async () => [{ id: '31', name: 'Close', to: { name: 'Closed' } }],
      executeTransition: async (...args: unknown[]) => { executed.push(args); },
    });
    const applied = await ticketListKind.apply!(session, plan, d);
    expect(applied.results).toEqual([{ target: 'PROJ-1', outcome: 'refused', reason: 'changed in Jira since the board read it' }]);
    expect(executed).toHaveLength(0);
  });
});

describe('a saved filter', () => {
  const filters = [{ id: '7', name: 'My bugs', jql: 'type = Bug' }, { id: '8', name: 'My bugs old', jql: 'type = Bug AND created < -90d' }];
  const client = {
    getFilterById: async (id: string) => filters.find(f => f.id === id)!,
    searchFiltersByName: async (name: string) => filters.filter(f => f.name.toLowerCase().includes(name.toLowerCase())),
  } as never;

  it('is found by id and by a name that matches one filter', async () => {
    expect(await deps(client).resolveFilter('7')).toEqual(filters[0]);
    expect(await deps(client).resolveFilter('old')).toEqual(filters[1]);
  });

  it('is refused with the candidates when several match, and when none does', async () => {
    expect(await deps(client).resolveFilter('my bugs')).toMatch(/several saved filters match.*My bugs \(id 7\).*My bugs old \(id 8\)/);
    expect(await deps(client).resolveFilter('zzz')).toBe('no saved filter matches "zzz".');
  });
});

describe('moving a ticket', () => {
  it('takes the direct transition and sets the resolution', async () => {
    const executed: unknown[] = [];
    const d = deps({
      getIssue: async () => issue(1, 'Open'),
      getTransitions: async () => [{ id: '31', name: 'Close', to: { name: 'Closed' } }],
      executeTransition: async (...args: unknown[]) => { executed.push(args); },
    } as never);
    expect(await d.move('PROJ-1', 'closed', 'Fixed')).toBe('moved to Closed');
    expect(executed).toEqual([['PROJ-1', '31', { resolution: { name: 'Fixed' } }]]);
  });

  it('says which statuses can be reached when there is no path', async () => {
    const d = deps({
      getIssue: async () => issue(1, 'Open'),
      getTransitions: async () => [{ id: '11', name: 'Start', to: { name: 'In Progress' } }],
    } as never);
    await expect(d.move('PROJ-1', 'Closed')).rejects.toThrow('no path from Open to Closed. It can reach: In Progress.');
  });
});

describe('without Jira set up', () => {
  it('says so', async () => {
    const d = deps({}, false);
    expect(await d.jiraConfigured()).toBe(false);
    expect(await d.baseUrl()).toBeUndefined();
  });
});

describe('setting a field from the board', () => {
  it('sets a sprint by its name and a custom list field from comma-separated values, like the field tool', async () => {
    const updates: unknown[] = [];
    const d = deps({
      getFields: async () => [
        { id: 'customfield_10020', name: 'Sprint', schema: { type: 'array', items: 'json', custom: 'com.pyxis.greenhopper.jira:gh-sprint' } },
        { id: 'customfield_10501', name: 'Category', schema: { type: 'array', items: 'option' } },
      ],
      findSprints: async () => [{ id: 77, name: 'Sprint 12', state: 'active' }],
      getEditMeta: async () => ({ customfield_10501: { schema: { type: 'array', items: 'option' }, allowedValues: [{ id: '1', value: 'A' }] } }),
      updateIssue: async (key: string, fields: unknown) => { updates.push([key, fields]); },
    } as never);
    await d.setField('PROJ-1', 'Sprint', 'Sprint 12');
    await d.setField('PROJ-1', 'Category', 'A, B');
    expect(updates).toEqual([
      ['PROJ-1', { customfield_10020: 77 }],
      ['PROJ-1', { customfield_10501: [{ value: 'A' }, { value: 'B' }] }],
    ]);
  });

  it('says so and writes nothing when no field has the name', async () => {
    const d = deps({ getFields: async () => [], updateIssue: async () => { throw new Error('must not write'); } } as never);
    await expect(d.setField('PROJ-1', 'Nope', 'x')).rejects.toThrow('No field named "Nope" was found. Nothing was changed.');
  });
});

describe('extra columns', () => {
  const fields = async () => [
    { id: 'customfield_1', name: 'Team', schema: { type: 'string' } },
    { id: 'fixVersions', name: 'Fix versions', schema: { type: 'array' } },
  ];

  it('names the configured columns after their fields and warns once about an unknown one', async () => {
    const warnings: string[] = [];
    const d = deps({ getFields: fields } as never, true, { searchFields: ['customfield_1'], cleanupFields: ['fixVersions', 'customfield_9'] }, warnings);
    expect(await d.extraColumns()).toEqual({
      search: [{ id: 'customfield_1', name: 'Team' }],
      cleanup: [{ id: 'fixVersions', name: 'Fix versions' }, { id: 'customfield_9', name: 'customfield_9' }],
    });
    expect(warnings).toEqual(['Unrecognized field in cleanupFields: customfield_9']);
  });

  it('asks Jira for no field names when no extra column is configured', async () => {
    let asked = 0;
    const d = deps({ getFields: async () => { asked++; return []; } } as never);
    expect(await d.extraColumns()).toEqual({ search: [], cleanup: [] });
    expect(asked).toBe(0);
  });

  it('reads each ticket\'s extra fields as plain text', async () => {
    const requested: string[][] = [];
    const d = deps({
      getFields: fields,
      searchJql: async (_jql: string, _max?: number, _startAt?: number, extra?: string[]) => {
        requested.push(extra ?? []);
        const one = issue(1);
        (one.fields as Record<string, unknown>).fixVersions = [{ name: '3.2' }, { name: '3.3' }];
        return { issues: [one], total: 1 };
      },
    } as never, true, { cleanupFields: ['fixVersions', 'customfield_1'] });
    const { rows } = await d.search('project = PROJ', 300, ['fixVersions', 'customfield_1']);
    expect(requested[0]).toEqual(['fixVersions', 'customfield_1']);
    expect(rows[0].extra).toEqual({ fixVersions: '3.2, 3.3', customfield_1: '' });
  });
});

describe('what a cleanup reads', () => {
  it('reads a subtask\'s parent key', async () => {
    const d = deps({
      searchJql: async () => {
        const sub = issue(11);
        (sub.fields as Record<string, unknown>).parent = { key: 'PROJ-10' };
        return { issues: [sub], total: 1 };
      },
    } as never);
    const { rows } = await d.search('parent in ("PROJ-10")', 300, []);
    expect(rows[0].parent).toBe('PROJ-10');
  });

  it('finds no rules and no workflow without a workspace folder', async () => {
    const d = deps({} as never);
    expect(await d.cleanupRules()).toEqual([]);
    expect(await d.workflowGraph('PROJ', 'Bug')).toBeUndefined();
  });

  it('reads the resolution names Jira offers', async () => {
    const d = deps({ getResolutions: async () => [{ name: 'Fixed' }, { name: 'Duplicate' }] } as never);
    expect(await d.resolutions()).toEqual(['Fixed', 'Duplicate']);
  });
});

describe('the workflow a cleanup board follows', () => {
  afterEach(() => removeTempDirs());

  it('takes a cached workflow without asking Jira', async () => {
    const folder = makeTempDir();
    const graph = { Open: [{ id: '1', name: 'Close', to: 'Done' }] };
    writeFileSync(join(folder, '.jira-workflow-cache.json'), JSON.stringify({ PROJ: { Bug: { discovered: '2026-11-01', graph } } }));
    const client = new MockJiraClient();
    client.getProjectStatuses = async () => { throw new Error('Jira was asked'); };
    const d = deps(client as never, true, {}, [], folder);
    expect(await d.workflowGraph('PROJ', 'Bug')).toEqual(graph);
  });

  it('discovers an uncached workflow once and keeps it for the next reading', async () => {
    const folder = makeTempDir();
    const client = new MockJiraClient();
    let asked = 0;
    const statuses = client.getProjectStatuses.bind(client);
    client.getProjectStatuses = async (project: string, issueType: string) => { asked++; return statuses(project, issueType); };
    const d = deps(client as never, true, {}, [], folder);
    const first = await d.workflowGraph('PROJ', 'Bug');
    expect(first && Object.keys(first).length).toBeGreaterThan(0);
    expect(existsSync(join(folder, '.jira-workflow-cache.json'))).toBe(true);
    expect(await d.doneStatuses('PROJ', 'Bug')).toEqual(['Done']);
    expect(await d.workflowGraph('PROJ', 'Bug')).toEqual(first);
    expect(asked).toBe(1);
  });

  it('knows no workflow when discovery finds no statuses', async () => {
    const folder = makeTempDir();
    const client = new MockJiraClient();
    client.getProjectStatuses = async () => [];
    const d = deps(client as never, true, {}, [], folder);
    expect(await d.workflowGraph('PROJ', 'Bug')).toBeUndefined();
  });
});

describe('the check before writing, as the board keeps it', () => {
  const access = { configured: true, config: { baseUrl: 'https://jira.example.com', token: 'x', searchFields: [], cleanupFields: [] }, client: {} } as unknown as JiraAccess;
  const withStore = (store?: { get(): boolean | undefined; set(on: boolean): Promise<void> }) =>
    ticketListJiraDeps({ getJira: async () => access, workspaceFolder: () => undefined, now: () => 1, ...(store ? { preferences: store } : {}) });

  it('is on when nothing was stored, and when there is nowhere to store it', async () => {
    expect(await withStore({ get: () => undefined, set: async () => undefined }).checkBeforeWrite()).toBe(true);
    expect(await withStore().checkBeforeWrite()).toBe(true);
  });

  it('keeps the developer\'s choice where the extension stores it', async () => {
    let kept: boolean | undefined;
    const d = withStore({ get: () => kept, set: async on => { kept = on; } });
    await d.setCheckBeforeWrite(false);
    expect(kept).toBe(false);
    expect(await d.checkBeforeWrite()).toBe(false);
    await d.setCheckBeforeWrite(true);
    expect(await d.checkBeforeWrite()).toBe(true);
  });
});
