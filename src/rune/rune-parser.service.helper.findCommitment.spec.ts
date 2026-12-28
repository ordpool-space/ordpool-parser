import { readTransaction } from '../../testdata/test.helper';
import { bytesToHex, hexToBytes } from '../lib/conversions';
import { removeSpacers } from './rune-parser.service.helper';
import { findCommitment, scriptPushesExactly } from './rune-parser.service.helper.findCommitment';
import { Rune } from './src/rune';
import { u128 } from './src/integer';

/**
 * Tests for findCommitment on mainnet inputs. Nothing is mocked: the name is
 * turned into its commitment and searched in the witness by the real code.
 *
 * 2bb85f4b etches Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z. The tapscript of its only input:
 *
 *   20 4c04..612e           OP_PUSHBYTES_32 <pubkey>
 *   ac                      OP_CHECKSIG
 *   00 63                   OP_FALSE OP_IF
 *   03 6f7264               OP_PUSHBYTES_3 "ord"
 *   01 0b                   OP_PUSHBYTES_1, tag 11 (delegate)
 *   20 47f2..6be1           OP_PUSHBYTES_32 <delegate>
 *   01 0d                   OP_PUSHBYTES_1, tag 13 (rune)
 *   09 b530368c74df10a303   OP_PUSHBYTES_9 <commitment>
 *   68                      OP_ENDIF
 */
const RUNE_NAME = 'Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z';
const COMMITMENT_HEX = 'b530368c74df10a303';

const etching = readTransaction('2bb85f4b004be6da54f766c17c1e855187327112c231ef2ff35ebad0ea67c69e');

// Key-path spend, the witness is a single signature
const keyPathSpend = readTransaction('11d3f4b39e8ab97995bab1eacf7dcbf1345ec59c07261c0197e18bf29b88d8da').vin[0];

// Input without a witness
const noWitness = readTransaction('0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163').vin[0];

// Tapscript of an inscription that commits to no rune
const otherTapscript = readTransaction('fd1f01dc91580ebeb75fd8ecb3ee4efa9f9d3e94c726139cbd706192ad0edb03').vin[0];

/** The rune name whose commitment is exactly these bytes (little endian, no trailing zero byte). */
function runeNameFor(commitmentHex: string): string {
  let value = 0n;
  for (const byte of [...hexToBytes(commitmentHex)].reverse()) {
    value = value * 256n + BigInt(byte);
  }
  const name = new Rune(u128(value)).toString();
  expect(bytesToHex(Rune.fromString(name).commitment)).toBe(commitmentHex);
  return name;
}

