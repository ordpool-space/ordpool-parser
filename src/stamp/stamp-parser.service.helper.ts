import { Arc4 } from '../lib/arc4';
import { bigEndianBytesToNumber, bytesToHex, bytesToUnicodeString, concatUint8Arrays, hexToBytes } from '../lib/conversions';
import { parseScript } from '../lib/script';

// "stamp:" in ASCII (hex: 7374616d703a), `PREFIX` in stampchain config.py:512
const STAMP_PREFIX = new Uint8Array([0x73, 0x74, 0x61, 0x6d, 0x70, 0x3a]);

// Opcodes as python-bitcoinlib yields them in `get_asm` (script.py:9-21)
const OP_0 = 0x00;
const OP_1 = 0x51;
const OP_3 = 0x53;
const OP_RETURN = 0x6a;
const OP_CHECKMULTISIG = 0xae;

/**
 * Activation heights from stampchain-io/btc_stamps config.py:457-470
 * (b6366fd2198667884d7b5946d6979b1132c79607).
 */
export const STAMP_HEIGHTS = {
  /** First Counterparty stamp issuance; stampchain reads issuances from it (config.py:457, blocks.py:553). */
  CP_STAMP_GENESIS_BLOCK: 779_652,
  /** A Counterparty SRC-20 is valid only below it (config.py:467, models.py `valid_cp_src20`). */
  CP_SRC20_END_BLOCK: 796_000,
  /** OLGA / P2WSH data on Counterparty stamp issuances (models.py `determine_stamp_data_type`). */
  CP_P2WSH_FEAT_BLOCK_START: 833_000,
  /** First SRC-20 without Counterparty; blocks below it are skipped unless they carry stamp issuances (blocks.py:1813). */
  BTC_SRC20_GENESIS_BLOCK: 793_068,
  /** P2WSH (OLGA) data on SRC-20 transactions, only for outputs after the first (transaction_utils.py:434). */
  BTC_SRC20_OLGA_BLOCK: 865_000,
  /** First SRC-721 (models.py `valid_src721`). */
  CP_SRC721_GENESIS_BLOCK: 792_370,
  /** First SRC-101 (models.py `valid_src101`). */
  BTC_SRC101_GENESIS_BLOCK: 870_652,
} as const;

/**
 * The five key-burn public keys (config.py:603-609). A multisig output counts
 * as key-burned only when its THIRD key is one of these (script.py:34-38).
 */
export const STAMP_BURNKEYS: readonly string[] = [
  '022222222222222222222222222222222222222222222222222222222222222222',
  '033333333333333333333333333333333333333333333333333333333333333333',
  '020202020202020202020202020202020202020202020202020202020202020202',
  '030303030303030303030303030303030303030303030303030303030303030302',
  '030303030303030303030303030303030303030303030303030303030303030303',
];

/**
 * True when an activation height applies: the transaction is confirmed at or
 * above it, or it is unconfirmed (an unconfirmed transaction lands above every
 * activation height).
 */
export function isActiveAt(blockHeight: number | undefined, activationHeight: number): boolean {
  return blockHeight === undefined || blockHeight >= activationHeight;
}

/**
 * The script of an output as python-bitcoinlib iterates it, or null when the
 * script does not parse (`get_asm` raises, which voids the whole transaction).
 */
function scriptChunks(scriptpubkeyHex: string): Array<number | Uint8Array> | null {
  try {
    const chunks = parseScript(hexToBytes(scriptpubkeyHex));
    return chunks.length ? chunks : null;
  } catch {
    return null;
  }
}

function isP2wshData(chunks: Array<number | Uint8Array>): chunks is [number, Uint8Array] {
  return chunks.length === 2 && chunks[0] === OP_0 && typeof chunks[1] !== 'number' && chunks[1].length === 32;
}

function startsWithStampPrefix(bytes: Uint8Array, offset: number): boolean {
  if (bytes.length < offset + STAMP_PREFIX.length) {
    return false;
  }
  for (let i = 0; i < STAMP_PREFIX.length; i++) {
    if (bytes[offset + i] !== STAMP_PREFIX[i]) {
      return false;
    }
  }
  return true;
}

/**
 * `get_checkmultisig` (script.py:31-41): an output ending in OP_CHECKMULTISIG
 * must be exactly `OP_1 <key> <key> <key> OP_3 OP_CHECKMULTISIG`, otherwise it
 * raises and the whole transaction carries no stamp. Returns the two data keys
 * and whether the third key is a burnkey, or null for a malformed multisig.
 */
function readStampMultisig(chunks: Array<number | Uint8Array>): { pubkeys: Uint8Array[], keyburn: boolean } | null {
  if (chunks.length !== 6 || chunks[0] !== OP_1 || chunks[4] !== OP_3 || chunks[5] !== OP_CHECKMULTISIG) {
    return null;
  }
  const [, key1, key2, key3] = chunks;
  if (typeof key1 === 'number' || typeof key2 === 'number' || typeof key3 === 'number') {
    return null;
  }
  return { pubkeys: [key1, key2], keyburn: STAMP_BURNKEYS.includes(bytesToHex(key3)) };
}

