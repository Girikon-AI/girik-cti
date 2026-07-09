import { Resource } from './base';
import { enc, toPage, unwrap, type Page } from '../core/envelope';
import type { ExternalWebhook, WebhookLog } from '../types/domain';

/**
 * Outbound webhook configuration (`girik.webhooks`) — register the external URLs
 * the platform POSTs to on call/CDR events, and read delivery logs.
 */
export class WebhooksResource extends Resource {
  async list(): Promise<ExternalWebhook[]> {
    const body = await this.http.request('GET', '/webhook');
    return unwrap<ExternalWebhook[]>(body);
  }

  async create(input: Partial<ExternalWebhook>): Promise<ExternalWebhook> {
    const body = await this.http.request('POST', '/webhook', { body: input, idempotent: false });
    return unwrap<ExternalWebhook>(body);
  }

  async update(id: string, patch: Partial<ExternalWebhook>): Promise<ExternalWebhook> {
    const body = await this.http.request('PUT', `/webhook/${enc(id)}`, { body: patch });
    return unwrap<ExternalWebhook>(body);
  }

  async delete(id: string): Promise<void> {
    await this.http.request('DELETE', `/webhook/${enc(id)}`);
  }

  /** Fire a test request to the configured URL. */
  test(id: string, override?: Record<string, unknown>): Promise<unknown> {
    return this.http.request('POST', `/webhook/${enc(id)}/test`, {
      body: override ?? {},
      idempotent: false,
    });
  }

  async logs(query: Record<string, unknown> = {}): Promise<Page<WebhookLog>> {
    const body = await this.http.request('GET', '/webhook/logs', { query });
    return toPage<WebhookLog>(body);
  }
}
