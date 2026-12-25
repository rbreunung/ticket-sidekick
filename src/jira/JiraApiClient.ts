import type {
  IJiraClient,
  JiraComment,
  JiraCreatedIssue,
  JiraEditMetaField,
  JiraFieldMeta,
  JiraFilter,
  JiraIssue,
  JiraIssueLinkType,
  JiraMyFiltersResult,
  JiraProject,
  JiraProjectSummary,
  JiraProjectStatus,
  JiraRemoteLink,
  JiraSearchResult,
  JiraSprintCandidate,
  JiraTransition,
  JiraUser, JiraCreateField, } from './IJiraClient';
import { fetchWithRetry } from '../utils/fetchWithRetry';
import { ApiError, JiraApiError } from '../utils/apiError';
import type { DiagLogger } from '../utils/diagTypes';

export { JiraApiError } from '../utils/apiError';

type AuthType = 'datacenter' | 'cloud';

// A failed authentication should never be swallowed as "no data" — surface it so the user
// fixes their credentials instead of seeing silently empty results.
function isAuthError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

async function assertJsonContentType(response: Response): Promise<void> {
  const ct = response.headers.get('content-type') ?? '';
  if (ct.includes('text/html')) {
    const snippet = await response.text().then(t => t.slice(0, 120)).catch(() => '');
    throw new Error(
      `Jira API returned HTML instead of JSON (HTTP ${response.status}). ` +
      `Check that 'ticketSidekick.jira.baseUrl' points to the Jira root ` +
      `(e.g. https://server.com/jira — not just https://server.com). ` +
      `A proxy or redirect may also be intercepting the request.\n` +
      `Response preview: ${snippet}`,
    );
  }
}

/**
 * Build a safe multipart `Content-Disposition` value for a file part.
 *
 * Attachment filenames can originate from received emails (untrusted). Interpolating them
 * raw allows a `"` to break the header or CR/LF to inject extra headers. We emit a
 * sanitized ASCII `filename="…"` fallback (control chars and quotes/backslashes removed,
 * non-ASCII degraded) plus an RFC 5987 `filename*=UTF-8''…` carrying the real (percent-
 * encoded) name so Unicode filenames still round-trip.
 */
