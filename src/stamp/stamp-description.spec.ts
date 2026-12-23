import { CBOR } from '../lib/cbor';
import { bytesToHex } from '../lib/conversions';
import { CP_EXTENDED_MIME_TYPES_BLOCK, decodeCounterpartyIssuance } from './counterparty-issuance';
import { decodeLeniently, isWellFormedBase64, stampBase64, stampDescription } from './stamp-description';
import { readStamp } from './stamp-reader';

/**
 * Byte-level vectors for the description helpers. Expected values are what
 * stampchain-io/btc_stamps b6366fd2198667884d7b5946d6979b1132c79607
 * index_core/base64_utils.py returns for the same input under Python 3; the
 * issuance vectors follow counterparty-core 1cad18a5843bdbb58070060deaf293ef8c7b92fe
 * lib/messages/issuance.py `unpack`. Real transactions are covered in
 * src/mapping/parser-protocols/stamps.contract.spec.ts (STAMP-21, STAMP-22).
 */

const hex = (bytes: Uint8Array | null) => bytes === null ? null : bytesToHex(bytes);
const latin1 = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0));
const u64 = (n: bigint) => Uint8Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * (7 - i))) & 0xffn));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

describe('decodeLeniently (lenient_b64decode)', () => {

  it.each([
    ['QUJD', '414243'],
    ['QUI=', '4142'],
    ['QUJD=QUJD', '414243414243'],
    ['QU,JD', '414243'],
    ['QQ==QUJD', '41'],
    ['=QUJD', '414243'],
    ['QUJD===', '414243'],
    ['QUJ=D', '4142'],
    ['Q U J D', '414243'],
    ['QUJDRA==QUJD', '41424344'],
    // A pad count resets on the next alphabet character
    ['Q==Q=QU', '410414'],
  ])('%j decodes to %s', (input, expected) => {
    expect(hex(decodeLeniently(input))).toBe(expected);
  });

  it.each(['QUI', 'Q', 'QU=I', 'QUJDRA=', 'QQ=', 'QQ', 'Q===', 'QUJDé'])('%j raises', input => {
    expect(decodeLeniently(input)).toBeNull();
  });
});

describe('stampDescription (parse_base64_from_description)', () => {

  it.each([
    ['stamp:QUJD', 'QUJD', ''],
    ['xx STAMP: image/png ; QUJD ', 'QUJD', 'image/png'],
    ['stamp:', null, ''],
    ['stamp:Q', null, ''],
    // The length test runs on the stripped text
    ['stamp: Q', null, ''],
    ['stamp:a;b;QUJD', 'b;QUJD', 'a'],
    [`stamp:${'m'.repeat(256)};QUJD`, 'QUJD', ''],
    [`stamp:${'m'.repeat(255)};QUJD`, 'QUJD', 'm'.repeat(255)],
    ['stamp:x;Q', null, 'x'],
    ['a stamp:QUJD stamp:QQ==', 'QUJD stamp:QQ==', ''],
    ['stamp:　QUJD　', 'QUJD', ''],
  ])('%j gives base64 %j and MIME type %j', (description, base64, mimeType) => {
    expect(stampDescription(description)).toEqual({ data: base64, declaredMimeType: mimeType });
  });

  it('a description without `stamp:`, or none, gives neither', () => {
    expect(stampDescription('nothing')).toEqual({ data: null, declaredMimeType: null });
    expect(stampDescription(null)).toEqual({ data: null, declaredMimeType: null });
  });
});

describe('stampBase64 (decode_base64)', () => {

  it('check_valid_base64_string: alphabet, at most two `=` at the end, length a multiple of 4', () => {
    expect(isWellFormedBase64('QUJD')).toBe(true);
    expect(isWellFormedBase64('QQ==')).toBe(true);
    expect(isWellFormedBase64('QQ=')).toBe(false);
    expect(isWellFormedBase64('Q===')).toBe(false);
    expect(isWellFormedBase64('QU,J')).toBe(false);
    expect(isWellFormedBase64('')).toBe(false);
  });

  it('repairs padding up to 784,550, decodes leniently below 833,000 and canonically from it', () => {
    expect(hex(stampBase64('QQ', 784_550))).toBe('41');
    expect(stampBase64('QQ', 784_551)).toBeNull();
    expect(hex(stampBase64('QU,JD', 832_999))).toBe('414243');
    expect(stampBase64('QU,JD', 833_000)).toBeNull();
    expect(hex(stampBase64('QUJD', 833_000))).toBe('414243');
    expect(stampBase64('QU,JD', undefined)).toBeNull();
    expect(hex(stampBase64('QUJD', undefined))).toBe('414243');
    // Without base64 the issuance is a stamp without a file
    const issuance = { assetName: 'A95428956661682177', quantity: 1n, description: 'stamp:' };
    expect(readStamp({ height: 800_000, scripts: [], firstInputTxid: undefined, issuance }))
      .toEqual({ kind: 'stamp', file: new Uint8Array(0), mimeType: null, suffix: null, class: 'cursed' });
  });
});

