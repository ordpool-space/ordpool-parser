import { readTransaction } from '../../../testdata/test.helper';
import {
  ALKANES_GENESIS_HEIGHT,
  decodeProtostoneU128Stream,
  hasAlkanesProtostone,
  walkProtostones,
} from '../../alkanes/alkanes-parser.service.helper';
import { AlkanesParserService } from '../../alkanes/alkanes-parser.service';
import { decodeCellpack, decodeProtostones } from '../../alkanes/protostone';
import { DigitalArtifactAnalyserService } from '../../digital-artifact-analyser.service';
import { RuneParserService } from '../../rune/rune-parser.service';
import { OrdpoolTransactionFlags } from '../../types/ordpool-transaction-flags';

/**
 * Contract tests for section "Alkanes" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser; the title starts with the row id.
 * Source: kungfuflex/alkanes-rs ea38c878931ff4b6dd64dd011962f2203d6e0a35.
 *
 * The base protostone is a real DIESEL mint from block 949000. Where a rule
 * needs a shape no fixture carries, the test re-encodes the real protostone
 * stream with one change and says which.
 */

const DIESEL_MINT_TX = '972c41e6b564a5aa9663d94cd1b3cebcddd6ee8eae429c075ac50c841e3701d6';

/** LEB128 of each value, then 15 bytes per u128 little-endian: `split_bytes` (protostone.rs:179-206). */
function encodeProtocolField(stream: bigint[]): bigint[] {
  const bytes: number[] = [];
  for (let v of stream) {
    do {
      let b = Number(v & 0x7fn);
      v >>= 7n;
      if (v !== 0n) {
        b |= 0x80;
      }
      bytes.push(b);
    } while (v !== 0n);
  }
  const out: bigint[] = [];
  for (let i = 0; i < bytes.length; i += 15) {
    let value = 0n;
    for (let k = Math.min(i + 15, bytes.length) - 1; k >= i; k--) {
      value = (value << 8n) | BigInt(bytes[k]);
    }
    out.push(value);
  }
  return out;
}

/** The real DIESEL mint's protostones as `(tag, length, ...payload)` without the zero padding. */
function dieselProtostoneStream(): bigint[] {
  const protocol = RuneParserService.parse(readTransaction(DIESEL_MINT_TX))?.runestone?.protocol;
  if (!protocol) {
    throw new Error('DIESEL mint has no protocol field');
  }
  const stream: bigint[] = [];
  for (const { tag, payload } of walkProtostones(decodeProtostoneU128Stream(protocol))) {
    stream.push(tag, BigInt(payload.length), ...payload);
  }
  return stream;
}

describe('parser-protocols mapping contracts: Alkanes', () => {

  it('ALK-05: a protostone that runs past the end of the stream drops the whole list (protostone.rs:301-330)', () => {
    const real = dieselProtostoneStream();
    expect(hasAlkanesProtostone(encodeProtocolField(real))).toBe(true);
    expect(decodeProtostones(encodeProtocolField(real))).toHaveLength(1);

    // The real protostone, then protocol tag 1 claiming 4 values with 1 present.
    const malformedTail = encodeProtocolField([...real, 1n, 4n, 0n]);
    expect([...walkProtostones(decodeProtostoneU128Stream(malformedTail))]).toEqual([]);
    expect(hasAlkanesProtostone(malformedTail)).toBe(false);
    expect(decodeProtostones(malformedTail)).toEqual([]);

  });

  it('ALK-06: refund, pointer and from above u32 are dropped, not truncated with `as u32` (protostone.rs:271-274)', () => {
    // The real DIESEL payload with its pointer (tag 91) set to 2^32 + 7;
    // alkanes-rs reads `as u32` = 7.
    const real = dieselProtostoneStream();
    const [tag, length, ...payload] = real;
    const pointerAt = payload.findIndex((v, i) => i % 2 === 0 && v === 91n);
    expect(pointerAt).toBeGreaterThanOrEqual(0);
    const changed = payload.slice();
    changed[pointerAt + 1] = (1n << 32n) + 7n;
    const [protostone] = decodeProtostones(encodeProtocolField([tag, length, ...changed]));
    expect(protostone.pointer).toBeNull();
    expect(protostone.refund).toBe(0);
  });

  it('ALK-07: a body that is not a multiple of 4 values yields no edicts (protostone.rs:61-83, :276-281)', () => {
    // The real DIESEL payload plus a body (tag 0) of 5 values.
    const [tag, length, ...payload] = dieselProtostoneStream();
    const withBody = [...payload, 0n, 2n, 0n, 100n, 1n, 9n];
    const [protostone] = decodeProtostones(encodeProtocolField([tag, BigInt(withBody.length), ...withBody]));
    expect(length).toBe(BigInt(payload.length));
    expect(protostone.edicts).toEqual([]);

    const fourValues = [...payload, 0n, 2n, 0n, 100n, 1n];
    const [withEdict] = decodeProtostones(encodeProtocolField([tag, BigInt(fourValues.length), ...fourValues]));
    expect(withEdict.edicts).toEqual([{ id: { block: 2n, tx: 0n }, amount: 100n, output: 1n }]);
  });

  it('ALK-08: cellpack inputs drop the trailing zero padding (cellpack.rs:66-86)', () => {
    // The real DIESEL message value 5046274 packs bytes 02 00 4d and twelve
    // zero bytes; alkanes-rs reads inputs [77, 0 x 12], ours [77].
    expect(decodeCellpack([5046274n])).toEqual({ target: { block: 2n, tx: 0n }, inputs: [77n] });
    const [protostone] = decodeProtostones(encodeProtocolField(dieselProtostoneStream()));
    expect(protostone.message).toEqual({ target: { block: 2n, tx: 0n }, inputs: [77n] });
  });

  it('ALK-10: no alkanes before the genesis block 880000 (network.rs:295, :386-387)', async () => {
    expect(ALKANES_GENESIS_HEIGHT).toBe(880_000);
    const tx = readTransaction(DIESEL_MINT_TX);
    expect(tx.status.block_height).toBe(949000);
    expect(AlkanesParserService.hasAlkanes(tx)).toBe(true);

    const atGenesis = { ...tx, status: { ...tx.status, block_height: 880_000 } };
    const beforeGenesis = { ...tx, status: { ...tx.status, block_height: 879_999 } };
    const unconfirmed = { ...tx, status: { confirmed: false } as typeof tx.status };
    expect(AlkanesParserService.hasAlkanes(atGenesis)).toBe(true);
    expect(AlkanesParserService.hasAlkanes(beforeGenesis)).toBe(false);
    expect(AlkanesParserService.hasAlkanes(unconfirmed)).toBe(true);

    const flagsAt = await DigitalArtifactAnalyserService.analyseTransaction(atGenesis, 0n);
    const flagsBefore = await DigitalArtifactAnalyserService.analyseTransaction(beforeGenesis, 0n);
    expect(flagsAt & OrdpoolTransactionFlags.ordpool_alkanes).toBe(OrdpoolTransactionFlags.ordpool_alkanes);
    expect(flagsBefore & OrdpoolTransactionFlags.ordpool_alkanes).toBe(0n);
    expect(flagsBefore & OrdpoolTransactionFlags.ordpool_rune).toBe(OrdpoolTransactionFlags.ordpool_rune);
  });
});
