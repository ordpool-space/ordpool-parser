import { readTransaction } from '../../../testdata/test.helper';
import { DigitalArtifactsParserService } from '../../digital-artifacts-parser.service';
import { LabitbuParserService } from '../../labitbu/labitbu-parser.service';
import { hasLabitbu, LABITBU_FIRST_HEIGHT } from '../../labitbu/labitbu-parser.service.helper';
import { DigitalArtifactType } from '../../types/digital-artifact';

/**
 * Contract tests for section "Labitbu" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser; the title starts with the row id.
 * Source: labitbu/pathologies 004e873b976d21829349299b4a67364c4a355f1a.
 */

// Real mainnet Labitbu, block 908072.
const LABITBU_TXID = '5a15dabc8f0c1656ccd07bd2739f683b4c562fb66487329a41f959c38f0cf7d3';
const NUMS_KEY_HEX = '96053db5b18967b5a410326ecca687441579225a6d190f398e2180deec6e429e';

describe('parser-protocols mapping contracts: Labitbu', () => {

  it('LAB-01: witness[2] of 4129 bytes holding the NUMS key, found by a hex-string search (envelope.rs:119-140)', () => {
    const witness = readTransaction(LABITBU_TXID).vin[0].witness;
    if (!witness) {
      throw new Error('fixture has no witness');
    }
    expect(witness[2].length).toBe(4129 * 2);
    expect(witness[2].indexOf(NUMS_KEY_HEX) % 2).toBe(0);
    expect(hasLabitbu(witness)).toBe(true);

    // One byte shorter is not a Labitbu control block.
    expect(hasLabitbu([witness[0], witness[1], witness[2].slice(0, -2)])).toBe(false);

    // Pins today's behaviour: the key shifted by one nibble still matches,
    // because the search runs over the hex string; pathologies compares
    // 32-byte windows and would not match.
    const at = witness[2].indexOf(NUMS_KEY_HEX);
    const shifted = witness[2].slice(0, at) + '0' + NUMS_KEY_HEX + witness[2].slice(at + NUMS_KEY_HEX.length + 1);
    expect(shifted.length).toBe(witness[2].length);
    expect(shifted.indexOf(NUMS_KEY_HEX) % 2).toBe(1);
    expect(hasLabitbu([witness[0], witness[1], shifted])).toBe(true);
  });

  it('LAB-02: detected from mainnet height 908070, with no upper bound (chain.rs:70-76, inscription_updater.rs:84-87)', () => {
    expect(LABITBU_FIRST_HEIGHT).toBe(908_070);
    const tx = readTransaction(LABITBU_TXID);
    expect(tx.status.block_height).toBe(908072);

    expect(LabitbuParserService.parse(tx, undefined, 908_069)).toBeNull();
    expect(LabitbuParserService.parse(tx, undefined, 908_070)?.type).toBe(DigitalArtifactType.Labitbu);
    expect(LabitbuParserService.parse(tx, undefined, 950_000)?.type).toBe(DigitalArtifactType.Labitbu);
    expect(LabitbuParserService.parse(tx)?.type).toBe(DigitalArtifactType.Labitbu);

    // The artifacts parser passes the tx's own confirmation height.
    const atConfirmation = DigitalArtifactsParserService.parse(tx).filter(a => a.type === DigitalArtifactType.Labitbu);
    expect(atConfirmation).toHaveLength(1);
    const before = { ...tx, status: { ...tx.status, block_height: 908_069 } };
    expect(DigitalArtifactsParserService.parse(before).filter(a => a.type === DigitalArtifactType.Labitbu)).toEqual([]);
  });
});