describe('decodeCounterpartyIssuance (issuance.unpack)', () => {

  const LEGACY_HEAD = concat(u64(26n ** 12n + 1n), u64(5n), Uint8Array.of(0, 0, 0));

  it('legacy `>QQ???` plus the description: UTF-8, else empty, `0xC0 NULL` keeps the ledger description', () => {
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, latin1('stamp:QUJD')), 20, 800_000))
      .toEqual({ assetId: 26n ** 12n + 1n, quantity: 5n, description: 'stamp:QUJD', subasset: false });
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, Uint8Array.of(0xff, 0x41)), 22, 800_000)?.description).toBe('');
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, Uint8Array.of(0xc0), latin1('NULL')), 20, 800_000)?.description).toBeNull();
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, Uint8Array.of(0xc0), latin1('NULX')), 20, 800_000)?.description).toBe('');
    // `>QQ?` (17 bytes) has no description; other short messages do not unpack
    expect(decodeCounterpartyIssuance(LEGACY_HEAD.subarray(0, 17), 20, 800_000)?.description).toBe('');
    expect(decodeCounterpartyIssuance(LEGACY_HEAD.subarray(0, 18), 20, 800_000)).toBeNull();
    expect(decodeCounterpartyIssuance(LEGACY_HEAD.subarray(0, 16), 20, 800_000)).toBeNull();
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, latin1('x')), 30, 800_000)).toBeNull();
  });

  it('legacy subasset `>QQ???B`, the compacted name, then the description', () => {
    const subasset = concat(LEGACY_HEAD, Uint8Array.of(2), Uint8Array.of(0x12, 0x34), latin1('stamp:QUJD'));
    expect(decodeCounterpartyIssuance(subasset, 21, 800_000)?.description).toBe('stamp:QUJD');
    expect(decodeCounterpartyIssuance(subasset, 23, 800_000)?.subasset).toBe(true);
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, Uint8Array.of(3), Uint8Array.of(0x12, 0x34)), 21, 800_000)).toBeNull();
    expect(decodeCounterpartyIssuance(concat(LEGACY_HEAD, Uint8Array.of(2), Uint8Array.of(0x12, 0x34)), 21, 800_000)?.description).toBe('');
    expect(decodeCounterpartyIssuance(LEGACY_HEAD, 21, 800_000)).toBeNull();
  });

  it('CBOR from 902,000: the MIME type decides text or hex (classify_mime_type, bytes_to_content)', () => {
    const cbor = (mimeType: unknown, description: unknown, fields = 7) => {
      const list: unknown[] = fields === 7
        ? [26n ** 12n + 1n, 5n, true, false, false, mimeType, description]
        : [26n ** 12n + 1n, 5n, true, false, false, Uint8Array.of(0x12), 'x', mimeType, description];
      return CBOR.encode(list);
    };
    const text = latin1('stamp:QUJD');
    const at = (message: Uint8Array, blockHeight: number | undefined, type = 22) => decodeCounterpartyIssuance(message, type, blockHeight)?.description;
    expect(at(cbor('text/plain', text), 902_000)).toBe('stamp:QUJD');
    expect(at(cbor('', text), 902_000)).toBe('stamp:QUJD');
    expect(at(cbor('image/png', text), 902_000)).toBe(bytesToHex(text));
    expect(at(cbor('image/png', text, 9), 902_000, 23)).toBe(bytesToHex(text));
    expect(at(cbor('text/plain', null), 902_000)).toBeNull();
    // MIME parameters, `+json` and the longer textual list from 952,800
    expect(CP_EXTENDED_MIME_TYPES_BLOCK).toBe(952_800);
    expect(at(cbor('message/rfc822;x=1', text), CP_EXTENDED_MIME_TYPES_BLOCK)).toBe('stamp:QUJD');
    expect(at(cbor('application/json;x=1', text), CP_EXTENDED_MIME_TYPES_BLOCK - 1)).toBe(bytesToHex(text));
    expect(at(cbor('application/json;x=1', text), CP_EXTENDED_MIME_TYPES_BLOCK)).toBe('stamp:QUJD');
    expect(at(cbor('application/ld+json', text), CP_EXTENDED_MIME_TYPES_BLOCK)).toBe('stamp:QUJD');
    expect(at(cbor('application/yaml', text), CP_EXTENDED_MIME_TYPES_BLOCK - 1)).toBe(bytesToHex(text));
    expect(at(cbor('application/yaml', text), undefined)).toBe('stamp:QUJD');
    expect(at(cbor('message/rfc822', text), 902_000)).toBe('stamp:QUJD');
    expect(at(cbor('image/svg+xml', text), 902_000)).toBe('stamp:QUJD');
    expect(at(cbor('application/xml', text), 902_000)).toBe('stamp:QUJD');
    // A non-string MIME type raises before 952,800 and is binary from it
    expect(at(cbor(7, text), CP_EXTENDED_MIME_TYPES_BLOCK)).toBe(bytesToHex(text));
  });

  it('a CBOR message that does not fit falls back to the legacy formats; a non-integer asset id or quantity is invalid', () => {
    const encode = (list: unknown[]) => CBOR.encode(list);
    const fits = encode([26n ** 12n + 1n, 5n, true, false, false, 'text/plain', latin1('stamp:QUJD')]);
    expect(decodeCounterpartyIssuance(fits, 22, 902_000)?.quantity).toBe(5n);
    // Before 902,000 CBOR is not tried: bytes 8-15 are the quantity
    const legacy = decodeCounterpartyIssuance(fits, 22, 901_999);
    expect(legacy?.quantity).toBe(BigInt('0x' + bytesToHex(fits.subarray(8, 16))));
    expect(legacy?.assetId).toBe(BigInt('0x' + bytesToHex(fits.subarray(0, 8))));
    // Wrong field count, a text-string description, invalid UTF-8 for a text
    // MIME type, a non-string MIME type before 952,800: read as legacy bytes
    for (const list of [
      [26n ** 12n + 1n, 5n, true, false, false, 'text/plain', latin1('stamp:QUJD'), 0],
      [26n ** 12n + 1n, 5n, true, false, false, 'text/plain', 'stamp:QUJD'],
      [26n ** 12n + 1n, 5n, true, false, false, 'text/plain', Uint8Array.of(0xff, 0xfe, 0xfd, 0xfc, 0xfb)],
      [26n ** 12n + 1n, 5n, true, false, false, 7, latin1('stamp:QUJD')],
    ]) {
      const message = encode(list);
      expect(decodeCounterpartyIssuance(message, 22, 902_000)).toEqual(decodeCounterpartyIssuance(message, 22, 901_999));
      expect(decodeCounterpartyIssuance(message, 22, 902_000)?.quantity).toBe(BigInt('0x' + bytesToHex(message.subarray(8, 16))));
    }
    expect(decodeCounterpartyIssuance(encode(['A', 5n, true, false, false, 'text/plain', latin1('stamp:QUJD')]), 22, 902_000)).toBeNull();
    expect(decodeCounterpartyIssuance(encode([26n ** 12n + 1n, 'x', true, false, false, 'text/plain', latin1('stamp:QUJD')]), 22, 902_000)).toBeNull();
    expect(decodeCounterpartyIssuance(Uint8Array.of(0xff), 22, 902_000)).toBeNull();
    // Bytes CBOR cannot decode (0xff is a stray break) are read as legacy
    const legacyFf = concat(u64(0xff00000000000001n), u64(5n), Uint8Array.of(0, 0, 0), latin1('stamp:QUJD'));
    expect(decodeCounterpartyIssuance(legacyFf, 20, 902_000))
      .toEqual({ assetId: 0xff00000000000001n, quantity: 5n, description: 'stamp:QUJD', subasset: false });
  });
});
