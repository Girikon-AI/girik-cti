import { io, type Socket } from 'socket.io-client';
import type { Auth } from '../core/auth';
import { RealtimeAuthError } from '../core/errors';

export interface RealtimeConnectOptions {
  /** Connect without a token as a "voice agent" socket. Off by default. */
  asVoiceAgent?: boolean;
}

/** Server→client events (payloads kept permissive; see SDK-LOGIC-AND-FLOW.md §7). */
export interface ServerEvents {
  'call:incoming:resolved': Record<string, unknown>;
  'call:ended:broadcast': Record<string, unknown>;
  'call:connected:broadcast': Record<string, unknown>;
  'twilio:device:active': Record<string, unknown>;
  liveTranscriptions: { type: string; data: unknown; timestamp: string };
  'callback:reminder': { sc_id: string; sc_title: string; sc_scheduled_time: string };
  connect: void;
  disconnect: string;
}

/**
 * Socket.IO wrapper for real-time call events (`girik.realtime`).
 *
 * Auto-joins `org_<orgId>` and `user_<userId>` server-side. Refuses to connect
 * without a token unless `asVoiceAgent` is set — a tokenless socket is silently
 * treated as a voice agent and receives none of the normal call events.
 */
export class RealtimeClient {
  private socket?: Socket;

  constructor(private readonly cfg: { baseUrl: string; session: Auth }) {}

  connect(opts: RealtimeConnectOptions = {}): Socket {
    const token = this.cfg.session.currentToken;
    if (!token && !opts.asVoiceAgent) {
      throw new RealtimeAuthError(
        'Refusing tokenless realtime connect (the server would treat it as a voice-agent socket). ' +
          'Authenticate first, or pass { asVoiceAgent: true } to override.',
      );
    }
    this.socket = io(this.cfg.baseUrl, {
      transports: ['websocket', 'polling'],
      auth: token ? { token } : undefined,
      query: opts.asVoiceAgent ? { voiceAgent: 'true' } : undefined,
      autoConnect: true,
    });
    return this.socket;
  }

  on<E extends keyof ServerEvents>(event: E, listener: (payload: ServerEvents[E]) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this;
  on(event: string, listener: (...args: unknown[]) => void): this {
    this.socket?.on(event, listener as never);
    return this;
  }

  off(event: string, listener?: (...args: unknown[]) => void): this {
    this.socket?.off(event, listener as never);
    return this;
  }

  emit(event: string, ...args: unknown[]): this {
    this.socket?.emit(event, ...args);
    return this;
  }

  joinMeeting(meetingId: string): this {
    return this.emit('join-meeting', meetingId);
  }

  leaveMeeting(meetingId: string): this {
    return this.emit('leave-meeting', meetingId);
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = undefined;
  }

  /** The underlying socket.io-client instance, if connected. */
  get raw(): Socket | undefined {
    return this.socket;
  }
}
