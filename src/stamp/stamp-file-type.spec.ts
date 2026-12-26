import { readTransaction } from '../../testdata/test.helper';
import { counterpartyAssetName } from '../counterparty/counterparty-asset-name';
import { InscriptionParserService } from '../inscription/inscription-parser.service';
import { bytesToUnicodeString } from '../lib/conversions';
import { ParsedStamp } from '../types/parsed-stamp';
import { stampClass } from './stamp-class';
import { contentMimeType, isProperHtmlDocument, readsAsJavaScript, stampFileType } from './stamp-file-type';
import { issuanceFile, stampOutputs } from './stamp-outputs';
import { StampParserService } from './stamp-parser.service';
import { decodeWellFormedUtf8, parseExtendedJson, trimWide } from './text';

/**
 * File types of real stamps and of real files from inscriptions: the check
 * reads bytes only, so the envelope they come from does not matter.
 *
 * Constructed bytes are SYNTHETIC INPUT and marked as such. They cover damaged
 * headers and shapes without an example among the inscriptions of 236 sampled
 * mainnet blocks (heights 767505 to 980655). The expected values were checked against the
 * reference (STAMP-14 in docs/parser-protocols-mapping.md).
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

/** File of a real inscription. */
function inscribedFile(inscriptionId: string): Uint8Array {
  const [txid] = inscriptionId.split('i');
  const inscription = InscriptionParserService.parse(readTransaction(txid)).find(i => i.inscriptionId === inscriptionId);
  if (!inscription) {
    throw new Error(`no inscription ${inscriptionId}`);
  }
  return inscription.getDataRaw();
}

const PNG_FILE = '6a3b9c1759c6543cdcd0f25df8dc7e61fcd48ac118c93224464e2530b6572a1di0';
const GIF_FILE = 'df2016de48b68c4736a3ac1f2e3a39f13e780e5b2dd2c7725a13a8875682699ai0';
const JPEG_TABLE_FIRST = '869487e4a9ebc41fbdfd0f9055e09affc8e771cacd64d0ffe5b305d6ef558981i0';
const MP4_FILE = 'd01e4b72c6ca10bbabb58ee6d98a90a9a48328fd6191e0a426d636002a9b4361i0';
/** SVG with a line break in front */
const SVG_AFTER_LINE_BREAK = '83cdf695d580bb70635276110c65b8ecb07d54d6c08c1ea88f47c351aa2af2eei0';
/** JavaScript that contains `<` */
const JS_FILE = '8601e3517012d28bee6ab5d9e95f9ff28bd4c156336848d61d773e8e43c48c4ei0';
/** RTF that contains a page with a style element */
const RTF_WITH_STYLE = 'fb0ca0d1f263cf3f3439b15064c30ada3b1fbbd276c552d75148ee9adedbd95fi0';
/** `<html>` without a body */
const HTML_WITHOUT_BODY = '17afe4f6efc44e4f2b25674a138880551509bbef340688e71f05996cf459d11ai0';

const NUMBER_STAMP = '1b6a88c210344c46ea8e1f24191712939c059138e90feb0c2bf65fdf14f19844';
const BMN_STAMP = 'da9f7bc49861d4ab6e0933f539538963ada17c88440048519bf015305c38989d';
const JS_STAMP = '6a1dc6820cf76db082ee16e28b2d39dd977fd80e9e3f5950e6569c5f78da1c34';
const CSS_STAMP = 'd249abc338e16ab1283b8a2fa779bffb76a7af3e93870aee331b66160bd85c74';
const HTML_STAMP = '3dfc964777a27da2b93eddbe5a5da06923a1e1c7a80a386e884187dfb88877ff';

