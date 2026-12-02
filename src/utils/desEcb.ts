/**
 * Pure TypeScript DES-ECB (FIPS 46-3) decryption with PKCS#5/PKCS#7 unpadding.
 * Avoids Node OpenSSL 3 ERR_OSSL_EVP_UNSUPPORTED when decrypting JioSaavn media URLs.
 */

// Initial Permutation (IP), 1-based bit positions
const IP = [
  58, 50, 42, 34, 26, 18, 10, 2,
  60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6,
  64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1,
  59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5,
  63, 55, 47, 39, 31, 23, 15, 7,
];

// Final Permutation (IP^-1)
const FP = [
  40, 8, 48, 16, 56, 24, 64, 32,
  39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30,
  37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28,
  35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26,
  33, 1, 41, 9, 49, 17, 57, 25,
];

// Expansion (E): 32 -> 48 bits
const E = [
  32, 1, 2, 3, 4, 5,
  4, 5, 6, 7, 8, 9,
  8, 9, 10, 11, 12, 13,
  12, 13, 14, 15, 16, 17,
  16, 17, 18, 19, 20, 21,
  20, 21, 22, 23, 24, 25,
  24, 25, 26, 27, 28, 29,
  28, 29, 30, 31, 32, 1,
];

// Permutation (P): 32 -> 32 bits
const P = [
  16, 7, 20, 21, 29, 12, 28, 17,
  1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9,
  19, 13, 30, 6, 22, 11, 4, 25,
];

// Permuted Choice 1 (PC-1): 64 -> 56 bits
const PC1 = [
  57, 49, 41, 33, 25, 17, 9,
  1, 58, 50, 42, 34, 26, 18,
  10, 2, 59, 51, 43, 35, 27,
  19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15,
  7, 62, 54, 46, 38, 30, 22,
  14, 6, 61, 53, 45, 37, 29,
  21, 13, 5, 28, 20, 12, 4,
];

// Permuted Choice 2 (PC-2): 56 -> 48 bits
const PC2 = [
  14, 17, 11, 24, 1, 5,
  3, 28, 15, 6, 21, 10,
  23, 19, 12, 4, 26, 8,
  16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55,
  30, 40, 51, 45, 33, 48,
  44, 49, 39, 56, 34, 53,
  46, 42, 50, 36, 29, 32,
];

const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];

const SBOX = [
  [
    14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
    0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
    4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
    15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
  ],
  [
    15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
    3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
    0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
    13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
  ],
  [
    10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
    13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
    13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
    1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
  ],
  [
    7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
    13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
    10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
    3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
  ],
  [
    2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
    14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
    4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
    11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
  ],
  [
    12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
    10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
    9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
    4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
  ],
  [
    4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
    13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
    1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
    6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
  ],
  [
    13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
    1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
    7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
    2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
  ],
];

function bytesToBits(bytes: Uint8Array): Uint8Array {
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    for (let j = 0; j < 8; j += 1) {
      bits[i * 8 + j] = (b >>> (7 - j)) & 1;
    }
  }
  return bits;
}

function bitsToBytes(bits: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = (val << 1) | bits[i * 8 + j];
    }
    bytes[i] = val;
  }
  return bytes;
}

function permute(bits: Uint8Array, table: readonly number[]): Uint8Array {
  const out = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i += 1) {
    out[i] = bits[table[i] - 1];
  }
  return out;
}

function leftRotate28(half: Uint8Array, shifts: number): Uint8Array {
  const out = new Uint8Array(28);
  for (let i = 0; i < 28; i += 1) {
    out[i] = half[(i + shifts) % 28];
  }
  return out;
}

function generateRoundKeys(keyBytes: Uint8Array): Uint8Array[] {
  const keyBits = bytesToBits(keyBytes);
  const permuted = permute(keyBits, PC1);
  let left: Uint8Array = permuted.slice(0, 28);
  let right: Uint8Array = permuted.slice(28, 56);
  const keys: Uint8Array[] = [];

  for (let round = 0; round < 16; round += 1) {
    left = leftRotate28(left, SHIFTS[round]);
    right = leftRotate28(right, SHIFTS[round]);
    const combined = new Uint8Array(56);
    combined.set(left, 0);
    combined.set(right, 28);
    keys.push(permute(combined, PC2));
  }
  return keys;
}

