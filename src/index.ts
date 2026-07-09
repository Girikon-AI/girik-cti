export { Girik } from './client';
export type { GirikOptions } from './client';

// Realtime
export { RealtimeClient } from './realtime/realtime-client';
export type { RealtimeConnectOptions, ServerEvents } from './realtime/realtime-client';

// Core types
export type { AuthInput } from './core/auth';
export type { Page } from './core/envelope';
export type { HttpMethod, RequestOptions, RetryConfig } from './core/transport';

// Resource input types
export type { CreateCallInput } from './resources/calls';
export type { CallLogQuery } from './resources/call-logs';
export type { HoldInput, TransferInput } from './resources/telephony';

// Errors
export {
  GirikError,
  GirikTransportError,
  GirikApiError,
  AuthError,
  AuthExpiredError,
  ForbiddenError,
  ValidationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  TelephonySyncError,
  RealtimeAuthError,
} from './core/errors';

// Domain types
export type * from './types/domain';
