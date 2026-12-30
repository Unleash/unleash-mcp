import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUnleashClient } from './client.ts';
import { createStubbedClient } from './testClient.ts';

test('sends requests to the Unleash API with the configured auth headers', async () => {
  const requests: Request[] = [];
  const client = createUnleashClient({
    baseUrl: 'https://unleash.example/base',
    headers: { Authorization: 'user:token' },
    fetch: async (request) => {
      requests.push(request as Request);
      return Response.json({ version: 1, projects: [] });
    },
  });

  const { data } = await client.GET('/api/admin/projects');

  assert.deepEqual(data, { version: 1, projects: [] });
  assert.equal(requests[0]?.url, 'https://unleash.example/base/api/admin/projects');
  assert.equal(requests[0]?.headers.get('authorization'), 'user:token');
});

test('drops a trailing slash from the base URL, so links built on it get no double slash', () => {
  const client = createUnleashClient({ baseUrl: 'https://unleash.example/base/', headers: {}, fetch });

  assert.equal(client.baseUrl, 'https://unleash.example/base');
});

test('refuses a value that would send the call to another route', async () => {
  const { unleash } = createStubbedClient();
  const readFlag = (featureName: string) =>
    unleash.GET('/api/admin/projects/{projectId}/features/{featureName}', {
      params: { path: { projectId: 'my-project', featureName } },
    });

  const refused = [await readFlag('..'), await readFlag('.'), await readFlag('')];

  const message = '".." cannot be used in an Unleash URL';
  assert.deepEqual(refused[0]?.error, { name: 'BadDataError', details: [{ message }] });
  assert.deepEqual(
    refused.map(({ response }) => response.status),
    [400, 400, 400],
  );
});