/**
 * Reads every output the way `process_vout` (transaction_utils.py:412-438)
 * does: multisig keys in output order, P2WSH data in output order (with its
 * output index), the keyburn flag and an OP_RETURN output (`is_op_return`,
 * :424-425). Returns null when an OP_CHECKMULTISIG output is not 1-of-3 or a
 * script does not parse, which upstream answers with an empty TransactionInfo
 * (no stamp).
 */
function readStampOutputs(vout: { scriptpubkey: string }[]): {
  ordered: Uint8Array[],
  multisigPubkeys: Uint8Array[],
  p2wsh: { index: number, data: Uint8Array }[],
  keyburn: boolean,
  isOpReturn: boolean
} | null {
  const ordered: Uint8Array[] = [];
  const multisigPubkeys: Uint8Array[] = [];
  const p2wsh: { index: number, data: Uint8Array }[] = [];
  let keyburn = false;
  let isOpReturn = false;

  for (let index = 0; index < vout.length; index++) {
    const chunks = scriptChunks(vout[index].scriptpubkey);
    if (!chunks) {
      return null;
    }
    if (chunks[chunks.length - 1] === OP_CHECKMULTISIG) {
      const multisig = readStampMultisig(chunks);
      if (!multisig) {
        return null;
      }
      keyburn = keyburn || multisig.keyburn;
      multisigPubkeys.push(...multisig.pubkeys);
      ordered.push(...multisig.pubkeys);
    } else if (chunks[0] === OP_RETURN) {
      isOpReturn = true;
    } else if (isP2wshData(chunks)) {
      p2wsh.push({ index, data: chunks[1] });
      ordered.push(chunks[1]);
    }
  }

  return { ordered, multisigPubkeys, p2wsh, keyburn, isOpReturn };
}

/**
 * The outputs of a Counterparty stamp issuance as `get_tx_info` with
 * `stamp_issuance` reads them (transaction_utils.py:412-438, :512-528):
 *
 * - `olga`: when a P2WSH output exists (`is_olga`), every P2WSH output, index
 *   0 included, and the two data keys of every multisig output, joined in
 *   output order; the first 2 bytes are the big-endian length, the file is
 *   `chunk[2 : 2 + length]`, sliced, never rejected, no `stamp:` prefix.
 *   Null when there is no P2WSH output.
 * - `keyburn`: a burnkey in the third slot of a multisig output (models.py
 *   `is_src20`, `is_src101`, `valid_src721`).
 * - `isOpReturn`: an OP_RETURN output; a classic stamp carried that way is
 *   cursed (models.py:715-752). The OLGA path resets it (models.py:598).
 *
 * Null when a multisig output is malformed or a script does not parse.
 */
export function readCpIssuanceOutputs(vout: { scriptpubkey: string }[]): { olga: Uint8Array | null, keyburn: boolean, isOpReturn: boolean } | null {
  const outputs = readStampOutputs(vout);
  if (!outputs) {
    return null;
  }
  let olga: Uint8Array | null = null;
  if (outputs.p2wsh.length > 0) {
    const chunk = concatUint8Arrays(outputs.ordered);
    const length = chunk.length < 2 ? 0 : bigEndianBytesToNumber(chunk.subarray(0, 2));
    olga = chunk.subarray(2, 2 + length);
  }
  return { olga, keyburn: outputs.keyburn, isOpReturn: outputs.isOpReturn };
}

/**
 * OLGA data of a transaction WITHOUT a Counterparty stamp issuance (SRC-20 and
 * SRC-101 via P2WSH, transaction_utils.py:430-438 and :535-561):
 *
 * 1. P2WSH outputs after the first (index > 0) only, from block 865,000.
 * 2. Joined, trailing zero bytes stripped (`rstrip(b"\x00")`).
 * 3. At least `2 + len("stamp:")` bytes, first 2 bytes = big-endian length,
 *    and at least `2 + length` bytes.
 * 4. The data must start with `stamp:`; the prefix is removed.
 *
 * `present` is true whenever such P2WSH outputs exist, valid or not: upstream
 * then never tries the multisig path (`elif`, transaction_utils.py:567-573).
 */
export function extractSrcOlgaData(
  vout: { scriptpubkey: string }[],
  blockHeight: number | undefined
): { present: boolean, data: Uint8Array | null } {
  if (!isActiveAt(blockHeight, STAMP_HEIGHTS.BTC_SRC20_OLGA_BLOCK)) {
    return { present: false, data: null };
  }
  const outputs = readStampOutputs(vout);
  if (!outputs) {
    return { present: false, data: null };
  }
  const chunks = outputs.p2wsh.filter(c => c.index > 0).map(c => c.data);
  if (chunks.length === 0) {
    return { present: false, data: null };
  }

  const joined = concatUint8Arrays(chunks);
  let end = joined.length;
  while (end > 0 && joined[end - 1] === 0x00) {
    end--;
  }
  const stripped = joined.subarray(0, end);

  if (stripped.length < 2 + STAMP_PREFIX.length) {
    return { present: true, data: null };
  }
  const length = bigEndianBytesToNumber(stripped.subarray(0, 2));
  if (stripped.length < 2 + length) {
    return { present: true, data: null };
  }
  const dataChunk = stripped.subarray(2, 2 + length);
  if (!startsWithStampPrefix(dataChunk, 0)) {
    return { present: true, data: null };
  }
  return { present: true, data: dataChunk.subarray(STAMP_PREFIX.length) };
}

