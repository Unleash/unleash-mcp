import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { paths } from './api.d.ts';

// The base URL is where the Unleash UI lives too, so tools can link people to it.
export type UnleashClient = Client<paths> & { baseUrl: string };

export type UnleashClientOptions = {
  baseUrl: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
};

export const createUnleashClient = ({ baseUrl, headers, fetch }: UnleashClientOptions): UnleashClient => {
  const base = baseUrl.replace(/\/+$/, '');
  const client = createClient<paths>({ baseUrl: base, headers, fetch });
  client.use(refusePathChangingValues);
  return Object.assign(client, { baseUrl: base });
};

// A URL resolves `.` and `..` even when they are encoded, and an empty value leaves the path of the parent, so the call
// would reach another route.
const refusePathChangingValues: Middleware = {
  onRequest({ params }) {
    const value = Object.values(params.path ?? {}).find((value) => ['', '.', '..'].includes(String(value)));
    if (value === undefined) return;
    const message = `"${value}" cannot be used in an Unleash URL`;
    return Response.json({ name: 'BadDataError', details: [{ message }] }, { status: 400 });
  },
};

// Unleash SDKs name themselves in these headers, and Unleash labels its request metrics with the app name.
// The servers send them and test clients don't: recorded snapshots hash the request headers.
export const identifyingHeaders = (mcpVersion: string): Record<string, string> => ({
  'unleash-appname': 'unleash-mcp',
  'user-agent': `unleash-mcp/${mcpVersion}`,
});
