/**
 * Domain types.
 *
 * Fields mirror the backend's table-prefixed snake_case columns. Interfaces stay
 * permissive (index signatures) so forward-compatible fields don't break typing.
 */

export interface Session {
  u_id: string;
  u_name?: string;
  u_email?: string;
  u_role?: string;
  u_org_id?: string;
  token: string;
  [key: string]: unknown;
}

export interface User {
  u_id: string;
  u_name?: string;
  u_email?: string;
  u_role?: string;
  u_org_id?: string;
  [key: string]: unknown;
}

export interface VoiceToken {
  token: string;
  identity: string;
  [key: string]: unknown;
}

export interface Call {
  id?: string;
  [key: string]: unknown;
}

export interface CallLog {
  [key: string]: unknown;
}

export interface Cdr {
  cdr_id?: string;
  cdr_raw_text?: string;
  [key: string]: unknown;
}

/** 202-style async acknowledgement (CDR regenerate, broadcast start, …). */
export interface Accepted {
  status?: string;
  message?: string;
  [key: string]: unknown;
}

export interface Recording {
  rec_id?: string;
  [key: string]: unknown;
}

export interface Disposition {
  [key: string]: unknown;
}

export interface Agent {
  [key: string]: unknown;
}

export interface NumberDid {
  [key: string]: unknown;
}

export interface ExternalWebhook {
  ew_id?: string;
  ew_name?: string;
  ew_internal_name?: string;
  ew_url?: string;
  ew_event?: string;
  ew_http_method?: string;
  ew_payload_template?: unknown;
  ew_is_active?: boolean;
  [key: string]: unknown;
}

export interface WebhookLog {
  [key: string]: unknown;
}