describe('contentMimeType', () => {

  const files: Array<[string, string, string]> = [
    ['no bytes', '5e472ec2c5c9ac329c2437797a479799ed0af8ac03a7f2f8ab70b23353ea24e7i0', 'application/x-empty'],
    ['PNG', PNG_FILE, 'image/png'],
    ['GIF87a', '934fecf04d4ec1e81844bf5fcbc3dff54b0be3894b275f142c6e503a3a5d844fi0', 'image/gif'],
    ['GIF89a', GIF_FILE, 'image/gif'],
    ['JPEG with JFIF', 'c4bce8a2b9f0048c5589615dff9c302fada0283491ea8b9e24134952018528c7i0', 'image/jpeg'],
    ['JPEG with Exif', '76ac6d6dc6cdbe86cd5ab7bc3b288a643a5fc3655ee000f82def573bc76d2e33i0', 'image/jpeg'],
    ['JPEG with a quantization table first', JPEG_TABLE_FIRST, 'image/jpeg'],
    ['BMP', 'a0c7ab1102a975389958548deeb2c7ca7b38442a2a6b6e478e21516dd866042ci0', 'image/bmp'],
    ['WebP, lossy', 'bd116cfab6e96436cc767cbf72ea8b9c49daf372348d2368e36a6bfda7ed5d11i0', 'image/webp'],
    ['WebP, extended', '65cf54fd69e3c53ac9643268afea381f9b30c846068f2d1e0c885eaeb48cae0fi0', 'image/webp'],
    ['ISO media avif', '931f3d12e679f728f8df2ebf66646fd72a1ad5526aa7e1f93545dbb972d15403i0', 'image/avif'],
    ['ISO media mif1', 'be8af116ca68a627c51d63614be77f0bc4c09f8933707ea5f1417d2cf2e7b9f7i0', 'image/heic'],
    ['ISO media of an unknown brand (MP4)', MP4_FILE, 'application/octet-stream'],
    ['ZIP', 'a3831199d9ea777af28366d7d8d5390c8ab34fd58b89c96e89ca1aec8b44da80i0', 'application/zip'],
    ['gzip', '8aec0a99a5617b9da98a5b63a11a5143f0cac3cfa662d9515c2285de03ef95d4i0', 'application/gzip'],
    ['MP3 with an ID3 tag', 'd8c2c72d1eac6c849869ce1cbb3fd186c78edabc9300adb9a88940f3e305eddbi0', 'audio/mpeg'],
    ['a text whose first letter is x', '8bbfb6d8df42faff4b61efdd1917d901559c9379a4266a31386f69a9e4b59d77i0', 'text/plain'],
    ['SVG', 'd48be95f0609d89716bda6c6fa90d8edc02213d2c27b4bff65ea9e009af23fd3i0', 'image/svg+xml'],
    ['XML declaration, then SVG', '64f77a0134c838b8ab259adf6689406f0941a2e5c6751975543e41ff6a77a0aei0', 'image/svg+xml'],
    ['a line break before the SVG', SVG_AFTER_LINE_BREAK, 'text/plain'],
    ['HTML document type', 'ed558c8cb41a6aa7cb9d9bd39fdd258c7f8cf411b3f0e7764f5b78e1a6d1ef33i0', 'text/html'],
    ['a script element', '66066c396ae99ca4441095660b63a8a0cb06ed93ccce8b65e778ddb9e0922070i0', 'text/html'],
    ['an unlisted element alone (img)', 'f988fe4b414a3f3d4a815dd1b1675dea0ba6140b1d698d8970273c781fb95746i0', 'text/plain'],
    ['HTML with NUL bytes', '69808ae57d97985a137d43ef81f7617579dea43faab8c0c64c4a1e184855548bi0', 'application/octet-stream'],
    ['a JSON object is text here', 'e9f798b8f6ae3c808465fb99cb88912530f8f80dccc74f624ece5cecaee31412i0', 'text/plain'],
    ['a JSON array is text here', '35b0e8b3bd7967753bd20e2fb2be317f95be2e5c879e81119789790fbac60675i25', 'text/plain'],
    ['a sentence', 'ffa067bd53728c7a09c964e1dee7b3108f424f97a354117a193de583c34a6ef1i0', 'text/plain'],
    ['a DEL in a text', '8e52690382c28d9ee6f5a2e89d82f67221d26f20c5d36b747af66331a2f7e553i0', 'application/octet-stream'],
    ['umlauts in UTF-8', '204e3d8a9fac7b762b8379d5cdccbf3e74c423625533612c17e687a2fcfedde8i0', 'text/plain'],
    ['JavaScript that contains `<`', JS_FILE, 'text/plain'],
    ['a style element in a text without a leading `<`', RTF_WITH_STYLE, 'text/html'],
  ];

  it.each(files)('%s', (_name, inscriptionId, expected) => {
    expect(contentMimeType(inscribedFile(inscriptionId))).toBe(expected);
  });

  it('a real PNG or GIF cut off inside its header is octet-stream', () => {
    expect(contentMimeType(inscribedFile(PNG_FILE).slice(0, 11))).toBe('application/octet-stream');
    expect(contentMimeType(inscribedFile(GIF_FILE).slice(0, 9))).toBe('application/octet-stream');
  });

  it('the marker decides, so a real JPEG cut off right behind it is one', () => {
    expect(contentMimeType(inscribedFile(JPEG_TABLE_FIRST).slice(0, 4))).toBe('image/jpeg');
  });
});

