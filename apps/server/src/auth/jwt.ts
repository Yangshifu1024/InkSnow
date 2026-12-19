import jwt from 'jsonwebtoken';

export interface JwtClaims {
  accountId: string;
  username: string;
}

export function signToken(claims: JwtClaims, secret: string): string {
  return jwt.sign(claims, secret, {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
}

export function verifyToken(token: string, secret: string): JwtClaims | null {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.accountId === 'string' &&
      typeof decoded.username === 'string'
    ) {
      return {
        accountId: decoded.accountId,
        username: decoded.username,
      };
    }
    return null;
  } catch {
    return null;
  }
}
