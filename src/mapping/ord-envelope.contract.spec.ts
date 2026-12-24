import * as fs from 'fs';
import { readTransaction, renameKey, utf8Hex } from '../../testdata/test.helper';
import { InscriptionParserService } from '../inscription/inscription-parser.service';
import { getPreviewKind, InscriptionPreviewService, PreviewKind, rendersDirectly } from '../inscription/inscription-preview.service';
import { parseProperties } from '../inscription/inscription-parser.service.properties.helper';
import { hexToBytes } from '../lib/conversions';

/**
 * Contract tests for docs/ord-envelope-mapping.md. Each test runs the real
 * parser; the title starts with the row id.
 *
 * Source: ord as built by cat21-ord e8e1fa71ea6ba793bef92dc2f16fb12af095afe0
 * (0.29.2-48); `git diff 0.29.2 e8e1fa71 -- src/inscriptions src/properties.rs`
 * is empty, so the rows hold for upstream ord 0.29.2 too.
 */

function parseOne(txid: string, index: number) {
  const inscription = InscriptionParserService.parse(readTransaction(txid))?.find(i => i.inscriptionId === `${txid}i${index}`);
  if (!inscription) {
    throw new Error(`inscription ${txid}i${index} not parsed`);
  }
  return inscription;
}

describe('ord-envelope mapping contracts', () => {

  it('FLD-02: body None (no separator) and Some(empty) are told apart by hasBody', () => {
    // ord content_length null / 0, checked on our ord instance 2026-12-09
    expect(parseOne('60d10f6b7b6f76ed74b4862c81391d2111a732c93e625439ae19243bb392492a', 0).hasBody).toBe(false);
    expect(parseOne('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f', 0).hasBody).toBe(true);
    expect(parseOne('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f', 0).contentSize).toBe(0);
  });

  it('FLD-08: getDelegate reads the first delegate field only', () => {
    expect(parseOne('6b6f65ba4bc2cbb8cec1e1ca5e1d426e442a05729cdbac6009cca185f7d95bab', 0).getDelegate())
      .toBe('4c83f2e1d12d6f71e9f69159aff48f7946ce04c5ffcc3a3feee4080bac343722i0');
    expect(parseOne('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f', 0).getDelegate()).toBe(undefined);
  });

  it('FLD-10: an invalid-UTF-8 content encoding is the empty string, as ord unwrap_or_default gives Some("")', async () => {
    const inscription = parseOne('f24ca1cdf0f30f78208dd7ae2a2e52383c203c74983f7437733632c20f1ad864', 0);
    expect(inscription.getContentEncoding()).toBe('');
    expect(await inscription.getContent()).toBe('932406.bitmap');
  });

  describe('FLD-10b: /preview of a Media::Iframe inscription is content_response, decided before any decode', () => {

    function spyOnDecoders(inscription: ReturnType<typeof parseOne>) {
      return [
        jest.spyOn(inscription, 'getContent'),
        jest.spyOn(inscription, 'getData'),
        jest.spyOn(inscription, 'getDataUri'),
      ];
    }

    it('FLD-10b: gzip text/html;charset=utf-8 whose body exceeds the decode limit (ecfb6ba5) renders directly, undecoded', async () => {
      const inscription = parseOne('ecfb6ba537c830d62d30ae4f6e99a332944a36d28f3d04ea19a4600a1c027131', 0);
      expect(inscription.contentType).toBe('text/html;charset=utf-8');
      expect(inscription.getContentEncoding()).toBe('gzip');
      const spies = spyOnDecoders(inscription);

      expect(rendersDirectly(inscription)).toBe(true);
      expect(await InscriptionPreviewService.getPreview(inscription)).toEqual({
        instructionsFor: 'ecfb6ba537c830d62d30ae4f6e99a332944a36d28f3d04ea19a4600a1c027131i0',
        previewContent: '',
        renderDirectly: true,
      });
      expect(spies.map(s => s.mock.calls.length)).toEqual([0, 0, 0]);
    });

    it('FLD-10b: gzip image/svg+xml (4c83f2e1) renders directly, undecoded', async () => {
      const inscription = parseOne('4c83f2e1d12d6f71e9f69159aff48f7946ce04c5ffcc3a3feee4080bac343722', 0);
      expect(inscription.contentType).toBe('image/svg+xml');
      expect(inscription.getContentEncoding()).toBe('gzip');
      const spies = spyOnDecoders(inscription);

      expect(rendersDirectly(inscription)).toBe(true);
      expect((await InscriptionPreviewService.getPreview(inscription)).renderDirectly).toBe(true);
      expect(spies.map(s => s.mock.calls.length)).toEqual([0, 0, 0]);
    });

    it('FLD-10b: text/html without a body (cd3391b5i1) is Media::Unknown, a preview page', () => {
      const inscription = parseOne('cd3391b51b6937c807c2b3dde52dd541ef14c9a9aa4d1dff58b85b3ea93c901f', 1);
      expect(inscription.contentType).toBe('text/html');
      expect(inscription.hasBody).toBe(false);
      expect(rendersDirectly(inscription)).toBe(false);
    });

    it('FLD-10b: a br text/plain with a corrupt body (5125c126) is no Iframe type and keeps the decode-failure page', async () => {
      const tx = JSON.parse(fs.readFileSync('testdata/corrupt-brotli-block-869599-5125c1269bd9c4605764fe76d253078d4c35897646004b8fa9837ad41e94a634.json', 'utf8'));
      const inscription = InscriptionParserService.parse(tx)[0];
      expect(inscription.inscriptionId).toBe('5125c1269bd9c4605764fe76d253078d4c35897646004b8fa9837ad41e94a634i0');
      expect(inscription.contentType).toBe('text/plain');
      expect(rendersDirectly(inscription)).toBe(false);
      const preview = await InscriptionPreviewService.getPreview(inscription);
      expect(preview.renderDirectly).toBe(false);
      expect(preview.previewContent).toContain('Inscription content cannot be decoded');
    });
  });

  describe('FLD-25: preview kind follows ord Media::TABLE by exact content type', () => {

    // ord media.rs:71-112 (cat21-ord e8e1fa71), Media column only. Code(..) and
    // Text fold into our `text`, Image(..) into `image`.
    const ORD_MEDIA_TABLE: [string, PreviewKind][] = [
      ['application/cbor', 'unknown'],
      ['application/json', 'text'],
      ['application/octet-stream', 'unknown'],
      ['application/pdf', 'pdf'],
      ['application/pgp-signature', 'text'],
      ['application/protobuf', 'unknown'],
      ['application/x-bittorrent', 'unknown'],
      ['application/x-javascript', 'text'],
      ['application/yaml', 'text'],
      ['audio/flac', 'audio'],
      ['audio/mpeg', 'audio'],
      ['audio/ogg', 'audio'],
      ['audio/ogg;codecs=opus', 'audio'],
      ['audio/wav', 'audio'],
      ['font/otf', 'font'],
      ['font/ttf', 'font'],
      ['font/woff', 'font'],
      ['font/woff2', 'font'],
      ['image/apng', 'image'],
      ['image/avif', 'image'],
      ['image/gif', 'image'],
      ['image/jpeg', 'image'],
      ['image/jxl', 'image'],
      ['image/png', 'image'],
      ['image/svg+xml', 'iframe'],
      ['image/webp', 'image'],
      ['model/gltf+json', 'model'],
      ['model/gltf-binary', 'model'],
      ['model/stl', 'unknown'],
      ['text/css', 'text'],
      ['text/html', 'iframe'],
      ['text/html;charset=utf-8', 'iframe'],
      ['text/javascript', 'text'],
      ['text/markdown', 'markdown'],
      ['text/markdown;charset=utf-8', 'markdown'],
      ['text/plain', 'text'],
      ['text/plain;charset=utf-8', 'text'],
      ['text/x-python', 'text'],
      ['video/mp4', 'video'],
      ['video/webm', 'video'],
    ];

    it.each(ORD_MEDIA_TABLE)('%s -> %s', (contentType, kind) => {
      expect(getPreviewKind(contentType, true)).toBe(kind);
    });

    it('unlisted, prototype-named and missing content types are unknown; application/javascript is our one extra', () => {
      expect(getPreviewKind('image/heic', true)).toBe('unknown');
      expect(getPreviewKind('constructor', true)).toBe('unknown');
      expect(getPreviewKind('__proto__', true)).toBe('unknown');
      expect(getPreviewKind(undefined, true)).toBe('unknown');
      expect(getPreviewKind('application/javascript', true)).toBe('text');
    });

    it('a body-less inscription is unknown whatever its content type (inscription.rs:235-238)', async () => {
      const inscription = parseOne('60d10f6b7b6f76ed74b4862c81391d2111a732c93e625439ae19243bb392492a', 0);
      expect(inscription.contentType).toBe('model/gltf-binary');
      expect(getPreviewKind(inscription.contentType, inscription.hasBody)).toBe('unknown');
      const preview = await InscriptionPreviewService.getPreview(inscription);
      expect(preview.renderDirectly).toBe(false);
      expect(preview.previewContent).toBe((await InscriptionPreviewService.getPreview(undefined)).previewContent);
    });
  });

  // The properties rows below are recorded deviations with no known mainnet
  // case. They pin today's behaviour at the properties helper, which takes
  // field bytes, not a transaction.
  describe('recorded properties deviations (D-01)', () => {

    const props = (hex: string, encoding?: string) => parseProperties([
      { tag: 0x11, value: hexToBytes(hex) },
      ...(encoding === undefined ? [] : [{ tag: 0x13, value: hexToBytes(encoding) }]),
    ]);

    it('CMP-04: an empty property_encoding decodes the properties (ord: encoding != "br", no properties)', async () => {
      // a1 01 a1 00 61 61 = {1: {0: "a"}}: attributes with title "a"
      expect(await props('a101a1006161', '')).toEqual({ gallery: [], title: 'a' });
    });

    it('PRP-03: a map key beyond i64 is skipped (ord i64() errors, no properties)', async () => {
      // a2 1b ffffffffffffffff 00 01 a1 00 61 61 = {u64::MAX: 0, 1: {0: "a"}}
      expect(await props('a21bffffffffffffffff0001a1006161')).toEqual({ gallery: [], title: 'a' });
    });

    it('PRP-06: a null item index drops the properties (ord Option<u32> reads null as None)', async () => {
      // a1 00 81 a1 02 f6 = {0: [{2: null}]}
      expect(await props('a10081a102f6')).toBe(undefined);
    });

    it('PRP-08: an indefinite-length traits map is accepted (ord requires definite)', async () => {
      // a1 01 a1 01 bf 61 6b 61 76 ff = {1: {1: {_ "k": "v"}}}
      expect(await props('a101a101bf616b6176ff')).toEqual({ gallery: [], traits: [['k', 'v']] });
    });

    it('PRP-09: a whole-numbered float trait is accepted as an integer (ord Trait rejects floats)', async () => {
      // a1 01 a1 01 a1 61 6b f9 3c00 = {1: {1: {"k": 1.0 (half float)}}}
      expect(await props('a101a101a1616bf93c00')).toEqual({ gallery: [], traits: [['k', 1]] });
    });

    it('PRP-12: a repeated struct key drops the properties (ord keeps the later value)', async () => {
      // a2 01 a1 00 61 61 01 a1 00 61 62 = {1: {0: "a"}, 1: {0: "b"}}
      expect(await props('a201a100616101a1006162')).toBe(undefined);
    });
  });

  it('KEY-01: SYNTHETIC INPUT, metadata and properties with a reserved key are not read, the inscription stays', async () => {
    // SYNTHETIC INPUT: no transaction with a reserved key is known, so real data is changed here.
    const tx = readTransaction('8993278dc19d87c3f965343a08a148cb05c940a2b802e8386e0098d6690fe5a5');
    const [original] = InscriptionParserService.parse(tx);
    // The real metadata with the key `createdOn` renamed, all names have 9 characters
    const withKey = (key: string) => {
      const [vin, ...rest] = tx.vin;
      const witness = (vin.witness ?? []).map(element => element.includes(utf8Hex('createdOn')) ? renameKey(element, 'createdOn', key) : element);
      return InscriptionParserService.parse({ ...tx, vin: [{ ...vin, witness }, ...rest] });
    };
    const [inscription, ...others] = withKey('__proto__');
    expect(others).toEqual([]);
    expect(inscription.inscriptionId).toBe(original.inscriptionId);
    expect(inscription.getDataRaw()).toEqual(original.getDataRaw());
    expect(inscription.getMetadata()).toBe(undefined);

    const { createdOn, ...metadata } = original.getMetadata() as Record<string, unknown>;
    expect(withKey('prototype')[0].getMetadata()).toEqual({ ...metadata, prototype: createdOn });

    // {1: {1: {<key>: true}}}, a trait
    const trait = (key: string) => parseProperties([{ tag: 17, value: hexToBytes('a101a101a169' + utf8Hex(key) + 'f5') }]);
    expect(await trait('__proto__')).toBe(undefined);
    // {[[...1...]]: 1}, a key of nested arrays
    for (const levels of [10, 3_000, 4_000, 5_000, 6_000, 7_000, 100_000]) {
      expect(await parseProperties([{ tag: 17, value: hexToBytes('a1' + '81'.repeat(levels) + '0101') }])).toBe(undefined);
    }
    expect(await trait('prototype')).toEqual({ gallery: [], traits: [['prototype', true]] });
  });
});
