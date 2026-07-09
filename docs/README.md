# @girik/sdk — Documentation

Node/TypeScript SDK for the **Girik Communication** CTI platform: telephony, call control, CDR, recordings, outbound webhooks, and real‑time call events. This is the **reference SDK** (Phase 1); the .NET/Python/connector packages port its object model.

## Documentation map

| Doc | Read it for |
|---|---|
| [Getting Started](getting-started.md) | Install, construct the client, authenticate, first calls. |
| [API Reference](api-reference.md) | Every class, method, option, type, and error — with signatures and endpoints. |
| [Guides & Recipes](guides.md) | Task‑oriented walkthroughs: server automation, Power Apps logging, recording archival, live dashboards, webhooks, error handling. |
| [Feature List](SDK-FEATURES.md) | Full capability catalogue with backend‑readiness tags. |
| [Logic & Flow](SDK-LOGIC-AND-FLOW.md) | Architecture, design decisions, and end‑to‑end platform flows. |

## 30‑second tour

```ts
import { Girik } from '@girik/sdk';

const girik = new Girik({ baseUrl: 'https://cti.girikon.ai' });
await girik.auth.signin('agent@acme.com', 'secret');

const { identity } = await girik.telephony.getVoiceToken(); // click-to-dial token
const logs = await girik.callLogs.list({ page: 1, limit: 50 });

girik.realtime.connect();
girik.realtime.on('call:connected:broadcast', (p) => console.log(p));
```

## What's in scope

**Included:** auth/session, telephony & call control, call records, call logs, CDRs, recordings, outbound webhook config, real‑time call events.

**Out of scope for this SDK:** AI‑voice agents, WhatsApp/SMS, Object‑Engine CRM, billing/platform admin, meetings/calendar.

## Requirements

- Node ≥ 18 (native `fetch` and `WebSocket`).
- A reachable Girik platform host and either a JWT or email/password credentials (or an `x-api-key` for the third‑party surface).

## Status & versioning

- Version `0.1.0` — Phase 1. The public surface documented here is stable for `0.x`; breaking changes will bump the minor while pre‑1.0.
- Some capabilities are **backend‑gated** (HMAC webhook verification, service API‑key + `X-Org-Id`, signed recording URLs, SIP‑trunk provisioning). These are intentionally not implemented until the platform lands them — see [Backend‑readiness gates](SDK-FEATURES.md#appendix--backend-readiness-gates).
