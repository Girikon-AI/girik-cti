# Girik‑CTI Node SDK — Logic & Flow

> A TypeScript/Node SDK that wraps the **Girik Communication** platform (`cti.girikon.ai`) — the CTI / omni‑channel backend (`girikcommunication/api`). This document is the design blueprint: what the SDK exposes, how each subsystem flows end‑to‑end, and the exact platform behaviours the SDK must adapt to.

- **Status:** Design draft
- **Target package:** `@girikon/cti` (working name `girik-cti`)
- **Language/Runtime:** TypeScript, Node ≥ 18 (native `fetch`, `WebSocket`), also usable in the browser build for the softphone
- **Wraps:** `girikcommunication` REST API (`/api/v1`), Socket.IO real‑time channel, raw media‑stream WebSockets, and the inbound/outbound webhook contracts

---

## 1. Purpose & scope

The Girik Communication backend is a large, multi‑tenant CTI platform: PSTN/SIP telephony (Twilio + Smartflo/Tata + generic SIP trunks), a browser WebRTC softphone, conversational **AI voice agents** (OpenAI Realtime + ElevenLabs bridged over Twilio Media Streams), WhatsApp Business + SMS messaging, a Salesforce‑style dynamic **Object Engine** CRM, meeting bots/calendar, billing/token wallets, and a full webhook system.

The SDK gives Node/TypeScript consumers a **typed, ergonomic, single client** over that surface instead of hand‑rolling `axios` calls, JWT handling, Socket.IO wiring, and webhook parsing. Primary consumers:

1. **The Power Apps CRM integration** (see `docs/power-apps-crm-integration-fitment.md`) — server‑side call logging, CDR/transcript sync, click‑to‑dial token minting.
2. **Third‑party developers** using API‑key access to the Object Engine (`x-api-key`).
3. **Internal tools / automations** (cron sync jobs, migration scripts, dashboards).
4. **Embeddable softphone / browser** builds needing the voice‑token + real‑time event flow.

### Non‑goals
- The SDK does **not** reimplement server logic (routing, AI bridging). It is a *client*.
- It does not host the public carrier webhooks; it provides **helpers to verify and parse** them if the consumer chooses to receive them.

---

## 2. Platform facts the SDK is built around

These are the load‑bearing realities discovered in the backend. Every design decision below traces to one of them.

| # | Fact | SDK consequence |
|---|------|-----------------|
| F1 | Base path is **`/api/v1`**. | `baseUrl` + fixed `/api/v1` prefix in the transport. |
| F2 | Auth is **JWT `Authorization: Bearer <token>`**; obtained from `POST /users/signin` → `{ data: { ...user, token } }`. HubSpot login (`POST /hubspot/auth/login`) also returns a JWT. | `AuthProvider` abstraction; `signin()` stores token; auto‑inject header. |
| F3 | A second auth scheme exists for third‑party record access: **`x-api-key`** (`restAuthMiddleware`), which derives the org from the key. | Separate `client.rest` sub‑client keyed by API key; no `orgId` in those paths. |
| F4 | The web app also sends **`org_id`, `user_id`, `timestamp`** headers (and `skip_zrok_interstitial`). | Optional headers configurable on the client; auto‑set from the decoded JWT when available. |
| F5 | **Response envelopes are inconsistent** — `{success,data,message}`, `{data}`, `{data,total,page,...}`, `{ok:true}`, bare arrays, bare objects, flat records, even bare JSON arrays (Smartflo webhook). | Transport returns raw JSON; each typed method **normalizes per‑endpoint**. No global unwrap assumption. |
| F6 | **Multi‑tenant.** Object Engine record CRUD is `/orgs/:orgId/data/:objectSysName`; most filters are org‑scoped from the JWT; `u_role === 'superadmin'` bypasses org scoping. | `orgId` resolved from token by default, overridable per call; `superadmin` helpers namespaced under `.admin`. |
| F7 | Real‑time is **Socket.IO at `/socket.io`**; token via `handshake.auth.token`; auto‑joins rooms `org_<orgId>` and `user_<userId>`. **No token ⇒ treated as a "voice agent"** (silently loses normal events). | `client.realtime` always sends the token; typed event map; never connect tokenless by accident. |
| F8 | Media streaming uses **raw WS** (`/media-stream`, `/media-stream-eleven`, `/twilio-live-stream`, `/ws`, `/ws-twilio-agent-transcriptions`). These are **Twilio/provider‑facing**, driven by an in‑memory `callDataStore` keyed by `record_id`. | SDK documents them, exposes a low‑level raw‑WS helper, but they are **not** the normal consumer surface. `record_id` is a first‑class concept. |
| F9 | Several **public (no‑JWT) endpoints** exist: carrier/Twilio webhooks, Smartflo dialplan webhook (`X-Dialplan-Secret`), WhatsApp inbound, `direct-call`, `upload-recording`, `audio`, most `dashboard/*`, `leads/*`, meeting‑bot, `ai/chat`, `get-analysis`. | SDK marks these methods `public: true`; won't attach a token where the server ignores it; provides webhook‑verify helpers. |
| F10 | **Double `/v1`** on third‑party routes: real paths are `/api/v1/v1/rest/objects/...` and `/api/v1/v1/custom-apis/exposed/...`. | Hard‑code the literal double‑`v1` in the `rest` sub‑client. |
| F11 | Object Engine create/update has **synchronous side effects**: validation (400), duplicate rules (409), and **telephony sync failure ⇒ 502 with record NOT saved**. Also a `4404` typo status on unknown object. | Error mapping must treat 409/502/4404 as domain errors, not transport noise. |
| F12 | Broadcast/regenerate/CDR‑reprocess return **202 (accepted, async)**; broadcasts have **three different lifecycles** (WhatsApp `play/pause`, voice `start/pause/resume`, SMS `queue/cancel`). | Async‑accepted responses typed distinctly; three broadcast state machines modeled separately. |
| F13 | Field/column names are **table‑prefixed snake_case** (`u_id`, `o_id`, `sip_*`, `cdr_*`, `wcr_*`, `ew_*`, `ca_*`, `ak_*`). Object Engine *records* instead use generic `id`, `system_cdate`, `system_mdate`, `<field>_label`. | SDK exposes snake_case types faithfully (no lossy camel remap by default), with an optional camelCase view. |
| F14 | Some routes are **dead/orphan** (`whatsappTemplateConditionRoutes`, `eleTokenRoutes` not mounted) or **duplicated** (`/telephony`, `/connector-mappings` mounted twice). | SDK excludes orphans; treats each path once. |

