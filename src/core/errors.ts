/**
 * Typed error hierarchy for the Girik SDK.
 *
 * The backend returns inconsistent error bodies (`{error}`, `{error,details}`,
 * `{message}`, `{success:false,message,error_code}`), so `mapApiError` extracts a
 * best-effort message + code and preserves the raw body on every error.
 */

export class GirikError extends Error {
  constructor(message: string) {
    super(message);
    // Use the concrete subclass name so `err.name` is meaningful.
    this.name = new.target.name;
  }
}

/** Network failure, timeout, or aborted request — no HTTP response was received. */
export class GirikTransportError extends GirikError {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
  }
}

export interface GirikApiErrorInit {
  status: number;
  body: unknown;
  code?: string;
}

/** A non-2xx HTTP response with a parsed body. */
export class GirikApiError extends GirikError {
  readonly status: number;
  readonly body: unknown;
  readonly code?: string;

  constructor(message: string, init: GirikApiErrorInit) {
    super(message);
    this.status = init.status;
    this.body = init.body;
    this.code = init.code;
  }
}

export class AuthError extends GirikApiError {}
/** 401 with a `TokenExpiredError`-style message. */
export class AuthExpiredError extends AuthError {}
/** 403 — includes `ORG_INACTIVE` / `USER_INACTIVE` / superadmin gating. */
export class ForbiddenError extends GirikApiError {}
/** 400 — request validation failed. */
export class ValidationError extends GirikApiError {}
/** 404 (and the backend's `4404` typo) — normalized here. */
export class NotFoundError extends GirikApiError {}
/** 409 — conflict (already blocked, analysis already in progress, etc.). */
export class ConflictError extends GirikApiError {}
/** 429 — rate limited. */
export class RateLimitError extends GirikApiError {}
/** 502 "Record not saved. Telephony sync failed" — the write did NOT persist. */
export class TelephonySyncError extends GirikApiError {}
/** Misuse of the realtime client (e.g. tokenless connect). */
export class RealtimeAuthError extends GirikError {}

/** Map an HTTP status + parsed body to the most specific error subclass. */
export function mapApiError(status: number, body: unknown): GirikApiError {
  const b = (body ?? {}) as Record<string, unknown>;
  const message = String(
    b.message ?? b.error ?? (typeof body === 'string' ? body : `Request failed (${status})`),
  );
  const code = (b.error_code ?? b.code) as string | undefined;
  const init: GirikApiErrorInit = { status, body, code };

  if (status === 401) {
    return /expire/i.test(message) ? new AuthExpiredError(message, init) : new AuthError(message, init);
  }
  if (status === 403) return new ForbiddenError(message, init);
  if (status === 400) return new ValidationError(message, init);
  if (status === 404 || status === 4404) {
    return new NotFoundError(message, { ...init, code: code ?? 'NOT_FOUND' });
  }
  if (status === 409) return new ConflictError(message, init);
  if (status === 429) return new RateLimitError(message, init);
  if (status === 502 && /telephony sync/i.test(message)) return new TelephonySyncError(message, init);
  return new GirikApiError(message, init);
}
