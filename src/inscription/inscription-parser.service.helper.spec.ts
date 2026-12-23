import { readTransaction } from '../../testdata/test.helper';
import { InscriptionParserService } from './inscription-parser.service';
import { extractInscriptionId, extractPointer, getKnownFieldValue, getKnownFieldValues, isImageContentType, isValidInscriptionId, isValidTxid, measureInscriptionSize, readContentEncoding } from './inscription-parser.service.helper';
import { hexToBytes } from '../lib/conversions';

describe('getKnownFieldValue', () => {

  it('should return the value for a matching field', () => {
    const fields = [
      { tag: 1, value: new Uint8Array([10]) },
      { tag: 2, value: new Uint8Array([20]) }
    ];
    const result = getKnownFieldValue(fields, 1);
    expect(result).toEqual(new Uint8Array([10]));
  });

  it('should return undefined if there is no matching field', () => {
    const fields = [
      { tag: 1, value: new Uint8Array([10]) },
      { tag: 2, value: new Uint8Array([20]) }
    ];
    const result = getKnownFieldValue(fields, 3);
    expect(result).toBe(undefined);
  });
});

describe('getKnownFieldValues', () => {

  it('should return all values for matching fields', () => {
    const fields = [
      { tag: 1, value: new Uint8Array([10]) },
      { tag: 1, value: new Uint8Array([15]) },
      { tag: 2, value: new Uint8Array([20]) }
    ];
    const result = getKnownFieldValues(fields, 1);
    expect(result).toEqual([new Uint8Array([10]), new Uint8Array([15])]);
  });

  it('should return an empty array if there are no matching fields', () => {
    const fields = [
      { tag: 1, value: new Uint8Array([10]) },
      { tag: 2, value: new Uint8Array([20]) }
    ];
    const result = getKnownFieldValues(fields, 3);
    expect(result).toEqual([]);
  });
});

