# @girik/sdk

Node/TypeScript SDK for the **Girik Communication** CTI platform — telephony, call control, CDR, recordings, and real-time call events. This is the **reference SDK** (Phase 1); other language SDKs port its object model.

> Scope: core CTI. See [`docs/SDK-FEATURES.md`](docs/SDK-FEATURES.md) for the full feature list and [`docs/SDK-LOGIC-AND-FLOW.md`](docs/SDK-LOGIC-AND-FLOW.md) for architecture and flows.

## Install

```bash
npm install @girik/sdk
```

Requires Node ≥ 18 (native `fetch`/`WebSocket`).

## Quick start

```ts
import { Girik } from '@girik/sdk';

const girik = new Girik({ baseUrl: 'https://cti.girikon.ai' });

// Authenticate (or pass { auth: { token } } to the constructor)
await girik.auth.signin('agent@acme.com', 'secret');

// Softphone click-to-dial: mint a browser Voice token
const { token, identity } = await girik.telephony.getVoiceToken();

// Pull data (lists are normalized to a Page<T>)
const logs = await girik.callLogs.list({ page: 1, limit: 50 });

// Live call control
await girik.telephony.hold({ cdrId, hold: true });
await girik.telephony.transfer({ transferTo, parentCallSid });

// Real-time events (auto-joins org/user rooms)
girik.realtime.connect();
girik.realtime.on('call:connected:broadcast', (p) => console.log(p));
```

## Auth modes

```ts
new Girik({ baseUrl, auth: { token: jwt } });          // pre-obtained JWT
new Girik({ baseUrl, auth: { apiKey: KEY } });         // x-api-key (third-party surface)
new Girik({ baseUrl, auth: { getToken: () => jwt } }); // dynamic / refreshable
```

## Resources

| Namespace | Purpose |
|---|---|
| `girik.auth` | signin/signup/password, token management |
| `girik.telephony` | voice token, call/hold/cancel/transfer, numbers, agents, missed calls |
| `girik.calls` | call-record CRUD |
| `girik.callLogs` | historical call logs (paginated) |
| `girik.cdr` | call detail records, legs, AI re-analysis (`regenerate`) |
| `girik.recordings` | metadata + audio streaming |
| `girik.webhooks` | outbound webhook config + delivery logs |
| `girik.realtime` | Socket.IO call events |

## Errors

All API errors extend `GirikApiError` (`.status`, `.body`, `.code`): `AuthError`, `AuthExpiredError`, `ForbiddenError`, `ValidationError`, `NotFoundError`, `ConflictError`, `RateLimitError`, `TelephonySyncError` (502 — record not saved). Network/timeouts throw `GirikTransportError`.

## Develop

```bash
npm install
npm run typecheck
npm run build      # tsup → dist (ESM + CJS + d.ts)
```
