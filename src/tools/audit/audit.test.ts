import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { createRecordedClient, createStubbedClient } from '../../unleash/testClient.ts';
import { unleashError } from '../../unleash/testError.ts';
import { createFlag, createProjectNamed } from '../../unleash/testSetup.ts';
import { searchFlags } from '../search/flags/flags.ts';
import { createAudit } from './audit.ts';
import { auditInput } from './auditInput.ts';

const { unleash, admin, close } = createRecordedClient(new URL('./audit.snapshot.json', import.meta.url).pathname);
const project = 'mcp-audit';
const flag = 'mcp-audited-flag';
// Parsed as the MCP SDK does, so the defaults apply.
const input = z.object(auditInput);
// The flag's creation time, as recorded: replays ask for the same days the recording did.
let recordedAt: Date;
const notToday = (): Date => assert.fail('the last day was given, so today is not needed');
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
const dayBefore = (date: Date): string => dayOf(new Date(date.getTime() - 24 * 60 * 60 * 1000));

before(async () => {
  await createProjectNamed(admin, unleash, project);
  await createFlag(admin, project, { flag });
  const found = await searchFlags(admin, { kind: 'flags', project, query: flag, offset: 0, limit: 1 });
  assert(found.kind === 'flags' && found.flags[0]?.createdAt);
  recordedAt = new Date(found.flags[0].createdAt);
  await admin.POST('/api/admin/projects/{projectId}/features/{featureName}/environments/{environment}/on', {
    params: { path: { projectId: project, featureName: flag, environment: 'development' } },
  });
});
after(close);

// A deleted flag keeps its history, so earlier recordings add older changes: only the most recent ones are asserted.
// Turning an environment on with no targets adds Unleash's default one first.
test('lists the changes to a flag since yesterday, most recent first, with who made them and where', async () => {
  const output = await createAudit(unleash, () => recordedAt)(input.parse({ flag: [flag] }));

  assert(output.kind === 'changes');
  assert.deepEqual([output.from, output.to], [dayBefore(recordedAt), dayOf(recordedAt)]);
  assert.partialDeepStrictEqual(output.changes.slice(0, 2), [
    {
      type: 'feature-environment-enabled',
      changedBy: 'user-d6b226@example.com',
      project,
      flag,
      environment: 'development',
    },
    { type: 'feature-strategy-add', changedBy: 'user-d6b226@example.com', project, flag, environment: 'development' },
  ]);
  // Turning the environment on and adding its default target were one request, so one group.
  assert(output.changes[0]?.groupId);
  assert.equal(output.changes[0].groupId, output.changes[1]?.groupId);
  assert(!('diff' in output.changes[0]));
});

test('keeps the changes made in any of the environments asked of a project over the days asked', async () => {
  const to = dayOf(recordedAt);

  const output = await createAudit(
    unleash,
    notToday,
  )(input.parse({ project: [project], environment: ['development', 'production'], to, days: 3 }));

  assert(output.kind === 'changes');
  assert(output.changes.some((change) => change.flag === flag && change.type === 'feature-environment-enabled'));
  assert(
    output.changes.every(
      (change) => change.project === project && ['development', 'production'].includes(change.environment ?? ''),
    ),
  );
});

test('keeps the changes of the event types asked, whatever their case', async () => {
  const output = await createAudit(
    unleash,
    () => recordedAt,
  )(input.parse({ flag: [flag], type: ['Feature-Strategy-Add'] }));

  assert(output.kind === 'changes');
  assert(output.changes.length > 0);
  assert(output.changes.every((change) => change.type === 'feature-strategy-add'));
});

// None of the flag's changes were made through MCP, so none are left.
test('leaves out the changes not made with the kinds of token asked', async () => {
  const output = await createAudit(unleash, () => recordedAt)(input.parse({ flag: [flag], changedVia: ['mcp'] }));

  assert.deepEqual(output, {
    kind: 'changes',
    from: dayBefore(recordedAt),
    to: dayOf(recordedAt),
    total: 0,
    changes: [],
  });
});

// A recording cannot reach this: the test tokens record no kind.
test('keeps the changes made with the kinds of token asked', async () => {
  const { unleash, stub } = createStubbedClient();
  stub.intercept({ path: (path) => path.startsWith('/api/admin/search/events'), method: 'GET' }).reply(200, {
    events: [
      { id: 1, createdAt: '2026-10-27T09:00:00.000Z', type: 'feature-created', createdBy: 'admin', authMethod: 'mcp' },
    ],
    total: 1,
  });

  const output = await createAudit(unleash, notToday)(input.parse({ changedVia: ['mcp'], to: '2026-10-27' }));

  assert.deepEqual(output, {
    kind: 'changes',
    from: '2026-10-26',
    to: '2026-10-27',
    total: 1,
    changes: [
      { id: 1, changedAt: '2026-10-27T09:00:00.000Z', type: 'feature-created', changedBy: 'admin', changedVia: 'mcp' },
    ],
  });
});

test('fails when this Unleash cannot filter by the kind of token', async () => {
  const { unleash, stub } = createStubbedClient();
  stub.intercept({ path: (path) => path.startsWith('/api/admin/search/events'), method: 'GET' }).reply(200, {
    events: [{ id: 1, createdAt: '2026-10-27T09:00:00.000Z', type: 'feature-created', createdBy: 'admin' }],
    total: 1,
  });

  const output = await createAudit(unleash, notToday)(input.parse({ changedVia: ['mcp'], to: '2026-10-27' }));

  assert.deepEqual(output, {
    kind: 'failed',
    status: 200,
    name: 'UnsupportedFilterError',
    reasons: ['This Unleash does not filter changes by how they were made; upgrade Unleash to use changedVia'],
  });
});

test('shows the values a change edited when the diff is included', async () => {
  const output = await createAudit(
    unleash,
    () => recordedAt,
  )(input.parse({ flag: [flag], type: ['feature-strategy-add'], include: ['diff'] }));

  // One field shows the diff reads from before to after; diff.test.ts covers the rest.
  assert(output.kind === 'changes');
  assert.deepEqual(
    output.changes[0]?.diff?.find((field) => field.path === 'name'),
    { path: 'name', after: 'flexibleRollout' },
  );
});

test('refuses more than 31 days', () => {
  assert.throws(() => input.parse({ days: 32 }), /expected number to be <=31/);
});

test('fails with the Unleash error when the changes cannot be read', async () => {
  const { unleash, stub } = createStubbedClient();
  stub
    .intercept({ path: (path) => path.startsWith('/api/admin/search/events'), method: 'GET' })
    .reply(500, unleashError('UnknownError', 'connect ECONNREFUSED 10.0.0.5:5432'));

  const output = await createAudit(unleash, notToday)(input.parse({ flag: [flag], to: '2026-10-27' }));

  assert.deepEqual(output, {
    kind: 'failed',
    status: 500,
    name: 'UnknownError',
    reasons: ['connect ECONNREFUSED 10.0.0.5:5432'],
  });
});
