import { bytesToStrictUnicodeString } from '../lib/conversions';

/** Strict UTF-8: undefined for malformed bytes, a leading U+FEFF is kept as a character. */
export { bytesToStrictUnicodeString as decodeStrictUtf8 };

/**
 * True for the code units that count as white space around stamp data. The set
 * is wider than JSON white space (it has U+001C to U+001F and U+0085), and
 * unlike `String.prototype.trim` it does not contain U+FEFF.
 */
function isWideSpace(codeUnit: number): boolean {
  return (codeUnit >= 0x09 && codeUnit <= 0x0d) // tab, LF, VT, FF, CR
    || (codeUnit >= 0x1c && codeUnit <= 0x20) // the four ASCII separators, space
    || codeUnit === 0x85 // next line
    || codeUnit === 0xa0 // no-break space
    || codeUnit === 0x1680 // ogham space mark
    || (codeUnit >= 0x2000 && codeUnit <= 0x200a) // en quad to hair space
    || codeUnit === 0x2028 // line separator
    || codeUnit === 0x2029 // paragraph separator
    || codeUnit === 0x202f // narrow no-break space
    || codeUnit === 0x205f // medium mathematical space
    || codeUnit === 0x3000; // ideographic space
}

/** Removes wide white space at the start. */
export function trimWideStart(text: string): string {
  let start = 0;
  while (start < text.length && isWideSpace(text.charCodeAt(start))) {
    start++;
  }
  return text.slice(start);
}

/** Removes wide white space at both ends. */
export function trimWide(text: string): string {
  const rest = trimWideStart(text);
  let end = rest.length;
  while (end > 0 && isWideSpace(rest.charCodeAt(end - 1))) {
    end--;
  }
  return rest.slice(0, end);
}

/** True when the text has more than `limit` code points. Looks no further than needed. */
export function hasMoreCodePointsThan(text: string, limit: number): boolean {
  let count = 0;
  for (const _ of text) {
    count++;
    if (count > limit) {
      return true;
    }
  }
  return false;
}

/** A parsed JSON value, wrapped so that the value `null` differs from "not JSON". */
export interface ParsedJson {
  value: unknown;
}

/** JSON exactly as `JSON.parse` accepts it, undefined for anything else. */
export function parseJson(text: string): ParsedJson | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

/**
 * JSON that may also hold the bare words NaN, Infinity and -Infinity where a
 * value can stand. They are read as the number 0.
 */
export function parseExtendedJson(text: string): ParsedJson | undefined {
  const parsed = parseJson(text);
  if (parsed || !(text.includes('NaN') || text.includes('Infinity'))) {
    return parsed;
  }
  return parseJson(replaceNumberWords(text));
}

const NUMBER_WORDS = ['NaN', '-Infinity', 'Infinity'];

/**
 * Turns every number word outside of strings into a 0 with a space on each
 * side. The spaces keep the 0 a token of its own, so that `1NaN`, `-NaN` and
 * `{NaN:1}` stay invalid and `JSON.parse` rejects them.
 */
function replaceNumberWords(text: string): string {
  const pieces: string[] = [];
  let copied = 0;
  let at = 0;
  while (at < text.length) {
    if (text[at] === '"') {
      at = stringLiteralEnd(text, at);
      continue;
    }
    const position = at;
    const word = NUMBER_WORDS.find(candidate => text.startsWith(candidate, position));
    if (word === undefined) {
      at++;
      continue;
    }
    pieces.push(text.slice(copied, at), ' 0 ');
    at += word.length;
    copied = at;
  }
  pieces.push(text.slice(copied));
  return pieces.join('');
}

/** Position after the string literal that opens at `open`, or the end of the text if it never closes. */
function stringLiteralEnd(text: string, open: number): number {
  let at = open + 1;
  while (at < text.length && text[at] !== '"') {
    // A backslash takes the next character with it, so \" does not close the literal.
    at += text[at] === '\\' ? 2 : 1;
  }
  return at + 1;
}

/** Decodes UTF-8 and leaves out every byte that belongs to no well-formed sequence. */
export function decodeWellFormedUtf8(bytes: Uint8Array): string {
  const kept = new Uint8Array(bytes.length);
  let keptLength = 0;
  let at = 0;
  while (at < bytes.length) {
    const length = utf8SequenceLength(bytes, at);
    for (let i = 0; i < length; i++) {
      kept[keptLength++] = bytes[at + i];
    }
    at += Math.max(length, 1);
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(kept.subarray(0, keptLength));
}

/** Length of the well-formed UTF-8 sequence that starts at `at`, 0 if none does. */
function utf8SequenceLength(bytes: Uint8Array, at: number): number {
  const lead = bytes[at];
  if (lead < 0x80) {
    return 1;
  }
  // C0 and C1 would encode ASCII in two bytes, F5 and above exceed U+10FFFF.
  if (lead < 0xc2 || lead > 0xf4) {
    return 0;
  }
  const length = lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  if (at + length > bytes.length) {
    return 0;
  }
  const [lowest, highest] = secondByteRange(lead);
  if (bytes[at + 1] < lowest || bytes[at + 1] > highest) {
    return 0;
  }
  for (let i = 2; i < length; i++) {
    // Continuation bytes have the bit pattern 10xxxxxx.
    if ((bytes[at + i] & 0xc0) !== 0x80) {
      return 0;
    }
  }
  return length;
}

/** The second byte is where overlong forms, surrogates and values above U+10FFFF show. */
function secondByteRange(lead: number): readonly [number, number] {
  switch (lead) {
    case 0xe0: return [0xa0, 0xbf]; // below A0: overlong, fits into two bytes
    case 0xed: return [0x80, 0x9f]; // above 9F: surrogates U+D800 to U+DFFF
    case 0xf0: return [0x90, 0xbf]; // below 90: overlong, fits into three bytes
    case 0xf4: return [0x80, 0x8f]; // above 8F: beyond U+10FFFF
    default: return [0x80, 0xbf];
  }
}
