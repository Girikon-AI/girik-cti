import { Resource } from './base';
import { toPage, type Page } from '../core/envelope';
import type { CallLog } from '../types/domain';

export interface CallLogQuery {
  page?: number;
  limit?: number;
  search?: string;
  startDate?: string;
  endDate?: string;
  [key: string]: unknown;
}

/** Historical call logs (`girik.callLogs`). */
export class CallLogsResource extends Resource {
  async list(query: CallLogQuery = {}): Promise<Page<CallLog>> {
    const body = await this.http.request('GET', '/callLogs/list', { query });
    return toPage<CallLog>(body);
  }
}