/**
 * Detects the MIME type from raw file bytes by checking magic numbers, or
 * null when none matches. A general-purpose sniffer for consumers (the
 * inscribe form types a picked file with it); stamps are typed by
 * `detectStampFileType` (stamp-mime.ts), which follows stampchain.
 */
export function detectMimeType(data: Uint8Array): string | null {
  if (data.length < 4) {
    return null;
  }

  // PNG: 89 50 4e 47 0d 0a 1a 0a
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return 'image/png';
  }

  // GIF87a or GIF89a: 47 49 46 38 (37|39) 61
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x38) {
    return 'image/gif';
  }

  // WebP: 52 49 46 46 ... 57 45 42 50 (RIFF....WEBP)
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
      data.length >= 12 && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) {
    return 'image/webp';
  }

  // JPEG: ff d8 ff
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }

  // BMP: 42 4d (BM) + file size at bytes 2-5 (LE) + reserved zeros at 6-9
  // Stricter than just "BM" to avoid false positives (e.g., BMN audio format)
  if (data[0] === 0x42 && data[1] === 0x4d && data.length >= 14 &&
      data[6] === 0x00 && data[7] === 0x00 && data[8] === 0x00 && data[9] === 0x00) {
    return 'image/bmp';
  }

  // Gzip: 1f 8b (used for compressed SVG stamps)
  if (data[0] === 0x1f && data[1] === 0x8b) {
    return 'application/gzip';
  }

  // PDF: 25 50 44 46 (%PDF)
  if (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46) {
    return 'application/pdf';
  }

  // Text-based formats: check as UTF-8
  try {
    const head = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 256)));
    const trimmed = head.trimStart();

    // SVG: starts with '<svg' or '<?xml'
    if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) {
      return 'image/svg+xml';
    }

    // HTML: starts with '<!doctype html', '<html', '<head', '<body'
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('<!doctype html') || lower.startsWith('<html') ||
        lower.startsWith('<head') || lower.startsWith('<body')) {
      return 'text/html';
    }

    // JSON: starts with '{' or '['
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return 'application/json';
    }
  } catch {
    // not valid UTF-8
  }

  return null;
}

/**
 * Decrypts stamp content from ARC4-encrypted multisig outputs
 * (the multisig branch, transaction_utils.py:573-585, and `decode_checkmultisig`, :624-650).
 *
 * 1. Every OP_CHECKMULTISIG output must be exactly 1-of-3, else no stamp.
 * 2. The transaction is key-burned when some output's THIRD key is one of the
 *    five burnkeys; SRC-20, SRC-101 and SRC-721 all require it (models.py
 *    `is_src20`, `is_src101`, `valid_src721`).
 * 3. The two data keys of every multisig output, `pubkey[1:-1]` each, joined.
 * 4. ARC4 with `vin[0].prevout.hash[::-1]` as key, which is the display-order
 *    txid esplora reports.
 * 5. `chunk[2:8]` must be `stamp:`, `chunk[:2]` is the big-endian length, and
 *    a chunk shorter than `2 + length` is rejected ("invalid data length").
 * 6. The content is `chunk[8 : 2 + length]`.
 *
 * Shared by StampParserService (every stamp protocol) and Src20ParserService.
 */
export function decryptStampMultisig(transaction: {
  vin: { txid: string }[],
  vout: { scriptpubkey: string }[]
}): string | null {

  if (!transaction.vin.length) {
    return null;
  }

  const outputs = readStampOutputs(transaction.vout);
  if (!outputs || !outputs.keyburn || outputs.multisigPubkeys.length === 0) {
    return null;
  }

  // `pubkey[1:-1]`: drop the sign byte and the trailing nonce byte of each key
  const chunk = concatUint8Arrays(outputs.multisigPubkeys.map(key => key.subarray(1, key.length - 1)));

  // ARC4 decrypt, staying in bytes. A payload must never pass through a string
  // before the length is read: decoding as UTF-8 and re-encoding replaces every
  // non-UTF-8 byte with U+FFFD (EF BF BD) and shifts the length prefix.
  const cipher = new Arc4(hexToBytes(transaction.vin[0].txid));
  const decrypted = cipher.processBytes(chunk);

  if (!startsWithStampPrefix(decrypted, 2)) {
    return null;
  }
  const expectedLength = bigEndianBytesToNumber(decrypted.subarray(0, 2));
  if (decrypted.length < 2 + expectedLength) {
    return null;
  }

  return bytesToUnicodeString(decrypted.subarray(2 + STAMP_PREFIX.length, 2 + expectedLength));
}
