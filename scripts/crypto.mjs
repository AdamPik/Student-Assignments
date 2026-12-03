// AES-GCM + PBKDF2 envelope. Parameters must match src/crypto.ts.
const ITERATIONS = 200_000;
const enc = new TextEncoder();
const b64 = (buf) => Buffer.from(buf).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));

async function key(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(obj, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await key(passphrase, salt),
    enc.encode(JSON.stringify(obj)),
  );
  return { v: 1, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

export async function decrypt(envelope, passphrase) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(envelope.iv) },
    await key(passphrase, unb64(envelope.salt)),
    unb64(envelope.data),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
