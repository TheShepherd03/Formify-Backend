/** Claims carried by the access token. */
export interface JwtPayload {
  sub: string;
  email: string;
  iat?: number;
  exp?: number;
}

/** What JwtStrategy attaches to `request.user`. */
export interface AuthenticatedUser {
  sub: string;
  email: string;
}
