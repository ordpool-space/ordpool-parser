import { readTransaction } from '../../testdata/test.helper';
import { DigitalArtifactAnalyserService } from '../digital-artifact-analyser.service';
import { isOrdpoolFlagShownAt, ORDPOOL_FLAG_WINDOWS, OrdpoolFlagKey, ordpoolFlagsShownAt } from './ordpool-flag-windows';
import { OrdpoolTransactionFlags } from './ordpool-transaction-flags';

// A real Labitbu mint, confirmed in block 908072, the first block of the window.
const LABITBU_TXID = '5a15dabc8f0c1656ccd07bd2739f683b4c562fb66487329a41f959c38f0cf7d3';

describe('ordpool flag windows', () => {
  it('shows Labitbu only in the collection\'s mint window, 908072 to 908196', () => {
    expect(ORDPOOL_FLAG_WINDOWS.ordpool_labitbu?.first).toBe(908_072);
    expect(ORDPOOL_FLAG_WINDOWS.ordpool_labitbu?.last).toBe(908_196);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', 908_071, 'mainnet')).toBe(false);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', 908_072, 'mainnet')).toBe(true);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', 908_196, 'mainnet')).toBe(true);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', 908_197, 'mainnet')).toBe(false);
  });

  it('never shows a closed window\'s flag on an unconfirmed transaction', () => {
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', undefined, 'mainnet')).toBe(false);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', null, 'mainnet')).toBe(false);
  });


  it('takes the Labitbu bit off a real mint\'s flags outside the window and keeps every other bit', async () => {
    const tx = readTransaction(LABITBU_TXID);
    const flags = await DigitalArtifactAnalyserService.analyseTransaction(tx, 1n);
    expect(flags & OrdpoolTransactionFlags.ordpool_labitbu).toBe(OrdpoolTransactionFlags.ordpool_labitbu);
    expect(ordpoolFlagsShownAt(flags, 908_072, 'mainnet')).toBe(flags);
    expect(ordpoolFlagsShownAt(flags, 980_000, 'mainnet')).toBe(flags & ~OrdpoolTransactionFlags.ordpool_labitbu);
    expect(ordpoolFlagsShownAt(flags, undefined, 'mainnet')).toBe(flags & ~OrdpoolTransactionFlags.ordpool_labitbu);
    // the low (upstream) bit passed in stays
    expect(ordpoolFlagsShownAt(flags, 980_000, 'mainnet') & 1n).toBe(1n);
  });

  it('opens every protocol at its reference indexer\'s first block, a sub-op with its protocol', () => {
    const starts: Array<[OrdpoolFlagKey[], number]> = [
      [['ordpool_inscription', 'ordpool_inscription_mint', 'ordpool_inscription_image', 'ordpool_inscription_text', 'ordpool_inscription_json'], 767_430],
      [['ordpool_rune', 'ordpool_rune_etch', 'ordpool_rune_mint', 'ordpool_rune_cenotaph'], 840_000],
      [['ordpool_cat21', 'ordpool_cat21_mint'], 824_205],
      [['ordpool_brc20', 'ordpool_brc20_deploy', 'ordpool_brc20_mint', 'ordpool_brc20_transfer'], 779_832],
      [['ordpool_stamp', 'ordpool_stamp_image', 'ordpool_stamp_text', 'ordpool_stamp_json'], 779_652],
      [['ordpool_src20', 'ordpool_src20_deploy', 'ordpool_src20_mint', 'ordpool_src20_transfer'], 788_041],
      [['ordpool_src721'], 792_370],
      [['ordpool_src101'], 870_652],
      [['ordpool_counterparty'], 278_270],
      [['ordpool_atomical', 'ordpool_atomical_mint', 'ordpool_atomical_update', 'ordpool_atomical_image', 'ordpool_atomical_text', 'ordpool_atomical_json'], 808_080],
      [['ordpool_alkanes'], 880_000],
      [['ordpool_ots'], 426_994],
    ];
    for (const [keys, first] of starts) {
      for (const key of keys) {
        expect([key, isOrdpoolFlagShownAt(key, first - 1, 'mainnet'), isOrdpoolFlagShownAt(key, first, 'mainnet'), isOrdpoolFlagShownAt(key, 980_000, 'mainnet'), isOrdpoolFlagShownAt(key, undefined, 'mainnet')])
          .toEqual([key, false, true, true, true]);
      }
    }
  });

  it('has a window for every flag, each naming its source', () => {
    const keys = Object.keys(OrdpoolTransactionFlags) as OrdpoolFlagKey[];
    expect(keys.filter((k) => !ORDPOOL_FLAG_WINDOWS[k])).toEqual([]);
    for (const key of keys) {
      const w = ORDPOOL_FLAG_WINDOWS[key];
      if (w) expect([key, w.source.length > 40]).toEqual([key, true]);
    }
  });

  it('marks the OpenTimestamps start, and only it, as a guess', () => {
    const keys = Object.keys(ORDPOOL_FLAG_WINDOWS) as OrdpoolFlagKey[];
    expect(keys.filter((k) => ORDPOOL_FLAG_WINDOWS[k]?.estimate !== undefined)).toEqual(['ordpool_ots']);
    expect(ORDPOOL_FLAG_WINDOWS.ordpool_ots?.estimate?.startsWith('GUESS:')).toBe(true);
  });

  it('takes a pre-launch rune bit off at block 839999 and keeps it from 840000', () => {
    const flags = OrdpoolTransactionFlags.ordpool_rune | OrdpoolTransactionFlags.ordpool_rune_mint | 1n;
    expect(ordpoolFlagsShownAt(flags, 839_999, 'mainnet')).toBe(1n);
    expect(ordpoolFlagsShownAt(flags, 840_000, 'mainnet')).toBe(flags);
  });

  it("reads '' as mainnet, the name mempool's frontend gives it", () => {
    expect(isOrdpoolFlagShownAt('ordpool_rune', 839_999, '')).toBe(false);
    expect(isOrdpoolFlagShownAt('ordpool_rune', 840_000, '')).toBe(true);
    expect(isOrdpoolFlagShownAt('ordpool_labitbu', null, '')).toBe(false);
  });

  it.each(['testnet', 'testnet4', 'signet', 'regtest'])('shows every flag at every height on %s, whose blocks the windows do not count', (network) => {
    const keys = Object.keys(OrdpoolTransactionFlags) as OrdpoolFlagKey[];
    const all = keys.reduce((flags, key) => flags | OrdpoolTransactionFlags[key], 1n);
    for (const height of [0, 150, 5_000_000, undefined, null]) {
      expect(keys.filter((key) => !isOrdpoolFlagShownAt(key, height, network))).toEqual([]);
      expect(ordpoolFlagsShownAt(all, height, network)).toBe(all);
    }
  });
});
