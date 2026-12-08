import { readTransaction } from '../../testdata/test.helper';
import { CATEGORY_RANGES, deriveCategory } from '../cat21/cat21-category';
import { Cat21ParserService } from '../cat21/cat21-parser.service';
import { scoreAndRank } from '../rarity/open-rarity';

/**
 * Contract tests for docs/cat21-mapping.md. The cat21 parser is frozen; these
 * tests pin what it and the rarity code do, and the lore doc
 * (CAT21-RARITY-SCORE.md) is written to match them.
 */

const CATS: [number, string][] = [
  [0, '98316dcb21daaa221865208fe0323616ee6dd84e6020b78bc6908e914ac03892'],
  [1, '90dcf7825be098d1700014f15c6e4b5f99371d61cc7fc40cd5c3ae9228c64290'],
  [100, '08c9d06afba86dbd72b40b733d37f2796e4d7aaa9fe837606333c010ab609ef3'],
  [1000, '411d3127ca98b01620d3aa7fbdf4ed818fa62b474cb0ffed39d0eacca59125d7'],
  [10000, '31ff34185058de9ca4c1c7d720bf83fd9482f54b8e4a1c1ed18c2f7e1b87abd9'],
];

function traitsOf(txid: string) {
  const traits = Cat21ParserService.parse(readTransaction(txid))?.getTraits();
  if (!traits) {
    throw new Error(`no traits for ${txid}`);
  }
  return traits;
}

describe('cat21 mapping contracts', () => {

  it('RAR-01: rarityBits include OpenRarity\'s meta_trait:trait_count term', () => {
    // Two tokens, one trait: 'x' and 'none'. trait_count is 1 and 0, so each
    // token has two terms of -log2(1/2) = 1 bit: 2 bits, not 1.
    const result = scoreAndRank([
      { id: 'a', attrs: { crown: 'x' } },
      { id: 'b', attrs: { crown: 'none' } },
    ]);
    expect(result.map(r => r.bits)).toEqual([2, 2]);
  });

  it('RAR-05: the Genesis Cat alone in sub1 has 0 rarityBits, rank 1', () => {
    const t = traitsOf(CATS[0][1]);
    const [scored] = scoreAndRank([{ id: 0, attrs: {
      genesis: String(t.genesis), gender: t.gender, pose: t.designPose, expression: t.designExpression,
      pattern: t.designPattern, facing: t.designFacing, eyes: t.laserEyes, background: t.background,
      crown: t.crown, glasses: t.glasses,
    } }]);
    expect(scored.bits).toBe(0);
    expect(scored.rank).toBe(1);
  });

  it('RAR-08: gender and facing are the same bit on every fixture cat', () => {
    expect(CATS.map(([n, txid]) => {
      const t = traitsOf(txid);
      return [n, t.gender, t.designFacing];
    })).toEqual(CATS.map(([n, txid]) => {
      const t = traitsOf(txid);
      return [n, t.gender, t.gender === 'Female' ? 'Left' : 'Right'];
    }));
  });

  it('CAT-06: sub1k holds cats 1 to 999, 999 cats', () => {
    expect(CATEGORY_RANGES.sub1k).toEqual([1, 999, 999]);
    expect(deriveCategory(999)).toBe('sub1k');
    expect(deriveCategory(1000)).toBe('sub10k');
  });

  it('MISS-03: a negative (cursed) cat number derives sub1, the consumer filters negatives', () => {
    expect(deriveCategory(-1)).toBe('sub1');
  });
});
