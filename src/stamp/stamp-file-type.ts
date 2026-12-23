import { decodeStrictUtf8, decodeWellFormedUtf8, parseExtendedJson, trimWideStart } from './text';

export interface StampFileType {
  /** Null for a file format without a MIME type. */
  mimeType: string | null;
  suffix: string;
}

/** Up to this height leading white space takes part in the content check. */
const LAST_HEIGHT_WITH_LEADING_SPACE = 797200;

/** Above this height files that start with `BMN` have a type of their own. */
const LAST_HEIGHT_WITHOUT_BMN = 815130;

const OCTET_STREAM = 'application/octet-stream';
const JAVASCRIPT = 'application/javascript';
const PLAIN_TEXT = 'text/plain';
const HTML = 'text/html';
const SVG = 'image/svg+xml';
const XML = 'text/xml';

/** MIME types whose suffix is not simply the part after the slash. */
const SPECIAL_SUFFIXES = new Map([[SVG, 'svg'], [JAVASCRIPT, 'js']]);

/**
 * Finds the MIME type and the suffix of a stamp file.
 *
 * @param file - The complete file.
 * @param height - Block height of the transaction, undefined while unconfirmed.
 */
export function stampFileType(file: Uint8Array, height: number | undefined): StampFileType {
  const effectiveHeight = height ?? Infinity;
  if (effectiveHeight > LAST_HEIGHT_WITHOUT_BMN && hasAt(file, 0, 'BMN')) {
    return { mimeType: null, suffix: 'bmn' };
  }
  const mimeType = findMimeType(file, effectiveHeight);
  const suffix = SPECIAL_SUFFIXES.get(mimeType) ?? mimeType.slice(mimeType.indexOf('/') + 1);
  return { mimeType, suffix };
}

function findMimeType(file: Uint8Array, height: number): string {
  const text = decodeStrictUtf8(file);
  if (text !== undefined && parseExtendedJson(text)) {
    return 'application/json';
  }
  const content = height > LAST_HEIGHT_WITH_LEADING_SPACE ? withoutLeadingAsciiSpace(file) : file;
  if (isProperHtmlDocument(content)) {
    return HTML;
  }
  const mimeType = contentMimeType(content);
  return mimeType === PLAIN_TEXT && readsAsJavaScript(file) ? JAVASCRIPT : mimeType;
}

/** The MIME type by signature, or for text by its first characters. */
export function contentMimeType(content: Uint8Array): string {
  return signatureMimeType(content) ?? textMimeType(content);
}

// Byte access

/** True when `expected` (ASCII text or bytes) stands at `offset`. */
function hasAt(content: Uint8Array, offset: number, expected: string | readonly number[]): boolean {
  for (let i = 0; i < expected.length; i++) {
    const value = typeof expected === 'string' ? expected.charCodeAt(i) : expected[i];
    if (content[offset + i] !== value) {
      return false;
    }
  }
  return true;
}

function hasOneOfAt(content: Uint8Array, offset: number, candidates: readonly string[]): boolean {
  return candidates.some(candidate => hasAt(content, offset, candidate));
}

/** Reads an unsigned 32-bit number. The caller makes sure that four bytes are there. */
function uint32At(content: Uint8Array, offset: number, littleEndian: boolean): number {
  return new DataView(content.buffer, content.byteOffset + offset, 4).getUint32(0, littleEndian);
}

/**
 * Bytes as text with one character per byte. ASCII and the range A0 to FF keep
 * their values, which is all the searches below rely on.
 */
function toSingleByteText(bytes: Uint8Array): string {
  return new TextDecoder('windows-1252').decode(bytes);
}

function withoutLeadingAsciiSpace(file: Uint8Array): Uint8Array {
  let start = 0;
  // 09 to 0D: tab, LF, VT, FF, CR. 20: space.
  while (start < file.length && ((file[start] >= 0x09 && file[start] <= 0x0d) || file[start] === 0x20)) {
    start++;
  }
  return file.subarray(start);
}

// Binary signatures

interface Signature {
  /** Recognises the start of the format. */
  leads(content: Uint8Array): boolean;
  /** Checks the header behind the lead. A file that fails here is unknown binary data. */
  isIntact?(content: Uint8Array): boolean;
  /** The type, or a function if the content decides. Undefined passes the file on to the next signature. */
  mimeType: string | ((content: Uint8Array) => string | undefined);
}

