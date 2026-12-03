// Must match scripts/crypto.mjs (PBKDF2-SHA256 200k -> AES-GCM-256).
const ITERATIONS = 200_000;

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface Envelope {
  v: number;
  salt: string;
  iv: string;
  data: string;
}

export async function decrypt<T>(env: Envelope, passphrase: string): Promise<T> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(env.salt), iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
