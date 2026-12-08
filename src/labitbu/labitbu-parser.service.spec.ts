import { readTransaction, readBinaryFileAsUint8Array } from '../../testdata/test.helper';
import { DigitalArtifactType } from '../types/digital-artifact';
import { LabitbuParserService } from './labitbu-parser.service';
import {
  hasLabitbu,
  extractLabitbuImage,
  LABITBU_FIRST_HEIGHT,
} from './labitbu-parser.service.helper';

// Real mainnet Labitbu transaction — WebP image stored in Taproot control block
// From https://github.com/stutxo/labitbu-maker README. Confirmed in block 908072
// (first Labitbu block).
const LABITBU_TXID = '5a15dabc8f0c1656ccd07bd2739f683b4c562fb66487329a41f959c38f0cf7d3';
const LABITBU_BLOCK_HEIGHT = 908_072;

// Non-Labitbu transactions for negative tests
const CAT21_GENESIS_TXID = '98316dcb21daaa221865208fe0323616ee6dd84e6020b78bc6908e914ac03892';
const INSCRIPTION_TXID = '2740d27e3017da44ee439792f6f60449e43992fddffd9387685b14d21b725ff0';
const ATOMICAL_DFT_TXID = '1d2f39f54320631d0432fa495a45a4f298a2ca1b18adef8e4356e327d003a694';

describe('LabitbuParserService', () => {

  describe('hasLabitbu', () => {
    it('should detect Labitbu in a real transaction', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LabitbuParserService.hasLabitbu(txn, LABITBU_BLOCK_HEIGHT)).toBe(true);
    });

    it('should return false for a CAT-21 transaction', () => {
      const txn = readTransaction(CAT21_GENESIS_TXID);
      expect(LabitbuParserService.hasLabitbu(txn, txn.status.block_height)).toBe(false);
    });

    it('should return false for an inscription transaction', () => {
      const txn = readTransaction(INSCRIPTION_TXID);
      expect(LabitbuParserService.hasLabitbu(txn, txn.status.block_height)).toBe(false);
    });

    it('should return false for an atomical transaction', () => {
      const txn = readTransaction(ATOMICAL_DFT_TXID);
      expect(LabitbuParserService.hasLabitbu(txn, txn.status.block_height)).toBe(false);
    });
  });

  describe('parse', () => {
    it('should parse a real Labitbu transaction and extract the WebP image', () => {
      const txn = readTransaction(LABITBU_TXID);
      const result = LabitbuParserService.parse(txn, undefined, LABITBU_BLOCK_HEIGHT)!;

      expect(result.type).toBe(DigitalArtifactType.Labitbu);
      expect(result.uniqueId).toBe(`${DigitalArtifactType.Labitbu}-${LABITBU_TXID}`);
      expect(result.transactionId).toBe(LABITBU_TXID);
      expect(result.contentType).toBe('image/webp');

      // The WebP image is exactly 4096 bytes
      const image = result.getDataRaw();
      expect(image.length).toBe(4096);

      // Verify WebP magic bytes:
      // "RIFF" (52 49 46 46) at offset 0
      expect(image[0]).toBe(0x52); // R
      expect(image[1]).toBe(0x49); // I
      expect(image[2]).toBe(0x46); // F
      expect(image[3]).toBe(0x46); // F

      // "WEBP" (57 45 42 50) at offset 8
      expect(image[8]).toBe(0x57);  // W
      expect(image[9]).toBe(0x45);  // E
      expect(image[10]).toBe(0x42); // B
      expect(image[11]).toBe(0x50); // P

      // Byte-for-byte comparison with saved reference image
      const expectedImage = readBinaryFileAsUint8Array('labitbu_5a15dabc.webp');
      expect(image).toEqual(expectedImage);

      // getData() returns base64 encoded string
      const base64 = result.getData();
      expect(base64.length).toBe(5464); // 4096 bytes → 5464 base64 chars

      // getDataUri() returns embeddable data URI
      const dataUri = result.getDataUri();
      expect(dataUri).toBe(`data:image/webp;base64,${base64}`);
    });

    it('should return null for a non-Labitbu transaction', () => {
      const txn = readTransaction(CAT21_GENESIS_TXID);
      expect(LabitbuParserService.parse(txn, undefined, txn.status.block_height)).toBeNull();
    });
  });

  describe('height gate (reference indexer: from 908070, no upper bound)', () => {

    it('parse: detects the labitbu tx when no block height is provided (unconfirmed is above every activation height)', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LabitbuParserService.parse(txn)?.transactionId).toBe(LABITBU_TXID);
    });

    it('parse: detects the same labitbu tx data at any height above 908070 (no upper bound)', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LabitbuParserService.parse(txn, undefined, 908_197)?.transactionId).toBe(LABITBU_TXID);
      expect(LabitbuParserService.parse(txn, undefined, 979_334)?.transactionId).toBe(LABITBU_TXID);
    });

    it('parse: returns null for the labitbu tx data at a height before 908070', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LABITBU_FIRST_HEIGHT).toBe(908_070);
      expect(LabitbuParserService.parse(txn, undefined, 908_069)).toBeNull();
    });

    it('parse: succeeds at the first height 908070', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LabitbuParserService.parse(txn, undefined, 908_070)?.transactionId).toBe(LABITBU_TXID);
    });

    it('hasLabitbu: same gate as parse: undefined and >= 908070 true, below false', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(LabitbuParserService.hasLabitbu(txn)).toBe(true);
      expect(LabitbuParserService.hasLabitbu(txn, 908_197)).toBe(true);
      expect(LabitbuParserService.hasLabitbu(txn, 908_069)).toBe(false);
      expect(LabitbuParserService.hasLabitbu(txn, 908_070)).toBe(true);
      expect(LabitbuParserService.hasLabitbu(txn, 908_072)).toBe(true);
    });
  });

  describe('helper functions', () => {
    it('hasLabitbu should detect the NUMS key in witness[2]', () => {
      const txn = readTransaction(LABITBU_TXID);
      expect(hasLabitbu(txn.vin[0].witness!)).toBe(true);
    });

    it('hasLabitbu should return false for witness with < 3 items', () => {
      expect(hasLabitbu(['aa', 'bb'])).toBe(false);
    });

    it('extractLabitbuImage should return the WebP bytes', () => {
      const txn = readTransaction(LABITBU_TXID);
      const image = extractLabitbuImage(txn.vin[0].witness!)!;
      expect(image.length).toBe(4096);
    });

    it('extractLabitbuImage should return null for non-Labitbu witness', () => {
      const txn = readTransaction(INSCRIPTION_TXID);
      expect(extractLabitbuImage(txn.vin[0].witness!)).toBeNull();
    });
  });
});
