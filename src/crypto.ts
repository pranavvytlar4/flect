import crypto from 'node:crypto';

const ENC_PREFIX = 'enc:v1:';
const PLAIN_PREFIX = 'plain:';

export function parseEncryptionKey(rawKey?: string): Buffer | null {
  if (!rawKey || !rawKey.trim()) {
    return null;
  }
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  throw new Error(
    'TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or 44-char base64.'
  );
}

export function encryptToken(plaintext: string, encryptionKey: Buffer | null): string {
  if (!encryptionKey) {
    return `${PLAIN_PREFIX}${plaintext}`;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptToken(stored: string, encryptionKey: Buffer | null): string {
  if (stored.startsWith(PLAIN_PREFIX)) {
    return stored.slice(PLAIN_PREFIX.length);
  }
  if (!stored.startsWith(ENC_PREFIX)) {
    return stored;
  }
  if (!encryptionKey) {
    throw new Error('Cannot decrypt stored token because TOKEN_ENCRYPTION_KEY is not configured.');
  }
  const payload = stored.slice(ENC_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted token payload.');
  }
  const [ivHex, authTagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!signatureHeader || !appSecret) {
    return false;
  }
  const [algo, hexDigest] = signatureHeader.split('=');
  if (algo !== 'sha256' || !hexDigest || !/^[0-9a-fA-F]{64}$/.test(hexDigest)) {
    return false;
  }

  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const actual = Buffer.from(hexDigest, 'hex');
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SignedStatePayload {
  nonce: string;
  iat: number;
  exp: number;
  [key: string]: unknown;
}

export function createSignedState(
  secret: string,
  extra: Record<string, unknown> = {},
  ttlMs = 10 * 60 * 1000
): string {
  const now = Date.now();
  const payload: SignedStatePayload = {
    ...extra,
    nonce: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifySignedState(token: string, secret: string): SignedStatePayload | null {
  if (!token || !secret) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SignedStatePayload;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface UserSessionPayload {
  accountIds: string[];
  iat: number;
  exp: number;
}

export function createSessionToken(
  secret: string,
  accountIds: string[],
  ttlMs = 90 * 24 * 60 * 60 * 1000
): string {
  const uniqueIds = Array.from(new Set(accountIds.map((id) => String(id).trim()).filter(Boolean)));
  const now = Date.now();
  const payload: UserSessionPayload = {
    accountIds: uniqueIds,
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): UserSessionPayload | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as UserSessionPayload;
    if (
      !Array.isArray(parsed.accountIds) ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function verifyMetaSignedRequest(
  signedRequest: string,
  appSecret: string
): Record<string, unknown> | null {
  if (!signedRequest || !appSecret) return null;
  const parts = signedRequest.split('.');
  if (parts.length !== 2) return null;
  const [encodedSig, encodedPayload] = parts;
  try {
    const actualSig = Buffer.from(encodedSig, 'base64url');
    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(encodedPayload)
      .digest();
    if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
      return null;
    }
    return JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}
