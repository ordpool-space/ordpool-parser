import * as fs from 'fs';
import * as path from 'path';
import { readTransaction } from '../../testdata/test.helper';
import { getCatColorCategory } from '../cat21/cat-color-category';
import { CATEGORIES, CATEGORY_RANGES, deriveCategory } from '../cat21/cat21-category';
import { createCatHash } from '../cat21/cat21-parser.service.helper';
import { Cat21ParserService } from '../cat21/cat21-parser.service';
import { MooncatParser } from '../cat21/mooncat-parser';
import { feeRateToColor } from '../cat21/mooncat-parser.colors';
import { RGBToHSL } from '../cat21/mooncat-parser.helper';
import { hexToBytes } from '../lib/conversions';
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

/**
 * Mainnet cats with the trait under test. Number from cat21-ord; each
 * `testdata/tx_<txid>.json` is fetched from api.ordpool.space.
 */
const DIAMOND_CROWN_63726 = '843c5e43f248b82f39655424d1c0e9220f3a89f0452f43248c094b37b162a34b';
const GOLD_CROWN_3D_63744 = '0b2054579064f5564defd315e8311f10001c6272eba89a10872a19c365572718';
const NOUNS_GUAVA_63728 = 'cf200b2f498fff1ee874018006efd5255284db272a280968a2fb8aa46f49faf7';
const NOUNS_RED_63730 = '3f739f2b1beb3b3875a5d581287a4fac33a895612cbeaa777c4d5422fd547f5d';
const COOL_RED_LASER_63715 = 'f805e1625434670810ba61a35291d6b1bdd2e38cc430b6084e70f48f149ddf97';
const COOL_ORANGE_LASER_63751 = 'f606e93c310a9d5b3ba6f997632439fa12142656628b27969f8284e12d1d01e7';

/** The cat hash bytes of a fixture cat: SHA256(txid || blockhash). */
function catBytes(txid: string): Uint8Array {
  const tx = readTransaction(txid);
  if (!tx.status.block_hash) {
    throw new Error(`unconfirmed fixture ${txid}`);
  }
  return hexToBytes(createCatHash(tx.txid, tx.status.block_hash));
}

/** Text of a repo file, for the rows whose claim lives in a doc or comment. */
function repoText(file: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
}

