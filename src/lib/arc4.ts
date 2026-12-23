import { bytesToHex, bytesToUnicodeString, hexToBytes, unicodeStringToBytes } from './conversions';

const STATE_SIZE = 256;

/** Exchanges the entries at positions `a` and `b`. */
function swap(state: Uint8Array, a: number, b: number): void {
  const held = state[a];
  state[a] = state[b];
  state[b] = held;
}

/**
 * Key scheduling: starts with the identity permutation of the 256 byte values
 * and shuffles it with the key, which repeats as often as needed. Key bytes
 * from position 256 on have no effect. An empty key counts as a zero byte.
 */
function scheduleKey(key: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: STATE_SIZE }, (_, value) => value);
  let j = 0;
  for (let i = 0; i < STATE_SIZE; i++) {
    const keyByte = key.length > 0 ? key[i % key.length] : 0;
    j = (j + state[i] + keyByte) % STATE_SIZE;
    swap(state, i, j);
  }
  return state;
}

/**
 * ARC4, the stream cipher that hides Counterparty messages and the multisig
 * data of Bitcoin Stamps (SRC-20, SRC-101). Written from the public description
 * of the algorithm and checked against the test vectors of RFC 6229.
 *
 * ARC4 is broken as a cipher. The protocols use it with a public key (the first
 * input's transaction id) to scramble data, never to protect it.
 *
 * Every call starts at the beginning of the keystream, so one instance can
 * process several independent messages. Encryption and decryption are the same
 * operation.
 */
export class Arc4 {

  private initialState!: Uint8Array;

  /**
   * @param key - The key as bytes, or as a string that is taken as UTF-8.
   */
  constructor(key: string | Uint8Array) {
    this.change(key);
  }

  /**
   * Replaces the key.
   *
   * @param key - The key as bytes, or as a string that is taken as UTF-8.
   */
  public change(key: string | Uint8Array): void {
    // ArrayBuffer.isView and not instanceof: a Uint8Array from another realm
    // (jsdom, an iframe) is not an instance of this realm's Uint8Array.
    if (typeof key !== 'string' && !ArrayBuffer.isView(key)) {
      throw new Error('Invalid key');
    }
    this.initialState = scheduleKey(typeof key === 'string' ? unicodeStringToBytes(key) : key);
  }

  /**
   * Encrypts or decrypts bytes.
   *
   * @param bytes - The input, which stays unchanged.
   * @returns A new array of the same length.
   */
  public processBytes(bytes: Uint8Array): Uint8Array {
    const state = this.initialState.slice();
    const output = new Uint8Array(bytes.length);
    let i = 0;
    let j = 0;
    for (let position = 0; position < bytes.length; position++) {
      i = (i + 1) % STATE_SIZE;
      j = (j + state[i]) % STATE_SIZE;
      swap(state, i, j);
      const keystreamByte = state[(state[i] + state[j]) % STATE_SIZE];
      output[position] = bytes[position] ^ keystreamByte;
    }
    return output;
  }

  /**
   * Encrypts a string.
   *
   * @param str - The text, encrypted as UTF-8.
   * @returns The encrypted bytes as hex.
   */
  public encodeString(str: string): string {
    return bytesToHex(this.processBytes(unicodeStringToBytes(str)));
  }

  /**
   * Decrypts hex to a string. For text only: bytes that are not valid UTF-8
   * turn into replacement characters. Use `processBytes` for binary data.
   *
   * @param hexStr - The encrypted bytes as hex.
   * @returns The decrypted text.
   */
  public decodeString(hexStr: string): string {
    return bytesToUnicodeString(this.processBytes(hexToBytes(hexStr)));
  }
}
