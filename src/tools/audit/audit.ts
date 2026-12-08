import type { Clock } from '../../clock.ts';
import type { components } from '../../unleash/api.d.ts';
import type { UnleashClient } from '../../unleash/client.ts';
import { type Failed, toFailed } from '../shared/failed.ts';
import type { AuditInput } from './auditInput.ts';
import type { AuditResult, Change } from './auditOutput.ts';
import { diffEventData } from './diff.ts';

type UnleashEvent = components['schemas']['eventSchema'];

const pageSize = 25;

const filterIgnored: Failed = {
  kind: 'failed',
  status: 200,
  name: 'UnsupportedFilterError',
  reasons: ['This Unleash does not filter changes by how they were made; upgrade Unleash to use changedVia'],
};

// Unleash pages and filters on its side; a date range always narrows the search, so it reads a bounded slice of the event log.
export const createAudit =
  (unleash: UnleashClient, now: Clock) =>
  async ({
    project,
    flag,
    environment,
    type,
    changedVia,
    to,
    days,
    include,
    offset,
  }: AuditInput): Promise<AuditResult> => {
    const last = to ?? toUtcDate(now());
    const first = daysBefore(last, days - 1);
    const found = await unleash.GET('/api/admin/search/events', {
      params: {
        query: {
          ...(project ? { project: `IS_ANY_OF:${project.join(',')}` } : {}),
          ...(flag ? { feature: `IS_ANY_OF:${flag.join(',')}` } : {}),
          ...(environment ? { environment: `IS_ANY_OF:${environment.join(',')}` } : {}),
          ...(type ? { type: `IS_ANY_OF:${type.join(',')}` } : {}),
          ...(changedVia ? { authMethod: `IS_ANY_OF:${changedVia.join(',')}` } : {}),
          from: `IS:${first}`,
          to: `IS:${last}`,
          offset: String(offset),
          limit: String(pageSize),
        },
      },
    });
    if (!found.response.ok || !found.data) return toFailed(found);
    const changes = found.data.events.map(toChange(include?.includes('diff') ?? false));
    // An Unleash that knows this filter answers only with changes made with a kind asked. One that does not ignores
    // it and answers with every change, so a change without changedVia means the filter was ignored.
    if (changedVia && changes.some((change) => !change.changedVia)) return filterIgnored;
    return { kind: 'changes', from: first, to: last, total: found.data.total, changes };
  };

// Days are YYYY-MM-DD in UTC, as Unleash's from and to take them.
const toUtcDate = (date: Date): string => date.toISOString().slice(0, 10);

const daysBefore = (day: string, days: number): string => {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - days);
  return toUtcDate(date);
};

const toChange =
  (withDiff: boolean) =>
  ({
    id,
    groupId,
    createdAt,
    type,
    createdBy,
    authMethod,
    ip,
    project,
    featureName,
    environment,
    preData,
    data,
  }: UnleashEvent): Change => ({
    id,
    ...(groupId ? { groupId } : {}),
    changedAt: createdAt,
    type,
    changedBy: createdBy,
    ...(authMethod ? { changedVia: authMethod } : {}),
    ...(ip ? { ip } : {}),
    ...(project ? { project } : {}),
    ...(featureName ? { flag: featureName } : {}),
    ...(environment ? { environment } : {}),
    ...(withDiff ? { diff: diffEventData(preData, data) } : {}),
  });