---

## 3. High‑level SDK architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                            GirikCTI (root client)                       │
│                                                                        │
│  config ── { baseUrl, auth, orgId?, userId?, timeout, retry, fetch }   │
│                                                                        │
│  ┌───────────────┐   ┌────────────────┐   ┌──────────────────────┐     │
│  │  HttpTransport │  │  AuthProvider   │  │  Realtime (Socket.IO) │     │
│  │  fetch+retry   │  │  token / apiKey │  │  typed event bus      │     │
│  │  envelope-norm │  │  refresh hooks  │  │  rooms org_/user_     │     │
│  └───────┬────────┘  └────────┬───────┘  └──────────┬───────────┘     │
│          │                    │                      │                 │
│  ┌───────┴──────────────────────────────────────────┴───────────┐     │
│  │                     Resource namespaces                        │     │
│  │  auth users orgs contacts accounts acl                         │     │
│  │  telephony calls callLogs dispositions cdr recordings          │     │
│  │  callbacks blockedCalls groupCalls dialplan sip twilio         │     │
│  │  ctiConfig connectors hubspot                                  │     │
│  │  whatsapp sms broadcast                                        │     │
│  │  aiVoice voiceSamples callAnalysis meetings                    │     │
│  │  objects data tabs   (Object Engine)                          │     │
│  │  billing tokens usage platformSettings customSettings          │     │
│  │  dashboard widgets files audio leads leadLists batches         │     │
│  │  webhooks conversations                                        │     │
│  └───────────────────────────────────────────────────────────────┘     │
│                                                                        │
│  ┌───────────────┐            ┌──────────────────────────────────┐     │
│  │  client.rest  │            │  webhooks.* (verify + parse)      │     │
│  │  x-api-key    │            │  inbound signature/secret helpers │     │
│  │  /v1/v1/rest  │            │  + outbound-webhook config CRUD   │     │
│  └───────────────┘            └──────────────────────────────────┘     │
└──────────────────────────────────────────────────────────────────────┘
            │ HTTPS /api/v1              │ wss /socket.io            │ raw wss (advanced)
            ▼                            ▼                            ▼
   girikcommunication API         Socket.IO server        /media-stream(-eleven), /ws...
```

### 3.1 Layering
1. **Transport layer** — one `HttpTransport` built on `fetch`: URL building, header injection, timeout (`AbortController`), retry with backoff for idempotent/network/5xx, and JSON parse. Returns the **raw parsed body** plus status.
2. **Auth layer** — `AuthProvider` yields the right header set for each request (`Bearer` vs `x-api-key`) and exposes `login/logout/setToken`.
3. **Resource layer** — thin, typed classes grouped by domain. Each method: builds the path, calls transport, **normalizes that endpoint's specific envelope**, maps status codes to typed errors.
4. **Realtime layer** — `RealtimeClient` wraps `socket.io-client`, authenticates, exposes a typed `on/off/emit`, and models the room/event semantics.
5. **Webhook layer** — pure functions to verify + parse inbound provider/platform webhooks, plus CRUD for the platform's *outbound* webhook registrations.

### 3.2 The envelope‑normalization strategy (F5)
Because the backend has no uniform envelope, the SDK does **not** try to auto‑unwrap. Instead:

- `HttpTransport.request<T>()` returns `{ status, body: unknown }`.
- Each resource method knows its own shape and returns a **clean, documented type**, e.g.:
  - `signin()` → reads `body.data` → returns `Session`.
  - `objects.data.list()` → reads `{ data, total, page, limit, totalPages }` → returns `Page<Record>`.
  - `sips.list()` → body is a bare array → returns `Sip[]`.
  - `callbacks.create()` → body `{ ok:true, id }` → returns `{ id }`.
- A small internal helper `pick(body, path, fallback)` keeps this tidy and defensive (the backend occasionally spreads raw rows).

This is the single most important design rule: **typing is per‑endpoint, not global.**

---

## 4. Configuration & construction

```ts
import { GirikCTI } from '@girikon/cti';

// (a) Interactive / user login
const cti = new GirikCTI({ baseUrl: 'https://cti.girikon.ai' });
const session = await cti.auth.signin('agent@acme.com', 's3cret');
// token stored automatically; cti now authenticated as that user/org

// (b) Pre-obtained token (server-to-server, Power Apps flow)
const cti = new GirikCTI({
  baseUrl: 'https://cti.girikon.ai',
  auth: { token: process.env.GIRIK_JWT! },
});