/** Third marker byte of a JPEG: SOF0, DHT, DQT, then APP0 to APP3, APP8 and APP14. */
const JPEG_MARKERS = [0xc0, 0xc4, 0xdb, 0xe0, 0xe1, 0xe2, 0xe3, 0xe8, 0xee];

/** Sizes of the known bitmap info headers. The size tells the header version. */
const BMP_HEADER_SIZES = [12, 40, 52, 56, 64, 108, 124];

/** Second byte of a zlib stream with a 32 KB window (78), one per compression level group. */
const ZLIB_LEVELS = [0x01, 0x5e, 0x9c, 0xda];

const AVIF_BRANDS = ['avif', 'avis'];
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1'];

/**
 * The formats in order of precedence. ISO media has its mark at offset 4, so
 * the first four bytes can look like another format. It stands behind the
 * formats that win over it and before the formats it wins over.
 */
const SIGNATURES: readonly Signature[] = [
  {
    mimeType: 'application/x-empty',
    leads: content => content.length === 0,
  },
  {
    mimeType: 'image/png',
    // 89, "PNG", CR LF, 1A (end of file in DOS), LF
    leads: content => hasAt(content, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    // The first chunk is always IHDR with 13 bytes of data.
    isIntact: content => content.length >= 16 && uint32At(content, 8, false) === 13 && hasAt(content, 12, 'IHDR'),
  },
  {
    mimeType: 'application/gzip',
    // 1F 8B is the magic number, 08 the only compression method in use (deflate).
    leads: content => hasAt(content, 0, [0x1f, 0x8b, 0x08]),
    // The header has 10 bytes. E0 masks the three reserved flag bits.
    isIntact: content => content.length >= 10 && (content[3] & 0xe0) === 0,
  },
  {
    mimeType: 'image/jpeg',
    // FF D8 is the start of the image, FF opens the first marker.
    leads: content => hasAt(content, 0, [0xff, 0xd8, 0xff]),
    isIntact: content => JPEG_MARKERS.includes(content[3]),
  },
  {
    mimeType: 'image/gif',
    leads: content => hasOneOfAt(content, 0, ['GIF87a', 'GIF89a']),
    // 6 bytes of signature and 7 bytes of screen descriptor
    isIntact: content => content.length >= 13,
  },
  {
    mimeType: 'image/bmp',
    // Two letters alone would claim ordinary text, so the header size belongs to the lead.
    leads: content => hasAt(content, 0, 'BM') && content.length >= 18
      && BMP_HEADER_SIZES.includes(uint32At(content, 14, true)),
    isIntact: content => pixelOffsetIsInside(content),
  },
  {
    mimeType: 'image/webp',
    leads: content => hasAt(content, 0, 'RIFF') && hasAt(content, 8, 'WEBP'),
    // The first chunk tells the flavour: lossy, lossless or extended.
    isIntact: content => content.length >= 16 && hasOneOfAt(content, 12, ['VP8 ', 'VP8L', 'VP8X']),
  },
  {
    mimeType: isoMediaMimeType,
    leads: content => content.length >= 12 && hasAt(content, 4, 'ftyp'),
    isIntact: content => content.length >= 16 && isoBoxSizeFits(content),
  },
  {
    mimeType: 'audio/mpeg',
    leads: content => hasAt(content, 0, 'ID3'),
  },
  {
    mimeType: 'application/zip',
    // "PK", then 03 04 for a local file header
    leads: content => hasAt(content, 0, [0x50, 0x4b, 0x03, 0x04]),
  },
  {
    mimeType: 'application/zlib',
    leads: content => content[0] === 0x78 && ZLIB_LEVELS.includes(content[1]),
  },
];

/** The offset of the pixel data, at byte 10 of a bitmap, has to point into the file. */
function pixelOffsetIsInside(content: Uint8Array): boolean {
  const pixelOffset = uint32At(content, 10, true);
  return pixelOffset !== 0 && pixelOffset <= content.length;
}

/** The size of the first box: 0 means "to the end of the file", 1 means a 64-bit size follows. */
function isoBoxSizeFits(content: Uint8Array): boolean {
  const size = uint32At(content, 0, false);
  return size === 0
    || (size === 1 && content.length >= 24)
    || (size >= 16 && size <= content.length);
}

function isoMediaMimeType(content: Uint8Array): string | undefined {
  if (hasOneOfAt(content, 8, AVIF_BRANDS)) {
    return 'image/avif';
  }
  return hasOneOfAt(content, 8, HEIC_BRANDS) ? 'image/heic' : undefined;
}

/** Evaluates the signature table. Undefined when no signature claims the content. */
function signatureMimeType(content: Uint8Array): string | undefined {
  for (const { leads, isIntact, mimeType } of SIGNATURES) {
    if (!leads(content)) {
      continue;
    }
    if (isIntact && !isIntact(content)) {
      return OCTET_STREAM;
    }
    const found = typeof mimeType === 'string' ? mimeType : mimeType(content);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

// Text types

/** Number of bytes in which XML and SVG have to show themselves. */
const XML_WINDOW = 1024;

/** Number of bytes in which an HTML tag has to show itself. */
const HTML_WINDOW = 4096;

/** The first character is `<`, after an optional UTF-8 byte order mark (EF BB BF) and white space. */
const STARTS_WITH_TAG = /^(?:\xef\xbb\xbf)?[ \t\r\n]*</;

/** Tags that make a text HTML when the text starts with a tag. */
const ANY_HTML_TAG = /<(?:!doctype html|html|head|body|title|script|style|meta|link|table|div|h[1-6])/i;

/** Tags that make any text HTML. */
const EMBEDDED_HTML_TAG = /<(?:script|style)/i;

function textMimeType(content: Uint8Array): string {
  return utf16XmlMimeType(content)
    ?? singleByteXmlMimeType(content)
    ?? (content.every(isTextByte) ? plainOrHtml(content) : OCTET_STREAM);
}

function utf16XmlMimeType(content: Uint8Array): string | undefined {
  const littleEndian = hasAt(content, 0, [0xff, 0xfe]);
  if (!littleEndian && !hasAt(content, 0, [0xfe, 0xff])) {
    return undefined;
  }
  const text = trimWideStart(decodeUtf16(content.subarray(2, XML_WINDOW), littleEndian));
  if (text.startsWith('<svg')) {
    return SVG;
  }
  return text.startsWith('<?xml') ? XML : undefined;
}

/** Decodes a short piece of UTF-16 without a trailing odd byte and without unpaired surrogates. */
function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  const highByte = littleEndian ? 1 : 0;
  let text = '';
  for (let at = 0; at + 1 < bytes.length; at += 2) {
    text += String.fromCharCode((bytes[at + highByte] << 8) | bytes[at + 1 - highByte]);
  }
  // With the u flag a surrogate pair is one character, so only unpaired halves match.
  return text.replace(/\p{Surrogate}/gu, '');
}

function singleByteXmlMimeType(content: Uint8Array): string | undefined {
  let start = 0;
  // The bytes of the UTF-8 byte order mark, also when it is repeated or damaged.
  while (start < content.length && [0xef, 0xbb, 0xbf].includes(content[start])) {
    start++;
  }
  const text = toSingleByteText(content.subarray(start, start + XML_WINDOW));
  if (text.startsWith('<?xml')) {
    return text.includes('<svg') ? SVG : XML;
  }
  return text.startsWith('<svg') || text.startsWith('<!DOCTYPE svg') ? SVG : undefined;
}

function isTextByte(byte: number): boolean {
  return (byte >= 0x07 && byte <= 0x0d) // bell, backspace, tab, LF, VT, FF, CR
    || byte === 0x1b // escape, for terminal colours
    || (byte >= 0x20 && byte !== 0x7f); // everything printable, 7F is delete
}

function plainOrHtml(content: Uint8Array): string {
  const text = toSingleByteText(content.subarray(0, HTML_WINDOW));
  const htmlTag = STARTS_WITH_TAG.test(text) ? ANY_HTML_TAG : EMBEDDED_HTML_TAG;
  return htmlTag.test(text) ? HTML : PLAIN_TEXT;
}

// HTML documents

/**
 * True for a document with html and body elements that are all closed. PNG and
 * JPEG data needs no check of its own: 89 and FF never start valid UTF-8.
 */
export function isProperHtmlDocument(content: Uint8Array): boolean {
  if (content.length === 0 || hasAt(content, 0, 'GIF8') || !hasFewControlBytes(content)) {
    return false;
  }
  const text = decodeStrictUtf8(content)?.toLowerCase();
  return text !== undefined && hasClosedElements(text, 'html') && hasClosedElements(text, 'body');
}

/** At most one byte in 20 (5 %) is a control byte other than tab, LF and CR. */
function hasFewControlBytes(content: Uint8Array): boolean {
  let controlBytes = 0;
  for (const byte of content) {
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) {
      controlBytes++;
    }
  }
  return controlBytes * 20 <= content.length;
}

function hasClosedElements(text: string, tagName: string): boolean {
  const opened = countOccurrences(text, `<${tagName}`);
  return opened > 0 && opened === countOccurrences(text, `</${tagName}>`);
}

function countOccurrences(text: string, wanted: string): number {
  let count = 0;
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + wanted.length)) {
    count++;
  }
  return count;
}

