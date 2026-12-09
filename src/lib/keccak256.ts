/**
 * Keccak-256 as Ethereum and OpenTimestamps use it: the original Keccak
 * submission with domain padding byte 0x01, NOT NIST SHA3-256 (padding 0x06).
 * python-opentimestamps `OpKECCAK256` calls
 * `Cryptodome.Hash.keccak.new(digest_bits=256)` (core/op.py:353-361), which is
 * this function. Rate 1088 bits (136 bytes), capacity 512, 24 rounds of
 * Keccak-f[1600]. Lanes are BigInt; the op is rare, so clarity wins over speed.
 */

const MASK_64 = (1n << 64n) - 1n;

// Round constants RC[0..23] of Keccak-f[1600] (FIPS 202, section 3.2.5).
const ROUND_CONSTANTS: bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

// Rotation offsets r[x][y], indexed as x + 5 * y (FIPS 202, table 2).
const ROTATIONS: number[] = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

function rotl64(value: bigint, shift: number): bigint {
  if (shift === 0) {
    return value;
  }
  const s = BigInt(shift);
  return ((value << s) | (value >> (64n - s))) & MASK_64;
}

function keccakF1600(state: bigint[]): void {
  const c: bigint[] = new Array(5);
  const b: bigint[] = new Array(25);
  for (let round = 0; round < 24; round++) {
    // theta
    for (let x = 0; x < 5; x++) {
      c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) {
        state[x + y] ^= d;
      }
    }
    // rho and pi: B[y, 2x + 3y] = rot(A[x, y], r[x, y])
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(state[x + 5 * y], ROTATIONS[x + 5 * y]);
      }
    }
    // chi
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 25; y += 5) {
        state[x + y] = b[x + y] ^ ((~b[(x + 1) % 5 + y] & MASK_64) & b[(x + 2) % 5 + y]);
      }
    }
    // iota
    state[0] ^= ROUND_CONSTANTS[round];
  }
}

/** Keccak-256 digest (32 bytes) of `message`. */
export function keccak256(message: Uint8Array): Uint8Array {
  const rate = 136;
  // Pad: message || 0x01 || 0x00... || 0x80 up to a multiple of the rate.
  const paddedLength = (Math.floor(message.length / rate) + 1) * rate;
  const padded = new Uint8Array(paddedLength);
  padded.set(message, 0);
  padded[message.length] ^= 0x01;
  padded[paddedLength - 1] ^= 0x80;

  const state: bigint[] = new Array(25).fill(0n);
  for (let offset = 0; offset < paddedLength; offset += rate) {
    for (let lane = 0; lane < rate / 8; lane++) {
      let value = 0n;
      for (let i = 7; i >= 0; i--) {
        value = (value << 8n) | BigInt(padded[offset + lane * 8 + i]);
      }
      state[lane] ^= value;
    }
    keccakF1600(state);
  }

  const out = new Uint8Array(32);
  for (let lane = 0; lane < 4; lane++) {
    let value = state[lane];
    for (let i = 0; i < 8; i++) {
      out[lane * 8 + i] = Number(value & 0xffn);
      value >>= 8n;
    }
  }
  return out;
}
