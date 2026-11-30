import { FILTER_ID_PATTERN } from '../../utils/jiraSystemFilters';
import type { JiraAccess } from '../../tools/jiraTools/jiraAccess';
import { ISSUE_KEY_PATTERN, TicketService } from '../../services/TicketService';
import { discoverAndCacheWorkflow, loadWorkflowCache, resolveAndApplyTransition } from '../../services/WorkflowService';
import { TemplateService } from '../../templates/TemplateService';
import type { DiagLogger } from '../../utils/diagTypes';
import { describeJiraFailure } from '../../utils/jiraFailureText';
import type { JiraFieldMeta } from '../../jira/IJiraClient';
import { isEmptyRendered, renderFieldValue } from '../../services/fieldText';
import { resolveExtraColumns } from '../../services/extraColumns';
import type { ExtraColumn, SearchProgress, TicketListDeps, TicketRow } from './kind';

// What the ticket list board needs from Jira, built on the services the Jira tools use: the same
// search, the same move (direct, along the cached workflow, or after discovering it once) and the
// same field update. Failures are worded as status and short reason; Jira's response body never
// reaches the page.

const PAGE_SIZE = 100;
/** The fields a ticket row shows or needs; the search asks for these and the extra columns, and nothing else. */
const ROW_FIELDS = ['summary', 'status', 'issuetype', 'assignee', 'priority', 'updated', 'parent'];

export interface TicketListJiraOptions {
  getJira(): Promise<JiraAccess>;
  /** The first workspace folder, where the workflow cache lives. */
  workspaceFolder(): string | undefined;
  now(): number;
  /** Where the board's own settings are kept, outside its sessions; absent means the defaults and no memory. */
  preferences?: { get(): boolean | undefined; set(on: boolean): Promise<void> };
  onDiag?: DiagLogger;
}

/**
 * A field value as the board keeps it: plain text, without the markdown emphasis the chat tables use. A field with no
 * value (or no field description) is the raw empty string, never a word, so a sort can tell it from a value; the page
 * shows "Not set" for it.
 */
function plainFieldText(value: unknown, meta: JiraFieldMeta | undefined): string {
  if (!meta) return '';
  const rendered = renderFieldValue(value, meta);
  return isEmptyRendered(rendered) ? '' : rendered.replace(/^_(.*)_$/, '$1');
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  const v = value as { displayName?: unknown; name?: unknown } | null;
  return typeof v?.displayName === 'string' ? v.displayName : typeof v?.name === 'string' ? v.name : '';
}

