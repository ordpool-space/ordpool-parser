/**
 * Stamp file-type detection as stampchain-io/btc_stamps does it
 * (b6366fd2198667884d7b5946d6979b1132c79607), see STAMP-14 and STAMP-15 in
 * docs/parser-protocols-mapping.md.
 *
 * - `classifyStampMime` ports `stamp_mime.classify` (indexer/src/index_core/stamp_mime.py:99-342),
 *   stampchain's byte-prefix reproduction of libmagic 5.41, with its helpers (:350-645).
 * - `isLegitimateHtml` ports `is_legitimate_html` (enhanced_mime_detection.py:12-59).
 * - `isStampJavascript` ports `StampData.is_javascript` (models.py:38-41, :292-328).
 * - `detectStampFileType` ports `StampData.update_file_suffix_and_mime_type`
 *   (models.py:399-439) with `get_processed_content_and_mime` below block
 *   `ENHANCED_MIME_DETECTION` (enhanced_mime_detection.py:160-182; config.py:497).
 *
 * The suffix decides cursed or not: `INVALID_BTC_STAMP_SUFFIX` (config.py:452).
 */

/**
 * `INVALID_BTC_STAMP_SUFFIX` (config.py:452). A stamp whose file suffix is one
 * of these is cursed (models.py:715-752).
 */
export const INVALID_BTC_STAMP_SUFFIX: readonly string[] = ['plain', 'octet-stream', 'js', 'css', 'x-empty', 'json'];

/**
 * Activation heights of the stamp file-type rules (indexer/src/config.py,
 * b6366fd).
 */
export const STAMP_MIME_HEIGHTS = {
  /** `CP_BMN_FEAT_BLOCK_START` (config.py:468): above it a payload starting `BMN` is a BMN audio file. */
  CP_BMN_FEAT_BLOCK_START: 815_130,
  /** `STRIP_WHITESPACE` (config.py:494): above it leading ASCII whitespace is stripped before detection. */
  STRIP_WHITESPACE: 797_200,
} as const;

/** file(1)'s text control bytes, `_TEXT_CTRL` (stamp_mime.py:350): BEL, BS, TAB, LF, VT, FF, CR, ESC. */
const TEXT_CTRL = new Set([0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b]);

/** `_HTML_TAG_NEEDLES` (stamp_mime.py:370-397), matched in the ASCII-lowercased first 4096 bytes. */
const HTML_TAG_NEEDLES = [
  '<!doctype html', '<html', '<head', '<body', '<title', '<script', '<style', '<meta', '<link',
  '<table', '<div', '<h1', '<h2', '<h3', '<h4', '<h5', '<h6',
];

/** `_HTML_STRONG_NEEDLES` (stamp_mime.py:400): HTML triggers when the buffer does not start with `<`. */
const HTML_STRONG_NEEDLES = ['<script', '<style'];

/** Known DIB header sizes for the BMP gate (stamp_mime.py:172-182). */
const BMP_DIB_HEADER_SIZES = new Set([12, 40, 52, 56, 64, 108, 124]);

/** JPEG byte after `FF D8 FF` that `_validate_jpeg` accepts (stamp_mime.py:552). */
const JPEG_FOURTH_BYTES = new Set([0xe0, 0xe1, 0xe2, 0xe3, 0xe8, 0xdb, 0xee, 0xc0, 0xc4]);

/** HEIF/HEIC major brands that map to `image/heic` (stamp_mime.py:203-210). */
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1']);

/** zlib FLG bytes after CMF 0x78 that libmagic flags (stamp_mime.py:240): none, fast, default, max compression. */
const ZLIB_FLG = new Set([0x01, 0x5e, 0x9c, 0xda]);

function startsWithBytes(data: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  if (data.length < offset + prefix.length) {
    return false;
  }
  for (let i = 0; i < prefix.length; i++) {
    if (data[offset + i] !== prefix[i]) {
      return false;
    }
  }
  return true;
}

function asciiBytes(text: string): number[] {
  return Array.from(text, c => c.charCodeAt(0));
}

/** Python `bytes.lower()`: only A-Z change. */
function asciiLower(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    out += String.fromCharCode(b >= 0x41 && b <= 0x5a ? b + 0x20 : b);
  }
  return out;
}

/** Latin-1 view of bytes, so byte needles can be searched with `includes`. */
function latin1(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i++) {
    out += String.fromCharCode(data[i]);
  }
  return out;
}

