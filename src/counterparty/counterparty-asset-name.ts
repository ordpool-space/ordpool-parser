/** 26^3 and 26^12 + 1, the bounds of `generate_asset_name`. */
const MIN_ASSET_ID = 26n ** 3n;
const MIN_NUMERIC_ASSET_ID = 26n ** 12n + 1n;
const MAX_ASSET_ID = 2n ** 64n - 1n;

/**
 * `generate_asset_name` (counterparty-core lib/ledger/issuances.py:65-91,
 * called by issuance.py:822): 0 is BTC, 1 is XCP, from 26^12 + 1 the numeric
 * name `A<id>`, below that base-26 letters. Null for an id the issuance
 * rejects (below 26^3 or above 2^64 - 1).
 */
export function counterpartyAssetName(assetId: bigint): string | null {
  if (assetId === 0n) {
    return 'BTC';
  }
  if (assetId === 1n) {
    return 'XCP';
  }
  if (assetId < MIN_ASSET_ID || assetId > MAX_ASSET_ID) {
    return null;
  }
  if (assetId >= MIN_NUMERIC_ASSET_ID) {
    return `A${assetId}`;
  }
  const letters: string[] = [];
  let n = assetId;
  while (n > 0n) {
    letters.push(String.fromCharCode(0x41 + Number(n % 26n)));
    n /= 26n;
  }
  return letters.reverse().join('');
}
