import { createHmac, timingSafeEqual } from 'node:crypto';

export type AccessTokenPayload = {
  sub: string;
  username: string;
  sid: string;
  iat: number;
  exp: number;
};

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const sign = (input: string, secret: string) =>
  createHmac('sha256', secret).update(input).digest('base64url');

export const signAccessToken = (
  payload: Omit<AccessTokenPayload, 'iat' | 'exp'>,
  secret: string,
  ttlSeconds: number
): string => {
  const now = Math.floor(Date.now() / 1000);
  const body: AccessTokenPayload = { ...payload, iat: now, exp: now + ttlSeconds };
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payloadPart = encode(body);
  const signature = sign(`${header}.${payloadPart}`, secret);
  return `${header}.${payloadPart}.${signature}`;
};

export const verifyAccessToken = (token: string, secret: string): AccessTokenPayload | null => {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [header, payloadPart, signature] = parts;
  const expected = sign(`${header}.${payloadPart}`, secret);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signature);
  if (
    expectedBuffer.length !== actualBuffer.length ||
    !timingSafeEqual(expectedBuffer, actualBuffer)
  ) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString('utf8')
    ) as AccessTokenPayload;
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
};
