# Girik‑CTI SDK — Feature List

Feature catalogue for the Girik‑CTI SDK suite that wraps the **Girik Communication** platform (`girikcommunication/api`). **Scope: core CTI — telephony, call control, recordings/CDR, real‑time call events, webhooks, and the softphone embed.** Each feature carries a **readiness tag** derived from the current backend:

- ✅ **Ready** — backend supports it today; SDK can wrap as‑is.
- 🟡 **Partial / verify** — works but with quirks, or needs confirmation.
- 🔧 **Needs backend** — the SDK contract requires a backend change first (see [Backend‑readiness gates](#appendix--backend-readiness-gates)).

> Out of scope for this SDK: AI voice & analysis, messaging (WhatsApp/SMS), Object Engine CRM CRUD, identity/billing/platform admin, and meetings/calendar.
>
> Companion docs: [SDK-LOGIC-AND-FLOW.md](SDK-LOGIC-AND-FLOW.md) (architecture & flows), and the section‑8 SDK matrix (Server / Softphone Embed / Webhooks / .NET / Python / Power Platform).

---

## 0. Package scope & priority

**Node/TypeScript is the first and reference SDK.** `@girik/sdk` (Node/TS) is built first and defines the canonical object model, auth flow, envelope normalization, error hierarchy, and method→endpoint map. Every other package ports *from* it — nothing is designed language‑first elsewhere.

### Delivery phases

| Phase | Package(s) | Language | Contents |
|---|---|---|---|
| **1 — now** | `@girik/sdk` | **Node / TypeScript** | Full core‑CTI surface: sections 1–4 (auth/config, telephony & call control, CDR/recordings, real‑time call events, outbound‑webhook config). The reference implementation. |
| **2** | `@girik/webhooks` · `@girik/softphone-embed` | Node / TS · browser TS | Reuse Phase‑1 types + transport: inbound webhook verify/parse, and the softphone embed contract. |
| **3** | `Girik.Sdk` · `girik-sdk` | C# / .NET · Python 3 | Port the reference object model idiomatically (sections 1–2 first, real‑time secondary). |
| **4** | Girik connector | Power Platform | No‑code actions + webhook triggers over the same REST surface. |

### Feature × package (once all phases land)

| Feature group | `@girik/sdk` (TS) | `@girik/softphone-embed` | `@girik/webhooks` | `Girik.Sdk` (.NET) | `girik-sdk` (Py) | Power Platform |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Auth & config | ● | ● | – | ● | ● | ● (connection) |
| Telephony / calls | ● | ● (via UI) | – | ● | ● | ● |
| CDR / recordings | ● | – | – | ● | ● | ● |
| Real‑time call events | ● | ● | – | ○ | ○ | – |
| Webhook verify/parse | ○ | – | ● | ○ | ○ | ● (triggers) |
| Embed contract | – | ● | – | – | – | – |

● first‑class · ○ available/secondary · – out of scope · **bold = Phase 1**

---

## 1. Core & cross‑cutting features (all server‑side SDKs)

### 1.1 Client & configuration
- ✅ Single typed root client (`Girik`) with `baseUrl` + `/api/v1` prefixing.
- ✅ Multi‑tenant awareness: default `orgId` from token, per‑call override, `superadmin` → `.admin.*` namespace.
- ✅ Per‑tenant base URLs (prod / UAT / client builds).
- ✅ Injectable HTTP client (`fetch`/undici/proxy) for tests & serverless.
- ✅ Configurable timeout (AbortController) and per‑request overrides.

### 1.2 Authentication
- ✅ JWT bearer auth via `auth.signin(email, password)` → session store.
- ✅ Pre‑obtained token mode (server‑to‑server).
- ✅ Dynamic token provider (`getToken`) + `onTokenExpired` hook; auto‑retry once on expiry.
- ✅ Auto‑injected headers: `Authorization`, `org_id`, `user_id`, `timestamp`, `skip_zrok_interstitial`.
- ✅ Local JWT decode (role/org/user extraction; no verification).
- 🔧 **Service API key + `X-Org-Id`** for the REST call/CDR surface — *requires backend service‑token middleware* (today those routes are JWT‑only).
- 🔧 Token refresh endpoint (currently only re‑signin) — *confirm/build*.

### 1.3 Transport & reliability
- ✅ Per‑endpoint envelope normalization (handles `{success,data}` / `{data}` / bare array / flat record / `{ok:true}`).
- ✅ Unified `Page<T>` pagination model across all list shapes (`{data,total,page,limit,totalPages}`, `{…,totalRecords}`, `{data,meta}`).
- ✅ Async iteration / auto‑paging (`for await … of resource.iterate()`).
- ✅ Retry with exponential backoff + jitter on `[408,429,500,502,503,504]` and network errors; `Retry‑After` honored.
- ✅ Idempotency safety: GET/PUT/DELETE retried, POST **not** retried unless opted in (protects `calls` and other side‑effecting posts).
- ✅ Binary streaming responses (recordings, audio) as `ReadableStream`/`Buffer`, never JSON‑parsed.
- ✅ Multipart upload helper (recordings, audio, files).

### 1.4 Error model
- ✅ Typed error hierarchy: `GirikError` → `GirikTransportError`, `GirikApiError`.
- ✅ Status→error mapping: `AuthError`/`AuthExpiredError` (401), `ForbiddenError` (403 incl. `ORG_INACTIVE`/`USER_INACTIVE`), `ValidationError` (400), `NotFoundError` (404 **and** the `4404` typo), `TelephonySyncError` (502 "record not saved"), `RateLimitError` (429).
- ✅ Raw error body + `error_code` preserved on every error.

### 1.5 Types & DX
- ✅ Faithful snake_case domain types (`u_*`, `o_*`, `cdr_*`, `sip_*`, `ew_*`).
- ✅ Optional camelCase adapter view.
- ✅ Full TypeScript types shipped; dual ESM/CJS build + `.d.ts`.
- ✅ Tree‑shakeable resource modules.

---

## 2. Telephony & call‑control features

### 2.1 Softphone / voice control
- ✅ Mint browser Voice access token (`telephony.getVoiceToken()` → `{token, identity}`).
- 🟡 Originate call — `calls.create()` (record, bulk‑capable) **and** conference originate `telephony.call({to,from,agentIdentity})` (map both explicitly).
- ✅ Hold / unhold (`telephony.hold({cdrId,hold})`).
- ✅ Cancel / hang up both legs (`telephony.cancel({cdrId})`).
- ✅ Attended / blind transfer (`telephony.transfer({transferTo,parentCallSid,confName,customerNumber})`).
- ✅ Active‑call snapshot (`telephony.activeCall()`).
- ✅ Call tracking for transfer caller‑ID preservation (`callTracking.track/lookup/end`).

### 2.2 Numbers, agents, forwarding
- ✅ List DIDs / extensions / agents.
- ✅ Update DID routing (`destination_type/id`).
- ✅ Per‑DID call‑forwarding get/set.
- ✅ Missed‑call queue (`telephony.missedCalls({page,limit,agent_id,…})`).

### 2.3 Provider management
- ✅ Twilio enable/unlink/auto‑setup, credential validation, DID repair.
- ✅ Smartflo (Tata) enable/unlink/auto‑setup, live calls, supervision (barge/whisper/monitor), sync.
- 🔧 Generic SIP‑trunk & provisioned‑number CRUD (`trunks.*`) — *route files not present; build backend*.
- ✅ Legacy SIP config CRUD (`sip.*`) + agent numbers.

### 2.4 Routing (Twilio)
- ✅ IVR / auto‑attendant / department / time‑group configuration.
- ✅ IVR & AA greeting audio regeneration (TTS).
- ✅ Time‑group schedule check.
- ✅ TaskRouter worker status / activities / stats.
- ✅ Dialplan rules CRUD + reorder + evaluation logs (Smartflo).

### 2.5 Call data
- ✅ Call logs list (paginated, date/search filters).
- ✅ Call Detail Records: list, by‑id, legs, upsert, external‑id link.
- ✅ CDR post‑call re‑analysis trigger (`cdr.regenerate()` → 202 processing / 409 in‑progress).
- ✅ Dispositions CRUD (per call).
- ✅ Callbacks / follow‑up reminders (create/list/snooze/dismiss) + realtime `callback:reminder`.
- ✅ Blocked‑call / blacklist management.
- ✅ Group / conference calls CRUD.

### 2.6 Recordings
- ✅ Recording metadata CRUD.
- ✅ Stream recording audio (`recordings.stream(recId)` → binary).
- 🔧 Short‑lived **signed playback URL** (`recordings.getUrl() → {url}`) — *needs S3‑presign endpoint*.
- ✅ Upload recording for analysis (`upload-recording`, multipart → S3 + analysis service).

---

## 3. Real‑time call‑event features (`realtime`)
- ✅ Authenticated Socket.IO connection (token in handshake).
- ✅ Guard against tokenless "voice‑agent" trap (refuses unless `asVoiceAgent`).
- ✅ Auto room membership (`org_<id>`, `user_<id>`).
- ✅ Typed server→client event map (cross‑tab call sync, live transcripts, `callback:reminder`).
- ✅ Typed client→server emitters (`call_status`, `call_end`, join/leave rooms).
- ✅ Cross‑tab softphone sync helpers (`call:incoming:resolved`, `call:ended:broadcast`, `call:connected:broadcast`, `twilio:device:active`).
- ✅ Auto‑reconnect + backoff; connection lifecycle events.

---

## 4. Webhook features

### 4.1 Inbound (`@girik/webhooks`)
- ✅ Framework‑agnostic parse (Express, Azure Functions, Power Automate).
- ✅ Typed event objects per provider.
- ✅ Twilio status/voice field parser.
- ✅ Smartflo dialplan shared‑secret verify (`X-Dialplan-Secret`) + transfer‑array builder.
- 🔧 **HMAC signature verify** (`verifyAndParse(body, X-Girik-Signature, secret)`) — *backend must sign outbound webhooks first*.
- 🔧 Replay/timestamp‑window protection — *depends on signing scheme*.
- 🔧 Canonical event catalog (`call.ringing/answered/completed`) — *freeze + emit server‑side*.

### 4.2 Outbound config (`webhooks.*`)
- ✅ Register/list/update/delete outbound webhook endpoints (`ExternalWebhook`).
- ✅ Test‑fire a webhook; delivery logs with filters/pagination.

---

## 5. Softphone Embed features (`@girik/softphone-embed`)
- ✅ Mount dialer into a host element (iframe/PCF), or delegate to CIF panel.
- ✅ JWT/session‑token auth (never the API key in the browser).
- ✅ `allowedOrigins` / CSP `frame-ancestors` handling for embed hosts.
- ✅ Typed embed contract — inbound: `clickToDial(number, {contactId})`.
- ✅ Typed embed contract — outbound: `on('screenPop')`, `on('callEnded')`, `on('callStarted')`, status events.
- ✅ Internally wires voice token → Twilio Device → Socket.IO → `postMessage` (hidden from host).
- ✅ Screen‑pop caller lookup (`cti-config.search`).
- 🔧 Entra ID SSO (`sso:'entra'`) — *not implemented server‑side; roadmap*.

---

## 6. Language‑parity features (.NET & Python)
- ✅ Same resource/object model as Node, idiomatic per language (C# async `…Async`, Python snake_case + `from_`).
- ✅ Same auth, error, pagination, and normalization semantics.
- ✅ Typed models mirroring backend fields.
- ○ Real‑time as a secondary‑priority module.
- ✅ Dataverse plug‑in / Power Platform custom‑code friendly (.NET).
- ✅ Serverless/script friendly (Python).

## 7. Power Platform connector features
- ✅ Actions: originate call, get call, list call logs, get recording URL, assign number.
- 🔧 Triggers: "When a call completes" via signed webhook — *needs HMAC + event catalog*.
- 🟡 Auth: API‑key connection + `X-Org-Id` per environment — *needs backend service‑key support*.

---

## Appendix — Backend‑readiness gates

Features tagged 🔧 depend on these backend changes (from the spec‑vs‑API gap analysis):

1. **Service API‑key auth + `X-Org-Id`** on call/CDR/telephony/webhook routes (today primary auth is JWT).
2. **HMAC outbound webhook signing** (`X-Girik-Signature` + timestamp/replay) — no signing exists today.
3. **Canonical webhook event catalog** actually emitted by the backend (`call.ringing/answered/completed`).
4. **Recording signed‑URL endpoint** (S3 presign) — current route streams binary only.
5. **SIP‑trunk routes** for `trunks.*` (route files absent).
6. **Endpoint‑map fixes**: `telephony/twilio/{hold,cancel,call}` paths, token refresh.
7. **Entra ID SSO** for app login (only calendar OAuth exists today).

Everything else is ✅/🟡 and can be built against the current API.
