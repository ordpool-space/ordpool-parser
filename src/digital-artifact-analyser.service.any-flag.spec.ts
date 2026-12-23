import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { OrdpoolTransactionFlags } from './types/ordpool-transaction-flags';

describe('DigitalArtifactAnalyserService.hasAnyOrdpoolFlag', () => {

  const names = Object.keys(OrdpoolTransactionFlags) as (keyof typeof OrdpoolTransactionFlags)[];
  // `ordpool_rune_mint` comes with `ordpool_rune`; a flag that extends no other one stands on its own
  const topLevel = names.filter(name => !names.some(other => name.startsWith(`${other}_`)));

  it('knows the top-level flags', () => {
    expect([...topLevel].sort()).toEqual([
      'ordpool_alkanes', 'ordpool_atomical', 'ordpool_brc20', 'ordpool_cat21', 'ordpool_counterparty', 'ordpool_inscription',
      'ordpool_labitbu', 'ordpool_ots', 'ordpool_rune', 'ordpool_src101', 'ordpool_src20', 'ordpool_src721', 'ordpool_stamp',
    ]);
  });

  it.each(topLevel)('returns true for a transaction with only %s', name => {
    expect(DigitalArtifactAnalyserService.hasAnyOrdpoolFlag({ flags: OrdpoolTransactionFlags[name].toString() })).toBe(true);
  });

  it('returns false for a transaction with no ordpool flag', () => {
    expect(DigitalArtifactAnalyserService.hasAnyOrdpoolFlag({ flags: '1' })).toBe(false);
    expect(DigitalArtifactAnalyserService.hasAnyOrdpoolFlag({ flags: null })).toBe(false);
  });
});