function readUint32BE(data: Uint8Array, offset: number): number {
  return ((data[offset] << 24) >>> 0) + (data[offset + 1] << 16) + (data[offset + 2] << 8) + data[offset + 3];
}

function readUint32LE(data: Uint8Array, offset: number): number {
  return data[offset] + (data[offset + 1] << 8) + (data[offset + 2] << 16) + ((data[offset + 3] << 24) >>> 0);
}

/**
 * The characters Python's `str.strip()` / `str.lstrip()` remove without an
 * argument (`str.isspace`): ASCII whitespace, the separators 0x1C-0x1F, NEL and
 * the Unicode space separators. Differs from JavaScript's `trim`, which keeps
 * 0x1C-0x1F and 0x85 and removes U+FEFF.
 */
const PYTHON_STR_WHITESPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

/** Python `str.lstrip()`. */
export function pythonLstrip(text: string): string {
  let i = 0;
  while (i < text.length && PYTHON_STR_WHITESPACE.has(text.charCodeAt(i))) {
    i++;
  }
  return text.slice(i);
}

/** Python `str.strip()`. */
export function pythonStrip(text: string): string {
  let end = text.length;
  while (end > 0 && PYTHON_STR_WHITESPACE.has(text.charCodeAt(end - 1))) {
    end--;
  }
  return pythonLstrip(text.slice(0, end));
}

/** Python `bytes.lstrip()`: removes leading space, TAB, LF, VT, FF, CR. */
function bytesLstrip(data: Uint8Array): Uint8Array {
  let i = 0;
  while (i < data.length && (data[i] === 0x20 || (data[i] >= 0x09 && data[i] <= 0x0d))) {
    i++;
  }
  return data.subarray(i);
}

/**
 * Python `bytes.decode('utf-8')`: strict, and a leading BOM stays in the
 * string (TextDecoder would drop it without `ignoreBOM`). Null when invalid.
 */
export function pythonUtf8Decode(data: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return null;
  }
}

/**
 * Length of the well-formed UTF-8 sequence starting at `i`, or 0 when the
 * byte there does not start one (Unicode table 3-7: no overlongs, no
 * surrogates, nothing above U+10FFFF).
 */
function utf8SequenceLength(data: Uint8Array, i: number): number {
  const b0 = data[i];
  if (b0 < 0x80) {
    return 1;
  }
  const isCont = (j: number, lo = 0x80, hi = 0xbf) => j < data.length && data[j] >= lo && data[j] <= hi;
  if (b0 >= 0xc2 && b0 <= 0xdf) {
    return isCont(i + 1) ? 2 : 0;
  }
  if (b0 >= 0xe0 && b0 <= 0xef) {
    const lo = b0 === 0xe0 ? 0xa0 : 0x80;
    const hi = b0 === 0xed ? 0x9f : 0xbf;
    return isCont(i + 1, lo, hi) && isCont(i + 2) ? 3 : 0;
  }
  if (b0 >= 0xf0 && b0 <= 0xf4) {
    const lo = b0 === 0xf0 ? 0x90 : 0x80;
    const hi = b0 === 0xf4 ? 0x8f : 0xbf;
    return isCont(i + 1, lo, hi) && isCont(i + 2) && isCont(i + 3) ? 4 : 0;
  }
  return 0;
}

/**
 * Python `bytes.decode('utf-8', errors='ignore')`: every byte that is not
 * part of a well-formed sequence is dropped (TextDecoder would insert U+FFFD).
 */
export function pythonUtf8DecodeIgnore(data: Uint8Array): string {
  const kept: number[] = [];
  let i = 0;
  while (i < data.length) {
    const length = utf8SequenceLength(data, i);
    if (length === 0) {
      i++;
      continue;
    }
    for (let k = 0; k < length; k++) {
      kept.push(data[i + k]);
    }
    i += length;
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(kept));
}

/**
 * Python `bytes.decode('utf-16-le' | 'utf-16-be', errors='ignore')`: a
 * trailing odd byte and every unpaired surrogate are dropped.
 */
