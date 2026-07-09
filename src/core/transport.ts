import type { Auth } from './auth';
import { GirikTransportError, mapApiError } from './errors';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RetryConfig {
  retries: number;
  baseDelayMs: number;
  retryOn: number[];
}

export interface RequestOptions {
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Force (or forbid) retries regardless of method. GET/PUT/DELETE retry by default. */
  idempotent?: boolean;
  signal?: AbortSignal;
}

export interface TransportConfig {
  baseUrl: string;
  auth: Auth;
  timeoutMs: number;
  retry: RetryConfig;
  fetchImpl: typeof fetch;
  extraHeaders?: Record<string, string>;
}

const IDEMPOTENT_METHODS = new Set<HttpMethod>(['GET', 'PUT', 'DELETE']);

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Combine multiple abort signals into one (Node <20.3 has no AbortSignal.any). */
function anySignal(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

/**
 * The single HTTP layer: URL building, header injection, timeout, retry with
 * backoff, and JSON parsing. Returns raw parsed bodies; resources normalize.
 */
export class HttpTransport {
  constructor(private readonly cfg: TransportConfig) {}

  /** Perform a request and return the parsed 2xx body; throws a typed error otherwise. */
  async request<T = unknown>(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<T> {
    const { status, body } = await this.execute(method, path, opts);
    if (status >= 200 && status < 300) return body as T;
    throw mapApiError(status, body);
  }

  /** Like `request`, but returns `{ status, body }` so callers can inspect 202 etc. */
  async requestRaw(
    method: HttpMethod,
    path: string,
    opts: RequestOptions = {},
  ): Promise<{ status: number; body: unknown }> {
    return this.execute(method, path, opts);
  }

  /** Stream a binary response body (e.g. recording audio). */
  async stream(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<ReadableStream<Uint8Array>> {
    const res = await this.fetchOnce(method, path, opts, true);
    if (!res.ok) throw mapApiError(res.status, await this.safeJson(res));
    if (!res.body) throw new GirikTransportError('No response body to stream');
    return res.body as ReadableStream<Uint8Array>;
  }

  /** Buffer a binary response body into bytes. */
  async buffer(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<Uint8Array> {
    const res = await this.fetchOnce(method, path, opts, true);
    if (!res.ok) throw mapApiError(res.status, await this.safeJson(res));
    return new Uint8Array(await res.arrayBuffer());
  }

  private buildUrl(path: string, query?: Record<string, unknown>): string {
    const base = this.cfg.baseUrl.replace(/\/+$/, '');
    const p = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${base}/api/v1${p}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  private async execute(
    method: HttpMethod,
    path: string,
    opts: RequestOptions,
  ): Promise<{ status: number; body: unknown }> {
    const isIdempotent = opts.idempotent ?? IDEMPOTENT_METHODS.has(method);
    const maxAttempts = isIdempotent ? this.cfg.retry.retries + 1 : 1;
    let lastErr: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await this.fetchOnce(method, path, opts, false);
        const body = await this.safeJson(res);
        const retryable = this.cfg.retry.retryOn.includes(res.status);
        if (retryable && attempt < maxAttempts - 1) {
          await this.delayForRetry(res, attempt);
          continue;
        }
        return { status: res.status, body };
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts - 1) {
          await this.backoff(attempt);
          continue;
        }
      }
    }
    throw new GirikTransportError('Network request failed', lastErr);
  }

  private async fetchOnce(
    method: HttpMethod,
    path: string,
    opts: RequestOptions,
    stream: boolean,
  ): Promise<Response> {
    const headers = await this.headers(opts, stream);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
    const signal = opts.signal ? anySignal([opts.signal, controller.signal]) : controller.signal;
    try {
      return await this.cfg.fetchImpl(this.buildUrl(path, opts.query), {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async headers(opts: RequestOptions, stream: boolean): Promise<Record<string, string>> {
    const h: Record<string, string> = {
      Accept: stream ? '*/*' : 'application/json',
      ...(this.cfg.extraHeaders ?? {}),
      ...(await this.cfg.auth.headers()),
      ...(opts.headers ?? {}),
    };
    if (opts.body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
    return h;
  }

  private async safeJson(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private async delayForRetry(res: Response, attempt: number): Promise<void> {
    const retryAfter = res.headers.get('retry-after');
    if (retryAfter) {
      const secs = Number(retryAfter);
      if (Number.isFinite(secs)) {
        await sleep(secs * 1000);
        return;
      }
    }
    await this.backoff(attempt);
  }

  private async backoff(attempt: number): Promise<void> {
    const base = this.cfg.retry.baseDelayMs * 2 ** attempt;
    const jitter = base * 0.25 * Math.random();
    await sleep(base + jitter);
  }
}
