import { readTransaction } from '../../testdata/test.helper';
import { counterpartyAssetName } from '../counterparty/counterparty-asset-name';
import { stampClass } from './stamp-class';
import { contentMimeType, isProperHtmlDocument, readsAsJavaScript, stampFileType } from './stamp-file-type';
import { issuanceFile, stampOutputs } from './stamp-outputs';
import { decodeWellFormedUtf8, parseExtendedJson, trimWide } from './text';

/**
 * Byte-level vectors for the stamp file types, SYNTHETIC INPUT unless a txid
 * names a real stamp. The expected values were checked against the reference
 * (STAMP-14 in docs/parser-protocols-mapping.md).
 */

const latin1 = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0));
const utf8 = (text: string) => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};
const zeros = (n: number) => new Uint8Array(n);
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff);
const be32 = (n: number) => Uint8Array.of((n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
const utf16le = (text: string) => Uint8Array.from(Array.from(text).flatMap(c => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8]));
const utf16be = (text: string) => Uint8Array.from(Array.from(text).flatMap(c => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 0xff]));

/** OLGA payload of a real Counterparty stamp issuance. */
function olgaPayload(txid: string): Uint8Array {
  const outputs = stampOutputs(readTransaction(txid).vout.map((output: { scriptpubkey: string }) => output.scriptpubkey));
  const olga = outputs && issuanceFile(outputs);
  if (!olga) {
    throw new Error(`no OLGA data in ${txid}`);
  }
  return olga;
}

const BMN_STAMP = 'da9f7bc49861d4ab6e0933f539538963ada17c88440048519bf015305c38989d';
const JS_STAMP = '6a1dc6820cf76db082ee16e28b2d39dd977fd80e9e3f5950e6569c5f78da1c34';
const CSS_STAMP = 'd249abc338e16ab1283b8a2fa779bffb76a7af3e93870aee331b66160bd85c74';
const HTML_STAMP = '3dfc964777a27da2b93eddbe5a5da06923a1e1c7a80a386e884187dfb88877ff';