describe('extractInscriptionId', () => {

  it('should correctly extract parent inscription ID (...i255, variable-length single index byte)', () => {
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100ff');
    const expected = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fi255';
    expect(extractInscriptionId(value)).toEqual(expected);
  });

  it('should correctly extract parent inscription ID (...i256, variable-length two index bytes)', () => {
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a090807060504030201000001');
    const expected = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fi256';
    expect(extractInscriptionId(value)).toEqual(expected);
  });

  it('should accept 32 bytes alone (index = 0 implicit)', () => {
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100');
    expect(extractInscriptionId(value)).toEqual('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fi0');
  });

  it('should accept the 36-byte fixed-length form with trailing zero in index', () => {
    // Fixed-length form: ord accepts a 4-byte index even if the last byte is
    // zero. Variable-length forms (length < 36) must NOT end in zero.
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100ff000000');
    expect(extractInscriptionId(value)).toEqual('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fi255');
  });

  // Regression: the 4-byte index was decoded with signed 32-bit ops, so an
  // index with bit 31 set came back negative (yielding IDs like `...i-1`).
  it('should decode a 36-byte index with the high bit set as a positive u32', () => {
    // index LE 00 00 00 80 = 0x80000000 = 2_147_483_648
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100' + '00000080');
    expect(extractInscriptionId(value)).toEqual('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fi2147483648');
  });

  it('should return null for values shorter than 32 bytes', () => {
    expect(extractInscriptionId(hexToBytes(''))).toBeNull();
    expect(extractInscriptionId(hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a0908070605040302'))).toBeNull();
  });

  it('should return null for values longer than 36 bytes', () => {
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100ff00000000');
    expect(extractInscriptionId(value)).toBeNull();
  });

  it('should return null for variable-length forms ending in zero (non-canonical)', () => {
    // 33-byte form ending in 0 -- canonical encoding would have dropped the
    // trailing zero, so this byte sequence isn't a valid inscription ID.
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100' + '00');
    expect(extractInscriptionId(value)).toBeNull();
  });

  it('should return null for 35-byte form ending in zero', () => {
    const value = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100' + 'ff0000');
    expect(extractInscriptionId(value)).toBeNull();
  });
});


/*
Pointer
=======

In order to make an inscription on a sat other than the first of its input, a
zero-based integer, called the "pointer", can be provided with tag `2`, causing
the inscription to be made on the sat at the given position in the outputs. If
the pointer is equal to or greater than the number of total sats in the outputs
of the inscribe transaction, it is ignored, and the inscription is made as
usual. The value of the pointer field is a little endian integer, with trailing
zeroes ignored.

An even tag is used, so that old versions of `ord` consider the inscription to
be unbound, instead of assigning it, incorrectly, to the first sat.

This can be used to create multiple inscriptions in a single transaction on
different sats, when otherwise they would be made on the same sat.

Examples
--------

An inscription with pointer 255:

```
OP_FALSE
OP_IF
  OP_PUSH "ord"
  OP_PUSH 1
  OP_PUSH "text/plain;charset=utf-8"
  OP_PUSH 2
  OP_PUSH 0xff
  OP_PUSH 0
  OP_PUSH "Hello, world!"
OP_ENDIF
```

An inscription with pointer 256:

```
OP_FALSE
OP_IF
  OP_PUSH "ord"
  OP_PUSH 1
  OP_PUSH "text/plain;charset=utf-8"
  OP_PUSH 2
  OP_PUSH 0x0001
  OP_PUSH 0
  OP_PUSH "Hello, world!"
OP_ENDIF
```

An inscription with pointer 256, with trailing zeroes, which are ignored:

```
OP_FALSE
OP_IF
  OP_PUSH "ord"
  OP_PUSH 1
  OP_PUSH "text/plain;charset=utf-8"
  OP_PUSH 2
  OP_PUSH 0x000100
  OP_PUSH 0
  OP_PUSH "Hello, world!"
OP_ENDIF
```
*/
describe('extractPointer', () => {

  // An inscription with pointer 255:
  it('should correctly extract a one-byte pointer value', () => {
    const pointer = extractPointer(new Uint8Array([0xff]));
    expect(pointer).toEqual(255);
  });

  // An inscription with pointer 256:
  it('should correctly extract a multi-byte pointer value', () => {
    const pointer = new Uint8Array([0x00, 0x01]);
    expect(extractPointer(pointer)).toEqual(256);
  });

  // An inscription with pointer 256, with trailing zeroes, which are ignored:
  it('should handle a pointer value with trailing zeroes', () => {
    const pointer = new Uint8Array([0x00, 0x01, 0x00]);
    expect(extractPointer(pointer)).toEqual(256);
  });

  it('should return undefined for undefined pointer value', () => {
    expect(extractPointer(undefined)).toBe(undefined);
  });

  // Regression: littleEndianBytesToNumber uses signed 32-bit ops, so a 4-byte
  // pointer with bit 31 set folded to a negative offset. Decoded via bigint now.
  it('should extract a 4-byte pointer with the high bit set as positive', () => {
    // 0x80000000 LE = 2_147_483_648 (~21.47 BTC of outputs, past int32 max)
    expect(extractPointer(new Uint8Array([0x00, 0x00, 0x00, 0x80]))).toEqual(2147483648);
  });

  // Regression: a pointer needing more than 4 bytes previously folded its high
  // bytes back onto the low bytes (JS shift count is mod 32).
  it('should extract a 6-byte pointer without folding high bytes', () => {
    // 0x0000_0001_0000_0000 LE = 4_294_967_296 (2^32)
    expect(extractPointer(new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x01, 0x00]))).toEqual(4294967296);
  });

  it('ignores zero bytes after the eighth and rejects any other byte there, as ord does', () => {
    expect(extractPointer(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(1);
    expect(extractPointer(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(1);
    expect(extractPointer(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 1]))).toBe(undefined);
    expect(extractPointer(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 1]))).toBe(undefined);
  });
});


describe('measureInscriptionSize', () => {

  it('should measure a simple mainnet envelope', () => {
    // the "Hello, world!" inscription, whose envelope is 49 bytes
    const txn = readTransaction('c1e013bdd1434450c6e1155417c81eb888e20cbde2e0cde37ec238d91cf37045');
    expect(measureInscriptionSize(txn.vin[0].witness!)).toBe(49);
  });

  it('should agree with the envelopeSize the parser reports', () => {
    // a non-minimal OP_FALSE plus an OP_PUSHDATA4 "ord": the two used to differ
    // here by a byte, because one located the envelope by scanning for bytes
    const txn = readTransaction('ca482fcbfc490f56c4010923512bd7a9baa22c671ec45f53248e76c31009535e');

    const inscription = InscriptionParserService.parse(txn)[0];

    expect(measureInscriptionSize(txn.vin[0].witness!)).toBe(inscription.envelopeSize);
    expect(inscription.envelopeSize).toBe(122);
  });

  it('should return null if the witness is empty', () => {
    expect(measureInscriptionSize([])).toBeNull();
  });

  it('should return null for a mainnet transaction without an inscription', () => {
    const txn = readTransaction('054cc18a8162887917a1e6e5c60389bb4b6647167e6936d231466d7b2710f413');
    expect(measureInscriptionSize(txn.vin[0].witness!)).toBeNull();
  });

  it('should return null when the script starts envelopes but completes none', () => {
    // mainnet: eight "OP_FALSE OP_IF ord" starts in a row, each aborted by the
    // OP_IF that follows, so no envelope is ever closed
    const txn = readTransaction('2ac475f9d9aed038be2328f5b5717572f8fad83609a7896bfd811180667c18a4');
    expect(measureInscriptionSize(txn.vin[1].witness!)).toBeNull();
  });
});
describe('isValidInscriptionId', () => {
  it('should return true for a valid inscription ID', () => {
    const validId = "521f8eccffa4c41a3a7728dd012ea5a4a02feed81f41159231251ecf1e5c79dai0";
    expect(isValidInscriptionId(validId)).toBe(true);
  });

  it('should return false for an invalid inscription ID with incorrect TXID length', () => {
    const invalidId = "521f8eccffa4c41ai0"; // Short TXID
    expect(isValidInscriptionId(invalidId)).toBe(false);
  });

  it('should return false for an invalid inscription ID with uppercase hex characters', () => {
    const invalidId = "521F8ECCFFA4C41A3A7728DD012EA5A4A02FEED81F41159231251ECF1E5C79DAI0";
    expect(isValidInscriptionId(invalidId)).toBe(false);
  });

  it('should return false for an invalid inscription ID without the "i" separator', () => {
    const invalidId = "521f8eccffa4c41a3a7728dd012ea5a4a02feed81f41159231251ecf1e5c79da0";
    expect(isValidInscriptionId(invalidId)).toBe(false);
  });

  it('should return false for an invalid inscription ID without an index', () => {
    const invalidId = "521f8eccffa4c41a3a7728dd012ea5a4a02feed81f41159231251ecf1e5c79dai";
    expect(isValidInscriptionId(invalidId)).toBe(false);
  });

  it('should return false for undefined', () => {
    expect(isValidInscriptionId(undefined as any)).toBe(false);
  });
});

