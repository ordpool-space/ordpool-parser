import { readTransaction } from '../../testdata/test.helper';
import { counterpartyAssetName, classifyStamp } from './stamp-classification';
import {
  classifyStampMime,
  detectStampFileType,
  isLegitimateHtml,
  isStampJavascript,
  pythonJsonLoads,
  pythonStrip,
  pythonUtf8DecodeIgnore,
} from './stamp-mime';
import { readCpIssuanceOutputs } from './stamp-parser.service.helper';

/**
 * Pure byte helpers of the stamp MIME port (stampchain-io/btc_stamps
 * b6366fd2198667884d7b5946d6979b1132c79607). The classifier vectors are
 * stampchain's own self-test cases, stamp_mime.py:661-790, byte for byte;
 * the extra cases were checked against stamp_mime.py run under Python.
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
  const olga = readCpIssuanceOutputs(readTransaction(txid).vout)?.olga;
  if (!olga) {
    throw new Error(`no OLGA data in ${txid}`);
  }
  return olga;
}

const BMN_STAMP = 'da9f7bc49861d4ab6e0933f539538963ada17c88440048519bf015305c38989d';
const JS_STAMP = '6a1dc6820cf76db082ee16e28b2d39dd977fd80e9e3f5950e6569c5f78da1c34';
const CSS_STAMP = 'd249abc338e16ab1283b8a2fa779bffb76a7af3e93870aee331b66160bd85c74';
const HTML_STAMP = '3dfc964777a27da2b93eddbe5a5da06923a1e1c7a80a386e884187dfb88877ff';

describe('classifyStampMime (stamp_mime.classify), stampchain self-test vectors', () => {

  const bmpMin = concat(latin1('BM'), zeros(8), le32(54), le32(40), zeros(200));
  const pngMin = concat(latin1('\x89PNG\r\n\x1a\n'), be32(13), latin1('IHDR'), zeros(13), zeros(4), be32(0), latin1('IEND'), zeros(4));
  const gif87Min = concat(latin1('GIF87a'), zeros(7), latin1('\x3b'));
  const gif89Min = concat(latin1('GIF89a'), zeros(7), latin1('\x3b'));
  const jpegMin = latin1('\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xdb\x00\x04\x00\x00\xff\xda\x00\x02\xff\xd9');
  const webpMin = latin1('RIFF\x10\x00\x00\x00WEBPVP8 \x04\x00\x00\x00\x00\x00\x00\x00');
  const gzipMin = concat(latin1('\x1f\x8b\x08\x00'), zeros(6));

  const cases: Array<[string, Uint8Array, string]> = [
    ['empty', new Uint8Array(0), 'application/x-empty'],
    ['minimal PNG', pngMin, 'image/png'],
    ['GIF89a', gif89Min, 'image/gif'],
    ['GIF87a', gif87Min, 'image/gif'],
    ['minimal JPEG', jpegMin, 'image/jpeg'],
    ['minimal BMP', bmpMin, 'image/bmp'],
    ['BM without a DIB header size', concat(latin1('BM'), zeros(30)), 'application/octet-stream'],
    ['text starting with BM', latin1('BMessage starts here, BM is just two letters'), 'text/plain'],
    ['minimal WebP', webpMin, 'image/webp'],
    ['AVIF', latin1('\x00\x00\x00\x10ftypavif\x00\x00\x00\x00'), 'image/avif'],
    ['AVIS', latin1('\x00\x00\x00\x10ftypavis\x00\x00\x00\x00'), 'image/avif'],
    ['HEIC', latin1('\x00\x00\x00\x10ftypheic\x00\x00\x00\x00'), 'image/heic'],
    ['mif1', latin1('\x00\x00\x00\x10ftypmif1\x00\x00\x00\x00'), 'image/heic'],
    ['truncated PNG', latin1('\x89PNG\r\n\x1a\n\x00\x00'), 'application/octet-stream'],
    ['truncated GIF', latin1('GIF89a\x00\x00'), 'application/octet-stream'],
    // The self-test expects octet-stream here, but `_validate_jpeg` (:537-553)
    // accepts any SOI plus a known marker byte; running stamp_mime.py at b6366fd
    // prints this case as its one FAIL. The code is the reference.
    ['truncated JPEG', latin1('\xff\xd8\xff\xe0\x00\x10JFIF'), 'image/jpeg'],
    ['ZIP', latin1('PK\x03\x04rest'), 'application/zip'],
    ['gzip', gzipMin, 'application/gzip'],
    ['ID3', latin1('ID3\x03\x00'), 'audio/mpeg'],
    ['zlib 78 01', latin1('\x78\x01abcdef'), 'application/zlib'],
    ['zlib 78 5E', latin1('\x78\x5eabcdef'), 'application/zlib'],
    ['zlib 78 9C', latin1('\x78\x9cabcdef'), 'application/zlib'],
    ['zlib 78 DA', latin1('\x78\xdaabcdef'), 'application/zlib'],
    ['x and a space is text', latin1('x and y are normal text here'), 'text/plain'],
    ['SVG', latin1('<svg xmlns=\'http://www.w3.org/2000/svg\'></svg>'), 'image/svg+xml'],
    ['XML prolog with SVG', latin1('<?xml version=\'1.0\'?><svg></svg>'), 'image/svg+xml'],
    ['XML prolog without SVG', latin1('<?xml version=\'1.0\'?><root/>'), 'text/xml'],
    ['SVG doctype', latin1('<!DOCTYPE svg PUBLIC \'-//W3C//DTD SVG 1.1//EN\' \'svg11.dtd\'><svg></svg>'), 'image/svg+xml'],
    ['SVG after a newline is HTML via <style', latin1('\n<svg xmlns=\'x\'><style>x{}</style><text>hi</text></svg>'), 'text/html'],
    ['HTML doctype', latin1('<!DOCTYPE html><html></html>'), 'text/html'],
    ['html and body', latin1('<html><body>hi</body></html>'), 'text/html'],
    ['script', latin1('<script src=\'/s/A123\'></script>'), 'text/html'],
    ['canvas with script', latin1('<canvas id=\'c\'></canvas><script>x=1</script>'), 'text/html'],
    ['bare canvas', latin1('<canvas id=\'c\' width=\'100\'></canvas>'), 'text/plain'],
    ['meta with script', latin1('<meta charset=\'UTF-8\'><script>x=1</script>'), 'text/html'],
    ['HTML with binary', concat(latin1('<html>\n\t<body>'), latin1('\x00\x01\x02\x03'.repeat(20))), 'application/octet-stream'],
    ['HTML with NUL', latin1('<html lang=\'en\'><body>data\x00\x00data'), 'application/octet-stream'],
    ['HTML with high bytes', latin1('<html><style>x{}</style>\xd8>\xdd\x81<br>JUAN'), 'text/html'],
    ['JSON object', latin1('{"p":"stamp","op":"mint"}'), 'text/plain'],
    ['JSON array', latin1('["a","b","c"]'), 'text/plain'],
    ['UTF-16LE XML', concat(latin1('\xff\xfe'), utf16le('<?xml version=\'1.0\'?><root/>')), 'text/xml'],
    ['UTF-16BE XML', concat(latin1('\xfe\xff'), utf16be('<?xml version=\'1.0\'?><root/>')), 'text/xml'],
    ['UTF-16 without BOM', utf16le('<?xml version=\'1.0\'?><root/>'), 'application/octet-stream'],
    ['plain text', latin1('plain text only'), 'text/plain'],
    ['text with tab and newline', latin1('text with\ttab and\nnewline'), 'text/plain'],
    ['leading binary', latin1('\x00\x01\x02binary'), 'application/octet-stream'],
    ['text with NUL', latin1('text \x00 with NUL'), 'application/octet-stream'],
    ['text with DEL', latin1('text \x7f with DEL'), 'application/octet-stream'],
    ['UTF-8 multibyte', utf8('café'), 'text/plain'],
  ];

  it.each(cases)('%s', (_name, input, expected) => {
    expect(classifyStampMime(input)).toBe(expected);
  });
});

describe('classifyStampMime gates the self-test does not reach', () => {

  it('a PNG signature without a 13-byte IHDR, or a JPEG SOI with an unknown marker byte, is octet-stream', () => {
    expect(classifyStampMime(concat(latin1('\x89PNG\r\n\x1a\n'), be32(14), latin1('IHDR'), zeros(13)))).toBe('application/octet-stream');
    expect(classifyStampMime(concat(latin1('\xff\xd8\xff\x00'), zeros(10)))).toBe('application/octet-stream');
  });

  it('a gzip header with a reserved FLG bit is octet-stream', () => {
    expect(classifyStampMime(concat(latin1('\x1f\x8b\x08\x20'), zeros(6)))).toBe('application/octet-stream');
  });

  it('a BMP whose pixel offset lies outside the buffer is octet-stream', () => {
    expect(classifyStampMime(concat(latin1('BM'), zeros(8), le32(500), le32(40), zeros(10)))).toBe('application/octet-stream');
  });

  it('a WebP without a VP8 chunk is octet-stream', () => {
    expect(classifyStampMime(latin1('RIFF\x10\x00\x00\x00WEBPXXXX\x00\x00'))).toBe('application/octet-stream');
  });

  it('an ftyp box larger than the buffer is octet-stream, an unknown brand falls through', () => {
    expect(classifyStampMime(latin1('\x00\x00\x00\x40ftypavif\x00\x00\x00\x00'))).toBe('application/octet-stream');
    expect(classifyStampMime(latin1('\x00\x00\x00\x10ftypisom\x00\x00\x00\x00'))).toBe('application/octet-stream');
  });

  it('a run of BOM bytes before <svg is stripped like `lstrip(b"\\xef\\xbb\\xbf")`', () => {
    expect(classifyStampMime(latin1('\xbb\xef\xbf\xbf<svg></svg>'))).toBe('image/svg+xml');
  });

  it('a UTF-16 BOM followed by <svg after whitespace is SVG', () => {
    expect(classifyStampMime(concat(latin1('\xff\xfe'), utf16le('　 <svg/>')))).toBe('image/svg+xml');
  });

  it('text without a leading < needs <script or <style for HTML', () => {
    expect(classifyStampMime(latin1('let a = "<div>";'))).toBe('text/plain');
    expect(classifyStampMime(latin1('window.onload=()=>{};<style>x{}</style>'))).toBe('text/html');
  });
});

describe('the Python built-ins the port relies on', () => {

  it('json.loads accepts NaN, Infinity and -Infinity as values only', () => {
    expect(pythonJsonLoads('[NaN, Infinity, -Infinity]')).toEqual({ ok: true, value: [0, 0, 0] });
    expect(pythonJsonLoads('"NaN"')).toEqual({ ok: true, value: 'NaN' });
    expect(pythonJsonLoads('1NaN')).toEqual({ ok: false });
    expect(pythonJsonLoads('{"a":1}\u0000')).toEqual({ ok: false });
    expect(pythonJsonLoads('﻿{}')).toEqual({ ok: false });
  });

  it('str.strip removes the separators 0x1C-0x1F and NEL but not U+FEFF', () => {
    expect(pythonStrip('\x1c\x85 {} 　')).toBe('{}');
    expect(pythonStrip('﻿{}')).toBe('﻿{}');
  });

  it('decode(errors="ignore") drops malformed bytes instead of inserting U+FFFD', () => {
    expect(pythonUtf8DecodeIgnore(latin1('a\xe2\x82b\xffc\xed\xa0\x80d'))).toBe('abcd');
    expect(pythonUtf8DecodeIgnore(utf8('�'))).toBe('�');
  });
});

describe('isLegitimateHtml (enhanced_mime_detection.is_legitimate_html)', () => {

  it('balanced <html> and <body> in text is HTML', () => {
    expect(isLegitimateHtml(olgaPayload(HTML_STAMP))).toBe(true);
  });

  it('unbalanced tags, missing <body, too many control bytes or invalid UTF-8 are not', () => {
    expect(isLegitimateHtml(latin1('<html><body></body>'))).toBe(false);
    expect(isLegitimateHtml(latin1('<html></html>'))).toBe(false);
    expect(isLegitimateHtml(latin1('<html><body></body></html>\x01\x01'))).toBe(false);
    expect(isLegitimateHtml(latin1('<html><body></body></html>\xff'))).toBe(false);
    expect(isLegitimateHtml(latin1('GIF8<html><body></body></html>'))).toBe(false);
  });
});

describe('isStampJavascript (StampData.is_javascript)', () => {

  it('a real JavaScript stamp is JavaScript, a real CSS stamp is not', () => {
    expect(isStampJavascript(olgaPayload(JS_STAMP))).toBe(true);
    expect(isStampJavascript(olgaPayload(CSS_STAMP))).toBe(false);
  });

  it('a keyword alone is not enough, nor a formatting pattern alone', () => {
    expect(isStampJavascript(latin1('if only'))).toBe(false);
    expect(isStampJavascript(latin1('return to sender'))).toBe(true);
    expect(isStampJavascript(latin1('x => { }'))).toBe(false);
    // `\b=>\s*{` matches after a word character, `\b=>\b` of the keyword pattern does not
    expect(isStampJavascript(latin1('a=>{'))).toBe(false);
    expect(isStampJavascript(latin1('const x = 1'))).toBe(true);
  });
});

describe('detectStampFileType (update_file_suffix_and_mime_type)', () => {

  it('BMN only above block 815,130', () => {
    const bmn = olgaPayload(BMN_STAMP);
    expect(detectStampFileType(bmn, 815_131)).toEqual({ mimeType: null, fileSuffix: 'bmn' });
    expect(detectStampFileType(bmn, 815_130)).toEqual({ mimeType: 'application/octet-stream', fileSuffix: 'octet-stream' });
    expect(detectStampFileType(bmn, undefined)).toEqual({ mimeType: null, fileSuffix: 'bmn' });
  });

  it('JSON any value json.loads accepts, before the classifier', () => {
    expect(detectStampFileType(latin1('123'), 900_000)).toEqual({ mimeType: 'application/json', fileSuffix: 'json' });
  });

  it('leading whitespace is stripped only above block 797,200', () => {
    const svg = latin1('\n<svg xmlns=\'x\'><style>x{}</style></svg>');
    expect(detectStampFileType(svg, 797_201)).toEqual({ mimeType: 'image/svg+xml', fileSuffix: 'svg' });
    expect(detectStampFileType(svg, 797_200)).toEqual({ mimeType: 'text/html', fileSuffix: 'html' });
  });

  it('legitimate HTML overrides the classifier, JavaScript text becomes js', () => {
    expect(detectStampFileType(latin1('x<html><body></body></html>'), 900_000)).toEqual({ mimeType: 'text/html', fileSuffix: 'html' });
    expect(detectStampFileType(olgaPayload(JS_STAMP), 954_140)).toEqual({ mimeType: 'application/javascript', fileSuffix: 'js' });
    expect(detectStampFileType(olgaPayload(CSS_STAMP), 953_739)).toEqual({ mimeType: 'text/plain', fileSuffix: 'plain' });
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
    expect(classifyStamp('A95428956661682177', true, 'png', false)).toBe('stamp');
    expect(classifyStamp('A95428956661682177', false, 'png', false)).toBe('cursed');
    expect(classifyStamp('A95428956661682177', true, 'plain', false)).toBe('cursed');
    expect(classifyStamp('PEPE', true, 'png', false)).toBe('posh');
    expect(classifyStamp('PEPE', false, 'png', false)).toBe('posh');
    expect(classifyStamp('PEPE', true, 'json', false)).toBe('cursed');
  });
});
