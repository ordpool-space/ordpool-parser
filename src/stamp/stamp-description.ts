import { hasMoreCodePointsThan, trimWide } from './text';

export interface StampDescription {
  /** Null without a stamp, empty when the description names no usable type. */
  declaredMimeType: string | null;
  /** The base64 text, null when there is none. */
  data: string | null;
}

const STAMP_PREFIX = 'stamp:';

const LONGEST_MIME_TYPE = 255;

/** Up to this height missing `=` characters are filled up. */
export const LAST_HEIGHT_WITH_FILLED_PADDING = 784550;

/** From this height only well-formed base64 is a file. */
export const FIRST_STRICT_HEIGHT = 833000;

/** True when the description announces a stamp. */
export function announcesStamp(description: string | null): boolean {
  return description !== null && description.toLowerCase().includes(STAMP_PREFIX);
}

/** Splits a description of the form `stamp:<MIME type>;<base64>`, where the type is optional. */
export function stampDescription(description: string | null): StampDescription {
  const prefixStart = description === null ? -1 : description.toLowerCase().indexOf(STAMP_PREFIX);
  if (description === null || prefixStart === -1) {
    return { declaredMimeType: null, data: null };
  }
  const rest = trimWide(description.slice(prefixStart + STAMP_PREFIX.length));
  const separator = rest.indexOf(';');
  return {
    declaredMimeType: separator === -1 ? '' : readMimeType(rest.slice(0, separator)),
    data: readData(rest.slice(separator + 1)),
  };
}

function readMimeType(text: string): string {
  return hasMoreCodePointsThan(text, LONGEST_MIME_TYPE) ? '' : trimWide(text);
}

function readData(text: string): string | null {
  return hasMoreCodePointsThan(text, 1) ? trimWide(text) : null;
}

/**
 * Decodes the base64 data of a description.
 *
 * @param data - The text behind the MIME type.
 * @param height - Block height of the transaction, undefined while unconfirmed.
 * @returns The bytes, or null when the data is no file.
 */
export function stampBase64(data: string, height: number | undefined): Uint8Array | null {
  const effectiveHeight = height ?? Infinity;
  if (effectiveHeight >= FIRST_STRICT_HEIGHT && !isWellFormedBase64(data)) {
    return null;
  }
  return decodeLeniently(effectiveHeight <= LAST_HEIGHT_WITH_FILLED_PADDING ? fillPadding(data) : data);
}

export function isWellFormedBase64(data: string): boolean {
  const paddingLength = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  const characters = data.slice(0, data.length - paddingLength);
  return data.length % 4 === 0 && characters.length > 0 && !/[^A-Za-z0-9+/]/.test(characters);
}

function fillPadding(data: string): string {
  return data + '='.repeat((4 - data.length % 4) % 4);
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The 6-bit value of every ASCII character, -1 outside of the alphabet. */
const SIX_BIT_VALUES = Int8Array.from({ length: 0x80 }, (_, code) => ALPHABET.indexOf(String.fromCharCode(code)));

const EQUALS_SIGN = 0x3d;

/**
 * Decodes base64 and skips foreign ASCII characters. Decoding ends at the
 * first `=` run that completes a group, what follows is not looked at. Null
 * for non-ASCII characters before that end, and for an incomplete last group.
 */
export function decodeLeniently(data: string): Uint8Array | null {
  const bytes = new Uint8Array(Math.ceil(data.length * 3 / 4));
  let byteCount = 0;
  let groupSize = 0;
  let equalsRun = 0;
  let previousValue = 0;

  for (let at = 0; at < data.length; at++) {
    const code = data.charCodeAt(at);
    if (code >= SIX_BIT_VALUES.length) {
      return null;
    }
    if (code === EQUALS_SIGN) {
      equalsRun++;
      if (groupSize >= 2 && groupSize + equalsRun === 4) {
        return bytes.slice(0, byteCount);
      }
      continue;
    }
    const value = SIX_BIT_VALUES[code];
    if (value === -1) {
      continue;
    }
    equalsRun = 0;
    if (groupSize > 0) {
      // Characters 2, 3 and 4 of a group bring 2, 4 and 6 bits to the byte that
      // the character before began. The assignment cuts it to 8 bits.
      const bitsTaken = groupSize * 2;
      bytes[byteCount++] = (previousValue << bitsTaken) | (value >> (6 - bitsTaken));
    }
    previousValue = value;
    groupSize = (groupSize + 1) % 4;
  }
  return groupSize === 0 ? bytes.slice(0, byteCount) : null;
}
