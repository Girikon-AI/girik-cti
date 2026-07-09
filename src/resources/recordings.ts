import { Resource } from './base';
import { enc, unwrap } from '../core/envelope';
import type { Recording } from '../types/domain';

/** Call recordings (`girik.recordings`). */
export class RecordingsResource extends Resource {
  /** List recording metadata. */
  list(): Promise<Recording[]> {
    return this.http.request<Recording[]>('GET', '/recording');
  }

  async create(input: Record<string, unknown>): Promise<Recording> {
    const body = await this.http.request('POST', '/recording', { body: input, idempotent: false });
    return unwrap<Recording>(body);
  }

  update(id: string, patch: Record<string, unknown>): Promise<Recording> {
    return this.http.request<Recording>('PUT', `/recording/${enc(id)}`, { body: patch });
  }

  async delete(id: string): Promise<void> {
    await this.http.request('DELETE', `/recording/${enc(id)}`);
  }

  /**
   * Stream the raw recording audio bytes.
   * Note: the endpoint pipes the audio file — it does NOT return a JSON `{ url }`.
   */
  stream(recId: string): Promise<ReadableStream<Uint8Array>> {
    return this.http.stream('GET', `/recording/${enc(recId)}`);
  }

  /** Buffer the raw recording audio into bytes. */
  buffer(recId: string): Promise<Uint8Array> {
    return this.http.buffer('GET', `/recording/${enc(recId)}`);
  }
}
