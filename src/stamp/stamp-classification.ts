import { INVALID_BTC_STAMP_SUFFIX } from './stamp-mime';

/**
 * Whether stampchain numbers a stamp as a regular stamp (positive number), a
 * cursed stamp (negative number) or a POSH stamp (a cursed stamp on a named
 * Counterparty asset). StampData.process_all_stamps and
 * process_cursed_with_other_conditions, stampchain-io/btc_stamps models.py:715-752
 * (b6366fd2198667884d7b5946d6979b1132c79607).
 */
export type StampClassification = 'stamp' | 'cursed' | 'posh';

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

/**
 * StampData.process_all_stamps / process_cursed_with_other_conditions
 * (models.py:715-752) for a Counterparty stamp issuance with
 * `asset_longname` null:
 * - a known ident on an `A` asset, not carried in an OP_RETURN, with a suffix
 *   outside INVALID_BTC_STAMP_SUFFIX is a stamp;
 * - otherwise it is cursed, and POSH when the asset is named and the suffix is
 *   valid. A stamp without a file has no suffix, which counts as valid.
 *
 * `isOpReturn` is false for OLGA, which resets it (models.py:598). Null for a
 * zlib payload.
 */
export function classifyStamp(cpid: string, identKnown: boolean, fileSuffix: string | null, isOpReturn: boolean): StampClassification | null {
  // A zlib payload is inflated and msgpack-decoded first (models.py:383-397,
  // :447-453); the parser does not decode msgpack, so it does not classify it.
  if (fileSuffix === 'zlib') {
    return null;
  }
  const numericAsset = cpid.startsWith('A');
  const validSuffix = fileSuffix === null || !INVALID_BTC_STAMP_SUFFIX.includes(fileSuffix);
  if (identKnown && numericAsset && !isOpReturn && validSuffix) {
    return 'stamp';
  }
  return !numericAsset && validSuffix ? 'posh' : 'cursed';
}
