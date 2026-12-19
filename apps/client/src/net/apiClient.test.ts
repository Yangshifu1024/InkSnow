import { describe, expect, it } from 'vitest';
import { parseAccountFromToken } from './apiClient.js';

function makeToken(payload: Record<string, unknown>): string {
  const encodeBase64Url = (input: string) =>
    Buffer.from(input, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  return `${encodeBase64Url('{"alg":"HS256","typ":"JWT"}')}.${encodeBase64Url(JSON.stringify(payload))}.sig`;
}

describe('parseAccountFromToken', () => {
  it('decodes ASCII username, accountId, and iat into AccountDTO', () => {
    const token = makeToken({
      accountId: 'acc-123',
      username: 'testenter01',
      iat: 1700000000,
    });
    expect(parseAccountFromToken(token)).toEqual({
      id: 'acc-123',
      username: 'testenter01',
      createdAt: 1700000000 * 1000,
    });
  });

  it('decodes UTF-8 Chinese username with unpadded Base64URL characters', () => {
    const token = makeToken({
      accountId: 'acc-utf8-456',
      username: '墨雪少侠',
      iat: 1797654321,
    });
    expect(parseAccountFromToken(token)).toEqual({
      id: 'acc-utf8-456',
      username: '墨雪少侠',
      createdAt: 1797654321 * 1000,
    });
  });

  it('returns null for malformed tokens, invalid JSON, or missing fields', () => {
    expect(parseAccountFromToken('not-a-jwt')).toBeNull();
    expect(parseAccountFromToken('a.b')).toBeNull();
    expect(parseAccountFromToken('a.!!!invalid!!!.c')).toBeNull();
    expect(parseAccountFromToken(makeToken({ accountId: 'only-id' }))).toBeNull();
    expect(parseAccountFromToken(makeToken({ username: 'only-name' }))).toBeNull();
    expect(
      parseAccountFromToken(makeToken({ accountId: '  ', username: 'abc' })),
    ).toBeNull();
  });
});