describe('isValidTxid', () => {
  const VALID = '521f8eccffa4c41a3a7728dd012ea5a4a02feed81f41159231251ecf1e5c79da';

  it('returns true for 64 lowercase hex characters', () => {
    expect(isValidTxid(VALID)).toBe(true);
  });

  it('accepts uppercase and mixed-case hex (txids are case-insensitive)', () => {
    expect(isValidTxid(VALID.toUpperCase())).toBe(true);
    expect(isValidTxid('521F8eccffA4c41a3a7728dd012ea5a4a02feed81f41159231251ecf1e5c79DA')).toBe(true);
  });

  it('rejects an inscription ID (txid + iN)', () => {
    expect(isValidTxid(`${VALID}i0`)).toBe(false);
    expect(isValidTxid(`${VALID}i37`)).toBe(false);
  });

  it('rejects 63 hex characters (one short)', () => {
    expect(isValidTxid(VALID.slice(0, 63))).toBe(false);
  });

  it('rejects 65 hex characters (one too many)', () => {
    expect(isValidTxid(VALID + 'a')).toBe(false);
  });

  it('rejects strings with non-hex characters', () => {
    expect(isValidTxid('g' + VALID.slice(1))).toBe(false);
  });

  it('rejects empty input and undefined', () => {
    expect(isValidTxid('')).toBe(false);
    expect(isValidTxid(undefined as any)).toBe(false);
  });
});

describe('isImageContentType', () => {
  it.each([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'image/avif',
    'image/x-icon',
    'image/png; charset=binary',
  ])('returns true for %s', (ct) => {
    expect(isImageContentType(ct)).toBe(true);
  });

  it.each([
    'application/json',
    'text/plain',
    'text/html',
    'text/markdown',
    'application/octet-stream',
    'video/mp4',
    'audio/mpeg',
    'application/pdf',
  ])('returns false for %s', (ct) => {
    expect(isImageContentType(ct)).toBe(false);
  });

  it('returns false for empty / undefined / null inputs', () => {
    expect(isImageContentType('')).toBe(false);
    expect(isImageContentType(undefined)).toBe(false);
    expect(isImageContentType(null)).toBe(false);
  });

  it('does not match on substring (image/ must be the prefix, not just present)', () => {
    expect(isImageContentType('text/image')).toBe(false);
    expect(isImageContentType('not-image/png')).toBe(false);
  });
});

describe('readContentEncoding', () => {
  const read = (text: string) => readContentEncoding(new TextEncoder().encode(text));

  it('reads an encoding as it is written', () => {
    expect(['br', 'gzip', 'zstd', 'br, gzip', 'br\t', ''].map(read)).toEqual(['br', 'gzip', 'zstd', 'br, gzip', 'br\t', '']);
  });

  it('has no encoding when a control character makes the header value invalid', () => {
    expect(['br\n', '\r\nbr', 'br\0', 'br\x1f', 'br\x7f'].map(read)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('is the empty string for invalid UTF-8, with or without a control character', () => {
    expect(readContentEncoding(new Uint8Array([0xff]))).toBe('');
    expect(readContentEncoding(new Uint8Array([0x0a, 0xff]))).toBe('');
  });
});
