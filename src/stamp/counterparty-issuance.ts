import { CP_TAPROOT_SUPPORT_BLOCK } from '../counterparty/counterparty-parser.service.helper';
import { CBOR } from '../lib/cbor';
import { bytesToHex, bytesToStrictUnicodeString } from '../lib/conversions';

/**
 * The fields of a Counterparty issuance message a stamp needs, decoded as
 * counterparty-core `issuance.unpack` does (lib/messages/issuance.py:614-860,
 * CounterpartyXCP/counterparty-core 1cad18a5843bdbb58070060deaf293ef8c7b92fe).
 *
 * Only the formats in force from block 779,652 (`FIRST_STAMP_HEIGHT`, the
 * first stamp) are modelled: from `issuance_asset_serialization_format`
 * 753500 (`>QQ???`, 19 bytes; subasset `>QQ???B`, 20 bytes) and after
 * `pascal_string_removed` 745825 (description is the raw tail), plus the CBOR
 * arrays from `taproot_support` 902000 (protocol_changes.json).
 */
export interface CounterpartyIssuance {
  /** First field of every format. */
  assetId: bigint;
  /** Second field, in the asset's base units. */
  quantity: bigint;
  /**
   * The description as Counterparty stores it: UTF-8 text, '' for bytes that
   * are not UTF-8, the hex of a binary CBOR description, or null for the
   * `0xC0 "NULL"` marker, which keeps the asset's earlier description (ledger
   * state, issuance.py:832-836).
   */
  description: string | null;
  /** Message types 21 and 23 carry a subasset name. */
  subasset: boolean;
}

/** `DESCRIPTION_MARK_BYTE` and `DESCRIPTION_NULL_ACTION` (issuance.py:33-34). */
const DESCRIPTION_MARK_BYTE = 0xc0;
const DESCRIPTION_NULL_ACTION = 'NULL';

/** `extended_mime_types_support` (protocol_changes.json): from it `classify_mime_type` tolerates parameters. */
export const CP_EXTENDED_MIME_TYPES_BLOCK = 952_800;

/** `TEXTUAL_APPLICATION_MIME_TYPES` (lib/utils/helpers.py:325-343). */
const TEXTUAL_APPLICATION_MIME_TYPES = new Set([
  'application/xml', 'application/javascript', 'application/ecmascript', 'application/x-javascript',
  'application/json', 'application/manifest+json', 'application/x-python-code', 'application/x-sh',
  'application/x-csh', 'application/x-tex', 'application/x-latex', 'application/postscript',
  'application/yaml', 'application/x-yaml', 'application/sql',
]);

/** The legacy textual list of `classify_mime_type` before `extended_mime_types_support` (helpers.py:567-580). */
const LEGACY_TEXTUAL_APPLICATION_MIME_TYPES = new Set([
  'application/xml', 'application/javascript', 'application/json', 'application/manifest+json',
  'application/x-python-code', 'application/x-sh', 'application/x-csh', 'application/x-tex', 'application/x-latex',
]);

/**
 * `classify_mime_type` (helpers.py:532-583): 'text' or 'binary'. Before block
 * 952,800 a non-string MIME type raises (`.startswith` on a non-str); that is
 * returned as null.
 */
function classifyMimeType(mimeType: unknown, blockHeight: number | undefined): 'text' | 'binary' | null {
  if (blockHeight === undefined || blockHeight >= CP_EXTENDED_MIME_TYPES_BLOCK) {
    if (typeof mimeType !== 'string') {
      return 'binary';
    }
    const target = mimeType.split(';')[0].trim();
    if (target.startsWith('text/') || target.startsWith('message/') || target.endsWith('+xml') || target.endsWith('+json')) {
      return 'text';
    }
    return TEXTUAL_APPLICATION_MIME_TYPES.has(target) ? 'text' : 'binary';
  }
  if (typeof mimeType !== 'string') {
    return null;
  }
  if (mimeType.startsWith('text/') || mimeType.startsWith('message/') || mimeType.endsWith('+xml')) {
    return 'text';
  }
  return LEGACY_TEXTUAL_APPLICATION_MIME_TYPES.has(mimeType) ? 'text' : 'binary';
}

function bigEndianU64(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let i = 0; i < 8; i++) {
    value = (value << 8n) | BigInt(bytes[offset + i]);
  }
  return value;
}

function asBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isInteger(value)) {
    return BigInt(value);
  }
  return null;
}

