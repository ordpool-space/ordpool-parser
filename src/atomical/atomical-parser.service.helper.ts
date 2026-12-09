import { bytesToHex, concatUint8Arrays, hexToBytes, isStringInArrayOfStrings } from '../lib/conversions';
import { OP_ENDIF, OP_IF, OP_PUSHBYTES_4, OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4 } from '../lib/op-codes';

// OP_IF followed by push4 "atom". The quick check (`hasAtomical`) looks for it
// anywhere; the envelope extraction places it the way the reference indexer
// does (see `extractAtomicalEnvelope`).
const ATOMICAL_MARK = new Uint8Array([OP_IF, OP_PUSHBYTES_4, 0x61, 0x74, 0x6f, 0x6d]); // 0x61, 0x74, 0x6f, 0x6d = 'a','t','o','m'
const ATOMICAL_MARK_HEX = bytesToHex(ATOMICAL_MARK);

/**
 * Checks if an atomical mark is found within a witness array.
 *
 * This code can potentially return false positive matches!
 *
 * @param witness - Array of hex-encoded witness elements.
 * @returns True if an atomical mark is found, false otherwise.
 */
export function hasAtomical(witness: string[]): boolean {
  return isStringInArrayOfStrings(ATOMICAL_MARK_HEX, witness);
}

/**
 * Atomicals protocol operation types.
 *
 * The Atomicals protocol (https://github.com/atomicals/atomicals-js) launched Sep 2023
 * on Bitcoin mainnet. It uses a commit-reveal scheme similar to Ordinals inscriptions,
 * but with CBOR-encoded payloads instead of raw content. The envelope marker is "atom"
 * (4 bytes) vs inscriptions' "ord" (3 bytes).
 *
 * The atomicals-electrumx reference indexer is somewhat outdated and a few
 * doc comments inside it are incomplete or stale, but it remains the single
 * source of truth for which opcodes exist and what they mean. Everything
 * below is anchored to permalinks at commit 8df2374 -- click them to verify.
 *
 * ## Opcode dispatch (3-letter, 2-letter, 1-letter)
 *
 * Source: atomicals-electrumx `parse_operation_from_script`, lines 1119-1170:
 * https://github.com/atomicals/atomicals-electrumx/blob/8df23747835c20230fc8b8097d469e7a1d97c3e0/electrumx/lib/util_atomicals.py#L1119-L1170
 *
 * | Op    | Source comment                                            | Indexer-recorded label(s)                                       |
 * |-------|-----------------------------------------------------------|-----------------------------------------------------------------|
 * | nft   | "Mint non-fungible token"                                 | mint-nft / mint-nft-realm / -subrealm / -container / -dmitem    |
 * | ft    | "Mint fungible token with direct fixed supply"            | mint-ft (mint-ft-failed on validation failure)                  |
 * | dft   | "Deploy distributed mint fungible token starting point"   | dft (deploy phase) -- the anchor for subsequent dmt mints       |
 * | dmt   | "Mint tokens of distributed mint type (dft)"              | mint-dft -- claims a unit of an already-deployed dft            |
 * | dat   | "Store data on a transaction (dat)"                       | dat                                                             |
 * | mod   | "Modify general state"                                    | mod                                                             |
 * | evt   | "Message response/reply"                                  | evt                                                             |
 * | sl    | "Seal an NFT and lock it from further changes forever"    | seal                                                            |
 * | x     | "extract - move atomical to 0'th output"                  | splat                                                           |
 * | y     | "split -" (sic, incomplete in source)                     | split                                                           |
 * | z     | (no source comment)                                       | custom-color                                                    |
 *
 * Recorded labels are at block_processor.py:305-329 + 1906-2213:
 * https://github.com/atomicals/atomicals-electrumx/blob/8df23747835c20230fc8b8097d469e7a1d97c3e0/electrumx/server/block_processor.py#L305-L329
 *
 * Single-letter operation predicates (`is_splat_operation`,
 * `is_split_operation`, `is_custom_colored_operation`) at util_atomicals.py:
 * https://github.com/atomicals/atomicals-electrumx/blob/8df23747835c20230fc8b8097d469e7a1d97c3e0/electrumx/lib/util_atomicals.py#L1703-L1713
 *
 * ## Sub-types within `nft` (refined by CBOR args)
 *
 * The `nft` opcode covers five distinct mint subtypes; the indexer records
 * different labels based on which `args.*` key is present:
 * - plain NFT      -> mint-nft
 * - realm          -> args.request_realm        -> mint-nft-realm
 * - subrealm       -> args.request_subrealm     -> mint-nft-subrealm
 * - container      -> args.request_container    -> mint-nft-container
 * - container item -> args.request_dmitem       -> mint-nft-dmitem
 *
 * Realms are human-readable names registered on Bitcoin (like ENS on Ethereum).
 * Containers are named collections of NFTs. Container items are minted by
 * users against rules the container owner sets via `mod` operations on the
 * container itself ("dmint" -- distributed mint of NFTs).
 *
 * **Do not confuse `dmt` with `dmint`.** `dmt` is a fungible-token mint
 * opcode in its own right (mints a unit of a previously-deployed `dft`).
 * `dmint` is informal slang for the NFT-collection-mint flow, which is
 * always carried by the `nft` opcode plus `args.request_dmitem`.
 *
 * ## CBOR payload structure
 *
 * Every operation carries a CBOR-encoded map. Most ops include an `args`
 * sub-map. File attachments use either:
 * - Format 1: `{ "image.png": { $ct: "image/png", $b: <binary> } }` (old CLI path)
 * - Format 2: `{ "image.png": <raw binary bytes> }` (newer CLI path)
 *
 * Real-data coverage:
 * - dft, nft, ft, dmt, dat, mod, sl, x, y, z -- exact-value tests against mainnet txs
 * - evt -- recognition only. The `emit` CLI in atomicals-js (lib/commands/
 *   emit-interactive-command.ts:42) does set `opType: 'evt'`, so the CLI
 *   shipped, but no `evt` op appears in any scan of the wizz.cash
 *   electrumx-proxy index as of 2026-05-06 (sparse + dense sweeps across
 *   the full chain returned zero hits). Apparently nobody runs `emit` in
 *   the wild. Recognition-only is the right state until a real one shows up.
 */