// JavaScript

const NON_ASCII_WORD_CHARACTER = /[\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\u200C\u200D]/u;

function isWordCharacter(codePoint: number): boolean {
  if (codePoint < 0x80) {
    return (codePoint >= 0x61 && codePoint <= 0x7a) // a to z
      || (codePoint >= 0x41 && codePoint <= 0x5a) // A to Z
      || (codePoint >= 0x30 && codePoint <= 0x39) // 0 to 9
      || codePoint === 0x5f; // underscore
  }
  return NON_ASCII_WORD_CHARACTER.test(String.fromCodePoint(codePoint));
}

function isSpace(codePoint: number): boolean {
  if (codePoint < 0x80) {
    return codePoint === 0x20 || (codePoint >= 0x09 && codePoint <= 0x0d);
  }
  return /\s/.test(String.fromCodePoint(codePoint));
}

/** Position after the longest run of matching characters that starts at `start`. */
function runEnd(text: string, start: number, matches: (codePoint: number) => boolean): number {
  let at = start;
  let codePoint = text.codePointAt(at);
  while (codePoint !== undefined && matches(codePoint)) {
    // Characters above U+FFFF take two code units.
    at += codePoint > 0xffff ? 2 : 1;
    codePoint = text.codePointAt(at);
  }
  return at;
}

