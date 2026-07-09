import { Resource } from './base';
import { enc, toPage, unwrap, type Page } from '../core/envelope';
import type { Call } from '../types/domain';

export interface CreateCallInput {
  to: string;
  from?: string;
  agentId?: string;
  direction?: 'inbound' | 'outbound';
  [key: string]: unknown;
}

/** Call records (`girik.calls`). See `girik.telephony` for live call control. */
export class CallsResource extends Resource {
  /** Create a single call record. `POST /calls` → `{ success, data }`. */
  async create(input: CreateCallInput): Promise<Call> {
    const body = await this.http.request('POST', '/calls', { body: input, idempotent: false });
    return unwrap<Call>(body);
  }

  /** Create many call records in one request (backend supports array bodies). */
  async createBulk(inputs: CreateCallInput[]): Promise<Call[]> {
    const body = await this.http.request('POST', '/calls', { body: inputs, idempotent: false });
    return unwrap<Call[]>(body);
  }

  get(id: string): Promise<Call> {
    return this.http.request<Call>('GET', `/calls/${enc(id)}`);
  }

  async list(query: Record<string, unknown> = {}): Promise<Page<Call>> {
    const body = await this.http.request('GET', '/calls', { query });
    return toPage<Call>(body);
  }

  async update(id: string, patch: Partial<Call>): Promise<Call> {
    const body = await this.http.request('PUT', `/calls/${enc(id)}`, { body: patch });
    return unwrap<Call>(body);
  }

  async delete(id: string): Promise<void> {
    await this.http.request('DELETE', `/calls/${enc(id)}`);
  }
}
