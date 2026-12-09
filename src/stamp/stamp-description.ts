import { pythonStrip } from './stamp-mime';

/**
 * The classic stamp: `stamp:<mime>;<base64>` or `stamp:<base64>` in the
 * description of a Counterparty issuance, read as stampchain-io/btc_stamps
 * does (b6366fd2198667884d7b5946d6979b1132c79607).
 */

/**
 * Heights of the base64 rules (indexer/src/config.py): `STOP_BASE64_REPAIR`
 * (:495), up to which missing padding is added, and `CP_P2WSH_FEAT_BLOCK_START`
 * (:469), from which the base64 string must be canonical.
 */
export const STAMP_BASE64_HEIGHTS = {
  STOP_BASE64_REPAIR: 784_550,
  CP_P2WSH_FEAT_BLOCK_START: 833_000,
} as const;

/** Python `len(str)`: code points, not UTF-16 units. */
function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * `parse_base64_from_description` (index_core/base64_utils.py:102-125): the
 * text after the first `stamp:` (case-insensitive), stripped; before a `;` is
 * the MIME type ('' when longer than 255), after it the base64. A base64 part
 * of one character or less is null. Null and null when there is no `stamp:`.
 */
export function parseBase64FromDescription(description: string | null): { base64: string | null, mimeType: string | null } {
  if (description === null) {
    return { base64: null, mimeType: null };
  }
  const index = description.toLowerCase().indexOf('stamp:');
  if (index === -1) {
    return { base64: null, mimeType: null };
  }
  const search = pythonStrip(description.slice(index + 6));
  const semicolon = search.indexOf(';');
  if (semicolon !== -1) {
    const mimeType = search.slice(0, semicolon);
    const base64 = search.slice(semicolon + 1);
    return {
      mimeType: codePointLength(mimeType) <= 255 ? pythonStrip(mimeType) : '',
      base64: codePointLength(base64) > 1 ? pythonStrip(base64) : null,
    };
  }
  return { mimeType: '', base64: codePointLength(search) > 1 ? pythonStrip(search) : null };
}

/**
 * `check_valid_base64_string` (index_core/util.py:249-262): only the base64
 * alphabet, up to two `=` at the end, length a multiple of 4.
 */
export function isCanonicalBase64(base64: string): boolean {
  return /^[A-Za-z0-9+/]+={0,2}$/.test(base64) && base64.length % 4 === 0;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * `lenient_b64decode` (index_core/base64_utils.py:16-100), CPython 3.10's
 * non-strict `a2b_base64`: characters outside the alphabet are skipped, a `=`
 * that completes a quantum ends decoding, a dangling character or a group of
 * 2-3 characters without padding is an error (null). Non-ASCII input is an
 * error, as `str.encode("ascii")` raises.
 */
export function lenientBase64Decode(base64: string): Uint8Array | null {
  const out: number[] = [];
  let quadPos = 0;
  let leftChar = 0;
  let pads = 0;
  for (let i = 0; i < base64.length; i++) {
    const code = base64.charCodeAt(i);
    if (code > 0x7f) {
      return null;
    }
    if (code === 0x3d) {
      pads++;
      if (quadPos >= 2 && quadPos + pads >= 4) {
        return Uint8Array.from(out);
      }
      continue;
    }
    const value = BASE64_ALPHABET.indexOf(base64[i]);
    if (value === -1) {
      continue;
    }
    pads = 0;
    if (quadPos === 0) {
      quadPos = 1;
      leftChar = value;
    } else if (quadPos === 1) {
      quadPos = 2;
      out.push(((leftChar << 2) | (value >> 4)) & 0xff);
      leftChar = value & 0x0f;
    } else if (quadPos === 2) {
      quadPos = 3;
      out.push(((leftChar << 4) | (value >> 2)) & 0xff);
      leftChar = value & 0x03;
    } else {
      quadPos = 0;
      out.push(((leftChar << 6) | value) & 0xff);
      leftChar = 0;
    }
  }
  return quadPos === 0 ? Uint8Array.from(out) : null;
}

/**
 * `decode_base64` (index_core/stamp.py:148-214): null when the stamp has no
 * file.
 * - from block 833,000 the string must pass `check_valid_base64_string`;
 * - up to block 784,550 missing `=` padding is added first
 *   (`decode_base64_with_repair`, :217-230);
 * - then `lenient_b64decode`.
 *
 * The second tier, `pybase64.b64decode`, runs only after `lenient_b64decode`
 * raised; it is not modelled, its result counts as no file. An unconfirmed
 * transaction is above both heights.
 */
export function decodeStampBase64(base64: string | null, blockHeight: number | undefined): Uint8Array | null {
  if (base64 === null) {
    return null;
  }
  if (blockHeight === undefined || blockHeight >= STAMP_BASE64_HEIGHTS.CP_P2WSH_FEAT_BLOCK_START) {
    if (!isCanonicalBase64(base64)) {
      return null;
    }
  }
  if (blockHeight !== undefined && blockHeight <= STAMP_BASE64_HEIGHTS.STOP_BASE64_REPAIR) {
    const missing = base64.length % 4;
    return lenientBase64Decode(missing ? base64 + '='.repeat(4 - missing) : base64);
  }
  return lenientBase64Decode(base64);
}