export function buildFileContentDisposition(filename: string): string {
  const fallback = filename
    .replace(/[\x00-\x1f\x7f]/g, '') // control chars incl. CR/LF
    .replace(/["\\]/g, '')           // quote/backslash would break the quoted-string
    .replace(/[^\x20-\x7e]/g, '_');  // degrade remaining non-ASCII
  const encoded = encodeURIComponent(filename)
    .replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `form-data; name="file"; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** Maximum attachment size we will attempt to upload (the whole file is held in memory). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/**
 * Throw a clear, actionable error when a base64 attachment would exceed the size limit —
 * computed from the base64 length (no allocation) so a huge file fails fast instead of
 * triggering an opaque buffer-allocation error during the multipart build.
 */
export function assertAttachmentWithinLimit(
  filename: string,
  contentBytes: string,
  maxBytes: number = MAX_ATTACHMENT_BYTES,
): void {
  const estimatedBytes = Math.floor((contentBytes.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
    throw new JiraApiError(
      `Attachment "${filename}" is ~${mb(estimatedBytes)} MB, exceeding the ${mb(maxBytes)} MB upload limit.`,
      413,
      'attachment',
    );
  }
}

export interface JiraApiClientConfig {
  baseUrl: string;
  authType: AuthType;
  token: string;
  sprintBoardId?: number;
  onDiag?: DiagLogger;
}

export class JiraApiClient implements IJiraClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly authType: AuthType;
  private readonly sprintBoardId?: number;
  private readonly onDiag?: DiagLogger;

  constructor(config: JiraApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.authType = config.authType;
    this.authHeader = config.authType === 'cloud'
      ? `Basic ${config.token}`
      : `Bearer ${config.token}`;
    this.sprintBoardId = config.sprintBoardId;
    this.onDiag = config.onDiag;
  }

  // Descriptions and comments always use REST API v2 (plain text / Jira wiki markup).
  // For Cloud-only fields that require v3 ADF, use requestV3() when needed.
  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}/rest/api/2${path}`;
    const response = await fetchWithRetry(url, {
      ...options,
      headers: {
        Authorization: this.authHeader,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json',
        ...(options.headers ?? {}),
      },
    });
    if (!response.ok) {
      if (response.status === 401) throw new JiraApiError(`Authentication failed at ${url}. Check your credentials.`, 401, url);
      if (response.status === 404) throw new JiraApiError(`Not found: ${url}`, 404, url);
      const body = await response.text().catch(() => '');
      throw new JiraApiError(`Jira API error ${response.status} ${response.statusText} at ${url}${body ? ` — ${body}` : ''}`, response.status, url, body);
    }
    if (response.status === 204) return undefined as T;
    await assertJsonContentType(response);
    return response.json() as Promise<T>;
  }

  private async agileRequest<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}/rest/agile/1.0${path}`;
    const response = await fetchWithRetry(url, {
      headers: {
        Authorization: this.authHeader,
        Accept: 'application/json',
      },
    });
    if (!response.ok) throw new JiraApiError(`Jira Agile API error ${response.status} ${response.statusText} at ${url}`, response.status, url);
    await assertJsonContentType(response);
    return response.json() as Promise<T>;
  }

  private async requestV3<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}/rest/api/3${path}`;
    const response = await fetchWithRetry(url, {
      ...options,
      headers: {
        Authorization: this.authHeader,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json',
        ...(options.headers ?? {}),
      },
    });
    if (!response.ok) {
      if (response.status === 401) throw new JiraApiError(`Authentication failed at ${url}. Check your credentials.`, 401, url);
      if (response.status === 404) throw new JiraApiError(`Not found: ${url}`, 404, url);
      const body = await response.text().catch(() => '');
      throw new JiraApiError(`Jira API error ${response.status} ${response.statusText} at ${url}${body ? ` — ${body}` : ''}`, response.status, url, body);
    }
    if (response.status === 204) return undefined as T;
    await assertJsonContentType(response);
    return response.json() as Promise<T>;
  }

  private async teamsRequest<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}/rest/teams/1.0${path}`;
    const response = await fetchWithRetry(url, {
      headers: {
        Authorization: this.authHeader,
        Accept: 'application/json',
      },
    });
    if (!response.ok) throw new JiraApiError(`Jira Teams API error ${response.status} ${response.statusText} at ${url}`, response.status, url);
    await assertJsonContentType(response);
    return response.json() as Promise<T>;
  }

  async getIssue(issueKey: string): Promise<JiraIssue> {
    return this.request<JiraIssue>(`/issue/${issueKey}`);
  }

  async updateIssue(issueKey: string, fields: Record<string, unknown>): Promise<void> {
    await this.request<void>(`/issue/${issueKey}`, {
      method: 'PUT',
      body: JSON.stringify({ fields }),
    });
  }

  async addComment(issueKey: string, body: string): Promise<void> {
    await this.request<void>(`/issue/${issueKey}/comment`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  }

  // Jira answers POST /issueLink with 201 and an empty body, so this bypasses request()'s
  // JSON parsing. POST is never retried by fetchWithRetry, so a link is never created twice.
  async createIssueLink(inwardKey: string, outwardKey: string, typeName: string): Promise<void> {
    const url = `${this.baseUrl}/rest/api/2/issueLink`;
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        type: { name: typeName },
        inwardIssue: { key: inwardKey },
        outwardIssue: { key: outwardKey },
      }),
    });
    if (!response.ok) {
      if (response.status === 401) throw new JiraApiError(`Authentication failed at ${url}. Check your credentials.`, 401, url);
      const body = await response.text().catch(() => '');
      throw new JiraApiError(`Issue link failed (${response.status}) at ${url}${body ? ` — ${body}` : ''}`, response.status, url, body);
    }
  }

  async uploadAttachment(issueKey: string, filename: string, contentType: string, contentBytes: string): Promise<void> {
    assertAttachmentWithinLimit(filename, contentBytes);
    const url = `${this.baseUrl}/rest/api/2/issue/${issueKey}/attachments`;
    const buffer = Buffer.from(contentBytes, 'base64');
    const boundary = `----boundary${Date.now()}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: ${buildFileContentDisposition(filename)}\r\nContent-Type: ${contentType}\r\n\r\n`),
      buffer,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'X-Atlassian-Token': 'nocheck',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    if (!response.ok) {
      const text = await response.text();
      throw new JiraApiError(`Attachment upload failed (${response.status}): ${text}`, response.status, url, text);
    }
  }

  async searchJql(jql: string, maxResults = 20, startAt?: number, extraFields: string[] = [], pageToken?: string, onlyFields?: string[]): Promise<JiraSearchResult> {
    // U5: 'issuetype' added unconditionally (same convention as the other always-requested
    // fields here) so search-result sessions can record each ticket's issue type/project for
    // R8's sprint-refine-chip eligibility check without a second fetch.
    const baseFields = ['summary', 'status', 'assignee', 'priority', 'labels', 'fixVersions', 'reporter', 'subtasks', 'parent', 'issuetype'];
    const usual = onlyFields ?? baseFields;
    const fields = [...usual, ...extraFields.filter(f => !usual.includes(f))];
    let qs = `jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&${fields.map(f => `fields=${encodeURIComponent(f)}`).join('&')}`;
    // Cloud removed /rest/api/2/search (410); must use /rest/api/3/search/jql, which pages by
    // `nextPageToken` and ignores `startAt`.
    if (this.authType === 'cloud' && pageToken !== undefined) {
      qs += `&nextPageToken=${encodeURIComponent(pageToken)}`;
    } else if (startAt !== undefined) {
      qs += `&startAt=${startAt}`;
    }
    if (this.authType === 'cloud') {
      return this.requestV3<JiraSearchResult>(`/search/jql?${qs}`);
    }
    return this.request<JiraSearchResult>(`/search?${qs}`);
  }

  async findUser(query: string): Promise<JiraUser[]> {
    return this.request<JiraUser[]>(`/user/search?query=${encodeURIComponent(query)}`);
  }

  async getTransitions(issueKey: string): Promise<JiraTransition[]> {
    // expand=transitions.fields surfaces each transition's own resolution requirement
    // (KTD1) — passed through unchanged; an instance that omits `fields` even when
    // requested just leaves it undefined, which callers already treat as "not required".
    const result = await this.request<{ transitions: JiraTransition[] }>(
      `/issue/${issueKey}/transitions?expand=transitions.fields`,
    );
    return result.transitions;
  }

  async executeTransition(issueKey: string, transitionId: string, fields?: Record<string, unknown>): Promise<void> {
    const body: Record<string, unknown> = { transition: { id: transitionId } };
    if (fields) body.fields = fields;
    await this.request<void>(`/issue/${issueKey}/transitions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async getResolutions(): Promise<Array<{ name: string }>> {
    return this.request<Array<{ name: string }>>('/resolution');
  }

  async getIssueLinkTypes(): Promise<JiraIssueLinkType[]> {
    const result = await this.request<{ issueLinkTypes?: JiraIssueLinkType[] }>('/issueLinkType');
    return result.issueLinkTypes ?? [];
  }

  async getCurrentUser(): Promise<JiraUser> {
    return this.request<JiraUser>('/myself');
  }

  async getProject(projectKey: string): Promise<JiraProject> {
    return this.request<JiraProject>(`/project/${projectKey}`);
  }

  async listProjects(): Promise<JiraProjectSummary[]> {
    const data = await this.request<Array<Partial<JiraProjectSummary>>>('/project');
    return (Array.isArray(data) ? data : [])
      .filter((p): p is JiraProjectSummary => typeof p.key === 'string' && typeof p.name === 'string')
      .map(p => ({ id: String(p.id ?? ''), key: p.key, name: p.name }));
  }

  async getProjectStatuses(projectKey: string, issueType: string): Promise<string[]> {
    const data = await this.request<JiraProjectStatus[]>(`/project/${projectKey}/statuses`);
    const match = data.find((t) => t.name.toLowerCase() === issueType.toLowerCase());
    return match ? match.statuses.map((s) => s.name) : [];
  }

  async getDoneStatuses(projectKey: string, issueType: string): Promise<string[]> {
    const data = await this.request<JiraProjectStatus[]>(`/project/${projectKey}/statuses`);
    const match = data.find((t) => t.name.toLowerCase() === issueType.toLowerCase());
    return match ? match.statuses.filter((s) => s.statusCategory?.key === 'done').map((s) => s.name) : [];
  }

  async getSprintByName(projectKey: string, sprintName: string): Promise<{ id: number }> {
    const boardIds = this.sprintBoardId
      ? [this.sprintBoardId]
      : await this.getSprintBoardIds(projectKey);
    for (const boardId of boardIds) {
      try {
        const sprints = await this.agileRequest<{ values: Array<{ id: number; name: string }> }>(
          `/board/${boardId}/sprint?state=active,future`,
        );
        const match = sprints.values.find((s) => s.name === sprintName);
        if (match) return { id: match.id };
      } catch (err) {
        // Kanban (and other non-Scrum) boards reject sprint queries — skip them. But an
        // auth failure must surface rather than silently yield no sprints.
        if (isAuthError(err)) throw err;
        this.onDiag?.('warn', `Board ${boardId} skipped (non-Scrum) while resolving sprint "${sprintName}"`, { boardId, sprintName });
      }
    }
    throw new Error(`Sprint '${sprintName}' not found in project ${projectKey}.`);
  }

  private async getSprintBoardIds(projectKey: string): Promise<number[]> {
    const boards = await this.agileRequest<{ values: Array<{ id: number; type: string }> }>(
      `/board?projectKeyOrId=${encodeURIComponent(projectKey)}`,
    );
    return boards.values.filter(b => b.type === 'scrum').map(b => b.id);
  }

  async getTeamByName(name: string): Promise<{ id: string }> {
    if (this.authType !== 'datacenter') {
      throw new Error(`Could not resolve team '${name}' — use id instead`);
    }
    const result = await this.teamsRequest<{ values: Array<{ id: string; displayName: string }> }>(
      `/teams/find?query=${encodeURIComponent(name)}`,
    );
    const match = result.values?.find((t) => t.displayName.toLowerCase() === name.toLowerCase());
    if (!match) throw new Error(`Could not resolve team '${name}' — use id instead`);
    return { id: match.id };
  }

  async getIssueComments(issueKey: string, maxResults: number, startAt = 0): Promise<{ comments: JiraComment[]; total: number }> {
    const data = await this.request<{ comments: JiraComment[]; total: number }>(
      `/issue/${issueKey}/comment?maxResults=${maxResults}&startAt=${startAt}&orderBy=created`,
    );
    return { comments: data.comments, total: data.total };
  }

  async getAllComments(issueKey: string): Promise<JiraComment[]> {
    return this.collectPaginated<JiraComment>((startAt) =>
      this.getIssueComments(issueKey, 100, startAt).then(({ comments, total }) => ({ items: comments, total })));
  }

  async downloadAttachment(content: string): Promise<Uint8Array> {
    const response = await fetchWithRetry(content, {
      headers: { Authorization: this.authHeader },
    });
    if (!response.ok) {
      throw new Error(`Failed to download attachment: HTTP ${response.status} ${response.statusText}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async createIssue(
    projectKey: string,
    summary: string,
    issueType: string,
    additionalFields?: Record<string, unknown>,
  ): Promise<JiraCreatedIssue> {
    return this.request<JiraCreatedIssue>('/issue', {
      method: 'POST',
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          summary,
          issuetype: { name: issueType },
          ...additionalFields,
        },
      }),
    });
  }

  async getFilterById(id: string): Promise<JiraFilter> {
    return this.request<JiraFilter>(`/filter/${encodeURIComponent(id)}`);
  }

  async searchFiltersByName(name: string): Promise<JiraFilter[]> {
    const data = await this.request<{ values: JiraFilter[] }>(
      `/filter/search?filterName=${encodeURIComponent(name)}&expand=jql&maxResults=10`,
    );
    return data.values;
  }

  async getFields(): Promise<JiraFieldMeta[]> {
    return this.request<JiraFieldMeta[]>('/field');
  }

  async getEditMeta(issueKey: string): Promise<Record<string, JiraEditMetaField>> {
    const data = await this.request<{ fields: Record<string, JiraEditMetaField> }>(
      `/issue/${encodeURIComponent(issueKey)}/editmeta`,
    );
    return data.fields;
  }

  /**
   * Generic pagination collector for the granular createmeta endpoints (and any future
   * offset/total/isLast-shaped listing). Mirrors getAllComments()'s loop convention: stop
   * on an empty page, once `collected.length >= total`, once `isLast` reports true, or once
   * `stopWhen` (an early-exit search predicate) is satisfied — with a hard iteration cap as
   * a backstop against a server response that never advances.
   */
  private async collectPaginated<T>(
    fetchPage: (startAt: number) => Promise<{ items: T[]; total?: number; isLast?: boolean }>,
    stopWhen?: (collected: T[]) => boolean,
  ): Promise<T[]> {
    const collected: T[] = [];
    let startAt = 0;
    const maxIterations = 1000;
    let stoppedCleanly = false;
    for (let i = 0; i < maxIterations; i++) {
      const { items, total, isLast } = await fetchPage(startAt);
      collected.push(...items);
      if (items.length === 0 || isLast === true || (total !== undefined && collected.length >= total) || stopWhen?.(collected)) {
        stoppedCleanly = true;
        break;
      }
      startAt += items.length;
    }
    // A response that never advances (or a truly unbounded list) exhausts the cap without any
    // clean stop condition firing — the result is a silent partial page, not the real full list.
    // Callers (e.g. the R4 empty-result warning) can't tell that apart from a legitimate empty
    // result without this signal, so log it as a warning rather than returning silently.
    if (!stoppedCleanly) {
      this.onDiag?.('warn', 'Pagination hit the iteration cap without a clean stop condition', { maxIterations, collected: collected.length });
    }
    return collected;
  }

  /**
   * Paginated fetch against the granular createmeta family, branched by authType like
   * searchJql(): v2 `values`/`isLast` for Data Center, v3 `requestV3()` keyed by `cloudKey`
   * (no `isLast`) for Cloud — Cloud does not support the v2 granular path. Shared by
   * resolveIssueTypeId (the issue-types list) and getRequiredFields (the per-type fields list).
   */
  private async fetchCreateMetaList<T, K extends string>(
    basePath: string,
    cloudKey: K,
    stopWhen?: (collected: T[]) => boolean,
  ): Promise<T[]> {
    return this.authType === 'cloud'
      ? this.collectPaginated<T>((startAt) =>
          this.requestV3<Record<K, T[]> & { total?: number }>(`${basePath}?startAt=${startAt}`)
            .then((data) => ({ items: data[cloudKey] ?? [], total: data.total })), stopWhen)
      : this.collectPaginated<T>((startAt) =>
          this.request<{ values: T[]; total?: number; isLast?: boolean }>(`${basePath}?startAt=${startAt}`)
            .then((data) => ({ items: data.values ?? [], total: data.total, isLast: data.isLast })), stopWhen);
  }

  /**
   * Resolves an issue type's id by case-insensitive name match against the project-scoped
   * createmeta issue-type list — the same granular family used to fetch fields, not a
   * global issue-type list (consistent with TicketService.getIssueTypes()'s project scope).
   * Stops paginating as soon as a match is found rather than draining every page.
   */
  private async resolveIssueTypeId(projectKey: string, issueType: string): Promise<string | undefined> {
    type ListItem = { id: string; name: string };
    const basePath = `/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`;
    const lowerName = issueType.toLowerCase();
    const items = await this.fetchCreateMetaList<ListItem, 'issueTypes'>(basePath, 'issueTypes',
      (collected) => collected.some((it) => it.name.toLowerCase() === lowerName));
    return items.find((it) => it.name.toLowerCase() === lowerName)?.id;
  }

  async getRequiredFields(projectKey: string, issueType: string, issueTypeId?: string): Promise<JiraFieldMeta[]> {
    return (await this.getCreateFields(projectKey, issueType, issueTypeId))
      .filter(field => field.required)
      .map(({ id, name, schema }) => ({ id, name, schema }));
  }

  async getCreateFields(projectKey: string, issueType: string, issueTypeId?: string): Promise<JiraCreateField[]> {
    type CreateMetaFieldItem = {
      fieldId: string;
      name: string;
      required: boolean;
      schema: { type: string; items?: string; custom?: string };
    };
    const resolvedId = issueTypeId ?? await this.resolveIssueTypeId(projectKey, issueType);
    if (!resolvedId) return [];

    const basePath = `/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes/${encodeURIComponent(resolvedId)}`;
    let fieldItems: CreateMetaFieldItem[];
    try {
      fieldItems = await this.fetchCreateMetaList<CreateMetaFieldItem, 'fields'>(basePath, 'fields');
    } catch (err) {
      // A caller-supplied issueTypeId (from a caller's own project-schema lookup, not the
      // permission-scoped createmeta list resolveIssueTypeId() uses) can name a type the caller
      // can't create — Jira 404s the per-type endpoint in that case. Degrade the same way the
      // permission-scoped path already does (empty result, not a thrown error) rather than
      // surfacing a raw HTTP error for the identical underlying permission gap.
      if (err instanceof ApiError && err.status === 404) {
        this.onDiag?.('warn', `No required fields — ${projectKey}/${resolvedId} (404)`, { projectKey, issueTypeId: resolvedId });
        return [];
      }
      throw err;
    }

    return fieldItems.map((field) => ({ id: field.fieldId, name: field.name, schema: field.schema, required: field.required === true }));
  }

  async getRemoteLinks(issueKey: string): Promise<JiraRemoteLink[]> {
    try {
      return await this.request<JiraRemoteLink[]>(`/issue/${issueKey}/remotelink`);
    } catch (err) {
      // A 404 means the issue has no remote links (or the feature is absent) — return empty.
      // Auth/server errors must surface rather than masquerade as "no links".
      if (err instanceof ApiError && err.status === 404) {
        this.onDiag?.('warn', `No remote links — ${issueKey} (404)`, { issueKey });
        return [];
      }
      throw err;
    }
  }

  /**
   * Favourite filters (`GET /filter/favourite`) plus filters owned by the current user. There
   * is no dedicated "owned filters" endpoint on either DC or Cloud, so ownership is expressed
   * as a `/filter/search` scoped to the current user's owner identifier — DC: username
   * (`owner=`), Cloud: `accountId` (`accountId=`). Each source is fetched concurrently and
   * independently: one failing does not suppress the other's result (R10), but a genuine auth
   * failure (401) still rethrows rather than being reported as a mere "source failed".
   */
  async getMyFilters(): Promise<JiraMyFiltersResult> {
    const failedSources: JiraMyFiltersResult['failedSources'] = [];
    let favourites: JiraFilter[] = [];
    let owned: JiraFilter[] = [];

    // KTD1: the two fetches are independent, so they run concurrently rather than one after
    // the other — Promise.allSettled preserves the existing per-source failure isolation
    // (one failing doesn't suppress the other's result).
    const [favouritesResult, ownedResult] = await Promise.allSettled([
      this.request<JiraFilter[]>('/filter/favourite'),
      this.getOwnedFilters(),
    ]);
    // Auth-error precedence matches the original sequential order (favourites checked first)
    // for deterministic behavior when both fail with an auth error.
    if (favouritesResult.status === 'rejected' && isAuthError(favouritesResult.reason)) throw favouritesResult.reason;
    if (ownedResult.status === 'rejected' && isAuthError(ownedResult.reason)) throw ownedResult.reason;

    if (favouritesResult.status === 'fulfilled') {
      favourites = favouritesResult.value;
    } else {
      failedSources.push('favourites');
      this.onDiag?.('warn', 'Failed to fetch favourite filters', { error: favouritesResult.reason instanceof Error ? favouritesResult.reason.message : String(favouritesResult.reason) });
    }
    if (ownedResult.status === 'fulfilled') {
      owned = ownedResult.value;
    } else {
      failedSources.push('owned');
      this.onDiag?.('warn', 'Failed to fetch owned filters', { error: ownedResult.reason instanceof Error ? ownedResult.reason.message : String(ownedResult.reason) });
    }

    const seen = new Set<string>();
    const filters: JiraFilter[] = [];
    for (const f of [...favourites, ...owned]) {
      if (!seen.has(f.id)) {
        seen.add(f.id);
        filters.push(f);
      }
    }

    return { filters, failedSources };
  }

  private async getOwnedFilters(): Promise<JiraFilter[]> {
    const user = await this.getCurrentUser();
    let qs: string;
    if (this.authType === 'cloud') {
      // Throw rather than return [] — the current user's own accountId being absent means
      // ownership can't be determined, not "the user owns zero filters". getMyFilters()'s
      // Promise.allSettled records this as a genuine 'owned' fetch failure (R10) instead of
      // silently reporting an empty-but-successful result.
      if (!user.accountId) throw new Error('Could not determine current user accountId for owned-filter lookup.');
      qs = `accountId=${encodeURIComponent(user.accountId)}`;
    } else {
      if (!user.name) throw new Error('Could not determine current user name for owned-filter lookup.');
      qs = `owner=${encodeURIComponent(user.name)}`;
    }
    const data = await this.request<{ values: JiraFilter[] }>(`/filter/search?${qs}&expand=jql&maxResults=50`);
    return data.values;
  }

  async getActiveSprintForBoard(boardId: number): Promise<{ id: number; name: string } | null> {
    try {
      const sprints = await this.agileRequest<{ values: Array<{ id: number; name: string; state: string }> }>(
        `/board/${boardId}/sprint?state=active,future`,
      );
      const activeSprints = sprints.values.filter((s) => s.state === 'active');
      if (activeSprints.length !== 1) return null;
      return { id: activeSprints[0].id, name: activeSprints[0].name };
    } catch (err) {
      // Kanban (and other non-Scrum) boards reject sprint queries — treat as "no active sprint".
      // An auth failure must surface rather than silently yield null.
      if (isAuthError(err)) throw err;
      this.onDiag?.('warn', `Board ${boardId} skipped (non-Scrum) while resolving active sprint`, { boardId });
      return null;
    }
  }

  async findSprints(projectKey: string, query: string): Promise<JiraSprintCandidate[]> {
    const boardIds = this.sprintBoardId
      ? [this.sprintBoardId]
      : await this.getSprintBoardIds(projectKey);
    const results: JiraSprintCandidate[] = [];
    const seen = new Set<number>();
    const lowerQuery = query.toLowerCase();
    for (const boardId of boardIds) {
      try {
        const sprints = await this.agileRequest<{ values: Array<{ id: number; name: string; state: string }> }>(
          `/board/${boardId}/sprint?state=active,future`,
        );
        for (const s of sprints.values) {
          if (!seen.has(s.id) && s.name.toLowerCase().includes(lowerQuery)) {
            seen.add(s.id);
            results.push({ id: s.id, name: s.name, state: s.state });
          }
        }
      } catch (err) {
        // Kanban (and other non-Scrum) boards reject sprint queries — skip them. But an
        // auth failure must surface rather than silently yield no sprints.
        if (isAuthError(err)) throw err;
        this.onDiag?.('warn', `Board ${boardId} skipped (non-Scrum) while searching sprints for "${query}"`, { boardId, query });
      }
    }
    return results;
  }
}
