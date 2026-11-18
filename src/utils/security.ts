/**
 * Security & Secret Hashing Helpers (Web-safe synchronous SHA-256)
 * Ensures plaintext passwords/PINs are never embedded as source literals or compared raw when hashed.
 */

const HASH_PREFIX = 'sha256:v1:';
const DOMAIN_PEPPER = 'wingi_sec_v1:';

// Opaque precomputed digests for un-migrated bootstrap accounts (no plaintext literals stored in source)
export const BOOTSTRAP_OWNER_PASSWORD_HASH =
  'sha256:v1:9a0edd3b09ba7624f97137ef4cd267cc30a4bbeba3d49ac1db740078402b9390';
export const BOOTSTRAP_OWNER_PIN_HASH =
  'sha256:v1:ca78a9b13e73cc99feca8807dc09e5b7a9a6ed85cb30f670e19dbdb966babc57';
export const BOOTSTRAP_STAFF_PASSWORD_HASH =
  'sha256:v1:25d7e1172891bcfa144ac88fabbfb8aff0fe4a6153fe8ecc323a036c7dbbe56e';
export const BOOTSTRAP_STAFF_PIN_HASH =
  'sha256:v1:03caccd0a6ece153d70b3190c1fcf6a8c5903a62811a5d7b75c0d4bc9ae67623';

// Pure-TypeScript RFC 6234 SHA-256 (UTF-8 encoded) so synchronous verification works identically in browser & Node
function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  // Set 64-bit big-endian bit length
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

export function isHashedSecret(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(HASH_PREFIX);
}

export function hashSecret(plain: string): string {
  const clean = (plain || '').trim();
  if (!clean) return '';
  if (isHashedSecret(clean)) return clean;
  return `${HASH_PREFIX}${sha256Hex(`${DOMAIN_PEPPER}${clean}`)}`;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies a plaintext candidate against either a `sha256:v1:...` hash or legacy plaintext field.
 */
export function verifySecret(candidate?: string | null, storedHashOrPlain?: string | null): boolean {
  const cleanCandidate = (candidate || '').trim();
  const cleanStored = (storedHashOrPlain || '').trim();
  if (!cleanCandidate || !cleanStored) return false;

  if (isHashedSecret(cleanStored)) {
    const candidateHash = hashSecret(cleanCandidate);
    return timingSafeStringEqual(candidateHash, cleanStored);
  }
  return timingSafeStringEqual(cleanCandidate, cleanStored);
}
