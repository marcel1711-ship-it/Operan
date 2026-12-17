// Platform Secrets Vault — AES-256-GCM encryption module.
// Server-only. NEVER import from client code.
// Uses PLATFORM_SECRETS_MASTER_KEY as the root encryption secret.

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';

const CURRENT_VERSION = 1;

function getMasterKey(): Buffer {
  const raw = process.env.PLATFORM_SECRETS_MASTER_KEY;
  if (!raw || raw.trim() === '') {
    throw new Error('PLATFORM_SECRETS_MASTER_KEY is not set. Generate a 32-byte hex string (openssl rand -hex 32) and set it as an environment variable.');
  }
  // Derive a 32-byte key via HMAC-SHA256 so any-length input works
  return createHmac('sha256', raw).digest();
}

export type EncryptedPayload = {
  encryptedValue: Buffer;
  iv: Buffer;
  authTag: Buffer;
  version: number;
};

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getMasterKey();
  const iv = randomBytes(12); // 12-byte IV for GCM
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext.trim(), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return { encryptedValue: encrypted, iv, authTag, version: CURRENT_VERSION };
}

/**
 * The vault columns are text, and supabase-js stores a Buffer as its JSON form
 * ({"type":"Buffer","data":[...]}). Accept that, a Postgres bytea hex string (\\x...),
 * or a real Buffer.
 */
export function toBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data)) {
    return Buffer.from((value as { data: number[] }).data);
  }
  if (typeof value === 'string') {
    const v = value.trim();
    if (v.startsWith('{')) {
      const parsed = JSON.parse(v) as { data?: number[] };
      if (Array.isArray(parsed.data)) return Buffer.from(parsed.data);
    }
    if (v.startsWith('\\x')) return Buffer.from(v.slice(2), 'hex');
    return Buffer.from(v, 'base64');
  }
  throw new Error('Unsupported encrypted value format');
}

export function decryptSecret(encryptedValue: unknown, iv: unknown, authTag: unknown): string {
  const key = getMasterKey();
  const decipher = createDecipheriv('aes-256-gcm', key, toBuffer(iv));
  decipher.setAuthTag(toBuffer(authTag));
  // Keys are never meant to have surrounding spaces; trim ones pasted with a stray space.
  return Buffer.concat([decipher.update(toBuffer(encryptedValue)), decipher.final()]).toString('utf8').trim();
}

export function maskSecret(plaintext: string): string {
  if (!plaintext || plaintext.length <= 4) return '••••';
  return '••••••••' + plaintext.slice(-4);
}

export function lastFour(plaintext: string): string {
  if (!plaintext || plaintext.length < 4) return plaintext || '';
  return plaintext.slice(-4);
}