function pythonUtf16DecodeIgnore(data: Uint8Array, littleEndian: boolean): string {
  const units: number[] = [];
  for (let i = 0; i + 1 < data.length; i += 2) {
    units.push(littleEndian ? data[i] | (data[i + 1] << 8) : (data[i] << 8) | data[i + 1]);
  }
  let out = '';
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = units[i + 1];
      if (next !== undefined && next >= 0xdc00 && next <= 0xdfff) {
        out += String.fromCharCode(unit, next);
        i++;
      }
      continue;
    }
    if (unit >= 0xdc00 && unit <= 0xdfff) {
      continue;
    }
    out += String.fromCharCode(unit);
  }
  return out;
}

/**
 * Python `json.loads(text)` succeeds: standard JSON plus the bare tokens
 * `NaN`, `Infinity` and `-Infinity` that Python accepts as values. Each such
 * token outside a string literal is replaced with a spaced `0` before
 * `JSON.parse`, so it stays a standalone value and cannot merge with a
 * neighbouring token.
 */
export function pythonJsonLoads(text: string): { ok: true, value: unknown } | { ok: false } {
  let rewritten = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      rewritten += c;
      if (c === '\\') {
        rewritten += text[i + 1] ?? '';
        i++;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      rewritten += c;
      continue;
    }
    if (text.startsWith('-Infinity', i)) {
      rewritten += ' 0 ';
      i += '-Infinity'.length - 1;
      continue;
    }
    if (text.startsWith('Infinity', i)) {
      rewritten += ' 0 ';
      i += 'Infinity'.length - 1;
      continue;
    }
    if (text.startsWith('NaN', i)) {
      rewritten += ' 0 ';
      i += 'NaN'.length - 1;
      continue;
    }
    rewritten += c;
  }
  try {
    const value = JSON.parse(rewritten);
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

/** `_has_html_tag` (stamp_mime.py:403-439). */
function hasHtmlTag(data: Uint8Array): boolean {
  const window = data.subarray(0, 4096);
  if (!window.includes(0x3c)) {
    return false;
  }
  const lower = asciiLower(window);
  let i = lower.startsWith('\xef\xbb\xbf') ? 3 : 0;
  while (i < lower.length && ' \t\r\n'.includes(lower[i])) {
    i++;
  }
  const startsWithLt = i < lower.length && lower[i] === '<';
  const needles = startsWithLt ? HTML_TAG_NEEDLES : HTML_STRONG_NEEDLES;
  return needles.some(needle => lower.includes(needle));
}

/**
 * `_looks_like_text` (stamp_mime.py:442-498): every byte printable ASCII, a
 * text control byte or a high-bit byte. Its UTF-8 / Latin-1 branch accepts
 * every high-bit byte, so the decode there never changes the answer.
 */
function looksLikeText(data: Uint8Array): boolean {
  if (data.length === 0) {
    return false;
  }
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if ((b >= 0x20 && b <= 0x7e) || TEXT_CTRL.has(b) || b >= 0x80) {
      continue;
    }
    return false;
  }
  return true;
}

/** `_validate_png` (stamp_mime.py:517-534): signature, then an IHDR chunk of length 13. */
function validatePng(b: Uint8Array): boolean {
  return b.length >= 16 && readUint32BE(b, 8) === 13 && startsWithBytes(b, asciiBytes('IHDR'), 12);
}

/** `_validate_jpeg` (stamp_mime.py:537-553). */
function validateJpeg(b: Uint8Array): boolean {
  return b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && JPEG_FOURTH_BYTES.has(b[3]);
}

/** `_validate_gif` (stamp_mime.py:556-567): signature plus the 7-byte logical screen descriptor. */
function validateGif(b: Uint8Array): boolean {
  return b.length >= 13;
}

/** `_validate_bmp` (stamp_mime.py:570-583): the pixel-data offset lands inside the buffer. */
function validateBmp(b: Uint8Array): boolean {
  if (b.length < 18) {
    return false;
  }
  const pixelOffset = readUint32LE(b, 10);
  return pixelOffset !== 0 && pixelOffset <= b.length;
}

/** `_validate_webp` (stamp_mime.py:586-599): a VP8, VP8L or VP8X chunk at offset 12. */
function validateWebp(b: Uint8Array): boolean {
  if (b.length < 16) {
    return false;
  }
  const chunk = latin1(b.subarray(12, 16));
  return chunk === 'VP8 ' || chunk === 'VP8L' || chunk === 'VP8X';
}

/** `_validate_gzip` (stamp_mime.py:602-614): a 10-byte header whose reserved FLG bits 0xE0 are zero. */
function validateGzip(b: Uint8Array): boolean {
  return b.length >= 10 && (b[3] & 0xe0) === 0;
}