/** One part of a syntax form: returns the position after it, or -1 if it is not there. */
type Step = (text: string, at: number) => number;

const optionalGap: Step = (text, at) => runEnd(text, at, isSpace);

const gap: Step = (text, at) => {
  const end = optionalGap(text, at);
  return end > at ? end : -1;
};

const name: Step = (text, at) => {
  const end = runEnd(text, at, isWordCharacter);
  return end > at ? end : -1;
};

const literal = (wanted: string): Step =>
  (text, at) => text.startsWith(wanted, at) ? at + wanted.length : -1;

const quote: Step = (text, at) => text[at] === '"' || text[at] === '\'' ? at + 1 : -1;

/**
 * True when the steps follow each other from `start` on. Gaps and names always
 * take their whole run. That loses no match, because no step accepts a
 * character that the run before it could give back.
 */
function follows(text: string, start: number, steps: readonly Step[]): boolean {
  let at = start;
  for (const step of steps) {
    at = step(text, at);
    if (at === -1) {
      return false;
    }
  }
  return true;
}

const ASSIGNMENT = [gap, name, optionalGap, literal('=')];
const CALL = [gap, name, optionalGap, literal('(')];
const BLOCK = [optionalGap, literal('{')];
const NAMED = [gap, name];

/** What has to follow a word to make it a syntax form. The words are case-sensitive. */
const FORMS: ReadonlyMap<string, readonly Step[]> = new Map([
  ['var', ASSIGNMENT],
  ['let', ASSIGNMENT],
  ['const', ASSIGNMENT],
  ['function', CALL],
  ['new', CALL],
  ['class', [gap, name, ...BLOCK]],
  ['else', BLOCK],
  ['try', BLOCK],
  ['finally', BLOCK],
  ['return', [gap]],
  ['typeof', NAMED],
  ['instanceof', NAMED],
  ['export', NAMED],
]);

