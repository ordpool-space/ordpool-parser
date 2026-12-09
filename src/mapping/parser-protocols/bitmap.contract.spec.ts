import { logTxSize, renderBitmapSvg } from '../../bitmap/bitmap-renderer';

/**
 * Contract tests for section "Bitmap" of docs/parser-protocols-mapping.md.
 * Each test runs the real renderer; the title starts with the row id.
 * Sources: bitfeed-project/bitfeed d2272e720c48fe098653c9e39b8204ff3e4000ce
 * (logTxSize), bitlodo/bitmap-utils ad5a58b4 (SVGRenderer).
 */
describe('parser-protocols mapping contracts: Bitmap', () => {

  it('BMP-01: logTxSize is max(1, ceil(log10(value)) - 5) over the sum of outputs (bitfeed client/src/utils/misc.js:1-5)', () => {
    // bitfeed: `let scale = Math.ceil(Math.log10(value)) - 5; return Math.min(max || Infinity, Math.max(1, scale))`
    const bitfeed = (value: number) => Math.min(Infinity, Math.max(1, Math.ceil(Math.log10(value)) - 5));
    for (const sats of [0, 1, 546, 99_999, 100_000, 100_001, 1_000_000, 1e8, 5e9, 2_100_000_000_000_000]) {
      expect(logTxSize(sats)).toBe(bitfeed(sats));
    }
    // The genesis block's coinbase, 50 BTC: size 5.
    expect(logTxSize(5_000_000_000)).toBe(5);
  });

  it('BMP-03: the SVG is one path in #F7931A with a half-unit gap and a viewBox from the layout (SVGRenderer.tsx:11, :43, :57-61)', () => {
    // Pins today's behaviour: bitmap-utils defaults to 'orange', joins path
    // commands with spaces and takes the viewBox from getBBox().
    expect(renderBitmapSvg([1])).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0.5 0.5"><path d="M0 0H0.5V0.5H0Z" fill="#F7931A"/></svg>',
    );
  });
});
