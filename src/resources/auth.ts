import { Resource } from './base';
import type { Session } from '../types/domain';

/** Authentication + session management (`girik.auth`). */
export class AuthResource extends Resource {
  /** Sign in with email/password. Stores the returned JWT on the client. */
  async signin(email: string, password: string): Promise<Session> {
    const body = await this.http.request<{ data?: Session } & Partial<Session>>('POST', '/users/signin', {
      body: { u_email: email, u_password: password },
      idempotent: false,
    });
    const data = ((body as { data?: Session }).data ?? body) as Session;
    if (data?.token) this.session.setToken(data.token);
    return data;
  }

  async signup(email: string, password: string, name: string): Promise<Session> {
    const body = await this.http.request<{ data?: Session } & Partial<Session>>('POST', '/users/signup', {
      body: { u_email: email, u_password: password, u_name: name },
      idempotent: false,
    });
    const data = ((body as { data?: Session }).data ?? body) as Session;
    if (data?.token) this.session.setToken(data.token);
    return data;
  }

  forgotPassword(email: string): Promise<{ message?: string }> {
    return this.http.request('POST', '/users/forgot-password', { body: { u_email: email }, idempotent: false });
  }

  resetPassword(token: string, newPassword: string): Promise<{ message?: string }> {
    return this.http.request('POST', '/users/reset-password', {
      body: { token, newPassword },
      idempotent: false,
    });
  }

  changePassword(currentPassword: string, newPassword: string): Promise<unknown> {
    return this.http.request('POST', '/users/change-password', {
      body: { current_password: currentPassword, new_password: newPassword },
      idempotent: false,
    });
  }

  /** Set a pre-obtained JWT (e.g. from an external login). */
  setToken(token: string): void {
    this.session.setToken(token);
  }

  /** Clear the local session token. */
  logout(): void {
    this.session.clear();
  }
}