describe('contentMimeType', () => {

  const png = concat(latin1('\x89PNG\r\n\x1a\n'), be32(13), latin1('IHDR'), be32(22), be32(21), Uint8Array.of(8, 3, 0, 0, 0));
  const jpeg = (marker: number) => concat(Uint8Array.of(0xff, 0xd8, 0xff, marker), latin1('cat picture'));
  const gif = (version: string) => concat(latin1(version), Uint8Array.of(22, 0, 21, 0, 0x91, 0, 0));
  const bmp = (pixelOffset: number, headerSize: number) => concat(latin1('BM'), le32(70), le32(0), le32(pixelOffset), le32(headerSize), zeros(48));
  const riff = (chunk: string) => concat(latin1('RIFF'), le32(12), latin1('WEBP' + chunk));
  const isoMedia = (brand: string) => concat(be32(20), latin1(`ftyp${brand}`), zeros(8));

  const cases: Array<[string, Uint8Array, string]> = [
    ['no bytes', new Uint8Array(0), 'application/x-empty'],
    ['PNG', png, 'image/png'],
    ['PNG cut off inside the IHDR length', png.slice(0, 11), 'application/octet-stream'],
    ['GIF87a', gif('GIF87a'), 'image/gif'],
    ['GIF89a', gif('GIF89a'), 'image/gif'],
    ['GIF without a complete screen descriptor', gif('GIF89a').slice(0, 9), 'application/octet-stream'],
    ['JPEG with JFIF', jpeg(0xe0), 'image/jpeg'],
    ['JPEG with Exif', jpeg(0xe1), 'image/jpeg'],
    // The marker decides, so a JPEG that ends right behind it is one
    ['JPEG of four bytes', jpeg(0xdb).slice(0, 4), 'image/jpeg'],
    ['BMP', bmp(54, 40), 'image/bmp'],
    ['BMP with a version 5 header', bmp(66, 124), 'image/bmp'],
    ['BM with an unknown header size', bmp(54, 41), 'application/octet-stream'],
    ['a sentence that begins with BM', latin1('BM is how this bitmap joke begins, and it ends as text'), 'text/plain'],
    ['WebP, lossy', riff('VP8 '), 'image/webp'],
    ['WebP, extended', riff('VP8X'), 'image/webp'],
    ['ISO media avif', isoMedia('avif'), 'image/avif'],
    ['ISO media avis', isoMedia('avis'), 'image/avif'],
    ['ISO media hevc', isoMedia('hevc'), 'image/heic'],
    ['ISO media mif1', isoMedia('mif1'), 'image/heic'],
    ['ZIP', concat(latin1('PK\x03\x04'), zeros(26)), 'application/zip'],
    ['gzip', Uint8Array.of(0x1f, 0x8b, 8, 0, 1, 2, 3, 4, 2, 3), 'application/gzip'],
    ['MP3 with an ID3 tag', concat(latin1('ID3'), Uint8Array.of(4, 0, 0, 0, 0, 0, 0)), 'audio/mpeg'],
    ['zlib, fastest', Uint8Array.of(0x78, 0x01, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, fast', Uint8Array.of(0x78, 0x5e, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, default', Uint8Array.of(0x78, 0x9c, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, best', Uint8Array.of(0x78, 0xda, 0x4b, 0x4c), 'application/zlib'],
    ['a text whose first letter is x', latin1('x marks the cat'), 'text/plain'],
    ['SVG', latin1('<svg viewBox="0 0 22 22"><rect width="1" height="1"/></svg>'), 'image/svg+xml'],
    ['XML declaration, then SVG', latin1('<?xml version="1.1"?>\n<!-- a cat --><svg/>'), 'image/svg+xml'],
    ['XML declaration, then something else', latin1('<?xml version="1.1"?><cats/>'), 'text/xml'],
    ['SVG document type', latin1('<!DOCTYPE svg><svg viewBox="0 0 1 1"/>'), 'image/svg+xml'],
    ['a tab before the SVG, with a style element inside', latin1('\t<svg><style>rect{fill:red}</style></svg>'), 'text/html'],
    ['HTML document type', latin1('<!doctype HTML><title>cats</title>'), 'text/html'],
    ['head and body', latin1('<head></head><body>meow</body>'), 'text/html'],
    ['a script element', latin1('<script>meow()</script>'), 'text/html'],
    ['an unlisted element, then a script', latin1('<main></main><script>meow()</script>'), 'text/html'],
    ['an unlisted element alone', latin1('<main class="cat">meow</main>'), 'text/plain'],
    ['a meta element', latin1('<meta name="cat" content="21">'), 'text/html'],
    ['HTML that turns into binary', concat(latin1('<body>\n'), Uint8Array.from({ length: 64 }, (_, k) => k % 6)), 'application/octet-stream'],
    ['HTML with one NUL', latin1('<title>me\x00ow</title>'), 'application/octet-stream'],
    ['HTML with bytes that are not UTF-8', latin1('<div>\xe9\xff\xa0 meow</div>'), 'text/html'],
    ['a JSON object is text here', latin1('{"cat":21}'), 'text/plain'],
    ['a JSON array is text here', latin1('[21,"cats"]'), 'text/plain'],
    ['UTF-16 little-endian XML', concat(latin1('\xff\xfe'), utf16le('<?xml version="1.1"?><cats/>')), 'text/xml'],
    ['UTF-16 big-endian XML', concat(latin1('\xfe\xff'), utf16be('<?xml version="1.1"?><cats/>')), 'text/xml'],
    ['UTF-16 XML without a byte order mark', utf16le('<?xml version="1.1"?><cats/>'), 'application/octet-stream'],
    ['a sentence', latin1('Every cat is unique.'), 'text/plain'],
    ['a sentence over two lines with a tab', latin1('cat\t21\r\ncat\t22'), 'text/plain'],
    ['control bytes first', latin1('\x02\x01\x00cat'), 'application/octet-stream'],
    ['a NUL between words', latin1('one\x00two'), 'application/octet-stream'],
    ['a DEL between words', latin1('one\x7ftwo'), 'application/octet-stream'],
    ['umlauts in UTF-8', utf8('Kätzchen'), 'text/plain'],
  ];

  it.each(cases)('%s', (_name, input, expected) => {
    expect(contentMimeType(input)).toBe(expected);
  });
});

describe('contentMimeType, header checks and precedence', () => {

  it('a PNG signature without a 13-byte IHDR, or a JPEG SOI with an unknown marker byte, is octet-stream', () => {
    expect(contentMimeType(concat(latin1('\x89PNG\r\n\x1a\n'), be32(14), latin1('IHDR'), zeros(13)))).toBe('application/octet-stream');
    expect(contentMimeType(concat(latin1('\xff\xd8\xff\x00'), zeros(10)))).toBe('application/octet-stream');
  });

  it('a gzip header with a reserved FLG bit is octet-stream', () => {
    expect(contentMimeType(concat(latin1('\x1f\x8b\x08\x20'), zeros(6)))).toBe('application/octet-stream');
  });

  it('a BMP whose pixel offset lies outside the buffer is octet-stream', () => {
    expect(contentMimeType(concat(latin1('BM'), zeros(8), le32(500), le32(40), zeros(10)))).toBe('application/octet-stream');
  });

  it('a WebP without a VP8 chunk is octet-stream', () => {
    expect(contentMimeType(latin1('RIFF\x10\x00\x00\x00WEBPXXXX\x00\x00'))).toBe('application/octet-stream');
  });

  it('an ftyp box larger than the buffer is octet-stream, an unknown brand falls through', () => {
    expect(contentMimeType(latin1('\x00\x00\x00\x40ftypavif\x00\x00\x00\x00'))).toBe('application/octet-stream');
    expect(contentMimeType(latin1('\x00\x00\x00\x10ftypisom\x00\x00\x00\x00'))).toBe('application/octet-stream');
  });

  it('a file with two signatures: WebP wins over an ftyp box, an ftyp box over ID3', () => {
    expect(contentMimeType(latin1('RIFFftypWEBPVP8 \x04\x00\x00\x00'))).toBe('image/webp');
    expect(contentMimeType(latin1('ID3\x03ftypavif\x00\x00\x00\x00'))).toBe('application/octet-stream');
  });

  it('a run of BOM bytes before <svg is stripped like `lstrip(b"\\xef\\xbb\\xbf")`', () => {
    expect(contentMimeType(latin1('\xbb\xef\xbf\xbf<svg></svg>'))).toBe('image/svg+xml');
  });

  it('a UTF-16 BOM followed by <svg after whitespace is SVG', () => {
    expect(contentMimeType(concat(latin1('\xff\xfe'), utf16le('　 <svg/>')))).toBe('image/svg+xml');
  });

  it('text without a leading < needs <script or <style for HTML', () => {
    expect(contentMimeType(latin1('let a = "<div>";'))).toBe('text/plain');
    expect(contentMimeType(latin1('window.onload=()=>{};<style>x{}</style>'))).toBe('text/html');
  });
});

describe('text helpers with the semantics of the Python built-ins', () => {

  it('json.loads accepts NaN, Infinity and -Infinity as values only', () => {
    expect(parseExtendedJson('[NaN, Infinity, -Infinity]')).toEqual({ value: [0, 0, 0] });
    expect(parseExtendedJson('"NaN"')).toEqual({ value: 'NaN' });
    expect(parseExtendedJson('1NaN')).toBeUndefined();
    expect(parseExtendedJson('{"a":1}\u0000')).toBeUndefined();
    expect(parseExtendedJson('﻿{}')).toBeUndefined();
  });

  it('str.strip removes the separators 0x1C-0x1F and NEL but not U+FEFF', () => {
    expect(trimWide('\x1c\x85 {} 　')).toBe('{}');
    expect(trimWide('﻿{}')).toBe('﻿{}');
  });

  it('decode(errors="ignore") drops malformed bytes instead of inserting U+FFFD', () => {
    expect(decodeWellFormedUtf8(latin1('a\xe2\x82b\xffc\xed\xa0\x80d'))).toBe('abcd');
    expect(decodeWellFormedUtf8(utf8('�'))).toBe('�');
  });
});

describe('isProperHtmlDocument', () => {

  it('balanced <html> and <body> in text is HTML', () => {
    expect(isProperHtmlDocument(olgaPayload(HTML_STAMP))).toBe(true);
  });

  it('unbalanced tags, missing <body, too many control bytes or invalid UTF-8 are not', () => {
    expect(isProperHtmlDocument(latin1('<html><body></body>'))).toBe(false);
    expect(isProperHtmlDocument(latin1('<html></html>'))).toBe(false);
    expect(isProperHtmlDocument(latin1('<html><body></body></html>\x01\x01'))).toBe(false);
    expect(isProperHtmlDocument(latin1('<html><body></body></html>\xff'))).toBe(false);
    expect(isProperHtmlDocument(latin1('GIF8<html><body></body></html>'))).toBe(false);
  });
});

describe('readsAsJavaScript', () => {

  it('a real JavaScript stamp is JavaScript, a real CSS stamp is not', () => {
    expect(readsAsJavaScript(olgaPayload(JS_STAMP))).toBe(true);
    expect(readsAsJavaScript(olgaPayload(CSS_STAMP))).toBe(false);
  });

  it('a keyword alone is not enough, nor a formatting pattern alone', () => {
    expect(readsAsJavaScript(latin1('if only'))).toBe(false);
    expect(readsAsJavaScript(latin1('return to sender'))).toBe(true);
    expect(readsAsJavaScript(latin1('x => { }'))).toBe(false);
    // `\b=>\s*{` matches after a word character, `\b=>\b` of the keyword pattern does not
    expect(readsAsJavaScript(latin1('a=>{'))).toBe(false);
    expect(readsAsJavaScript(latin1('const x = 1'))).toBe(true);
  });
});

describe('stampFileType', () => {

  it('BMN only above block 815,130', () => {
    const bmn = olgaPayload(BMN_STAMP);
    expect(stampFileType(bmn, 815_131)).toEqual({ mimeType: null, suffix: 'bmn' });
    expect(stampFileType(bmn, 815_130)).toEqual({ mimeType: 'application/octet-stream', suffix: 'octet-stream' });
    expect(stampFileType(bmn, undefined)).toEqual({ mimeType: null, suffix: 'bmn' });
  });

  it('JSON any value json.loads accepts, before the classifier', () => {
    expect(stampFileType(latin1('123'), 900_000)).toEqual({ mimeType: 'application/json', suffix: 'json' });
  });

  it('leading whitespace is stripped only above block 797,200', () => {
    const svg = latin1('\n<svg id="cat"><style>path{fill:blue}</style></svg>');
    expect(stampFileType(svg, 797_201)).toEqual({ mimeType: 'image/svg+xml', suffix: 'svg' });
    expect(stampFileType(svg, 797_200)).toEqual({ mimeType: 'text/html', suffix: 'html' });
  });

  it('legitimate HTML overrides the classifier, JavaScript text becomes js', () => {
    expect(stampFileType(latin1('x<html><body></body></html>'), 900_000)).toEqual({ mimeType: 'text/html', suffix: 'html' });
    expect(stampFileType(olgaPayload(JS_STAMP), 954_140)).toEqual({ mimeType: 'application/javascript', suffix: 'js' });
    expect(stampFileType(olgaPayload(CSS_STAMP), 953_739)).toEqual({ mimeType: 'text/plain', suffix: 'plain' });
  });
});

describe('Counterparty asset names and the stamp classification', () => {

  it('generate_asset_name: BTC, XCP, base-26 names, numeric names, rejected ids', () => {
    expect(counterpartyAssetName(0n)).toBe('BTC');
    expect(counterpartyAssetName(1n)).toBe('XCP');
    expect(counterpartyAssetName(26n ** 3n - 1n)).toBeNull();
    expect(counterpartyAssetName(26n ** 3n)).toBe('BAAA');
    expect(counterpartyAssetName(26n ** 12n)).toBe('BAAAAAAAAAAAA');
    expect(counterpartyAssetName(26n ** 12n + 1n)).toBe('A95428956661682177');
    expect(counterpartyAssetName(2n ** 64n - 1n)).toBe('A18446744073709551615');
    expect(counterpartyAssetName(2n ** 64n)).toBeNull();
  });

  it('process_all_stamps / process_cursed_with_other_conditions', () => {
    expect(stampClass('A95428956661682177', true, 'png', false)).toBe('stamp');
    expect(stampClass('A95428956661682177', false, 'png', false)).toBe('cursed');
    expect(stampClass('A95428956661682177', true, 'plain', false)).toBe('cursed');
    expect(stampClass('PEPE', true, 'png', false)).toBe('posh');
    expect(stampClass('PEPE', false, 'png', false)).toBe('posh');
    expect(stampClass('PEPE', true, 'json', false)).toBe('cursed');
  });
});