describe('findCommitment', () => {

  it('derives the same commitment hex our test data assumes', () => {
    // Pin the upstream encoding: if Rune.fromString or removeSpacers ever
    // changes shape, this fires before the other tests start lying.
    const cleaned = removeSpacers(RUNE_NAME);
    expect(cleaned).toBe('ZZZZZFEHUZZZZZ');
    const commitment = Rune.fromString(cleaned).commitment;
    expect(bytesToHex(commitment)).toBe(COMMITMENT_HEX);
  });

  it('returns the first vin whose tapscript pushes the commitment', () => {
    const tx = { vin: [etching.vin[0], otherTapscript] };
    expect(findCommitment(tx, RUNE_NAME)).toBe(etching.vin[0]);
  });

  it('skips vins until it finds the tapscript with the commitment', () => {
    const tx = { vin: [otherTapscript, keyPathSpend, etching.vin[0]] };
    expect(findCommitment(tx, RUNE_NAME)).toBe(etching.vin[0]);
  });

  it('skips a vin without a witness', () => {
    expect(noWitness.witness).toBe(undefined);
    const tx = { vin: [noWitness, etching.vin[0]] };
    expect(findCommitment(tx, RUNE_NAME)).toBe(etching.vin[0]);
  });

  it('returns null when no tapscript pushes the commitment', () => {
    const tx = { vin: [otherTapscript, keyPathSpend] };
    expect(findCommitment(tx, RUNE_NAME)).toBe(null);
  });

  it('returns null when the tx has no vin', () => {
    expect(findCommitment({ vin: [] }, RUNE_NAME)).toBe(null);
  });

  it('matches a whole push only, never a part of one', () => {
    const script = etching.vin[0].witness?.[1] ?? '';

    // every push of the script is found by its complete bytes ...
    for (const push of ['6f7264', '0b', '0d', COMMITMENT_HEX]) {
      expect(findCommitment(etching, runeNameFor(push))).toBe(etching.vin[0]);
    }

    // ... and the same bytes are not a commitment when they are only
    const parts = [
      '6f72',                    // the start of "ord"
      '7264',                    // the end of "ord"
      'b530368c74df10a3',        // the commitment without its last byte
      '30368c74df10a303',        // the commitment without its first byte
      '09' + COMMITMENT_HEX,     // the commitment together with its push opcode
      'ac',                      // OP_CHECKSIG, an opcode and no data
      '53',                      // two halves of neighbouring bytes (b5 30)
    ];
    for (const part of parts) {
      expect(script.includes(part)).toBe(true);
      expect(findCommitment(etching, runeNameFor(part))).toBe(null);
    }
  });

  it('reads the tapscript only, not the control block', () => {
    // Read as a script, the control block c0 4c 04 e894d535 ... holds a whole
    // push: OP_PUSHDATA1, 4 bytes, e894d535. It is no script, so it does not count.
    const controlBlock = etching.vin[0].witness?.[2] ?? '';
    expect(controlBlock.slice(0, 14)).toBe('c04c04e894d535');
    expect(scriptPushesExactly(controlBlock, hexToBytes('e894d535'))).toBe(true);
    expect(findCommitment(etching, runeNameFor('e894d535'))).toBe(null);
  });

  it('finds the tapscript in front of an annex', () => {
    // Witness: signature, tapscript, control block, annex (0x50)
    const tx = readTransaction('1b400b080e8d492db80e49c5bcf5f965ef27c32e44bbfc29375878e037e0b5b2');
    expect(tx.vin[0].witness?.length).toBe(4);
    expect(tx.vin[0].witness?.[3]).toBe('50');
    expect(findCommitment(tx, runeNameFor('6f7264'))).toBe(tx.vin[0]);
  });

  it('finds a push in every encoding', () => {
    // "ord" is pushed via OP_PUSHDATA1, OP_PUSHDATA2 and OP_PUSHDATA4
    const name = runeNameFor('6f7264');
    for (const [txid, encoded] of [
      ['fd1f01dc91580ebeb75fd8ecb3ee4efa9f9d3e94c726139cbd706192ad0edb03', '4c036f7264'],
      ['127c8ab7583a17ba2f6629f364f39585e841a04e8eb1e685b00fb5fa80419de6', '4d03006f7264'],
      ['37b10b5186bb9349e6beb036d608d93bedd342b31dab97cea9fc49ca3f7e3363', '4e030000006f7264'],
    ]) {
      const tx = readTransaction(txid);
      expect(tx.vin[0].witness?.[1].includes(encoded)).toBe(true);
      expect(findCommitment(tx, name)).toBe(tx.vin[0]);
    }
  });

  it('does not take OP_PUSHNUM_1 for a push of 0x01', () => {
    // The commitment of the rune B is the single byte 0x01. fd1f01dc pushes its
    // content type tag as OP_PUSHNUM_1 (0x51), 127c8ab7 as OP_PUSHBYTES_1 0x01.
    expect(runeNameFor('01')).toBe('B');
    expect(findCommitment({ vin: [otherTapscript] }, 'B')).toBe(null);
    const pushed = readTransaction('127c8ab7583a17ba2f6629f364f39585e841a04e8eb1e685b00fb5fa80419de6');
    expect(findCommitment(pushed, 'B')).toBe(pushed.vin[0]);
  });

  it('takes OP_0 for the empty commitment of the rune A', () => {
    // The value of A is 0, so nothing is left once the trailing zeroes are cut.
    // The OP_FALSE of the envelope pushes exactly that.
    expect(Rune.fromString('A').commitment.length).toBe(0);
    expect(findCommitment(etching, 'A')).toBe(etching.vin[0]);
    expect(findCommitment({ vin: [keyPathSpend] }, 'A')).toBe(null);
  });
});

/**
 * Pure helper on script bytes, no transaction involved.
 */
describe('scriptPushesExactly', () => {

  const commitment = hexToBytes(COMMITMENT_HEX);

  it('stops at a push that runs past the end of the script, as ord does', () => {
    // OP_PUSHBYTES_9 <commitment> OP_PUSHBYTES_75 with nothing behind it
    expect(scriptPushesExactly('09' + COMMITMENT_HEX + '4b', commitment)).toBe(true);
    // OP_PUSHBYTES_75 swallows the rest: too short, so nothing after it is read
    expect(scriptPushesExactly('4b' + '09' + COMMITMENT_HEX, commitment)).toBe(false);
  });

  it('finds nothing in an empty script', () => {
    expect(scriptPushesExactly('', commitment)).toBe(false);
    expect(scriptPushesExactly('', new Uint8Array())).toBe(false);
  });

  it('does not take OP_1NEGATE for a push of 0x81', () => {
    expect(scriptPushesExactly('4f', new Uint8Array([0x81]))).toBe(false);    // OP_1NEGATE
    expect(scriptPushesExactly('0181', new Uint8Array([0x81]))).toBe(true);   // OP_PUSHBYTES_1 0x81
  });
});
