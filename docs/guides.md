# Guides & Recipes

Task‑oriented walkthroughs. Each is self‑contained and uses only the shipped surface.

- [Authentication patterns](#authentication-patterns)
- [Server automation: nightly CDR export](#server-automation-nightly-cdr-export)
- [Power Apps: log a completed call](#power-apps-log-a-completed-call)
- [Softphone: click‑to‑dial + live status](#softphone-click-to-dial--live-status)
- [Archive a recording](#archive-a-recording)
- [Trigger post‑call AI analysis](#trigger-post-call-ai-analysis)
- [Register & test an outbound webhook](#register--test-an-outbound-webhook)
- [Real‑time events](#real-time-events)
- [Pagination](#pagination)
- [Error handling](#error-handling)
- [Using unwrapped endpoints (escape hatch)](#using-unwrapped-endpoints-escape-hatch)
- [Testing your integration](#testing-your-integration)

---

## Authentication patterns

**Interactive login, reuse the token elsewhere:**

```ts
const girik = new Girik({ baseUrl });
const { token } = await girik.auth.signin(email, password);
process.env.CACHED_JWT = token; // persist to your secret store
```

**Long‑running worker with refresh:**

```ts
const girik = new Girik({
  baseUrl,
  auth: { getToken: async () => await secrets.get('girik-jwt') },
});
// The SDK calls getToken() when it has no token and re-decodes org/user from it.
```

**Multi‑tenant admin (superadmin):** pass an explicit `orgId` per client instance:

```ts
const acme = new Girik({ baseUrl, auth: { token: adminJwt }, orgId: 'org_acme' });
```

---

## Server automation: nightly CDR export

```ts
import { Girik } from '@girik/sdk';

const girik = new Girik({ baseUrl, auth: { token: process.env.GIRIK_JWT! } });

const cdrs = await girik.cdr.list({ status: 'completed' });
const rows = await Promise.all(
  cdrs.map(async (c) => {
    const full = await girik.cdr.byId(String(c.cdr_id));
    return {
      id: full.cdr_id,
      duration: full.cdr_duration,
      disposition: full.cdr_disposition,
      transcript: full.cdr_raw_text ?? null,
    };
  }),
);
await writeCsv('cdr-export.csv', rows);
```

---

## Power Apps: log a completed call

Consume the platform's outbound webhook (that you registered — see below), enrich it, and write to Dataverse.

```ts
app.post('/hooks/girik', express.json(), async (req, res) => {
  const cdrId = req.body.cdr_id;
  if (!cdrId) return res.sendStatus(400);

  const cdr = await girik.cdr.byId(cdrId);
  if (!cdr.cdr_raw_text) await girik.cdr.regenerate(cdrId); // analysis follows async

  await dataverse.upsertPhoneCall({
    subject: 'Call',
    directioncode: cdr.cdr_direction,
    actualdurationminutes: Number(cdr.cdr_duration ?? 0) / 60,
    description: String(cdr.cdr_raw_text ?? ''),
  });
  res.sendStatus(200);
});
```

> Recording/transcript become available a few minutes after hangup — handle the two‑stage arrival (metadata now, analysis later) by re‑reading `cdr.byId` when the follow‑up webhook fires.

---

## Softphone: click‑to‑dial + live status

The SDK mints the token and streams events; the browser Twilio Device (via `@twilio/voice-sdk`) places the actual media call.

```ts
// 1. Server or app: get a Voice token for this agent
const { token, identity } = await girik.telephony.getVoiceToken();

// 2. Browser: const device = new Twilio.Device(token); device.connect({ params: { To } });

// 3. Control the live call
await girik.telephony.hold({ cdrId, hold: true });
await girik.telephony.transfer({ transferTo: '+14155550123', parentCallSid });
await girik.telephony.cancel({ cdrId });

// 4. Reflect state in the UI
girik.realtime.connect();
girik.realtime
  .on('call:connected:broadcast', () => ui.setState('in-call'))
  .on('call:ended:broadcast', () => ui.setState('idle'));
```

---

## Archive a recording

```ts
import { writeFile } from 'node:fs/promises';

// Whole file into memory
await writeFile(`${recId}.mp3`, await girik.recordings.buffer(recId));

// Or stream to disk / S3 without buffering
import { Readable } from 'node:stream';
import { createWriteStream } from 'node:fs';
const web = await girik.recordings.stream(recId);
Readable.fromWeb(web).pipe(createWriteStream(`${recId}.mp3`));
```

---

## Trigger post‑call AI analysis

```ts
import { ConflictError } from '@girik/sdk';

try {
  const ack = await girik.cdr.regenerate(cdrId); // 202
  console.log(ack.status); // "processing"
} catch (err) {
  if (err instanceof ConflictError) console.log('analysis already running'); // 409
  else throw err;
}
```

---

## Register & test an outbound webhook

```ts
const hook = await girik.webhooks.create({
  ew_name: 'CRM sync',
  ew_internal_name: 'crm_sync',
  ew_url: 'https://acme.com/hooks/girik',
  ew_event: 'call.completed',
  ew_http_method: 'POST',
});

await girik.webhooks.test(String(hook.ew_id));           // fire a sample delivery
const logs = await girik.webhooks.logs({ page: 1, limit: 20, status: 'failed' });
```

> Until the backend signs deliveries, verify authenticity out‑of‑band (allow‑list source IPs, a shared secret in `ew_headers`, or a hard‑to‑guess path).

---

## Real‑time events

```ts
girik.realtime.connect();

girik.realtime
  .on('connect', () => console.log('socket up'))
  .on('call:incoming:resolved', (p) => ui.dismissRing(p))
  .on('liveTranscriptions', (p) => transcriptView.append(p.data))
  .on('callback:reminder', (p) => notify(`Callback: ${p.sc_title}`));

// Emit agent state
girik.realtime.emit('call_status', { status: 'In-Call', cdr_id });

// Clean up
process.on('SIGTERM', () => girik.realtime.disconnect());
```

If you connect from a Node worker that isn't logged in, you'll get `RealtimeAuthError` — authenticate first.

---

## Pagination

```ts
// Single page
const first = await girik.callLogs.list({ page: 1, limit: 100 });
console.log(first.items.length, 'of', first.total);

// Walk all pages
async function* allLogs(pageSize = 100) {
  for (let page = 1; ; page++) {
    const p = await girik.callLogs.list({ page, limit: pageSize });
    yield* p.items;
    if (page >= p.totalPages) break;
  }
}
for await (const log of allLogs()) { /* ... */ }
```

---

## Error handling

```ts
import {
  GirikApiError, GirikTransportError,
  AuthExpiredError, TelephonySyncError, RateLimitError, NotFoundError,
} from '@girik/sdk';

try {
  await girik.calls.create({ to, from });
} catch (err) {
  if (err instanceof AuthExpiredError) return relogin();
  if (err instanceof TelephonySyncError) return alert('Call not saved — provider sync failed');
  if (err instanceof RateLimitError) return backoffAndRetry();
  if (err instanceof NotFoundError) return; // 404 / 4404
  if (err instanceof GirikApiError) log.error({ status: err.status, code: err.code, body: err.body });
  if (err instanceof GirikTransportError) log.error('network', err.cause);
  throw err;
}
```

Retries for transient failures (`5xx`, `429`, timeouts) on `GET/PUT/DELETE` are automatic. `POST` is left alone so you never double‑originate; opt in per call via the escape hatch (`{ idempotent: true }`) when safe.

---

## Using unwrapped endpoints (escape hatch)

Anything not yet wrapped in a resource is reachable via `girik.http`:

```ts
// GET with query
const cfg = await girik.http.request('GET', '/cti-config', { query: { } });

// Inspect a 202 explicitly
const { status, body } = await girik.http.requestRaw('POST', '/twilio/broadcast/b1/start', { idempotent: false });

// Opt a POST into retries (only if truly idempotent)
await girik.http.request('POST', '/some/idempotent/op', { body, idempotent: true });
```

Paths are relative to `/api/v1`. Responses are raw JSON — normalize with your own logic.

---

## Testing your integration

Inject a fake `fetch` — no server required:

```ts
import { Girik } from '@girik/sdk';

const girik = new Girik({
  baseUrl: 'https://test.local',
  fetch: async (url) => {
    const path = new URL(url as string).pathname;
    if (path.endsWith('/callLogs/list'))
      return new Response(JSON.stringify({ data: [{ id: 1 }], totalRecords: 1, totalPages: 1 }), { status: 200 });
    return new Response('{}', { status: 200 });
  },
});

const page = await girik.callLogs.list();
expect(page.items).toHaveLength(1);
```

This is exactly how the SDK's own smoke test drives the client offline.
