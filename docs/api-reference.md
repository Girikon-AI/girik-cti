# API Reference

Complete surface of `@girik/sdk` v0.1.0. Signatures reflect the shipped code.

- [Core concepts](#core-concepts)
- [`Girik` client](#girik-client)
- [`auth`](#auth) · [`telephony`](#telephony) · [`calls`](#calls) · [`callLogs`](#calllogs) · [`cdr`](#cdr) · [`recordings`](#recordings) · [`webhooks`](#webhooks) · [`realtime`](#realtime)
- [Low‑level escape hatch](#low-level-escape-hatch)
- [Errors](#errors)
- [Types](#types)
- [Method → endpoint map](#method--endpoint-map)

---

## Core concepts

### Pagination — `Page<T>`

Every list method returns a normalized page regardless of the backend's raw shape:

```ts
interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
```

The SDK maps `{data,total,page,limit,totalPages}`, `{…,totalRecords,totalPages}`, `{contacts,total}`, `{rows}`, `{data,meta:{…}}`, and bare arrays all into this shape.

### Envelopes

The backend has no uniform envelope. The SDK normalizes **per endpoint** — a `{success,data}` or `{data}` body is unwrapped to its payload; bare objects/arrays pass through. You always receive the clean value, never the wrapper.

### Retries & idempotency

- `GET`, `PUT`, `DELETE` are retried on `[408,429,500,502,503,504]` and network errors, with exponential backoff + jitter; `Retry‑After` is honored.
- `POST` is **not** retried by default (protects originate/create side effects). Pass `{ idempotent: true }` via the escape hatch to opt in.

### Timeouts

Each request is bounded by `timeoutMs` (default 30 s) using `AbortController`. Pass your own `signal` through the escape hatch to cancel manually.

### Binary responses

Recording audio is returned as a `ReadableStream<Uint8Array>` (`stream()`) or `Uint8Array` (`buffer()`), never parsed as JSON.

### Headers

Authenticated requests automatically include `Authorization` (or `x-api-key`), `org_id`, `user_id`, `timestamp`, `skip_zrok_interstitial`. Add more via `GirikOptions.headers` or per request.

---

## `Girik` client

```ts
new Girik(options: GirikOptions)
```

See [Getting Started → Configuration](getting-started.md#configuration-reference) for `GirikOptions`.

**Resource namespaces:** `auth`, `telephony`, `calls`, `callLogs`, `cdr`, `recordings`, `webhooks`, `realtime`.

**Members:**

| Member | Type | Description |
|---|---|---|
| `setToken(token: string)` | `void` | Set/replace the JWT after construction. |
| `orgId` | `string \| undefined` | Org id (override or decoded from JWT). |
| `userId` | `string \| undefined` | User id (override or decoded). |
| `role` | `string \| undefined` | Role from the JWT (`u_role`). |
| `http` | `HttpTransport` | Low‑level transport (escape hatch). |

---

## `auth`

Session lifecycle. `signin`/`signup` store the returned JWT on the client.

```ts
girik.auth.signin(email: string, password: string): Promise<Session>
girik.auth.signup(email: string, password: string, name: string): Promise<Session>
girik.auth.forgotPassword(email: string): Promise<{ message?: string }>
girik.auth.resetPassword(token: string, newPassword: string): Promise<{ message?: string }>
girik.auth.changePassword(currentPassword: string, newPassword: string): Promise<unknown>
girik.auth.setToken(token: string): void
girik.auth.logout(): void
```

| Method | Endpoint |
|---|---|
| `signin` | `POST /users/signin` (`{u_email,u_password}`) |
| `signup` | `POST /users/signup` |
| `forgotPassword` | `POST /users/forgot-password` |
| `resetPassword` | `POST /users/reset-password` |
| `changePassword` | `POST /users/change-password` |

```ts
const session = await girik.auth.signin('a@b.com', 'pw');
// session: { u_id, u_email, u_role, u_org_id, token, ... }
```

---

## `telephony`

Live softphone / call control.

```ts
girik.telephony.getVoiceToken(): Promise<VoiceToken>
girik.telephony.call(input: { to: string; from?: string; agentIdentity?: string; [k: string]: unknown }): Promise<unknown>
girik.telephony.cancel(input: { cdrId: string }): Promise<unknown>
girik.telephony.hold(input: HoldInput): Promise<unknown>
girik.telephony.transfer(input: TransferInput): Promise<unknown>
girik.telephony.activeCall(): Promise<unknown>
girik.telephony.numbers(): Promise<NumberDid[]>
girik.telephony.extensionNumbers(): Promise<NumberDid[]>
girik.telephony.agents(): Promise<Agent[]>
girik.telephony.missedCalls(query?: Record<string, unknown>): Promise<Page<unknown>>
```

```ts
interface HoldInput { cdrId: string; hold: boolean; holdUrl?: string }
interface TransferInput { transferTo: string; parentCallSid: string; confName?: string; customerNumber?: string }
interface VoiceToken { token: string; identity: string; [k: string]: unknown }
```

| Method | Endpoint |
|---|---|
| `getVoiceToken` | `GET /telephony/twilio/token` |
| `call` | `POST /telephony/twilio/call` |
| `cancel` | `POST /telephony/twilio/cancel` (sends `cdr_id`) |
| `hold` | `POST /telephony/twilio/hold` (sends `cdr_id`, `hold`) |
| `transfer` | `POST /telephony/twilio/transfer` |
| `activeCall` | `GET /telephony/twilio/active-call` |
| `numbers` | `GET /telephony/numbers` |
| `extensionNumbers` | `GET /telephony/extension-numbers` |
| `agents` | `GET /telephony/agents` |
| `missedCalls` | `GET /telephony/missed-calls` |

```ts
const { token, identity } = await girik.telephony.getVoiceToken();
await girik.telephony.hold({ cdrId: 'cdr_1', hold: true });
await girik.telephony.transfer({ transferTo: '+14155550123', parentCallSid: 'CA…' });
```

---

## `calls`

Call records. (Live control lives in [`telephony`](#telephony).)

```ts
girik.calls.create(input: CreateCallInput): Promise<Call>
girik.calls.createBulk(inputs: CreateCallInput[]): Promise<Call[]>
girik.calls.get(id: string): Promise<Call>
girik.calls.list(query?: Record<string, unknown>): Promise<Page<Call>>
girik.calls.update(id: string, patch: Partial<Call>): Promise<Call>
girik.calls.delete(id: string): Promise<void>
```

```ts
interface CreateCallInput {
  to: string;
  from?: string;
  agentId?: string;
  direction?: 'inbound' | 'outbound';
  [key: string]: unknown;
}
```

| Method | Endpoint |
|---|---|
| `create` / `createBulk` | `POST /calls` (object or array body) |
| `get` | `GET /calls/{id}` |
| `list` | `GET /calls` |
| `update` | `PUT /calls/{id}` |
| `delete` | `DELETE /calls/{id}` |

> `create` may throw `TelephonySyncError` (502) — the record was **not** saved because provider sync failed.

---

## `callLogs`

```ts
girik.callLogs.list(query?: CallLogQuery): Promise<Page<CallLog>>

interface CallLogQuery {
  page?: number; limit?: number; search?: string;
  startDate?: string; endDate?: string;
  [key: string]: unknown;
}
```

| Method | Endpoint |
|---|---|
| `list` | `GET /callLogs/list` |

---

## `cdr`

Call Detail Records.

```ts
girik.cdr.list(query?: Record<string, unknown>): Promise<Cdr[]>
girik.cdr.legs(id: string): Promise<unknown>
girik.cdr.byId(cdrId: string): Promise<Cdr>
girik.cdr.regenerate(cdrId: string): Promise<Accepted>
```

| Method | Endpoint | Notes |
|---|---|---|
| `list` | `GET /call-detail-records` | filter e.g. `{ status }` |
| `legs` | `GET /call-detail-records/{id}` | all legs for a parent/org id |
| `byId` | `GET /call-detail-records/cdr/{cdrId}` | single CDR |
| `regenerate` | `POST /call-detail-records/cdr/{cdrId}/regenerate` | re‑run analysis; **202** processing, **409** if already running |

```ts
const cdr = await girik.cdr.byId('cdr_123');
if (!cdr.cdr_raw_text) await girik.cdr.regenerate('cdr_123'); // triggers AI analysis
```

---

## `recordings`

```ts
girik.recordings.list(): Promise<Recording[]>
girik.recordings.create(input: Record<string, unknown>): Promise<Recording>
girik.recordings.update(id: string, patch: Record<string, unknown>): Promise<Recording>
girik.recordings.delete(id: string): Promise<void>
girik.recordings.stream(recId: string): Promise<ReadableStream<Uint8Array>>
girik.recordings.buffer(recId: string): Promise<Uint8Array>
```

| Method | Endpoint | Notes |
|---|---|---|
| `list` | `GET /recording` | metadata list |
| `create` | `POST /recording` | |
| `update` | `PUT /recording/{id}` | |
| `delete` | `DELETE /recording/{id}` | |
| `stream` / `buffer` | `GET /recording/{recId}` | **streams binary audio** — not JSON |

```ts
import { writeFile } from 'node:fs/promises';
await writeFile('call.mp3', await girik.recordings.buffer('rec_1'));
```

---

## `webhooks`

Outbound webhook configuration — register URLs the platform POSTs to on events.

```ts
girik.webhooks.list(): Promise<ExternalWebhook[]>
girik.webhooks.create(input: Partial<ExternalWebhook>): Promise<ExternalWebhook>
girik.webhooks.update(id: string, patch: Partial<ExternalWebhook>): Promise<ExternalWebhook>
girik.webhooks.delete(id: string): Promise<void>
girik.webhooks.test(id: string, override?: Record<string, unknown>): Promise<unknown>
girik.webhooks.logs(query?: Record<string, unknown>): Promise<Page<WebhookLog>>
```

| Method | Endpoint |
|---|---|
| `list` | `GET /webhook` |
| `create` | `POST /webhook` |
| `update` | `PUT /webhook/{id}` |
| `delete` | `DELETE /webhook/{id}` |
| `test` | `POST /webhook/{id}/test` |
| `logs` | `GET /webhook/logs` |

```ts
await girik.webhooks.create({
  ew_name: 'CRM sync',
  ew_internal_name: 'crm_sync',
  ew_url: 'https://acme.com/hooks/girik',
  ew_event: 'call.completed',
});
```

> **Signature verification** of inbound deliveries is not yet available — the backend doesn't sign outbound webhooks. See [readiness gates](SDK-FEATURES.md#appendix--backend-readiness-gates).

---

## `realtime`

Socket.IO wrapper for live call events. The server auto‑joins `org_<orgId>` and `user_<userId>` rooms on connect.

```ts
girik.realtime.connect(opts?: RealtimeConnectOptions): Socket
girik.realtime.on<E extends keyof ServerEvents>(event: E, listener: (payload: ServerEvents[E]) => void): this
girik.realtime.on(event: string, listener: (...args: unknown[]) => void): this
girik.realtime.off(event: string, listener?: (...args: unknown[]) => void): this
girik.realtime.emit(event: string, ...args: unknown[]): this
girik.realtime.joinMeeting(meetingId: string): this
girik.realtime.leaveMeeting(meetingId: string): this
girik.realtime.disconnect(): void
girik.realtime.raw: Socket | undefined

interface RealtimeConnectOptions { asVoiceAgent?: boolean }
```

**Typed server → client events (`ServerEvents`):**

| Event | Payload |
|---|---|
| `call:incoming:resolved` | `Record<string, unknown>` |
| `call:ended:broadcast` | `Record<string, unknown>` |
| `call:connected:broadcast` | `Record<string, unknown>` |
| `twilio:device:active` | `Record<string, unknown>` |
| `liveTranscriptions` | `{ type: string; data: unknown; timestamp: string }` |
| `callback:reminder` | `{ sc_id: string; sc_title: string; sc_scheduled_time: string }` |
| `connect` / `disconnect` | connection lifecycle |

> **Tokenless guard:** `connect()` throws `RealtimeAuthError` if no token is set, because a tokenless socket is silently treated as a "voice agent" and receives none of the normal call events. Pass `{ asVoiceAgent: true }` only if that is genuinely what you want.

```ts
girik.realtime.connect();
girik.realtime
  .on('call:connected:broadcast', (p) => console.log('connected', p))
  .on('callback:reminder', (p) => console.log('due:', p.sc_title));
```

---

## Low‑level escape hatch

Every namespace is built on `girik.http`. For endpoints not yet wrapped, call it directly:

```ts
// request<T>(method, path, opts) → parsed 2xx body (throws typed errors otherwise)
const data = await girik.http.request('GET', '/some/new/endpoint', { query: { page: 1 } });

// requestRaw → inspect status (e.g. 202)
const { status, body } = await girik.http.requestRaw('POST', '/thing', { body: {...}, idempotent: false });

// binary
const bytes = await girik.http.buffer('GET', '/recording/rec_1');
```

`RequestOptions`: `{ query?, body?, headers?, idempotent?, signal? }`. Paths are relative to `/api/v1`.

---

## Errors

All thrown errors extend `GirikError`.

```
GirikError
├─ GirikTransportError        // network / timeout / abort (no HTTP response)
├─ RealtimeAuthError          // misuse of realtime.connect()
└─ GirikApiError              // non-2xx HTTP; has .status, .body, .code
   ├─ AuthError               // 401
   │  └─ AuthExpiredError     // 401 + "expired"
   ├─ ForbiddenError          // 403 (ORG_INACTIVE / USER_INACTIVE / superadmin)
   ├─ ValidationError         // 400
   ├─ NotFoundError           // 404 (and the backend's 4404 typo)
   ├─ ConflictError           // 409
   ├─ RateLimitError          // 429
   └─ TelephonySyncError      // 502 "Record not saved. Telephony sync failed"
```

`GirikApiError` members: `status: number`, `body: unknown` (raw parsed error body), `code?: string` (from `error_code`/`code`).

```ts
import { GirikApiError, NotFoundError } from '@girik/sdk';

try {
  await girik.cdr.byId('missing');
} catch (err) {
  if (err instanceof NotFoundError) { /* 404 / 4404 */ }
  else if (err instanceof GirikApiError) console.error(err.status, err.code, err.body);
}
```

---

## Types

Exported from the package root. Domain interfaces are permissive (index signatures) so unknown/forward‑compatible fields don't break typing.

**Config & infra:** `GirikOptions`, `AuthInput`, `Page<T>`, `HttpMethod`, `RequestOptions`, `RetryConfig`, `RealtimeConnectOptions`, `ServerEvents`.

**Resource inputs:** `CreateCallInput`, `CallLogQuery`, `HoldInput`, `TransferInput`.

**Domain:** `Session`, `User`, `VoiceToken`, `Call`, `CallLog`, `Cdr`, `Accepted`, `Recording`, `Disposition`, `Agent`, `NumberDid`, `ExternalWebhook`, `WebhookLog`.

```ts
interface Session { u_id: string; u_email?: string; u_role?: string; u_org_id?: string; token: string; [k: string]: unknown }
interface Cdr { cdr_id?: string; cdr_raw_text?: string; [k: string]: unknown }
interface Accepted { status?: string; message?: string; [k: string]: unknown }
interface ExternalWebhook {
  ew_id?: string; ew_name?: string; ew_internal_name?: string; ew_url?: string;
  ew_event?: string; ew_http_method?: string; ew_payload_template?: unknown; ew_is_active?: boolean;
  [k: string]: unknown;
}
```

Field names are the backend's table‑prefixed snake_case (`u_*`, `cdr_*`, `rec_*`, `ew_*`).

---

## Method → endpoint map

| SDK call | REST endpoint |
|---|---|
| `auth.signin` | `POST /users/signin` |
| `auth.signup` | `POST /users/signup` |
| `auth.forgotPassword` | `POST /users/forgot-password` |
| `auth.resetPassword` | `POST /users/reset-password` |
| `auth.changePassword` | `POST /users/change-password` |
| `telephony.getVoiceToken` | `GET /telephony/twilio/token` |
| `telephony.call` | `POST /telephony/twilio/call` |
| `telephony.cancel` | `POST /telephony/twilio/cancel` |
| `telephony.hold` | `POST /telephony/twilio/hold` |
| `telephony.transfer` | `POST /telephony/twilio/transfer` |
| `telephony.activeCall` | `GET /telephony/twilio/active-call` |
| `telephony.numbers` | `GET /telephony/numbers` |
| `telephony.extensionNumbers` | `GET /telephony/extension-numbers` |
| `telephony.agents` | `GET /telephony/agents` |
| `telephony.missedCalls` | `GET /telephony/missed-calls` |
| `calls.create` / `createBulk` | `POST /calls` |
| `calls.get` | `GET /calls/{id}` |
| `calls.list` | `GET /calls` |
| `calls.update` | `PUT /calls/{id}` |
| `calls.delete` | `DELETE /calls/{id}` |
| `callLogs.list` | `GET /callLogs/list` |
| `cdr.list` | `GET /call-detail-records` |
| `cdr.legs` | `GET /call-detail-records/{id}` |
| `cdr.byId` | `GET /call-detail-records/cdr/{cdrId}` |
| `cdr.regenerate` | `POST /call-detail-records/cdr/{cdrId}/regenerate` |
| `recordings.list` | `GET /recording` |
| `recordings.create` | `POST /recording` |
| `recordings.update` | `PUT /recording/{id}` |
| `recordings.delete` | `DELETE /recording/{id}` |
| `recordings.stream` / `buffer` | `GET /recording/{recId}` |
| `webhooks.list` | `GET /webhook` |
| `webhooks.create` | `POST /webhook` |
| `webhooks.update` | `PUT /webhook/{id}` |
| `webhooks.delete` | `DELETE /webhook/{id}` |
| `webhooks.test` | `POST /webhook/{id}/test` |
| `webhooks.logs` | `GET /webhook/logs` |
| `realtime.connect` | `wss` `/socket.io` |
