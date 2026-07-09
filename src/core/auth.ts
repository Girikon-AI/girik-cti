import { decodeJwt, type JwtClaims } from './jwt';

/** How the client authenticates. */
export type AuthInput =
  | { token: string } // Bearer JWT
  | { apiKey: string } // x-api-key (third-party surface)
  | { getToken: () => string | Promise<string> }; // dynamic / refreshable

/**
 * Mutable auth state shared by the transport and the `auth` resource.
 * Produces the header set for each request and exposes decoded JWT hints.
 */
export class Auth {
  private token?: string;
  private apiKey?: string;
  private getTokenFn?: () => string | Promise<string>;
  private claims?: JwtClaims;

  orgIdOverride?: string;
  userIdOverride?: string;

  constructor(input?: AuthInput, orgId?: string, userId?: string) {
    if (input && 'token' in input) this.setToken(input.token);
    else if (input && 'apiKey' in input) this.apiKey = input.apiKey;
    else if (input && 'getToken' in input) this.getTokenFn = input.getToken;
    this.orgIdOverride = orgId;
    this.userIdOverride = userId;
  }

  setToken(token: string): void {
    this.token = token;
    this.claims = decodeJwt(token);
  }

  clear(): void {
    this.token = undefined;
    this.claims = undefined;
  }

  get currentToken(): string | undefined {
    return this.token;
  }

  get orgId(): string | undefined {
    return this.orgIdOverride ?? this.claims?.u_org_id;
  }

  get userId(): string | undefined {
    return this.userIdOverride ?? this.claims?.u_id;
  }

  get role(): string | undefined {
    return this.claims?.u_role;
  }

  get isApiKey(): boolean {
    return this.apiKey !== undefined;
  }

  /** Build the auth + convenience headers for a request. */
  async headers(): Promise<Record<string, string>> {
    const h: Record<string, string> = {
      timestamp: new Date().toISOString(),
      skip_zrok_interstitial: 'true',
    };

    if (this.apiKey) {
      // Third-party surface derives org from the key; no org_id header.
      h['x-api-key'] = this.apiKey;
      return h;
    }

    let token = this.token;
    if (!token && this.getTokenFn) {
      token = await this.getTokenFn();
      if (token) this.setToken(token);
    }
    if (token) {
      h['Authorization'] = `Bearer ${token}`;
      if (this.orgId) h['org_id'] = this.orgId;
      if (this.userId) h['user_id'] = this.userId;
    }
    return h;
  }
}