// (c) Third-party API-key access to the Object Engine only
const rest = new GirikCTI({
  baseUrl: 'https://cti.girikon.ai',
  auth: { apiKey: process.env.GIRIK_API_KEY! },
}).rest;
```

### Options
```ts
interface GirikCTIOptions {
  baseUrl: string;                       // no trailing slash needed; '/api/v1' appended internally
  auth?:
    | { token: string }                  // Bearer JWT
    | { apiKey: string }                 // x-api-key (third-party rest surface)
    | { getToken: () => string | Promise<string> }; // dynamic (refresh)
  orgId?: string;                        // default org for /orgs/:orgId/... calls; else from JWT
  userId?: string;                       // sets user_id header; else from JWT
  timeoutMs?: number;                    // default 30_000
  retry?: { retries: number; baseDelayMs: number; retryOn?: number[] }; // default 2, 300ms, [408,429,500,502,503,504]
  headers?: Record<string, string>;      // extra static headers
  fetch?: typeof fetch;                  // injectable (tests, undici, proxies)
  onTokenExpired?: () => void | Promise<void>; // hook on 401 TokenExpiredError
}
```

### Header injection (F2, F4)
Every authenticated request gets:
```
Authorization: Bearer <token>
org_id: <orgId or decoded u_org_id>
user_id: <userId or decoded u_id>
timestamp: <ISO now>
skip_zrok_interstitial: true
```
For the `rest` sub‑client (F3): `x-api-key: <apiKey>` instead of `Authorization`, and **no** `org_id` (server derives it).

The SDK decodes the JWT payload locally (no verification) to populate `orgId`/`userId`/`role` for convenience and routing (e.g. choosing `.admin` capability). It never trusts it for security — that's the server's job.

---

## 5. Auth flow

```
┌────────────┐  POST /users/signin {u_email,u_password}   ┌──────────────┐
│  consumer  │ ───────────────────────────────────────────▶│  API         │
│            │ ◀─── { data: { u_id, u_org_id, u_role, token } }
└─────┬──────┘                                             └──────────────┘
      │ SDK stores token, decodes u_org_id/u_id/u_role
      ▼
  all subsequent calls carry Bearer + org_id/user_id headers
```

`client.auth`:
| SDK method | Endpoint | Notes |
|---|---|---|
| `signin(email, password)` | `POST /users/signin` (`{u_email,u_password}`) | returns `Session {user, token}`; stores token |
| `signup(email, password, name)` | `POST /users/signup` | |
| `forgotPassword(email)` | `POST /users/forgot-password` | |
| `resetPassword(token, newPassword)` | `POST /users/reset-password` | |
| `changePassword(current, next)` | `POST /users/change-password` | authed |
| `hubspot.getLoginUrl()` | `GET /hubspot/auth-url/login` | returns `{url}` to redirect |
| `hubspot.login(code)` | `POST /hubspot/auth/login` | exchanges OAuth code → JWT (provisions org+user); `isNewUser` |
| `setToken(token)` / `logout()` | — | local state |

On **401**: if `TokenExpiredError`, fire `onTokenExpired` and reject with `AuthExpiredError`; if `getToken` provider is configured, retry once with a fresh token.

---

## 6. Resource modules & their flows

Each subsection lists the SDK namespace, the mapped endpoints, and any non‑obvious flow. Auth is JWT unless marked **public** (F9) or **api‑key** (F3).

### 6.1 Identity & tenancy — `users`, `orgs`, `acl`, `contacts`, `accounts`
- `users`: `list/get/create/update/delete`, `changePassword`, `adminResetPassword`, `getClientIp()` (`GET /users/ip`), plus `lifecycle` (schedule/cancel/deactivate/reactivate) and `shift` (get/upsert/delete).
- `orgs`: `list/get/create/update(patch)/setStatus`, `users(list/create)`, `uploadLogo(file)`, `features(get/set)`, and **`orgs.admin.lifecycle`** (superadmin: schedule/deactivate/reactivate — `{success,data}` envelope).
- `acl`: `metadata(orgId)`, `roles(orgId)`, `myPermissions()`, `getRolePermissions(orgId, roleId)`, `setRolePermissions(orgId, roleId, perms)`.
- `contacts`: `create/get/update/delete`, `list({page,limit})` → `{contacts,total}`, `all()`, `extraKeys(gcId)`.
- `accounts`: standard CRUD.

**Tenancy rule:** methods that take `orgId` default it from the token; pass an explicit `orgId` (or use `.as(orgId)`) only as superadmin.

### 6.2 Telephony core — `telephony`, `calls`, `callLogs`, `dispositions`, `cdr`, `recordings`, `callbacks`, `blockedCalls`, `groupCalls`, `sip`, `dialplan`

**`telephony`** (the softphone control plane):
- Voice token: `getVoiceToken()` → `GET /telephony/twilio/token` → `{ token, identity: 'agent_<uid>' }` — **the click‑to‑dial entry point**.
- Call control: `call({to,from,agentIdentity})`, `cancel({cdrId})`, `hold({cdrId,hold})`, `transfer({transferTo,parentCallSid,confName,customerNumber})`, `activeCall()`.
- Numbers/agents: `numbers()`, `extensionNumbers()`, `updateNumber(did,…)`, `agents()`, `callForward(get/set)`, `missedCalls({page,limit,…})`.
- Smartflo: `smartflo.enable/unlink/autoSetup/liveCalls/supervision({mode})`, `sync()`.
- Web Push (incoming‑call alerts): `push.vapidPublicKey()`, `push.subscribe(sub)`, `push.unsubscribe()`, `push.test()`, `push.devices()`, `push.linkSession()` + **public** `push.getLink(token)` / `push.claim(token,…)` (QR device pairing).
- Conversations (Twilio SMS): `conversations.list()`, `messages(id)`, `assign(id,userId)`, `send(id,body)`, `startOutbound(…)`, `lookup({phoneNumber,…})`.

**`calls`**: `create(payload|payload[])` (single or bulk), `list`, `get`, `update`, `delete`, `ttsCall(from,{text,voice})`.
**`callLogs`**: `list({page,limit,search,startDate,endDate})` → `{…,totalRecords,totalPages}`.
**`dispositions`**: `create`, `forCall(callId)`, `update`, `list`.
**`cdr`** (call detail records): `get(id)` (legs), `list({status})`, `byId(cdrId)`, `updateExternalId`, `upsert` (`update-cdr`, needs `acl_id`), `regenerate(cdrId)` → **202 processing / 409 in‑progress** (re‑run AI analysis).
**`recordings`**: `list`, `metadata CRUD`, and `stream(recId)` → returns a **binary stream / Blob**, not JSON (F: `GET /recording/:recId` pipes audio). SDK returns `ReadableStream`/`Buffer` and sets `Accept`.
**`callbacks`** (per‑user reminders, `{ok:true}` envelope): `create({title,description,scheduledAt})`, `list()`, `snooze(id,minutes)`, `dismiss(id)`, `delete(id)`. Fires `callback:reminder` over Socket.IO when due (see §7).
**`blockedCalls`**: `create` (409 if exists), `list({page,limit})`, `delete(id)`.
**`groupCalls`**: CRUD + `updateByLeadList(leadListId)` (bare‑object envelopes).
**`sip`**: `list/get/create/update/delete`, `agentNumbers()` → `{count,numbers[]}`. (Public `config(token,cdrId,tel)` and the SIP event webhook are carrier‑facing — exposed under `sip.public.*` / webhook helpers.)
**`dialplan`**: `fields()`, `rules.list/get/create/update/delete/reorder`, `rules.logs()`. The Smartflo **runtime webhook** (`POST /dialplan/webhook`, `X-Dialplan-Secret`, returns a bare Smartflo transfer array) is a webhook helper, not a client call.

#### Flow: browser click‑to‑dial (softphone)
```
CRM/agent UI
  │ 1. cti.telephony.getVoiceToken()  ──▶ GET /telephony/twilio/token
  │◀── { token, identity: 'agent_<uid>' }
  │ 2. new Twilio.Device(token)  (browser Voice SDK — outside SDK)
  │ 3. cti.telephony.call({ to, from, agentIdentity })  ──▶ POST /telephony/twilio/call
  │        server builds conference; browser Device dials the public
  │        TwiML webhook /telephony/twilio/voice; agent leg hears
  │        /wait-ringback; AMD via /amd-callback
  │ 4. status callbacks hit public POST /twilio/call-status-events
  │        server updates CDR + emits Socket.IO events
  │ 5. cti.realtime.on('call:connected:broadcast' | status) — UI sync
  │ 6. cti.dispositions.create(...) ; cti.cdr.regenerate(cdrId) for AI analysis