/** `_validate_isobmff` (stamp_mime.py:617-636): the ftyp box size fits the buffer. */
function validateIsobmff(b: Uint8Array): boolean {
  if (b.length < 16) {
    return false;
  }
  const boxSize = readUint32BE(b, 0);
  if (boxSize === 0) {
    return true;
  }
  if (boxSize === 1) {
    return b.length >= 24;
  }
  return boxSize >= 16 && boxSize <= b.length;
}

/**
 * `stamp_mime.classify` (stamp_mime.py:99-342), stampchain's reproduction of
 * libmagic 5.41 for the MIME types that occur in stamps. Never null: unknown
 * content is `application/octet-stream`, empty content `application/x-empty`.
 * `classify_safe` (:648-653) only adds an exception fallback; nothing here throws.
 */
export function classifyStampMime(b: Uint8Array): string {
  const n = b.length;
  if (n === 0) {
    return 'application/x-empty';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return validatePng(b) ? 'image/png' : 'application/octet-stream';
  }
  // gzip: 1F 8B, deflate method 08
  if (n >= 3 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 0x08) {
    return validateGzip(b) ? 'application/gzip' : 'application/octet-stream';
  }
  // JPEG: FF D8 FF
  if (n >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return validateJpeg(b) ? 'image/jpeg' : 'application/octet-stream';
  }
  // GIF87a / GIF89a
  if (startsWithBytes(b, asciiBytes('GIF87a')) || startsWithBytes(b, asciiBytes('GIF89a'))) {
    return validateGif(b) ? 'image/gif' : 'application/octet-stream';
  }
  // BMP: "BM" plus a known DIB header size at bytes 14-18
  if (n >= 18 && b[0] === 0x42 && b[1] === 0x4d && BMP_DIB_HEADER_SIZES.has(readUint32LE(b, 14))) {
    return validateBmp(b) ? 'image/bmp' : 'application/octet-stream';
  }
  // WebP: "RIFF" .... "WEBP"
  if (n >= 12 && startsWithBytes(b, asciiBytes('RIFF')) && startsWithBytes(b, asciiBytes('WEBP'), 8)) {
    return validateWebp(b) ? 'image/webp' : 'application/octet-stream';
  }
  // ISO BMFF: "ftyp" at bytes 4-8, major brand at 8-12
  if (n >= 12 && startsWithBytes(b, asciiBytes('ftyp'), 4)) {
    if (!validateIsobmff(b)) {
      return 'application/octet-stream';
    }
    const brand = latin1(b.subarray(8, 12));
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif';
    }
    if (HEIC_BRANDS.has(brand)) {
      return 'image/heic';
    }
  }
  // MP3 with an ID3v2 tag
  if (startsWithBytes(b, asciiBytes('ID3'))) {
    return 'audio/mpeg';
  }
  // ZIP local file header "PK\x03\x04"
  if (startsWithBytes(b, [0x50, 0x4b, 0x03, 0x04])) {
    return 'application/zip';
  }
  // zlib: CMF 0x78 and one of the four standard FLG bytes
  if (n >= 2 && b[0] === 0x78 && ZLIB_FLG.has(b[1])) {
    return 'application/zlib';
  }
  // UTF-16 with a BOM: only SVG and XML are recognised
  if (n >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) {
    const head = pythonLstrip(pythonUtf16DecodeIgnore(b.subarray(2, 1024), b[0] === 0xff));
    if (head.startsWith('<svg')) {
      return 'image/svg+xml';
    }
    if (head.startsWith('<?xml')) {
      return 'text/xml';
    }
  }
  // XML / SVG at offset 0. `b.lstrip(b"\xef\xbb\xbf")` strips any leading
  // run of the bytes EF, BB and BF, not only one BOM.
  let bomEnd = 0;
  while (bomEnd < n && (b[bomEnd] === 0xef || b[bomEnd] === 0xbb || b[bomEnd] === 0xbf)) {
    bomEnd++;
  }
  const head = latin1(b.subarray(bomEnd, bomEnd + 1024));
  if (head.startsWith('<?xml')) {
    return head.includes('<svg') ? 'image/svg+xml' : 'text/xml';
  }
  if (head.startsWith('<svg') || head.startsWith('<!DOCTYPE svg')) {
    return 'image/svg+xml';
  }
  if (hasHtmlTag(b) && looksLikeText(b)) {
    return 'text/html';
  }
  if (looksLikeText(b)) {
    return 'text/plain';
  }
  return 'application/octet-stream';
}