/** The CBOR branch did not unpack; the legacy formats are tried. */
const LEGACY_FALLBACK = 'legacy';

/**
 * The CBOR branch (issuance.py:642-681): a list of 7 fields (issuance) or 9
 * (subasset issuance), MIME type defaulting to `text/plain`, the description
 * byte string converted by `bytes_to_content` (helpers.py:593-597). Any
 * failure inside it falls back to the legacy formats, as the broad `except`
 * there does. A list that unpacks with an asset id or quantity that is no
 * integer is an invalid issuance (null). The subasset name is not expanded
 * (`expand_subasset_longname`, `canonical_subasset_compact`): it is not part
 * of a stamp.
 */
function decodeCbor(message: Uint8Array, subasset: boolean, blockHeight: number | undefined): CounterpartyIssuance | null | typeof LEGACY_FALLBACK {
  let decoded: unknown;
  try {
    decoded = CBOR.decodeFirst(message, undefined, undefined, true);
  } catch {
    return LEGACY_FALLBACK;
  }
  if (!Array.isArray(decoded) || decoded.length !== (subasset ? 9 : 7)) {
    return LEGACY_FALLBACK;
  }
  const mimeType: unknown = decoded[subasset ? 7 : 5] || 'text/plain';
  const rawDescription: unknown = decoded[subasset ? 8 : 6];
  let description: string | null = null;
  if (rawDescription !== null && rawDescription !== undefined) {
    if (!(rawDescription instanceof Uint8Array)) {
      return LEGACY_FALLBACK;
    }
    const kind = classifyMimeType(mimeType, blockHeight);
    if (kind === null) {
      return LEGACY_FALLBACK;
    }
    if (kind === 'text') {
      const text = bytesToStrictUnicodeString(rawDescription);
      if (text === undefined) {
        return LEGACY_FALLBACK;
      }
      description = text;
    } else {
      description = bytesToHex(rawDescription);
    }
  }
  const assetId = asBigInt(decoded[0]);
  const quantity = asBigInt(decoded[1]);
  if (assetId === null || quantity === null) {
    return null;
  }
  return { assetId, quantity, description, subasset };
}

/**
 * The legacy description decode (issuance.py:735-745, :797-808): UTF-8, or
 * '' when the bytes are not UTF-8, or null for `0xC0 "NULL"`.
 */
function decodeLegacyDescription(bytes: Uint8Array): string | null {
  const text = bytesToStrictUnicodeString(bytes);
  if (text !== undefined) {
    return text;
  }
  if (bytes[0] === DESCRIPTION_MARK_BYTE && bytesToStrictUnicodeString(bytes.subarray(1)) === DESCRIPTION_NULL_ACTION) {
    return null;
  }
  return '';
}

/**
 * Decodes an issuance message (the bytes after the message type id). Null
 * when counterparty-core could not unpack it ("invalid: could not unpack").
 * From block 902,000 (and for an unconfirmed transaction) the CBOR form is
 * tried first.
 */
export function decodeCounterpartyIssuance(message: Uint8Array, messageTypeId: number, blockHeight: number | undefined): CounterpartyIssuance | null {
  const subasset = messageTypeId === 21 || messageTypeId === 23;
  if (!subasset && messageTypeId !== 20 && messageTypeId !== 22) {
    return null;
  }
  if (blockHeight === undefined || blockHeight >= CP_TAPROOT_SUPPORT_BLOCK) {
    const cbor = decodeCbor(message, subasset, blockHeight);
    if (cbor !== LEGACY_FALLBACK) {
      return cbor;
    }
  }

  if (subasset) {
    // `>QQ???B`: asset id, quantity, divisible, lock, reset, longname length
    if (message.length < 20) {
      return null;
    }
    const longnameLength = message[19];
    if (message.length - 20 - longnameLength < 0) {
      return null;
    }
    return {
      assetId: bigEndianU64(message, 0),
      quantity: bigEndianU64(message, 8),
      description: decodeLegacyDescription(message.subarray(20 + longnameLength)),
      subasset,
    };
  }

  // `>QQ???` plus the description; a 17-byte `>QQ?` (FORMAT_1) has none
  if (message.length >= 19) {
    return {
      assetId: bigEndianU64(message, 0),
      quantity: bigEndianU64(message, 8),
      description: decodeLegacyDescription(message.subarray(19)),
      subasset,
    };
  }
  if (message.length === 17) {
    return { assetId: bigEndianU64(message, 0), quantity: bigEndianU64(message, 8), description: '', subasset };
  }
  return null;
}