/** Words that open a form like `if (...) {`. */
const HEADER_WORDS: ReadonlySet<string> = new Set(['if', 'for', 'while', 'catch']);

/** The end of an import, behind the gap before `from`. */
const IMPORT_SOURCE = [literal('from'), gap, quote];

const ARROW = '=>';

/** With the flags iu the long s (U+017F) equals s. */
const KEYWORD = new RegExp('^(?:catch|class|const|else|export|finally|for|function|if|import'
  + '|instanceof|let|new|return|try|typeof|var|while)$', 'iu');

const LONGEST_KEYWORD = 'instanceof'.length;

/**
 * Walks once over a text and collects the two signs of JavaScript: a keyword
 * and a syntax form. The text is a sequence of words, gaps and single symbols.
 *
 * Two forms hold free text up to the end of the line. For these the scan
 * remembers only the latest place where the free text can begin. An earlier
 * place never matches where the latest one does not, and no text is searched
 * twice.
 */
class JavaScriptScan {

  private hasKeyword = false;
  private hasForm = false;
  private lastLineFeed = -1;
  /** Position of the latest `(` that belongs to a header word. */
  private headerStart = -1;
  /** Position after the gap that follows the latest `import`. */
  private importStart = -1;
  private isAfterImport = false;

  constructor(private readonly text: string) { }

  public run(): boolean {
    let at = 0;
    let codePoint = this.text.codePointAt(at);
    while (codePoint !== undefined && !this.isDecided()) {
      at = this.readToken(at, codePoint);
      codePoint = this.text.codePointAt(at);
    }
    return this.isDecided();
  }

  private isDecided(): boolean {
    return this.hasKeyword && this.hasForm;
  }

  /** Reads the token at `at` and returns the position after it. */
  private readToken(at: number, codePoint: number): number {
    if (isWordCharacter(codePoint)) {
      return this.readWord(at);
    }
    if (isSpace(codePoint)) {
      return this.readGap(at);
    }
    if (this.text[at] === ')') {
      this.readClosingParenthesis(at);
    }
    this.isAfterImport = false;
    return at + (codePoint > 0xffff ? 2 : 1);
  }

  private readWord(start: number): number {
    const end = runEnd(this.text, start, isWordCharacter);
    const word = end - start <= LONGEST_KEYWORD ? this.text.slice(start, end) : '';
    this.isAfterImport = word === 'import';
    this.hasKeyword ||= KEYWORD.test(word);

    const form = FORMS.get(word);
    this.hasForm ||= form !== undefined && follows(this.text, end, form);

    if (HEADER_WORDS.has(word)) {
      const next = optionalGap(this.text, end);
      this.headerStart = this.text[next] === '(' ? next : this.headerStart;
    }
    this.readArrow(end);
    return end;
  }

  /** An arrow counts only directly behind a word, and as a keyword only between two words. */
  private readArrow(at: number): void {
    if (this.text.startsWith(ARROW, at)) {
      const end = at + ARROW.length;
      this.hasKeyword ||= name(this.text, end) !== -1;
      this.hasForm ||= follows(this.text, end, BLOCK);
    }
  }

  private readClosingParenthesis(at: number): void {
    const closesHeader = this.headerStart > this.lastLineFeed;
    this.hasForm ||= closesHeader && follows(this.text, at + 1, BLOCK);
  }

  private readGap(start: number): number {
    const end = optionalGap(this.text, start);
    if (follows(this.text, end, IMPORT_SOURCE)) {
      // A gap directly behind `import` has to serve as both gaps of the form.
      const isDoubleGap = this.isAfterImport && end - start >= 2;
      this.hasForm ||= isDoubleGap || this.importStart > this.lastLineFeed;
    }
    if (this.isAfterImport) {
      this.importStart = end;
      this.isAfterImport = false;
    }
    const lineFeed = this.text.slice(start, end).lastIndexOf('\n');
    this.lastLineFeed = lineFeed === -1 ? this.lastLineFeed : start + lineFeed;
    return end;
  }
}

/** True when the text holds a JavaScript keyword and a piece of JavaScript syntax. */
export function readsAsJavaScript(file: Uint8Array): boolean {
  return new JavaScriptScan(decodeWellFormedUtf8(file)).run();
}