export function ticketListJiraDeps(options: TicketListJiraOptions): TicketListDeps {
  const jira = async () => {
    const access = await options.getJira();
    if (!access.configured) throw new Error('Jira is not set up in this window.');
    return { access, client: access.client, ticketService: new TicketService(access.client, options.onDiag) };
  };
  /** Runs a Jira call and words its failure without the response body. */
  const guarded = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (err) {
      options.onDiag?.('warn', 'Ticket list: Jira call failed', { error: err instanceof Error ? err.message : String(err) });
      throw new Error(describeJiraFailure(err));
    }
  };

  // Field names are read once per window and only when an extra column is configured.
  let fieldMeta: Promise<JiraFieldMeta[]> | undefined;
  const metaById = async (): Promise<Map<string, JiraFieldMeta>> => {
    const { ticketService } = await jira();
    fieldMeta ??= ticketService.getFieldMeta().catch(err => { fieldMeta = undefined; throw err; });
    return new Map((await fieldMeta).map(m => [m.id, m]));
  };

  return {
    extraColumns: async () => {
      const access = await options.getJira();
      const search = access.configured ? access.config.searchFields : [];
      const cleanup = access.configured ? access.config.cleanupFields : [];
      if (search.length + cleanup.length === 0) return { search: [], cleanup: [] };
      const loadMeta = async () => [...(await guarded(metaById)).values()];
      const columns = async (ids: string[], setting: string): Promise<ExtraColumn[]> =>
        (await resolveExtraColumns(ids, loadMeta, { setting, keepUnknown: true, onDiag: options.onDiag })).map(({ id, name }) => ({ id, name }));
      return { search: await columns(search, 'searchFields'), cleanup: await columns(cleanup, 'cleanupFields') };
    },

    jiraConfigured: async () => (await options.getJira()).configured,
    baseUrl: async () => {
      const access = await options.getJira();
      return access.configured ? access.config.baseUrl : undefined;
    },
    now: options.now,
    ...(options.onDiag ? { onDiag: options.onDiag } : {}),
    // On unless the developer turned it off on the board.
    checkBeforeWrite: async () => options.preferences?.get() ?? true,
    setCheckBeforeWrite: async on => { await options.preferences?.set(on); },

    resolveFilter: async filter => {
      try {
        const { ticketService } = await jira();
        if (FILTER_ID_PATTERN.test(filter)) {
          const found = await ticketService.getFilterById(filter);
          return { id: String(found.id), name: found.name, jql: found.jql };
        }
        const matches = await ticketService.searchFiltersByName(filter);
        if (matches.length === 0) return `no saved filter matches "${filter}".`;
        if (matches.length > 1) return `several saved filters match "${filter}": ${matches.slice(0, 8).map(f => `${f.name} (id ${f.id})`).join(', ')}. Ask again with one filter's id.`;
        return { id: String(matches[0].id), name: matches[0].name, jql: matches[0].jql };
      } catch (err) {
        return `the saved filter could not be read: ${describeJiraFailure(err)}`;
      }
    },

    search: (jql, limit, extraFieldIds, onPage?: (progress: SearchProgress) => void) => guarded(async () => {
      const { ticketService } = await jira();
      const meta = extraFieldIds.length > 0 ? await metaById() : new Map<string, JiraFieldMeta>();
      const rows: TicketRow[] = [];
      let startAt = 0;
      let token: string | undefined;
      let more = true;
      let pages = 0;
      while (more && rows.length < limit) {
        const started = options.now();
        const page = await ticketService.searchTicketsRaw(jql, Math.min(PAGE_SIZE, limit - rows.length), extraFieldIds, startAt, token, ROW_FIELDS);
        pages++;
        options.onDiag?.('info', 'Ticket list: read a page of tickets', { page: pages, rows: page.issues.length, ms: options.now() - started });
        for (const issue of page.issues) {
          rows.push({
            key: issue.key,
            summary: issue.fields.summary ?? '',
            status: issue.fields.status?.name ?? '',
            issueType: issue.fields.issuetype?.name ?? '',
            assignee: textOf(issue.fields.assignee),
            priority: issue.fields.priority?.name ?? '',
            updated: typeof issue.fields.updated === 'string' ? issue.fields.updated : '',
            ...(issue.fields.parent?.key ? { parent: issue.fields.parent.key } : {}),
            ...(extraFieldIds.length > 0 ? {
              extra: Object.fromEntries(extraFieldIds.map(id => [id, plainFieldText((issue.fields as Record<string, unknown>)[id], meta.get(id))])),
            } : {}),
          });
        }
        startAt += page.issues.length;
        token = page.nextPageToken;
        const total = page.total;
        more = page.issues.length > 0 && page.isLast !== true && (token !== undefined || total === undefined || startAt < total);
        const expected = total === undefined ? 0 : Math.ceil(Math.min(total, limit) / PAGE_SIZE);
        if (onPage && expected > 1) onPage({ page: pages, pages: expected, read: rows.length, total: Math.min(total ?? rows.length, limit) });
      }
      return { rows, truncated: more };
    }),

    // The rules are read on every call, so an edit to the file shows on the next load.
    cleanupRules: async () => {
      const folder = options.workspaceFolder();
      return folder ? new TemplateService(folder).loadTemplates().cleanupRules : [];
    },

    workflowGraph: async (projectKey, issueType) => {
      const folder = options.workspaceFolder();
      const cached = folder ? loadWorkflowCache(folder)[projectKey]?.[issueType]?.graph : undefined;
      if (cached && Object.keys(cached).length > 0) return cached;
      if (!folder) return undefined;
      const { client } = await jira();
      const discovered = await guarded(() => discoverAndCacheWorkflow(client, folder, projectKey, issueType));
      return Object.keys(discovered.graph).length > 0 ? discovered.graph : undefined;
    },

    doneStatuses: async (projectKey, issueType) => {
      const folder = options.workspaceFolder();
      return folder ? loadWorkflowCache(folder)[projectKey]?.[issueType]?.doneStatuses : undefined;
    },

    resolutions: () => guarded(async () => {
      const { ticketService } = await jira();
      return (await ticketService.getResolutions()).map(r => r.name);
    }),

    // Read through a search, like the board's own reading: a search reports `updated` in whole seconds and a
    // single-ticket read keeps the milliseconds, so times from the two never compare equal.
    readTicket: async key => {
      if (!ISSUE_KEY_PATTERN.test(key)) throw new Error(`"${key}" is not a ticket key.`);
      const { ticketService } = await jira();
      try {
        const found = (await ticketService.searchTicketsRaw(`key = "${key}"`, 1, ['updated'])).issues[0];
        if (!found) return undefined;
        return { status: found.fields.status?.name ?? '', updated: typeof found.fields.updated === 'string' ? found.fields.updated : '' };
      } catch (err) {
        // Jira answers a search for a key that does not exist with a 400 that says so.
        const { status, message, body } = (err ?? {}) as { status?: unknown; message?: unknown; body?: unknown };
        if (status === 400 && /does not exist/i.test(`${String(message)} ${String(body ?? '')}`)) return undefined;
        throw new Error(describeJiraFailure(err));
      }
    },

    move: (key, status, resolution) => guarded(async () => {
      const { client, ticketService } = await jira();
      const folder = options.workspaceFolder();
      const attempt = () => resolveAndApplyTransition(client, ticketService, folder ?? '', key, status, resolution);
      let result = await attempt();
      // No direct transition and no cached path: discover the workflow once, then try again.
      if (result.kind === 'unavailable' && folder && result.issueType) {
        const discovery = await discoverAndCacheWorkflow(client, folder, result.projectKey, result.issueType);
        if (Object.keys(discovery.graph).length > 0) result = await attempt();
      }
      switch (result.kind) {
        case 'alreadyThere': return `already in ${result.currentStatus}`;
        case 'direct':
        case 'multiHop': return `moved to ${result.toStatus}`;
        case 'partialFailure':
          throw new Error(`stopped partway: last confirmed in ${result.landedStatus} after ${result.completedHops} of ${result.totalHops} steps. ${result.error}`);
        case 'unavailable': {
          const reach = result.available.length > 0 ? ` It can reach: ${result.available.join(', ')}.` : '';
          throw new Error(`no path from ${result.currentStatus} to ${status}.${reach}`);
        }
      }
    }),

    // The same update the field tool makes: any field by name or id, a sprint by its name, a list
    // field from comma-separated values, which can also gain or lose single values.
    setField: (key, field, value, operation) => guarded(async () => {
      const { access, ticketService } = await jira();
      const outcome = await ticketService.updateAnyField(key, field, value, operation, access.config.baseUrl);
      if (!outcome.written) throw new Error(outcome.message);
      return outcome.message;
    }),
  };
}
