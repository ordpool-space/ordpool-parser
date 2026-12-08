import { readTransaction } from '../../testdata/test.helper';
import { DigitalArtifactAnalyserService } from '../digital-artifact-analyser.service';
import { RuneParserService } from '../rune/rune-parser.service';
import { isUncommonGoodsMint } from '../rune/rune-parser.service.helper';
import { Network } from '../rune/src/network';

/**
 * Contract tests for docs/runes-mapping.md. Each test runs the real parser;
 * the title starts with the row id. Source: ord as built by cat21-ord
 * f11b60730ce32461ac40ece116a29b84b618a10f (0.27.0-27).
 */
describe('runes mapping contracts', () => {

  it('ENV-12: an empty payload is a valid runestone (runestone.rs:121-126)', () => {
    // 6a 5d 01 00: OP_RETURN OP_PUSHNUM_13 OP_PUSHBYTES_1 00
    const parsed = RuneParserService.parse(readTransaction('28baf9374797230174803b0c3f63fd39e22bb1972a25cc2af4e791ca8fc89dae'));
    expect(parsed?.runestone).toEqual({});
    expect(parsed?.cenotaph).toBe(null);
  });

  it('IDX-10: a mint is reported and counted as written, mintability is the indexer\'s call', async () => {
    // A mint of UNCOMMON•GOODS (1:0). ord credits it only while the rune is
    // mintable (entry.rs:59-83); the parser reports the runestone's mint field
    // and the analyser counts it as a mint attempt.
    const tx = readTransaction('7f4c516ca5b7b2b747bb04e0bd50aef2e8c4c34d78e681be40c5d93c9d635972');
    const parsed = RuneParserService.parse(tx);
    expect(parsed?.runestone?.mint).toEqual({ block: 1n, tx: 0 });
    const stats = await DigitalArtifactAnalyserService.analyseTransactions([tx]);
    expect(stats.runes.runeMintActivity).toEqual([['1:0', 1]]);
    expect(stats.runes.uniqueMintsCount).toBe(1);
    expect(stats.runes.uniqueMintsCountNonUncommon).toBe(0);
  });

  it('UG-01: UNCOMMON•GOODS is recognised by id 1:0 alone, with no network check (ord inserts it on mainnet only)', () => {
    const parsed = RuneParserService.parse(readTransaction('7f4c516ca5b7b2b747bb04e0bd50aef2e8c4c34d78e681be40c5d93c9d635972'));
    const runestone = parsed?.runestone;
    if (!runestone) {
      throw new Error('runestone not decoded');
    }
    expect(isUncommonGoodsMint(runestone)).toBe(true);
    expect(isUncommonGoodsMint.length).toBe(1);
  });

  it('NET-02: the rune Network enum has no testnet4 (ordpool v2 is mainnet-only)', () => {
    expect(Object.keys(Network).filter(k => isNaN(Number(k)) && typeof (Network as unknown as Record<string, unknown>)[k] === 'number'))
      .toEqual(['MAINNET', 'SIGNET', 'TESTNET', 'REGTEST', 'FRACTAL']);
    expect(Network.getFirstRuneHeight(Network.MAINNET)).toBe(840000);
  });
});
