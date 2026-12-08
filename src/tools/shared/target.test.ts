import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constraint, storedConstraint, target } from './target.ts';

test('refuses shares that do not add up to 100 when every value has one', () => {
  const parsed = target.safeParse({
    name: 'Checkout test',
    values: [
      { name: 'control', share: 30 },
      { name: 'new', share: 30 },
    ],
  });

  assert.deepEqual(
    parsed.error?.issues.map((i) => i.message),
    ['When every value has a share, the shares must add up to 100'],
  );
});

test('refuses more than one value for an operator that compares against one', () => {
  const parsed = constraint.safeParse({ field: 'appVersion', operator: 'SEMVER_GTE', values: ['1.0.0', '2.0.0'] });

  assert.deepEqual(
    parsed.error?.issues.map((i) => i.message),
    ['NUM_*, DATE_*, SEMVER_* and REGEX compare against exactly one value'],
  );
});

test('reads back a stored constraint with several values for an operator that compares against one', () => {
  const parsed = storedConstraint.safeParse({
    field: 'appVersion',
    operator: 'SEMVER_GTE',
    values: ['1.0.0', '2.0.0'],
  });

  assert.equal(parsed.success, true);
});