describe('contentMimeType (SYNTHETIC INPUT)', () => {

  const bmp = (pixelOffset: number, headerSize: number) => concat(latin1('BM'), le32(70), le32(0), le32(pixelOffset), le32(headerSize), zeros(48));
  const riff = (chunk: string) => concat(latin1('RIFF'), le32(12), latin1('WEBP' + chunk));
  const isoMedia = (brand: string) => concat(be32(20), latin1(`ftyp${brand}`), zeros(8));

  const cases: Array<[string, Uint8Array, string]> = [
    ['BMP with a version 5 header', bmp(66, 124), 'image/bmp'],
    ['BM with an unknown header size', bmp(54, 41), 'application/octet-stream'],
    ['a sentence that begins with BM', latin1('BM is how this bitmap joke begins, and it ends as text'), 'text/plain'],
    ['ISO media avis', isoMedia('avis'), 'image/avif'],
    ['ISO media hevc', isoMedia('hevc'), 'image/heic'],
    ['zlib, fastest', Uint8Array.of(0x78, 0x01, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, fast', Uint8Array.of(0x78, 0x5e, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, default', Uint8Array.of(0x78, 0x9c, 0x4b, 0x4c), 'application/zlib'],
    ['zlib, best', Uint8Array.of(0x78, 0xda, 0x4b, 0x4c), 'application/zlib'],
    ['XML declaration and a comment, then SVG', latin1('<?xml version="1.1"?>\n<!-- a cat --><svg/>'), 'image/svg+xml'],
    ['XML declaration, then something else', latin1('<?xml version="1.1"?><cats/>'), 'text/xml'],
    ['SVG document type', latin1('<!DOCTYPE svg><svg viewBox="0 0 1 1"/>'), 'image/svg+xml'],
    ['a tab before the SVG, with a style element inside', latin1('\t<svg><style>rect{fill:red}</style></svg>'), 'text/html'],
    ['HTML document type and text only', latin1('<!DOCTYPE html>meow'), 'text/html'],
    ['head and body', latin1('<head></head><body>meow</body>'), 'text/html'],
    ['an unlisted element, then a script', latin1('<main></main><script>meow()</script>'), 'text/html'],
    ['a meta element', latin1('<meta name="cat" content="21">'), 'text/html'],
    ['HTML that turns into binary', concat(latin1('<body>\n'), Uint8Array.from({ length: 64 }, (_, k) => k % 6)), 'application/octet-stream'],
    ['HTML with bytes that are not UTF-8', latin1('<div>\xe9\xff\xa0 meow</div>'), 'text/html'],
    ['UTF-16 little-endian XML', concat(latin1('\xff\xfe'), utf16le('<?xml version="1.1"?><cats/>')), 'text/xml'],
    ['UTF-16 big-endian XML', concat(latin1('\xfe\xff'), utf16be('<?xml version="1.1"?><cats/>')), 'text/xml'],
    ['UTF-16 XML without a byte order mark', utf16le('<?xml version="1.1"?><cats/>'), 'application/octet-stream'],
    ['a sentence over two lines with a tab', latin1('cat\t21\r\ncat\t22'), 'text/plain'],
    ['control bytes first', latin1('\x02\x01\x00cat'), 'application/octet-stream'],
    ['a NUL between words', latin1('one\x00two'), 'application/octet-stream'],
  ];

  it.each(cases)('%s', (_name, input, expected) => {
    expect(contentMimeType(input)).toBe(expected);
  });
});

describe('contentMimeType, header checks and precedence (SYNTHETIC INPUT)', () => {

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

  it('an ftyp box larger than the buffer is octet-stream', () => {
    expect(contentMimeType(latin1('\x00\x00\x00\x40ftypavif\x00\x00\x00\x00'))).toBe('application/octet-stream');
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

  it('SYNTHETIC INPUT except the page without a body: unbalanced tags, missing <body, too many control bytes or invalid UTF-8 are not', () => {
    expect(isProperHtmlDocument(latin1('<html><body></body>'))).toBe(false);
    expect(isProperHtmlDocument(inscribedFile(HTML_WITHOUT_BODY))).toBe(false);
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
    expect(stampFileType(inscribedFile('e9f798b8f6ae3c808465fb99cb88912530f8f80dccc74f624ece5cecaee31412i0'), 815_155)).toEqual({ mimeType: 'application/json', suffix: 'json' });
    // A real stamp whose file is a number
    const number = StampParserService.parse(readTransaction(NUMBER_STAMP)) as ParsedStamp;
    expect(bytesToUnicodeString(number.getDataRaw())).toMatch(/^\d+$/);
    expect(stampFileType(number.getDataRaw(), 783_364)).toEqual({ mimeType: 'application/json', suffix: 'json' });
  });

  it('leading whitespace is stripped only above block 797,200', () => {
    const svg = inscribedFile(SVG_AFTER_LINE_BREAK);
    expect(stampFileType(svg, 797_201)).toEqual({ mimeType: 'image/svg+xml', suffix: 'svg' });
    expect(stampFileType(svg, 797_200)).toEqual({ mimeType: 'text/plain', suffix: 'plain' });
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