/**
 * `is_legitimate_html` (enhanced_mime_detection.py:12-59): valid UTF-8, at
 * most 5 % control bytes, no image header, and balanced `<html` and `<body`
 * tags (both present).
 */
export function isLegitimateHtml(data: Uint8Array): boolean {
  if (data.length === 0) {
    return false;
  }
  const text = pythonUtf8Decode(data);
  if (text === null) {
    return false;
  }
  let controlBytes = 0;
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) {
      controlBytes++;
    }
  }
  if (controlBytes / data.length > 0.05) {
    return false;
  }
  if (startsWithBytes(data, [0x89, 0x50, 0x4e, 0x47]) || startsWithBytes(data, [0xff, 0xd8, 0xff]) || startsWithBytes(data, asciiBytes('GIF8'))) {
    return false;
  }
  const lower = text.toLowerCase();
  if (!lower.includes('<html') || !lower.includes('<body')) {
    return false;
  }
  const count = (needle: string) => lower.split(needle).length - 1;
  return count('<html') === count('</html>') && count('<body') === count('</body>');
}

/**
 * Python `regex`'s Unicode word character, used for `\w` and `\b` in the
 * JavaScript patterns: letters, marks, decimal digits, connector punctuation
 * and the joiners.
 */
const WORD = '[\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}\\u200C\\u200D]';
const B = `(?:(?<=${WORD})(?!${WORD})|(?<!${WORD})(?=${WORD}))`;

/** `JS_PATTERN` (models.py:38-41), case-insensitive. */
const JS_PATTERN = new RegExp(
  `${B}(?:function|var|let|const|if|else|for|while|=>|class|import|export|new|return|typeof|instanceof|catch|try|finally)${B}`,
  'iu',
);

/**
 * `js_formatting_patterns` (models.py:304-324), case-sensitive. `\w` and `\b`
 * as above. The five patterns that contain `.*?` are the scanners below.
 */
const JS_FORMATTING_PATTERNS = [
  `${B}function\\s+${WORD}+\\s*\\(`,
  `${B}var\\s+${WORD}+\\s*=`,
  `${B}let\\s+${WORD}+\\s*=`,
  `${B}const\\s+${WORD}+\\s*=`,
  `${B}else\\s*\\{`,
  `${B}class\\s+${WORD}+\\s*\\{`,
  `${B}export\\s+(?:default\\s+)?${WORD}+\\s*`,
  `${B}new\\s+${WORD}+\\s*\\(`,
  `${B}return\\s+`,
  `${B}typeof\\s+${WORD}+`,
  `${B}instanceof\\s+${WORD}+`,
  `${B}try\\s*\\{`,
  `${B}finally\\s*\\{`,
  `${B}=>\\s*\\{`,
].map(pattern => new RegExp(pattern, 'u'));

/**
 * Tokens of `\b<keyword>\s*\(.*?\)\s*\{` for the four keywords with that
 * pattern: the opening part (group 1), a line feed (group 2), the closing part.
 */
const JS_BLOCK_TOKENS = ['if', 'for', 'while', 'catch'].map(
  keyword => new RegExp(`(${B}${keyword}\\s*\\()|(\\n)|\\)\\s*\\{`, 'gu'),
);

/**
 * Whether the text matches `\b<keyword>\s*\(.*?\)\s*\{`: a closing part
 * follows an opening part with no line feed between them, since `.` excludes
 * it. One pass over the tokens, so the time is linear in the text length.
 */
function hasJsBlock(code: string, tokens: RegExp): boolean {
  let open = false;
  for (const [, opening, lineFeed] of code.matchAll(tokens)) {
    if (opening !== undefined) {
      open = true;
    } else if (lineFeed !== undefined) {
      open = false;
    } else if (open) {
      return true;
    }
  }
  return false;
}

