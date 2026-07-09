import { Resource } from './base';
import { enc, unwrap } from '../core/envelope';
import type { Accepted, Cdr } from '../types/domain';

/** Call Detail Records (`girik.cdr`). */
export class CdrResource extends Resource {
  /** Filter CDRs (e.g. `{ status }`). */
  list(query: Record<string, unknown> = {}): Promise<Cdr[]> {
    return this.http.request<Cdr[]>('GET', '/call-detail-records', { query });
  }

  /** All legs for a parent/org call id. */
  legs(id: string): Promise<unknown> {
    return this.http.request('GET', `/call-detail-records/${enc(id)}`);
  }

  /** A single CDR by its unique `cdr_id`. */
  async byId(cdrId: string): Promise<Cdr> {
    const body = await this.http.request('GET', `/call-detail-records/cdr/${enc(cdrId)}`);
    return unwrap<Cdr>(body);
  }

  /**
   * Re-run the post-call AI analysis pipeline for a CDR.
   * Returns 202 `{ status: 'processing' }`; throws `ConflictError` (409) if already running.
   */
  regenerate(cdrId: string): Promise<Accepted> {
    return this.http.request<Accepted>('POST', `/call-detail-records/cdr/${enc(cdrId)}/regenerate`, {
      idempotent: false,
    });
  }
}