function feistel(right: Uint8Array, roundKey: Uint8Array): Uint8Array {
  const expanded = permute(right, E);
  const sOut = new Uint8Array(32);

  for (let boxIdx = 0; boxIdx < 8; boxIdx += 1) {
    const offset = boxIdx * 6;
    const b0 = expanded[offset] ^ roundKey[offset];
    const b1 = expanded[offset + 1] ^ roundKey[offset + 1];
    const b2 = expanded[offset + 2] ^ roundKey[offset + 2];
    const b3 = expanded[offset + 3] ^ roundKey[offset + 3];
    const b4 = expanded[offset + 4] ^ roundKey[offset + 4];
    const b5 = expanded[offset + 5] ^ roundKey[offset + 5];

    const row = (b0 << 1) | b5;
    const col = (b1 << 3) | (b2 << 2) | (b3 << 1) | b4;
    const val = SBOX[boxIdx][row * 16 + col];

    const outOffset = boxIdx * 4;
    sOut[outOffset] = (val >>> 3) & 1;
    sOut[outOffset + 1] = (val >>> 2) & 1;
    sOut[outOffset + 2] = (val >>> 1) & 1;
    sOut[outOffset + 3] = val & 1;
  }

  return permute(sOut, P);
}

function processDesBlock(block8: Uint8Array, roundKeys: Uint8Array[]): Uint8Array {
  const permuted = permute(bytesToBits(block8), IP);
  let left = permuted.slice(0, 32);
  let right = permuted.slice(32, 64);

  for (let i = 0; i < 16; i += 1) {
    const fVal = feistel(right, roundKeys[i]);
    const nextRight = new Uint8Array(32);
    for (let j = 0; j < 32; j += 1) {
      nextRight[j] = left[j] ^ fVal[j];
    }
    left = right;
    right = nextRight;
  }

  // Final swap (R16 || L16) before FP
  const preFinal = new Uint8Array(64);
  preFinal.set(right, 0);
  preFinal.set(left, 32);
  return bitsToBytes(permute(preFinal, FP));
}

export function encryptDesEcbBase64(plaintext: string, key = '38346591'): string {
  const keyBytes = new TextEncoder().encode(key);
  if (keyBytes.length !== 8) {
    throw new Error('DES key must be exactly 8 bytes');
  }
  const plainBytes = new TextEncoder().encode(plaintext);
  const padLen = 8 - (plainBytes.length % 8);
  const padded = new Uint8Array(plainBytes.length + padLen);
  padded.set(plainBytes, 0);
  padded.fill(padLen, plainBytes.length);

  const roundKeys = generateRoundKeys(keyBytes);
  const out = new Uint8Array(padded.length);
  for (let offset = 0; offset < padded.length; offset += 8) {
    out.set(processDesBlock(padded.subarray(offset, offset + 8), roundKeys), offset);
  }
  return Buffer.from(out).toString('base64');
}

export function decryptDesEcbBase64(base64Ciphertext: string, key = '38346591'): string {
  const cleanB64 = base64Ciphertext.trim();
  if (!cleanB64) return '';

  const keyBytes = new TextEncoder().encode(key);
  if (keyBytes.length !== 8) {
    throw new Error('DES key must be exactly 8 bytes');
  }

  const cipherBytes = Uint8Array.from(Buffer.from(cleanB64, 'base64'));
  if (cipherBytes.length === 0 || cipherBytes.length % 8 !== 0) {
    return '';
  }

  const reverseRoundKeys = generateRoundKeys(keyBytes).reverse();
  const out = new Uint8Array(cipherBytes.length);
  for (let offset = 0; offset < cipherBytes.length; offset += 8) {
    out.set(processDesBlock(cipherBytes.subarray(offset, offset + 8), reverseRoundKeys), offset);
  }

  const padLen = out[out.length - 1];
  if (padLen >= 1 && padLen <= 8) {
    let validPad = true;
    for (let i = out.length - padLen; i < out.length; i += 1) {
      if (out[i] !== padLen) {
        validPad = false;
        break;
      }
    }
    if (validPad) {
      return new TextDecoder('utf-8', { fatal: false }).decode(out.subarray(0, out.length - padLen));
    }
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(out);
}
