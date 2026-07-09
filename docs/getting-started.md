# Getting Started

## Install

```bash
npm install @girik/sdk
# or: pnpm add @girik/sdk / yarn add @girik/sdk
```

Requires **Node ≥ 18** (uses the built‑in `fetch` and `WebSocket`). Works in ESM and CommonJS:

```ts
import { Girik } from '@girik/sdk';        // ESM / TypeScript
```
```js
const { Girik } = require('@girik/sdk');   // CommonJS
```

## Construct the client

```ts
const girik = new Girik({
  baseUrl: 'https://cti.girikon.ai',   // your platform host — do NOT include /api/v1
});
```

`baseUrl` is the only required option. The SDK appends `/api/v1` for you.

## Authenticate

You can authenticate three ways. Pick one.

### 1. Email / password (interactive)

```ts
const girik = new Girik({ baseUrl });
const session = await girik.auth.signin('agent@acme.com', 'secret');
// The JWT is now stored on the client; orgId/userId/role are decoded from it.
console.log(girik.orgId, girik.role);
```

### 2. Pre‑obtained JWT (server‑to‑server)

```ts
const girik = new Girik({ baseUrl, auth: { token: process.env.GIRIK_JWT! } });
```

### 3. Refreshable token provider

```ts
const girik = new Girik({
  baseUrl,
  auth: { getToken: async () => await fetchFreshJwtFromVault() },
});
```

> **API‑key mode** (`auth: { apiKey }`) exists for the third‑party Object‑Engine surface. It is **not** accepted by the call/CDR/telephony routes today (those are JWT‑only). Use `signin()` or a `token` for CTI operations.

## First operations

```ts
// Mint a browser Voice SDK token (click-to-dial entry point)
const voice = await girik.telephony.getVoiceToken();
console.log(voice.identity); // "agent_<uid>"

// List call logs — every list is normalized to a Page<T>
const page = await girik.callLogs.list({ page: 1, limit: 25 });
console.log(page.items, page.total, page.totalPages);

// Fetch a call detail record and its legs
const cdr = await girik.cdr.byId('cdr_123');
const legs = await girik.cdr.legs('call_parent_id');

// Subscribe to real-time events
girik.realtime.connect();
girik.realtime.on('call:connected:broadcast', (p) => console.log('connected', p));
```

## Configuration reference

```ts
interface GirikOptions {
  baseUrl: string;                       // required; host only, no /api/v1
  auth?:
    | { token: string }
    | { apiKey: string }
    | { getToken: () => string | Promise<string> };
  orgId?: string;                        // default org for org-scoped calls; else from JWT
  userId?: string;                       // user_id header; else from JWT
  timeoutMs?: number;                    // default 30000
  retry?: Partial<{ retries: number; baseDelayMs: number; retryOn: number[] }>;
  headers?: Record<string, string>;      // extra static headers on every request
  fetch?: typeof fetch;                  // inject undici / proxy / mock
}
```

Defaults:

| Option | Default |
|---|---|
| `timeoutMs` | `30000` |
| `retry.retries` | `2` |
| `retry.baseDelayMs` | `300` |
| `retry.retryOn` | `[408, 429, 500, 502, 503, 504]` |

Every authenticated request automatically sends: `Authorization: Bearer <jwt>` (or `x-api-key`), plus `org_id`, `user_id`, `timestamp`, and `skip_zrok_interstitial`.

## Handle errors

```ts
import { TelephonySyncError, AuthExpiredError } from '@girik/sdk';

try {
  await girik.calls.create({ to: '+14155550123', from: '+18885551000' });
} catch (err) {
  if (err instanceof TelephonySyncError) {
    // 502 — provider sync failed and the record was NOT saved
  } else if (err instanceof AuthExpiredError) {
    // 401 — token expired; re-signin
  } else {
    throw err;
  }
}
```

See [Guides → Error handling](guides.md#error-handling) and the [Error reference](api-reference.md#errors).

## Run the example

```bash
GIRIK_BASE_URL=https://uat-voice.girikon.ai \
GIRIK_EMAIL=agent@acme.com GIRIK_PASSWORD=secret \
npx tsx examples/quickstart.ts
```

## Next

- [API Reference](api-reference.md) — the complete surface.
- [Guides & Recipes](guides.md) — end‑to‑end tasks.
