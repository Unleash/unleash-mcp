import { z } from 'zod';

const multiValueOperators = ['IN', 'NOT_IN', 'STR_ENDS_WITH', 'STR_STARTS_WITH', 'STR_CONTAINS', 'IN_CIDR'] as const;

// Unleash compares these against the one value in `value`, not `values`.
const singleValueOperators = [
  'NUM_EQ',
  'NUM_GT',
  'NUM_GTE',
  'NUM_LT',
  'NUM_LTE',
  'DATE_AFTER',
  'DATE_BEFORE',
  'SEMVER_EQ',
  'SEMVER_GT',
  'SEMVER_LT',
  'SEMVER_GTE',
  'SEMVER_LTE',
  'REGEX',
] as const;

export const isSingleValueOperator = (operator: string) =>
  (singleValueOperators as readonly string[]).includes(operator);

// Reads take what Unleash stored, which can hold several values for any operator.
export const storedConstraint = z.strictObject({
  field: z
    .string()
    .describe(
      'Context field name, as a context fields search returns it, e.g. userId, email, appName, or currentTime with DATE_AFTER or DATE_BEFORE for a date and time',
    ),
  operator: z
    .enum([...multiValueOperators, ...singleValueOperators])
    .describe('How the field is compared with the values'),
  values: z
    .array(z.string())
    .min(1)
    .describe(
      'Matches when the field matches any of them; exactly one for NUM_*, DATE_*, SEMVER_* and REGEX. On a field with legal values, only those, as a context field inspect lists them',
    ),
  inverted: z.boolean().optional().describe('Matches when the comparison does not'),
  caseInsensitive: z.boolean().optional().describe('Ignores case in string comparisons'),
});

export const constraint = storedConstraint.refine((c) => !isSingleValueOperator(c.operator) || c.values.length === 1, {
  message: 'NUM_*, DATE_*, SEMVER_* and REGEX compare against exactly one value',
  path: ['values'],
});

const value = z.strictObject({
  name: z.string().describe('What the code receives to tell values apart, e.g. blue-button'),
  payload: z
    .strictObject({
      type: z.enum(['string', 'json', 'csv', 'number']).describe('How the code should parse the value'),
      value: z.string().describe('e.g. {"color":"blue"}'),
    })
    .optional()
    .describe('Data the code receives with the value'),
  share: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe('Percentage of the audience that gets this value. Values without one split what is left evenly'),
});

// The plan turns the last of a fully shared list into the one taking what is left (see rollout/plan.ts),
// which only keeps its share when the shares add up to 100. Shares over 100 are left to Unleash to reject.
const values = z
  .array(value)
  .min(1)
  .refine(
    (vs) => vs.some((v) => v.share === undefined) || vs.reduce((sum, v) => sum + (v.share ?? 0), 0) === 100,
    'When every value has a share, the shares must add up to 100',
  );

export const target = z.strictObject({
  name: z.string().describe('What the audience is, e.g. Beta testers. Shown in the Unleash UI'),
  rollout: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe('Percentage of the audience that gets the feature, default 100'),
  constraints: z.array(constraint).optional().describe('All must match for a user to be in the audience'),
  segments: z
    .array(z.number().int())
    .optional()
    .describe('Ids of audiences already defined in Unleash, as a segments search returns them'),
  values: values.optional().describe('Values the audience gets, split by share'),
  stickiness: z
    .string()
    .optional()
    .describe(
      'What keeps a user in the rollout and in their value: default, userId, sessionId, random, or a field with stickiness from a context fields search. default when left out; the default of the project is on its inspect. Changing it on a live target reshuffles who is in and, in a running experiment, who gets which value',
    ),
  rolloutGroup: z
    .string()
    .optional()
    .describe(
      'Which draw decides who falls inside the rollout; the flag name when left out, or the one of a target to share with, as inspecting its flag shows it. Targets with the same rollout group and stickiness pick the same users at the same percentage, whether they are in one flag or in different flags. Changing it on a live target reshuffles who is in and, in a running experiment, who gets which value; do so only to reshuffle on purpose',
    ),
});

export const storedTarget = target.extend({
  constraints: z.array(storedConstraint).optional().describe('All must match for a user to be in the audience'),
});

export type Target = z.infer<typeof target>;
export type Constraint = z.infer<typeof constraint>;
export type Value = z.infer<typeof value>;