/** Cat #1's real cat hash with byte `index` set to `value` (the parser is a pure function of the hash). */
function hashWithByte(index: number, value: number): string {
  const tx = readTransaction(CATS[1][1]);
  const bytes = hexToBytes(createCatHash(tx.txid, tx.status.block_hash ?? ''));
  bytes[index] = value;
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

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

  it('MISS-03: a negative cat number derives sub1; cat21-ord never emits one', () => {
    expect(deriveCategory(-1)).toBe('sub1');
  });
  // D-14: docs and comments that say less or other than the frozen parser.
  // The parser is the truth; each test pins what it does.

  it('TR-02: a genesis cat gets a fixed palette instead of catColors, picked by bit 7 of byte 1', () => {
    const bytes = catBytes(CATS[0][1]);
    expect([bytes[0], bytes[1]]).toEqual([79, 152]);
    expect(traitsOf(CATS[0][1]).catColors).toEqual(['#555555', '#d3d3d3', '#ffffff', '#aaaaaa', '#ff9999']);
    // cat #1000 paid 69.x sat/vB: the fire override paints slots 1 to 3.
    expect(traitsOf(CATS[3][1]).catColors).toEqual(['#ff0000', '#ffa500', '#ffff00', '#f5e470', '#f8b2a0']);
    // The lore doc states it.
    expect(repoText('CAT21-RARITY-SCORE.md')).toContain('genesis cats get one of two fixed palettes, picked by `catHash[1] >= 128`');
  });

  it('TR-04: designIndex is byte 1 mod 128, and byte 1 >= 128 sets inverted', () => {
    expect([catBytes(COOL_RED_LASER_63715)[1], traitsOf(COOL_RED_LASER_63715).designIndex]).toEqual([199, 71]);
    expect([catBytes(GOLD_CROWN_3D_63744)[1], traitsOf(GOLD_CROWN_3D_63744).designIndex]).toEqual([77, 77]);
    // inverted shows in the Whitepaper background order (TR-09): white first.
    expect(traitsOf(COOL_RED_LASER_63715).backgroundColors[0]).toBe('#ffffff');
    expect(repoText('CAT21-RARITY-SCORE.md')).toContain('catHash[1]   → designIndex (% 128), inverted flag (>= 128), saturation seed for catColors');
  });

  it('TR-09: backgroundColors come from the dark palette of bytes 2-4, ordered by inverted', () => {
    // Whitepaper, inverted: ['#ffffff', dark2]. The same dark2 is a Cool glasses shade.
    const t = traitsOf(COOL_RED_LASER_63715);
    expect(t.background).toBe('Whitepaper');
    expect(t.backgroundColors).toEqual(['#ffffff', '#332700']);
    expect(t.glassesColors[2]).toBe('#332700');
    // Block9, not inverted: [dark2, dark3, dark4, orange shades].
    expect(traitsOf(CATS[2][1]).backgroundColors).toEqual(['#331600', '#261100', '#190b00', '#ff9900', '#ffad33', '#cc7a00']);
    expect(repoText('CAT21-RARITY-SCORE.md')).toContain('Block9, Cyberpunk and Whitepaper use the dark palette of `catHash[2..4]`, ordered by `catHash[1] >= 128`');
  });

  it('TR-10: a crown sits on byte 7 = 120-145; Diamond on an Orange background, else Gold', () => {
    expect([catBytes(DIAMOND_CROWN_63726)[7], traitsOf(DIAMOND_CROWN_63726).background, traitsOf(DIAMOND_CROWN_63726).crown])
      .toEqual([142, 'Orange', 'Diamond']);
    expect([catBytes(GOLD_CROWN_3D_63744)[7], traitsOf(GOLD_CROWN_3D_63744).background, traitsOf(GOLD_CROWN_3D_63744).crown])
      .toEqual([134, 'Cyberpunk', 'Gold']);
    expect([catBytes(CATS[1][1])[7], traitsOf(CATS[1][1]).crown]).toEqual([250, 'None']);
    // 26 of the 256 values of byte 7 give a crown, run through the frozen parser on cat #1's hash.
    const crowned = Array.from({ length: 256 }, (_, v) => v).filter(v => MooncatParser.parse(hashWithByte(7, v), 10).traits.crown !== 'None');
    expect([crowned.length, crowned[0], crowned[crowned.length - 1]]).toEqual([26, 120, 145]);
    expect(repoText('CAT21-RARITY-SCORE.md')).toContain('`catHash[7]` in 120..145 (26 of 256 values); `catHash[6]`');
    expect(repoText('src/types/parsed-cat21.ts')).toContain('A crown when byte 7 of the cat hash is in 120..145, 26 of 256 values.');
  });

  it('TR-11: 3D (52-77) and Nouns (78-153) need no laser eyes; Cool (26-51) comes with them', () => {
    const row = (txid: string) => {
      const t = traitsOf(txid);
      return [catBytes(txid)[8], t.laserEyes, t.glasses];
    };
    expect(row(GOLD_CROWN_3D_63744)).toEqual([70, 'None', '3D']);
    expect(row(NOUNS_RED_63730)).toEqual([145, 'None', 'Nouns']);
    expect(row(COOL_RED_LASER_63715)).toEqual([28, 'Red', 'Cool']);
    // cat #1000: byte 8 = 82 is in the Nouns range, but the cat has laser eyes.
    expect(row(CATS[3][1])).toEqual([82, 'Red', 'None']);
  });

  it('TR-07: the laser eyes JSDoc states the byte-5 ranges and shares the frozen parser produces', () => {
    // Every value of byte 5 through the frozen parser on cat #1's hash.
    const counts: Record<string, number> = {};
    const first: Record<string, number> = {};
    for (let value = 0; value < 256; value++) {
      const name = MooncatParser.parse(hashWithByte(5, value), 10).traits.laserEyes;
      counts[name] = (counts[name] ?? 0) + 1;
      first[name] = first[name] ?? value;
    }
    expect(counts).toEqual({ Orange: 51, Green: 51, Red: 51, Blue: 51, None: 52 });
    expect(first).toEqual({ Orange: 0, Green: 51, Red: 102, Blue: 153, None: 204 });
    const doc = repoText('src/types/parsed-cat21.ts');
    expect(doc).toContain('Orange: byte 5 in 0..50, 51 of 256 values.');
    expect(doc).toContain('Green: byte 5 in 51..101, 51 of 256 values.');
    expect(doc).toContain('Red: byte 5 in 102..152, 51 of 256 values.');
    expect(doc).toContain('Blue: byte 5 in 153..203, 51 of 256 values.');
    expect(doc).toContain('None: byte 5 in 204..255, 52 of 256 values.');
  });

  it('TR-11b: the glasses JSDoc states the byte-8 ranges and shares the frozen parser produces', () => {
    // Every (byte 5, byte 8) pair through the frozen parser on cat #1's hash.
    const counts: Record<string, number> = {};
    for (let laser = 0; laser < 256; laser++) {
      const withLaser = hashWithByte(5, laser);
      for (let glasses = 0; glasses < 256; glasses++) {
        const hash = withLaser.slice(0, 16) + glasses.toString(16).padStart(2, '0') + withLaser.slice(18);
        const name = MooncatParser.parse(hash, 10).traits.glasses;
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }
    expect(counts).toEqual({ Black: 26 * 256, Cool: 26 * 256, '3D': 26 * 52, Nouns: 76 * 52, None: 65536 - 52 * 256 - 102 * 52 });
    const doc = repoText('src/types/parsed-cat21.ts');
    expect(doc).toContain('Black sunglasses: byte 8 in 0..25, 26 of 256 values.');
    expect(doc).toContain('Cool sunglasses: byte 8 in 26..51, 26 of 256 values, with or without laser eyes.');
    expect(doc).toContain('3D glasses: byte 8 in 52..77 and no laser eyes (byte 5 in 204..255): 26 x 52 of 65536 combinations.');
    expect(doc).toContain('Nouns glasses: byte 8 in 78..153 and no laser eyes: 76 x 52 of 65536 combinations.');
  });

  it('TR-12: Cool glasses take the dark palette of bytes 2-4, Nouns their first color from a byte 8 sub-range', () => {
    expect(traitsOf(COOL_RED_LASER_63715).glassesColors).toEqual(['#000000', '#261d00', '#332700', '#4d3b00']);
    expect(traitsOf(GOLD_CROWN_3D_63744).glassesColors).toEqual(['#ffffff', '#328dfd', '#fd3232']);
    // byte 8 = 101: guava (98-101). byte 8 = 145: past the last sub-range, the default red.
    expect([catBytes(NOUNS_GUAVA_63728)[8], traitsOf(NOUNS_GUAVA_63728).glassesColors]).toEqual([101, ['#e8705b', '#ffffff', '#000000']]);
    expect([catBytes(NOUNS_RED_63730)[8], traitsOf(NOUNS_RED_63730).glassesColors]).toEqual([145, ['#f3322c', '#ffffff', '#000000']]);
    expect(repoText('CAT21-RARITY-SCORE.md')).toContain('Cool: black frame and the dark palette of `catHash[2..4]`; 3D fixed; Nouns: first color by sub-range of `catHash[8]`, `#f3322c` for 131..153');
  });

  it('TR-14: fee rate 420.x pins the saturation to 42.0, and the palette mixes hues', () => {
    // Pure helpers, run on cat #1's real cat hash.
    expect(feeRateToColor(420.5, 220).saturation).toBe(42);
    const tx = readTransaction(CATS[1][1]);
    const hash = createCatHash(tx.txid, tx.status.block_hash ?? '');
    expect(MooncatParser.parse(hash, 420.5).traits.catColors).toEqual(['#4815b3', '#912b66', '#466125', '#40db7f', '#2d922a']);
    expect(repoText('src/cat21/cat-color-category.ts')).toContain('sat/vB gives #4815b3, #912b66, #466125, #40db7f, #2d922a.');
  });

  it('TR-15: the saturation spans 0.75 to 1.0 over the seed byte', () => {
    expect([feeRateToColor(10, 0).saturation, feeRateToColor(10, 255).saturation]).toEqual([0.75, 1]);
  });

  it('COL-03: a genesis cat lands in the white or black bucket, never none', () => {
    const tx = readTransaction(CATS[0][1]);
    // Genesis wins over the fee rate; byte 1 = 152 >= 128 gives white.
    expect(getCatColorCategory(tx.txid, tx.status.block_hash ?? '', 1)).toBe('white');
  });

  it('RAR-12: genesis is byte 0 = 79, a trait any cat can carry', () => {
    const all = [...CATS.map(([, txid]) => txid), DIAMOND_CROWN_63726, GOLD_CROWN_3D_63744, NOUNS_GUAVA_63728,
      NOUNS_RED_63730, COOL_RED_LASER_63715, COOL_ORANGE_LASER_63751];
    expect(all.map(txid => [catBytes(txid)[0] === 79, traitsOf(txid).genesis]))
      .toEqual(all.map((_, i) => (i === 0 ? [true, true] : [false, false])));
  });

  it('RAR-04: without a tiebreaker, tied tokens keep the input order and share a rank', () => {
    const result = scoreAndRank([
      { id: 'b', attrs: { crown: 'x' } },
      { id: 'a', attrs: { crown: 'x' } },
    ]);
    expect(result.map(r => [r.id, r.rank])).toEqual([['b', 1], ['a', 1]]);
  });

  it('M-03: attribute values are counted case-sensitively', () => {
    // 'Gold' and 'gold' are two values, 1 bit each; OpenRarity would merge them into one (0 bits).
    const result = scoreAndRank([
      { id: 'a', attrs: { crown: 'Gold' } },
      { id: 'b', attrs: { crown: 'gold' } },
    ]);
    expect(result.map(r => r.bits)).toEqual([1, 1]);
  });

  it('CAT-04: the band starts the cat21.space frontend copies', () => {
    expect(CATEGORIES.map(c => CATEGORY_RANGES[c][0])).toEqual([0, 1, 1000, 10000, 50000, 100000, 250000, 500000]);
  });

  it('M-11: deriveCategory in src/cat21/cat21-category.ts maps every band start to its band', () => {
    expect(CATEGORIES.map(c => deriveCategory(CATEGORY_RANGES[c][0]))).toEqual([...CATEGORIES]);
  });

  it('MISS-08: laser eyes come in Orange too (byte 5 = 0-50)', () => {
    expect([catBytes(COOL_ORANGE_LASER_63751)[5], traitsOf(COOL_ORANGE_LASER_63751).laserEyes]).toEqual([25, 'Orange']);
  });

  it('MISS-09: catColors c5 sits at hue (h + 320) % 360, not on the body hue', () => {
    // cat #1: c3 #e2c104 has hue 51, c5 #fdad9b has hue 11 = (51 + 320) % 360.
    const colors = traitsOf(CATS[1][1]).catColors;
    expect(colors).toEqual(['#322b01', '#645602', '#e2c104', '#fce669', '#fdad9b']);
    const hue = (hex: string) => {
      const [r, g, b] = hexToBytes(hex.slice(1));
      return Math.round(RGBToHSL(r, g, b)[0]);
    };
    expect([hue(colors[2]), hue(colors[4])]).toEqual([51, 11]);
    expect(repoText('src/cat21/cat-color-category.ts')).toContain('four lightness steps of that hue (c1..c4) and an accent c5 at hue + 320°');
  });

  it('PLH-01: every waiting mint gets the same placeholder image and no traits', () => {
    // Real mints with the block hash left out, as before their confirmation.
    // Their transaction ids differ, and none of them reaches the image.
    const waiting = CATS.map(([, txid]) => {
      const tx = readTransaction(txid);
      return Cat21ParserService.parse({ ...tx, status: {} });
    });
    const placeholder = repoText('testdata/cat21_placeholder.svg');
    expect(waiting.map(cat => cat?.getImage())).toEqual(CATS.map(() => placeholder));
    expect(waiting.map(cat => cat?.getTraits())).toEqual(CATS.map(() => null));
  });
});