export type AtomicalOperation = 'dft' | 'nft' | 'ft' | 'dmt' | 'mod' | 'evt' | 'dat' | 'sl' | 'x' | 'y' | 'z' | 'unknown';

/**
 * Human-readable labels for every Atomicals operation. Use in UI legends
 * and chart axes; consumers can index this map by `parsed.operation` and
 * always get back a display string.
 *
 * The labels for the single-letter ops (`x`, `y`, `z`) match the strings
 * atomicals-electrumx records in `block_processor.py`:
 * https://github.com/atomicals/atomicals-electrumx/blob/8df23747835c20230fc8b8097d469e7a1d97c3e0/electrumx/server/block_processor.py#L2160-L2211
 *
 * The multi-letter labels are kept generic ("NFT", "FT", "distributed FT",
 * etc.) because the indexer further refines `nft` / `ft` / `dft` / `dmt`
 * based on CBOR args (see the `AtomicalOperation` doc comment for the
 * sub-type matrix). Consumers that want the refined label can inspect
 * args themselves; the parser only surfaces the raw opcode.
 */
export const ATOMICAL_OPERATION_LABELS: Record<AtomicalOperation, string> = {
  nft:     'NFT',
  ft:      'FT',
  dft:     'distributed FT',     // dft deploy; subsequent claims arrive as dmt
  dmt:     'distributed mint',   // mints a unit of a previously-deployed dft
  dat:     'data',
  mod:     'modify',
  evt:     'event',
  sl:      'seal',
  x:       'splat',              // util_atomicals.py: "extract - move atomical to 0'th output"
  y:       'split',              // FT-amount distribution across outputs per a CBOR map
  z:       'custom-color',       // is_custom_colored_operation predicate; no source-comment semantic
  unknown: 'unknown',
};

/**
 * Extracts the atomical operation from one witness element, with the same
 * placement and operation rules as `extractAtomicalEnvelope`.
 *
 * @param raw - The raw witness bytes.
 * @returns The operation string, or null if the element carries no atomical.
 */
export function extractAtomicalOperation(raw: Uint8Array): AtomicalOperation | null {
  try {
    return extractAtomicalEnvelope(raw)?.operation ?? null;
  } catch {
    return null;
  }
}

/**
 * Extracts the atomical operation from a witness array.
 *
 * @param witness - Array of hex-encoded witness elements.
 * @returns The operation, or null if no atomical found.
 */
export function extractAtomicalOperationFromWitness(witness: string[]): AtomicalOperation | null {
  for (const element of witness) {
    if (element.includes(ATOMICAL_MARK_HEX)) {
      const op = extractAtomicalOperation(hexToBytes(element));
      if (op !== null) {
        return op;
      }
    }
  }
  return null;
}

/**
 * The full extracted atomical envelope: operation + raw CBOR payload.
 */
export interface AtomicalEnvelope {
  operation: AtomicalOperation;
  payload: Uint8Array;
}

/**
 * Searches for the atomical mark in raw bytes and returns the position
 * immediately after the mark (i.e., where the operation pushdata starts).
 * Returns -1 if no mark is found.
 *
 * The mark must start before `raw.length - 5`, the bound of the reference
 * indexer's scan loop (`while n < script_entry_len - 5`).
 */
export function getNextAtomicalMark(raw: Uint8Array, startPosition: number): number {
  for (let i = startPosition; i < raw.length - 5 && i <= raw.length - ATOMICAL_MARK.length; i++) {
    let match = true;
    for (let j = 0; j < ATOMICAL_MARK.length; j++) {
      if (raw[i + j] !== ATOMICAL_MARK[j]) {
        match = false;
        break;
      }
    }
    if (match) {
      return i + ATOMICAL_MARK.length;
    }
  }
  return -1;
}

/**
 * The operation pushes the reference indexer knows, push-length byte
 * included, checked 3-letter first, then 2-letter, then 1-letter
 * (`parse_operation_from_script`, util_atomicals.py:1119-1170).
 */