```

### 6.3 Twilio management — `twilio`
CRUD for IVR / auto‑attendant / department / time‑group / broadcast is **delegated to the Object Engine** (`objects.data` on `ob_twilio_*` — see §6.9). The `twilio` namespace only wraps the Twilio‑specific *actions*:
- `voices()` (`GET /twilio/ivr/voices`), `regenerateIVRAudio(id,opts)`, `regenerateAAAudio(id,opts)`, `checkTimeGroup(id)`.
- `taskrouter.setWorkerStatus(activitySid)`, `taskrouter.activities()`, `taskrouter.stats()`.
- `broadcast.start(id)` (**202**), `broadcast.pause(id)`, `broadcast.cancel(id)`.

Public TwiML webhooks (`/twilio/incoming-call`, `/twilio/ivr/:id/twiml`, `/twilio/department/:id/twiml`, `/twilio/taskrouter/events`, etc.) are **server‑internal**; the SDK documents them for completeness but does not call them.

### 6.4 CTI config & CRM linkage — `ctiConfig`, `connectors`, `connectorMappings`, `hubspot`
- `ctiConfig`: `list()`, `search(phoneNumber)` (**screen‑pop caller lookup** → `{success,data}` single record or null), `setup(get/save)`, `twilioCountries()`, `syncTwilioGeo()`, `createUnknown({phoneNumber,firstName,lastName,provider})`, `autoCreateLead(phoneNumber)`.
- `connectors.list()`, `connectorMappings.get(userId,connectorName)/save/autoGenerate`.
- `hubspot`: OAuth `getAuthUrl()/oauthCallback(code,userId)`; sync `syncContacts/syncCompanies/unlink`; `properties(userId,objectType)`, `dispositions(userId)`; softphone `contacts.searchByPhone(phone)`, `contacts.ensureByPhone(...)`, `engagements.linkCdr(cdrId,engagementId)`, `engagements.syncCdr(cdrId)`.

#### Flow: inbound screen‑pop
```
inbound call ──▶ (server) public /twilio/incoming-call ──▶ Socket.IO 'call:incoming:*'
consumer UI: cti.ctiConfig.search(callerNumber)
  ├─ found  → open CRM record (consumer's job)
  └─ null   → cti.ctiConfig.createUnknown({...}) or autoCreateLead(number)
```

### 6.5 WhatsApp — `whatsapp`
- Send: `send({to,type,message|interactive,mediaUrl,wcId})` (requires active 24h session + template already sent — **403** otherwise), `sendTemplate({...})` (**public** HSM send).
- Read: `contacts()`, `messages(contactNumber)`, `analytics()`, `getFile()`, `checkout(token)` (public cart).
- Config: `config.create/list/get/update/delete`, `config.available()`; `enable(configId)`, `disable()`.
- Templates: `templates.create/list/get/update/delete`, `templates.sync(wcId)`.
- Conditional config: `conditional.create/list/get/update/delete`, `conditional.sendConditionalTemplate({waConditionalConfigsId,phoneNumber,aclId})`.
- Broadcasts: `broadcasts.create/list/get/update/delete`, `broadcasts.play(id)/pause(id)/clone(id)`, `broadcasts.history()/historyDetail(id)`.

#### Flow: inbound WhatsApp message (webhook → realtime)
```
Meta ──POST /whatsapp/message/webhook──▶ (server) receiveWhatsaapMsg
   branches: template_status_update | statuses[] (delivery/read) | messages[] (inbound)
   inbound: store WhatsappChatRecord, resolve org, 24h session, AI auto-reply
   emit Socket.IO 'liveTranscriptions' { wcr_id, direction, type, from, to, message, ... }
consumer: cti.realtime.on('liveTranscriptions', payload => renderThread(payload))
```
The SDK provides `webhooks.whatsapp.parse(body)` to normalize Meta's nested `entry[].changes[].value` into `{ kind: 'message'|'status'|'template_status', messages|statuses|... }` for consumers who host their own receiver. (Note: there is **no** Meta GET verify handshake on this backend — it's POST‑only.)

### 6.6 SMS & voice broadcast — `sms`, `broadcast`
- `sms.templates.*` (+ `generateAI()`), `sms.recipientGroups.*`, `sms.broadcasts.{list,providers,create,get,update,delete,queue,cancel,clone,testSend}`.
- `broadcast` (voice/call campaigns): `create/list/get/update/delete`, `start(id)/pause(id)/resume(id)`, `batch()`, `calls()`, `contacts(leadId)`.

Three distinct lifecycles are modeled as three enums so consumers can't call `resume` on a WhatsApp broadcast, etc. (F12).

### 6.7 AI voice & analysis — `aiVoice`, `voiceSamples`, `callAnalysis`
- `aiVoice.callLogs`: CRUD + `byPhone(number)`, `analysis()`, `process()`, `stats()` → `{total,pending,completed,failed}`; **public** provider callbacks (`incoming-call`, `update-status`, `call_analysis_webhook`) exposed as webhook helpers.
- `aiVoice.leads`: CRUD + `byPhone`, `byIp` (note: this route group is effectively **public** on the server — SDK still sends auth harmlessly).
- `aiVoice.promptTemplates.get(stage)` (public), `aiVoice.numberMap.*` (phone→agent), `aiVoice.elevenLabs.startCall({to,recordId,prompt,firstMessage,industry})` (public; kicks off an outbound AI call).
- `voiceSamples.create/list/get`.
- `callAnalysis.templates.*`, `callAnalysis.analyzeText(...)`, `callAnalysis.logs.create`, `getAnalysis(audioUrl)` / `updateAnalysis(...)` (public).

#### Flow: outbound AI voice call (record_id is the correlation key — F8)
```
cti.aiVoice.elevenLabs.startCall({ to, industry, prompt })  ──▶ POST /girik-labs/start-call
   server stores prompt in in-memory callDataStore[record_id]; places Twilio call
   Twilio fetches TwiML /girik-labs/incoming-call-eleven  → <Connect><Stream wss:.../media-stream-eleven?record_id=...>
   raw WS bridges Twilio ⇄ ElevenLabs Conversational AI (audio, transcripts, transfer-on-phrase)
   status → public /girik-labs/call-status-events-eleven ; transcript events posted
   analysis → cti.cdr.regenerate(cdrId) or call_analysis_webhook
consumer tracks the call by record_id; reads results via cti.aiVoice.callLogs.byPhone / cti.cdr.byId
```
The raw media‑stream WS is **provider‑driven**, not something a normal consumer connects to; the SDK exposes it only via `client.realtime.rawStream(path, params)` for advanced/testing use.

### 6.8 Meetings & calendar — `meetings`
- `meetings.bots.create({botName,platform,attendeeApiKey,...})` (public), `meetings.transcript(id)`, `meetings.summary(id,{customTemplate})`, `participants/chat/recording/bot(id)`, `askQuestion(id,q)`, `suggestedQuestions(id)`, `past(userId)`, `setEmailType(id)`, `deleteBot(id)`, `publicTranscript(shortId)`.
- `meetings.ai.chat(message)` → `POST /ai/chat` (Gemini stub; 503 if unconfigured).
- `meetings.google.*` and `meetings.microsoft.*`: `getAuthUrl/login/callback/status/unlink`, `calendars()`, `events(...)`.
Real‑time meeting events (`meeting-update`, `processing.<stage>`, voice‑agent events) arrive over Socket.IO rooms `meeting-<id>` (§7).

### 6.9 Object Engine (dynamic CRM) — `objects`, `data`, `tabs`
This is the generic metadata‑driven layer. Two identifiers matter (F6, F13):
- **`objectId`** — metadata PK, used for field/view/layout/relationship admin.
- **`objectSysName`** — physical table name, used for record data CRUD.

**Metadata** (`objects`):
- `objects.list(orgId?)`, `get(objectId)`, `create(def)`, `delete(id)`.
- `objects.fields.list/create/update/delete(objectId,…)`.
- `objects.layouts.upsert(objectId,{layout_data,name,is_default})`; `objects.duplicateRules.list/upsert`.
- `objects.views.list(objectId)/get(viewId)/save/delete`; `objects.personalView.get/save(objectSysName)`.
- `objects.relationships.list/create/update/delete(objectId)`, `relatedObjects(objectId)`.

**Records** (`data`) — the CRUD workhorse:
```ts
cti.data(orgId?).for('leads')                     // objectSysName
  .create({ name: 'Acme', phone: '+1555…' })       // POST /orgs/:orgId/data/leads
  .list({ page, limit, search, sort, order, ...filters })  // → Page<Record>
  .get(recordId)                                    // flat record incl. system_cdate + <field>_label
  .update(recordId, { status: 'won' })              // → { message }
  .delete(recordId)
  .export()                                         // text/csv stream
  .import({ records })                              // bulk upsert → {success,failed,created,updated,errors}
  .lookup('ownerId', { search })                    // lookup field options
  .dependentLookup('city', { parent_value, filter_field })
  .layout()                                          // render layout
```
**Error semantics (F11):** `create/update` may return **400** (validation), **409** (duplicate rule), **502** ("Telephony sync failed — record not saved"), or **4404** (unknown object typo). The SDK maps these to `ValidationError`, `DuplicateRecordError`, `TelephonySyncError`, `ObjectNotFoundError` respectively — all subclasses of `GirikApiError`.

**`tabs`**: `create`, `ensure(objectId)`, `list`, `bulkUpdate`, `get/update/delete`, `bySysName`, `byObjectId`.

### 6.10 Third‑party record access — `client.rest` (api‑key)
Separate sub‑client (F3, F10). Paths are the literal double‑`v1`:
```ts
const rest = cti.rest;                              // uses x-api-key, org from key
await rest.objects('leads').list({ page, limit, search });  // GET /api/v1/v1/rest/objects/leads
await rest.objects('leads').create({ ... });
await rest.objects('leads').get(id);  .update(id,…);  .delete(id);
await rest.customApi('active_hot_leads').run();     // GET /api/v1/v1/custom-apis/exposed/:sysName → {api,object,count,data}
```
Custom‑API *definitions* (`customApi.list/create/update/delete`) are JWT‑managed and live under the main client.

### 6.11 Billing, tokens, usage — `billing`, `tokens`, `usage`
- `billing.generateBill/invoice(id)/settle(id,…)`.
- `tokens.wallet()`, `tokens.transactions()`, `tokens.alertConfig(get/set)`, `tokens.pricing.routes(list/create)`, `tokens.pricing.orgProfile(get/create/update/approve)`, `tokens.pricing.previewRate(...)`, `tokens.callingCap.myUsage()`, plus **`tokens.admin.*`** (superadmin: any‑org wallet/cap/alert/billing‑status).
- `usage.summary/agents/countries/ledger/twilioCalls/export`, `usage.admin.crossOrg/margin`.

### 6.12 Platform config — `platformSettings`, `customSettings`
- `platformSettings` (**superadmin**): `list()` (secrets masked), `set(key,{value,is_secret})`, `testSmtp()`, `testEmail(to)`.
- `customSettings`: CRUD + `byName(internalName)`.

### 6.13 Data & utility — `dashboard`, `widgets`, `files`, `audio`, `leads`, `leadLists`, `batches`, `conversations`
- `dashboard.*` (counts, sentiment, calls) — **public** on the server (auth optional).
- `widgets.*` — role‑aware; org‑admin vs `my*` self‑scoped variants.
- `files.create(files[])` (multipart), `audio.upload(file)` → `{playUrl}` (public), `audio.play(token)` (stream).
- `leads.*`, `leadLists.*` (TATA Smartflo proxy, mostly public), `batches.*` CRUD.
- `conversations.create/list/filter/get/update/delete` (cross‑channel history).

### 6.14 Outbound webhooks config — `webhooks`
Register external URLs the **platform** POSTs to on events (model `ExternalWebhook`, `ew_*`):
- `webhooks.list()`, `create({ew_name,ew_internal_name,ew_url,ew_event,ew_payload_template,...})`, `update(id)`, `delete(id)`, `test(id, override?)`, `logs({search,page,limit,from_date,to_date,status})`.

---

## 7. Real‑time layer — `client.realtime`

### 7.1 Connection & auth (F7)
```ts
const rt = cti.realtime;                 // wraps socket.io-client
await rt.connect();                      // sends token via handshake.auth.token
rt.on('connect', () => …);
```
- URL: `baseUrl` (path `/socket.io`), transports `['websocket','polling']`.
- **Auth:** token in `auth.token` (falls back to `Authorization` header). The server verifies JWT, checks org/user status, then **auto‑joins `org_<orgId>` and `user_<userId>`**.
- **Critical guard:** connecting **without** a token silently flips the socket into "voice‑agent" mode and none of the normal call/token events attach. The SDK therefore refuses to connect if no token is present (throws `RealtimeAuthError`) unless `{ asVoiceAgent: true }` is explicitly passed.

### 7.2 Typed event map
```ts
interface ServerEvents {
  // cross-tab softphone sync (relayed within user_<id>)
  'call:incoming:resolved': { userId: string; sourceSocketId: string; ts: number; [k: string]: unknown };
  'call:ended:broadcast':   { userId: string; ts: number; [k: string]: unknown };
  'call:connected:broadcast': { userId: string; ts: number; [k: string]: unknown };
  'twilio:device:active':   { userId: string; sourceSocketId: string };
  // live transcripts / whatsapp / AI (org-scoped)
  'liveTranscriptions':     { type: 'transcriptions'; data: unknown; timestamp: string };
  // callbacks / reminders
  'callback:reminder':      { sc_id: string; sc_title: string; sc_scheduled_time: string };
  // meeting rooms
  'meeting-update':         { type: string; data: unknown; timestamp: string };
  'user-update':            unknown;
  'global-update':          unknown;
  // voice-agent (only when asVoiceAgent)
  'VOICE_AGENT_SPEAK':      { meeting_id: string; audio_url: string };
  'VOICE_AGENT_CONNECTED':  { meeting_id: string };
}

interface ClientEvents {
  'call:incoming:resolved': Record<string, unknown>;
  'call:ended:broadcast':   Record<string, unknown>;
  'call:connected:broadcast': Record<string, unknown>;
  'twilio:device:active':   Record<string, unknown>;
  'call_status':            { status: string; [k: string]: unknown };
  'call_end':               { to: string; [k: string]: unknown };
  'token_usage':            { cdr_id: string; usage: TokenUsage };
  'join-meeting': string; 'leave-meeting': string; 'ping-meeting': string;
  'join-user': string;    'leave-user': string;
}
rt.on('liveTranscriptions', p => …);
rt.emit('call_status', { status: 'In-Call', cdr_id });
```
Helpers: `rt.joinMeeting(id)` / `rt.leaveMeeting(id)` (acks `joined-meeting`/`left-meeting`), `rt.onCallEvents(handlers)` convenience bundler.

> **Room naming caveat (documented, not fixed):** softphone rooms use underscores (`user_<id>`), meeting‑room handlers use hyphens (`user-<id>`/`meeting-<id>`). The SDK exposes both correctly and hides the discrepancy behind helpers.

### 7.3 Raw media WebSockets (advanced, F8)
`/media-stream`, `/media-stream-eleven`, `/twilio-live-stream`, `/ws`, `/ws-twilio-agent-transcriptions` are **Twilio/provider‑facing** and orchestrated server‑side via `record_id`. They are **not** a normal consumer surface. The SDK ships `rt.rawStream(path, query)` returning a typed `WebSocket` wrapper only for testing/simulation; it is documented as advanced/unsupported for production consumers.

---

## 8. Webhooks — inbound helpers + outbound config

The SDK treats webhooks in two directions:

**Inbound (consumer hosts a receiver, SDK verifies + parses):**
```ts
import { webhooks } from '@girikon/cti';

// Smartflo dialplan runtime webhook (shared secret header)
webhooks.dialplan.verify(headers['x-dialplan-secret'], process.env.DIALPLAN_SECRET); // boolean
const decision = webhooks.dialplan.buildTransfer({ toAgent: '05000001' }); // → Smartflo array shape

// WhatsApp (Meta) inbound — normalize nested payload
const evt = webhooks.whatsapp.parse(req.body);
// evt.kind: 'message' | 'status' | 'template_status'

// Twilio status/voice — typed field access
const s = webhooks.twilio.parseStatus(req.body); // { CallSid, CallStatus, CallDuration, ... }
```
These are pure functions (no network) so consumers can drop them into Express/Power Automate/Lambda receivers. Note the platform's own inbound webhooks are largely **secret/less** or use header secrets rather than HMAC — the helpers reflect exactly what each provider sends (Smartflo `X-Dialplan-Secret`; WhatsApp none; Twilio none by default). The SDK documents this honestly and offers optional HMAC verification where a signing secret is configured.

**Outbound (platform → consumer, configured via API):** `client.webhooks.*` in §6.14 registers the URLs and payload templates the platform will POST on call/CDR events, and reads delivery logs.

---

## 9. Error model

```ts
class GirikError extends Error {}                    // base
class GirikTransportError extends GirikError {}       // network/timeout/abort
class GirikApiError extends GirikError {               // non-2xx with parsed body
  status: number; body: unknown; code?: string;
}
// typed subclasses (mapped by status + body.error_code):
class AuthError extends GirikApiError {}               // 401
class AuthExpiredError extends AuthError {}            // 401 TokenExpiredError
class ForbiddenError extends GirikApiError {}          // 403 (ORG_INACTIVE / USER_INACTIVE / superadmin)
class NotFoundError extends GirikApiError {}           // 404 (and the 4404 typo → normalized)
class ValidationError extends GirikApiError {}         // 400
class DuplicateRecordError extends GirikApiError {}    // 409
class TelephonySyncError extends GirikApiError {}      // 502 "Record not saved…"
class RateLimitError extends GirikApiError {}          // 429
class RealtimeAuthError extends GirikError {}          // socket auth misuse
```
- The transport parses the body even on errors (the backend returns `{error}`, `{error,details}`, `{success:false,message,error_code}` variably) and stuffs it into `body`/`code`.
- **`4404`** (typo status from `DataEngineController` on unknown object) is normalized to `NotFoundError` with `code:'OBJECT_NOT_FOUND'`.
- **502 telephony‑sync** is surfaced as `TelephonySyncError` so callers know the record did **not** persist (F11) — distinct from a real gateway error.

---

## 10. Pagination, streaming, retries

- **Pagination:** varies (`{data,total,page,limit,totalPages}`, `{contacts,total}`, `{…,totalRecords,totalPages}`, `{data,meta:{total,page,limit,total_pages}}`). The SDK normalizes each to a common `Page<T>` shape `{ items, total, page, pageSize, totalPages }` and offers async iteration:
  ```ts
  for await (const rec of cti.data().for('leads').iterate({ pageSize: 100 })) { … }
  ```
- **Binary streaming:** `recordings.stream(recId)` and `audio.play(token)` return a `ReadableStream`/`Buffer`, never parsed as JSON.
- **Retries:** default retry on `[408,429,500,502,503,504]` and network errors for **idempotent** methods (GET/PUT/DELETE) with exponential backoff + jitter; POST is **not** retried unless the method opts in (`{ idempotent: true }`) — important because `POST /calls` and broadcasts have side effects. `429` respects `Retry-After`.

---

## 11. Type system & naming (F13)

- Types mirror the backend **faithfully in snake_case** (`u_id`, `cdr_id`, `wcr_message_type`, `ew_url`). This keeps parity with API responses and avoids lossy remapping.
- A generated `types/` module holds domain interfaces (`User`, `Org`, `Sip`, `Cdr`, `WhatsappChatRecord`, `ExternalWebhook`, `ObjectRecord`, …).
- Object Engine records are dynamic: `ObjectRecord = { id: string; system_cdate: string; system_mdate: string; [field: string]: unknown }`, with an optional generic `data.for<T>('leads')` for consumer‑supplied field typings.
- An **optional** camelCase adapter (`cti.camel`) is provided for teams that prefer it, but snake_case is the default so responses round‑trip cleanly.

---

## 12. Proposed package structure

```
girik-cti/
├─ src/
│  ├─ index.ts                 // exports GirikCTI, webhooks, errors, types
│  ├─ client.ts                // GirikCTI root: wires transport+auth+resources+realtime
│  ├─ core/
│  │  ├─ transport.ts          // HttpTransport (fetch, retry, timeout, header inject)
│  │  ├─ auth.ts               // AuthProvider (token | apiKey | getToken), JWT decode
│  │  ├─ errors.ts             // error classes + status→error mapping
│  │  ├─ envelope.ts           // pick(), Page<T> normalizers
│  │  └─ jwt.ts                // decode-only helper
│  ├─ realtime/
│  │  ├─ realtime-client.ts    // Socket.IO wrapper, typed events, rooms
│  │  └─ raw-stream.ts         // advanced raw-WS helper (media streams)
│  ├─ resources/
│  │  ├─ auth.ts users.ts orgs.ts acl.ts contacts.ts accounts.ts
│  │  ├─ telephony.ts calls.ts call-logs.ts dispositions.ts cdr.ts
│  │  ├─ recordings.ts callbacks.ts blocked-calls.ts group-calls.ts
│  │  ├─ sip.ts dialplan.ts twilio.ts cti-config.ts
│  │  ├─ connectors.ts hubspot.ts
│  │  ├─ whatsapp.ts sms.ts broadcast.ts
│  │  ├─ ai-voice.ts voice-samples.ts call-analysis.ts meetings.ts
│  │  ├─ object-engine.ts data-engine.ts tabs.ts rest.ts
│  │  ├─ billing.ts tokens.ts usage.ts
│  │  ├─ platform-settings.ts custom-settings.ts
│  │  ├─ dashboard.ts widgets.ts files.ts audio.ts
│  │  ├─ leads.ts lead-lists.ts batches.ts conversations.ts
│  │  └─ webhooks.ts           // outbound config CRUD
│  ├─ webhooks/                // inbound verify+parse (pure fns)
│  │  ├─ whatsapp.ts twilio.ts dialplan.ts index.ts
│  └─ types/                   // domain interfaces
├─ test/                       // unit (mock fetch) + integration (nock/msw)
├─ examples/                   // click-to-dial, ai-call, whatsapp, object-crud, power-apps
├─ docs/
│  └─ SDK-LOGIC-AND-FLOW.md    // (this file)
├─ package.json  tsconfig.json  tsup.config.ts  README.md
```

Build: `tsup` → dual ESM/CJS + `.d.ts`. Deps kept minimal: `socket.io-client` (peer‑optional if realtime unused); native `fetch`/`WebSocket` on Node ≥ 18 with an injectable `fetch`.

---

## 13. End‑to‑end example flows

### 13.1 Power Apps: log a completed call + sync transcript
```ts
const cti = new GirikCTI({ baseUrl, auth: { token: process.env.GIRIK_JWT! } });

// react to a platform outbound webhook you registered (call.completed)
app.post('/girik/events', async (req, res) => {
  const cdrId = req.body.cdr_id;
  const cdr = await cti.cdr.byId(cdrId);               // duration, disposition, recording ref
  if (!cdr.data.cdr_raw_text) await cti.cdr.regenerate(cdrId); // 202 → analysis pipeline
  // write to Dataverse (consumer's job) …
  res.sendStatus(200);
});
```

### 13.2 Third‑party: upsert leads via API key
```ts
const rest = new GirikCTI({ baseUrl, auth: { apiKey: KEY } }).rest;
await rest.objects('leads').create({ name: 'Acme', phone: '+15551234567', status: 'new' });
const hot = await rest.customApi('active_hot_leads').run();   // {api,object,count,data}
```

### 13.3 WhatsApp: send template then free‑form on reply
```ts
await cti.whatsapp.sendTemplate({ to, template: 'welcome', language: 'en', components });
cti.realtime.on('liveTranscriptions', async ({ data }) => {
  const m = cti.webhooks.whatsapp.normalize(data);
  if (m.kind === 'message' && m.direction === 'incoming') {
    await cti.whatsapp.send({ to: m.from, type: 'text', message: 'Thanks — an agent will reply.' });
  }
});
await cti.realtime.connect();
```

---

## 14. Design decisions & open questions

**Decisions**
- **Per‑endpoint typing over global unwrap** (F5) — the only safe choice given the mixed envelopes.
- **Two clients from one root** — JWT client + `.rest` api‑key client (F3), because they authenticate differently and address different paths (F10).
- **Realtime refuses tokenless connect** (F7) to avoid the silent voice‑agent trap.
- **POST not retried by default** (§10) because `calls`, broadcasts, and Object‑Engine creates have side effects (F11).
- **snake_case types by default** (F13) for lossless round‑tripping; camelCase is opt‑in.
- **Orphan/duplicate routes excluded** (F14): no `whatsappTemplateCondition`, no `eleTokenRoutes`; each duplicated mount surfaced once.

**Open questions for the platform team**
1. Is there a **token refresh** endpoint, or only re‑`signin`? (affects `getToken`/`onTokenExpired`.)
2. Are outbound webhooks (`ew_*`) **HMAC‑signed**? If so, expose the signing‑secret verify in `webhooks.*`; today they appear unsigned.
3. Can the **double‑`v1`** third‑party paths be normalized server‑side, or must the SDK bake them in permanently? (F10)
4. Should the SDK own the **browser Twilio Voice Device** lifecycle, or only mint the token and leave `@twilio/voice-sdk` to the app? (Current design: token only.)
5. Confirm the intended **auth posture** for the many public AI/dashboard/leads routes (F9) — are these deliberate, or to be locked down? The SDK will follow whatever the server enforces.
6. Which Socket.IO events are **stable contracts** vs internal? The SDK's typed event map should track only the stable set.

---

### Appendix A — Auth quick reference
| Scheme | Header | Used by | Org resolution |
|---|---|---|---|
| JWT | `Authorization: Bearer <jwt>` | almost everything | `u_org_id` in token; `orgId` in path for Object Engine |
| API key | `x-api-key: <key>` | `client.rest` (`/v1/v1/rest/objects`, `/v1/v1/custom-apis/exposed`) | derived from key (`ak_o_id_id`) |
| Shared secret | `X-Dialplan-Secret` | Smartflo dialplan webhook (inbound) | — |
| Internal key | `x-api-key` = env internal keys | service‑to‑service webhooks | `req.user.internal` |
| None (public) | — | carrier/Twilio/WhatsApp webhooks, dashboard, leads, audio, meeting‑bot, ai/chat | per‑payload |

### Appendix B — Response‑shape cheat sheet
| Pattern | Example endpoints | SDK normalizes to |
|---|---|---|
| `{ success, data, message }` | dispositions, dialplan, cti‑config, call‑tracking | `data` |
| `{ data }` / `{ data, meta }` | webhooks, webhook‑logs | `data` (+ `Page`) |
| `{ data, total, page, limit, totalPages }` | Object Engine list | `Page<T>` |
| `{ …, totalRecords, totalPages }` | callLogs | `Page<T>` |
| `{ contacts, total }` | contacts list | `Page<Contact>` |
| bare array | sips, calls list, groupCalls, connectors | `T[]` |
| bare/flat object | Object Engine single record, asterisk, CDR spreads | `T` |
| `{ ok: true, … }` | callbacks | `{ … }` |
| bare JSON array | Smartflo dialplan webhook | (webhook helper) |
| `202 { status:'processing' }` | cdr.regenerate, twilio.broadcast.start | `Accepted` |
| binary stream | recording stream, audio play | `ReadableStream`/`Buffer` |
```
