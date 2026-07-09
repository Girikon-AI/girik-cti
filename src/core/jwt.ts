/** Minimal, verification-free JWT payload decode (for local org/user/role hints only). */

export interface JwtClaims {
  u_id?: string;
  u_org_id?: string;
  u_role?: string;
  u_email?: string;
  exp?: number;
  iat?: number;
  [key: string]: unknown;
}

export function decodeJwt(token: string): JwtClaims | undefined {
  try {
    const part = token.split('.')[1];
    if (!part) return undefined;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(b64, 'base64').toString('utf8')
        : decodeURIComponent(
            atob(b64)
              .split('')
              .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
              .join(''),
          );
    return JSON.parse(json) as JwtClaims;
  } catch {
    return undefined;
  }
}
