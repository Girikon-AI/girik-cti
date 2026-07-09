import { Auth, type AuthInput } from './core/auth';
import { HttpTransport, type RetryConfig } from './core/transport';
import { AuthResource } from './resources/auth';
import { CallsResource } from './resources/calls';
import { CallLogsResource } from './resources/call-logs';
import { CdrResource } from './resources/cdr';
import { RecordingsResource } from './resources/recordings';
import { TelephonyResource } from './resources/telephony';
import { WebhooksResource } from './resources/webhooks';
import { RealtimeClient } from './realtime/realtime-client';

export interface GirikOptions {
  /** Platform base URL, e.g. `https://cti.girikon.ai` (no `/api/v1`). */
  baseUrl: string;
  /** Auth: a JWT `{ token }`, `{ apiKey }`, or a `{ getToken }` provider. */
  auth?: AuthInput;
  /** Default org id for org-scoped calls; otherwise read from the JWT. */
  orgId?: string;
  /** User id for the `user_id` header; otherwise read from the JWT. */
  userId?: string;
  /** Request timeout in ms (default 30000). */
  timeoutMs?: number;
  /** Retry policy overrides. */
  retry?: Partial<RetryConfig>;
  /** Extra static headers applied to every request. */
  headers?: Record<string, string>;
  /** Injectable fetch (Node <18, undici, proxies, tests). */
  fetch?: typeof fetch;
}

const DEFAULT_RETRY: RetryConfig = {
  retries: 2,
  baseDelayMs: 300,
  retryOn: [408, 429, 500, 502, 503, 504],
};

/**
 * Root Girik-CTI client.
 *
 * ```ts
 * const girik = new Girik({ baseUrl: 'https://cti.girikon.ai' });
 * await girik.auth.signin('agent@acme.com', 'secret');
 * const { token } = await girik.telephony.getVoiceToken();
 * ```
 */
export class Girik {
  readonly http: HttpTransport;
  private readonly session: Auth;

  readonly auth: AuthResource;
  readonly telephony: TelephonyResource;
  readonly calls: CallsResource;
  readonly callLogs: CallLogsResource;
  readonly cdr: CdrResource;
  readonly recordings: RecordingsResource;
  readonly webhooks: WebhooksResource;
  readonly realtime: RealtimeClient;

  constructor(opts: GirikOptions) {
    if (!opts.baseUrl) throw new Error('GirikOptions.baseUrl is required');

    const fetchImpl = opts.fetch ?? globalThis.fetch;
    if (!fetchImpl) {
      throw new Error('No fetch implementation found. Use Node >= 18 or pass options.fetch.');
    }

    this.session = new Auth(opts.auth, opts.orgId, opts.userId);
    this.http = new HttpTransport({
      baseUrl: opts.baseUrl,
      auth: this.session,
      timeoutMs: opts.timeoutMs ?? 30_000,
      retry: { ...DEFAULT_RETRY, ...(opts.retry ?? {}) },
      fetchImpl,
      extraHeaders: opts.headers,
    });

    this.auth = new AuthResource(this.http, this.session);
    this.telephony = new TelephonyResource(this.http, this.session);
    this.calls = new CallsResource(this.http, this.session);
    this.callLogs = new CallLogsResource(this.http, this.session);
    this.cdr = new CdrResource(this.http, this.session);
    this.recordings = new RecordingsResource(this.http, this.session);
    this.webhooks = new WebhooksResource(this.http, this.session);
    this.realtime = new RealtimeClient({ baseUrl: opts.baseUrl, session: this.session });
  }

  /** Set a pre-obtained JWT after construction. */
  setToken(token: string): void {
    this.session.setToken(token);
  }

  get orgId(): string | undefined {
    return this.session.orgId;
  }

  get userId(): string | undefined {
    return this.session.userId;
  }

  get role(): string | undefined {
    return this.session.role;
  }
}
