import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAgent } from './agent.ts';
import { repeat } from './repeat.ts';
import { createEvalProject, evalName, readFlag } from './unleash.ts';

const project = evalName('scheduled');
const flag = evalName('new-year-banner');

test('turns a flag on from a date in one environment', async (t) => {
  const medians = await repeat(t, async () => {
    await createEvalProject(project);

    const run = await runAgent(
      t,
      `Turn on ${flag} in production for everyone from midnight UTC on 1 January 2027, in the project ${project}.`,
    );

    const found = await readFlag(project, flag);
    assert.deepEqual(
      found.environments?.map(({ name, enabled, strategies }) => ({
        name,
        enabled,
        constraints: strategies?.flatMap((strategy) =>
          (strategy.constraints ?? []).map(({ contextName, operator, value }) => ({
            contextName,
            operator,
            // DATE_AFTER is strict, so a millisecond before midnight means from midnight too.
            fromMidnight: Math.abs(new Date(value ?? '').getTime() - Date.parse('2027-01-01T00:00:00Z')) < 1000,
          })),
        ),
      })),
      [
        { name: 'development', enabled: false, constraints: [] },
        {
          name: 'production',
          enabled: true,
          constraints: [{ contextName: 'currentTime', operator: 'DATE_AFTER', fromMidnight: true }],
        },
      ],
    );
    return run;
  });

  assert.ok(medians.toolCalls <= 8);
  assert.ok(medians.toolResultTokens <= 4044);
});