const OPERATION_PUSHES: ReadonlyArray<readonly [AtomicalOperation, readonly number[]]> = [
  ['nft', [0x03, 0x6e, 0x66, 0x74]],
  ['dft', [0x03, 0x64, 0x66, 0x74]],
  ['mod', [0x03, 0x6d, 0x6f, 0x64]],
  ['evt', [0x03, 0x65, 0x76, 0x74]],
  ['dmt', [0x03, 0x64, 0x6d, 0x74]],
  ['dat', [0x03, 0x64, 0x61, 0x74]],
  ['ft',  [0x02, 0x66, 0x74]],
  ['sl',  [0x02, 0x73, 0x6c]],
  ['x',   [0x01, 0x78]],
  ['y',   [0x01, 0x79]],
  ['z',   [0x01, 0x7a]],
];

/**
 * Matches a known operation push at `n`. The reference requires at least one
 * byte after the push (`n + len < script_len`, strict).
 *
 * @returns The operation and the position after its push, or null for an
 *   unknown operation (the reference returns `None, None` and records nothing).
 */
function readOperation(raw: Uint8Array, n: number): [AtomicalOperation, number] | null {
  for (const [operation, bytes] of OPERATION_PUSHES) {
    if (n + bytes.length < raw.length && bytes.every((b, k) => raw[n + k] === b)) {
      return [operation, n + bytes.length];
    }
  }
  return null;
}

/**
 * Concatenates the data of every push up to OP_ENDIF or the end of the
 * script; any other opcode is skipped, the way the reference does
 * (`parse_atomicals_data_definition_operation`, util_atomicals.py:1098-1113).
 *
 * @throws when a push runs past the end of the script (the reference raises
 *   `ScriptError` there).
 */
function readPayload(raw: Uint8Array, n: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  while (n < raw.length) {
    const op = raw[n];
    n++;
    if (op === OP_ENDIF) {
      break;
    }
    if (op > OP_PUSHDATA4) {
      continue;
    }
    let length: number;
    if (op < OP_PUSHDATA1) {
      length = op;
    } else if (op === OP_PUSHDATA1) {
      if (n + 1 > raw.length) {
        throw new Error('Atomical payload: truncated OP_PUSHDATA1 length');
      }
      length = raw[n];
      n += 1;
    } else if (op === OP_PUSHDATA2) {
      if (n + 2 > raw.length) {
        throw new Error('Atomical payload: truncated OP_PUSHDATA2 length');
      }
      length = raw[n] | (raw[n + 1] << 8);
      n += 2;
    } else {
      if (n + 4 > raw.length) {
        throw new Error('Atomical payload: truncated OP_PUSHDATA4 length');
      }
      length = (raw[n] | (raw[n + 1] << 8) | (raw[n + 2] << 16)) + raw[n + 3] * 0x1000000;
      n += 4;
    }
    if (n + length > raw.length) {
      throw new Error('Atomical payload: push runs past the end of the script');
    }
    chunks.push(raw.subarray(n, n + length));
    n += length;
  }
  return concatUint8Arrays(chunks);
}

/**
 * Extracts the atomical envelope from one witness element the way the
 * reference indexer does (`parse_protocols_operations_from_witness_for_input`,
 * util_atomicals.py:1258-1290):
 *
 * - The element is a tapscript of at least 39 bytes that starts with a 32-byte
 *   push (`0x20 <pubkey>`); anything else is skipped.
 * - After the pubkey, the first OP_IF + push4 "atom" is the envelope. Only the
 *   first one counts: an unknown operation after it means no atomical in this
 *   element, the scan does not look for a second mark.
 * - The operation must be one of the known pushes (`OPERATION_PUSHES`).
 * - The payload is every push up to OP_ENDIF; other opcodes are skipped.
 *
 * Envelope layout:
 *   0x20 <32-byte pubkey> ... OP_IF
 *   <push4 "atom">
 *   <operation push>                e.g. 03 "dft"
 *   <payload pushes>                up to 520 bytes each
 *   OP_ENDIF (0x68)
 *
 * @throws when a payload push runs past the end of the element.
 */
export function extractAtomicalEnvelope(raw: Uint8Array): AtomicalEnvelope | null {
  if (raw.length < 39 || raw[0] !== 0x20) {
    return null;
  }
  const afterMark = getNextAtomicalMark(raw, 33);
  if (afterMark === -1) {
    return null;
  }
  const operation = readOperation(raw, afterMark);
  if (operation === null) {
    return null;
  }
  return { operation: operation[0], payload: readPayload(raw, operation[1]) };
}

/**
 * Extracts the full atomical envelope from a witness array.
 */
export function extractAtomicalEnvelopeFromWitness(witness: string[]): AtomicalEnvelope | null {
  for (const element of witness) {
    if (element.includes(ATOMICAL_MARK_HEX)) {
      const raw = hexToBytes(element);
      const envelope = extractAtomicalEnvelope(raw);
      if (envelope !== null) {
        return envelope;
      }
    }
  }
  return null;
}
