import { Resource } from './base';
import { toPage, type Page } from '../core/envelope';
import type { Agent, NumberDid, VoiceToken } from '../types/domain';

export interface HoldInput {
  cdrId: string;
  hold: boolean;
  holdUrl?: string;
}

export interface TransferInput {
  transferTo: string;
  parentCallSid: string;
  confName?: string;
  customerNumber?: string;
}

/** Live softphone / call control (`girik.telephony`). */
export class TelephonyResource extends Resource {
  /** Mint a browser Voice SDK access token. Identity is `agent_<uid>`. */
  getVoiceToken(): Promise<VoiceToken> {
    return this.http.request<VoiceToken>('GET', '/telephony/twilio/token');
  }

  /** Originate an outbound call via the conference model. */
  call(input: { to: string; from?: string; agentIdentity?: string; [k: string]: unknown }): Promise<unknown> {
    return this.http.request('POST', '/telephony/twilio/call', { body: input, idempotent: false });
  }

  /** Cancel / hang up both legs of the active call. */
  cancel(input: { cdrId: string }): Promise<unknown> {
    return this.http.request('POST', '/telephony/twilio/cancel', {
      body: { cdr_id: input.cdrId },
      idempotent: false,
    });
  }

  /** Hold or unhold the customer leg (plays MOH to the remote party). */
  hold(input: HoldInput): Promise<unknown> {
    return this.http.request('POST', '/telephony/twilio/hold', {
      body: { cdr_id: input.cdrId, hold: input.hold, holdUrl: input.holdUrl },
      idempotent: false,
    });
  }

  /** Transfer the active call (attended/blind). */
  transfer(input: TransferInput): Promise<unknown> {
    return this.http.request('POST', '/telephony/twilio/transfer', { body: input, idempotent: false });
  }

  /** Snapshot of the current user's active softphone call. */
  activeCall(): Promise<unknown> {
    return this.http.request('GET', '/telephony/twilio/active-call');
  }

  numbers(): Promise<NumberDid[]> {
    return this.http.request<NumberDid[]>('GET', '/telephony/numbers');
  }

  extensionNumbers(): Promise<NumberDid[]> {
    return this.http.request<NumberDid[]>('GET', '/telephony/extension-numbers');
  }

  agents(): Promise<Agent[]> {
    return this.http.request<Agent[]>('GET', '/telephony/agents');
  }

  /** Paginated unanswered inbound calls. */
  async missedCalls(query: Record<string, unknown> = {}): Promise<Page<unknown>> {
    const body = await this.http.request('GET', '/telephony/missed-calls', { query });
    return toPage(body);
  }
}