const JS_IMPORT = new RegExp(`${B}import(\\s+)`, 'gu');
const JS_FROM = /(?<!\s)(\s+)from\s+["']/gu;

/**
 * Whether the text matches `\bimport\s+.*?\s+from\s+["']`, in linear time.
 *
 * For each `from` only the nearest `import` before it matters, because the
 * text after an earlier one contains the text after the nearest one, line feeds
 * included. The exception is `import from "`, whose single white space cannot
 * serve both `\s+`; there the `import` before it decides.
 */
function hasJsImport(code: string): boolean {
  const imports = Array.from(code.matchAll(JS_IMPORT), match => ({
    end: match.index + 'import'.length,
    bodyStart: match.index + match[0].length,
  }));
  if (imports.length === 0) {
    return false;
  }
  const lineFeedBefore = lineFeedPositions(code);
  let next = 0;
  for (const match of code.matchAll(JS_FROM)) {
    const bodyEnd = match.index;
    while (next < imports.length && imports[next].end <= bodyEnd) {
      next++;
    }
    let candidate = next - 1;
    if (candidate >= 0 && imports[candidate].end === bodyEnd) {
      if (match[1].length >= 2) {
        return true;
      }
      candidate--;
    }
    if (candidate >= 0 && lineFeedBefore[bodyEnd] < imports[candidate].bodyStart) {
      return true;
    }
  }
  return false;
}

/** For each position, the index of the last line feed before it, or -1. */
function lineFeedPositions(code: string): Int32Array {
  const positions = new Int32Array(code.length + 1);
  let last = -1;
  for (let i = 0; i <= code.length; i++) {
    positions[i] = last;
    if (code.charCodeAt(i) === 0x0a) {
      last = i;
    }
  }
  return positions;
}

/**
 * `StampData.is_javascript` (models.py:292-328): the content decoded with
 * `errors="ignore"` contains a JavaScript keyword and one of the formatting
 * patterns.
 */
export function isStampJavascript(data: Uint8Array): boolean {
  const code = pythonUtf8DecodeIgnore(data);
  if (!JS_PATTERN.test(code)) {
    return false;
  }
  return JS_FORMATTING_PATTERNS.some(pattern => pattern.test(code)) ||
    JS_BLOCK_TOKENS.some(tokens => hasJsBlock(code, tokens)) ||
    hasJsImport(code);
}

/** The file type stampchain records for a stamp file. */
export interface StampFileType {
  /** `stamp_mimetype`; null for a BMN file. */
  mimeType: string | null;
  /** `file_suffix` before stampchain's display normalisation (`svg+xml` is already `svg`). */
  fileSuffix: string;
}

/**
 * `StampData.update_file_suffix_and_mime_type` (models.py:399-439):
 * 1. above block 815,130 a payload starting `BMN` is a BMN audio file, suffix `bmn`, no MIME type;
 * 2. a payload Python's `json.loads` accepts is `application/json`;
 * 3. otherwise `classify_safe` on the payload, left-stripped of ASCII whitespace
 *    above block 797,200, with `text/html` for legitimate HTML
 *    (`get_processed_content_and_mime` below `ENHANCED_MIME_DETECTION`);
 * 4. the suffix is the MIME subtype, `svg` for `image/svg+xml`;
 * 5. `text/plain` or `application/javascript` that looks like JavaScript
 *    becomes `application/javascript` with suffix `js`.
 *
 * An unconfirmed transaction is above both heights.
 */
export function detectStampFileType(data: Uint8Array, blockHeight: number | undefined): StampFileType {
  const above = (height: number) => blockHeight === undefined || blockHeight > height;

  // "BMN" in ASCII
  if (above(STAMP_MIME_HEIGHTS.CP_BMN_FEAT_BLOCK_START) && startsWithBytes(data, [0x42, 0x4d, 0x4e])) {
    return { mimeType: null, fileSuffix: 'bmn' };
  }

  const text = pythonUtf8Decode(data);
  if (text !== null && pythonJsonLoads(text).ok) {
    return { mimeType: 'application/json', fileSuffix: 'json' };
  }

  const processed = above(STAMP_MIME_HEIGHTS.STRIP_WHITESPACE) ? bytesLstrip(data) : data;
  let mimeType = classifyStampMime(processed);
  if (isLegitimateHtml(processed)) {
    mimeType = 'text/html';
  }

  let fileSuffix = mimeType === 'image/svg+xml' ? 'svg' : mimeType.split('/').pop() as string;
  if ((mimeType === 'text/plain' || mimeType === 'application/javascript') && isStampJavascript(data)) {
    mimeType = 'application/javascript';
    fileSuffix = 'js';
  }
  return { mimeType, fileSuffix };
}
