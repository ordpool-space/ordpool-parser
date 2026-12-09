import { CP_TAPROOT_SUPPORT_BLOCK } from '../counterparty/counterparty-parser.service.helper';
import { CBOR } from '../lib/cbor';
import { INVALID_BTC_STAMP_SUFFIX } from './stamp-mime';

/**
 * Whether stampchain numbers a stamp as a regular stamp (positive number), a
 * cursed stamp (negative number) or a POSH stamp (a cursed stamp on a named
 * Counterparty asset). StampData.process_all_stamps and
 * process_cursed_with_other_conditions, stampchain-io/btc_stamps models.py:715-752
 * (b6366fd2198667884d7b5946d6979b1132c79607).
 */
export type StampClassification = 'stamp' | 'cursed' | 'posh';


/** Counterparty message type ids of a subasset issuance (issuance.py `SUBASSET_ID`, `LR_SUBASSET_ID`); 20 and 22 are the plain issuance. */
const SUBASSET_IDS = new Set([21, 23]);

/** 26^3 and 26^12 + 1, the bounds of `generate_asset_name`. */
const MIN_ASSET_ID = 26n ** 3n;
const MIN_NUMERIC_ASSET_ID = 26n ** 12n + 1n;
const MAX_ASSET_ID = 2n ** 64n - 1n;

/**
 * The asset id of a Counterparty issuance message, its first field in every
 * format (issuance.py `unpack`, :614-760). From `taproot_support` (block
 * 902,000, `CP_TAPROOT_SUPPORT_BLOCK`) the message is
 * first read as a CBOR array of 7 fields (issuance) or 9 fields (subasset
 * issuance); otherwise, and when that fails, the legacy struct formats start
 * with a big-endian u64 (`>QQ...`, protocol_changes.json
 * `issuance_asset_serialization_format`). An unconfirmed transaction is above
 * the height.
 */
export function decodeIssuanceAssetId(message: Uint8Array, messageTypeId: number, blockHeight: number | undefined): bigint | null {
  if (blockHeight === undefined || blockHeight >= CP_TAPROOT_SUPPORT_BLOCK) {
    const fields = SUBASSET_IDS.has(messageTypeId) ? 9 : 7;
    let decoded: unknown;
    try {
      decoded = CBOR.decodeFirst(message);
    } catch {
      decoded = undefined;
    }
    if (Array.isArray(decoded) && decoded.length === fields) {
      const first: unknown = decoded[0];
      if (typeof first === 'bigint') {
        return first;
      }
      if (typeof first === 'number' && Number.isInteger(first)) {
        return BigInt(first);
      }
    }
  }
  if (message.length < 8) {
    return null;
  }
  let assetId = 0n;
  for (let i = 0; i < 8; i++) {
    assetId = (assetId << 8n) | BigInt(message[i]);
  }
  return assetId;
}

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
 * (models.py:715-752) for a Counterparty stamp issuance with OLGA data, where
 * `is_op_return` is reset (models.py:598) and `asset_longname` is null:
 * - a known ident on an `A` asset with a suffix outside INVALID_BTC_STAMP_SUFFIX is a stamp;
 * - otherwise it is cursed, and POSH when the asset is named and the suffix is valid.
 *
 * Null for a zlib payload.
 */
export function classifyStamp(cpid: string, identKnown: boolean, fileSuffix: string): StampClassification | null {
  // A zlib payload is inflated and msgpack-decoded first (models.py:383-397,
  // :447-453); the parser does not decode msgpack, so it does not classify it.
  if (fileSuffix === 'zlib') {
    return null;
  }
  const numericAsset = cpid.startsWith('A');
  const validSuffix = !INVALID_BTC_STAMP_SUFFIX.includes(fileSuffix);
  if (identKnown && numericAsset && validSuffix) {
    return 'stamp';
  }
  return !numericAsset && validSuffix ? 'posh' : 'cursed';
}
