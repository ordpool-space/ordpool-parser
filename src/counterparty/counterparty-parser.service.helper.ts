import { Arc4 } from '../lib/arc4';
import { CBOR } from '../lib/cbor';
import { bigEndianBytesToNumber, concatUint8Arrays, hexToBytes } from '../lib/conversions';
import { OP_1NEGATE, OP_PUSHNUM_1, OP_PUSHNUM_10, OP_PUSHNUM_16, OP_PUSHNUM_2, OP_PUSHNUM_3, OP_RETURN } from '../lib/op-codes';
import { readInstruction, ScriptInstruction } from '../lib/reader';
import { parseScript } from '../lib/script';
import { CounterpartyEncoding, CounterpartyMessageType } from '../types/parsed-counterparty';
import { isListedMainnetBurn } from './counterparty-mainnet-burns';

// "CNTRPRTY" in ASCII (hex: 434e545250525459)
const CNTRPRTY_PREFIX = new Uint8Array([0x43, 0x4e, 0x54, 0x52, 0x50, 0x52, 0x54, 0x59]);

// Mainnet UNSPENDABLE address: 1CounterpartyXXXXXXXXXXXXXXXUWLpVr
// scriptpubkey is P2PKH: 76a914 + hash160(818895f3dc2c178629d3d2d8fa3ec4a3f8179821) + 88ac
// The address is hardcoded in counterparty-core/lib/config.py as UNSPENDABLE_MAINNET.
// Any tx output paying this scriptpubkey is a burn (proof-of-burn protocol, Jan-Feb 2014).
export const UNSPENDABLE_MAINNET_SCRIPTPUBKEY =
  '76a914818895f3dc2c178629d3d2d8fa3ec4a3f817982188ac';

// Mainnet burn window for XCP creation. Hardcoded in counterparty-core/lib/config.py
// as BURN_START_MAINNET and BURN_END_MAINNET. Outside this window, sends to
// UNSPENDABLE just lose BTC -- no XCP credit, and the indexer marks them invalid.
export const BURN_START_MAINNET = 278310; // Jan 2, 2014
export const BURN_END_MAINNET = 283810;   // Feb 5, 2014

/**
 * Extracted Counterparty message payload from a Bitcoin transaction.
 */
export interface CounterpartyPayload {
  encoding: CounterpartyEncoding;
  messageTypeId: number;
  messageType: CounterpartyMessageType;
  messageData: Uint8Array;
}

/**
 * Checks if decrypted bytes start with the CNTRPRTY prefix.
 */
function hasCntrprtyPrefix(decrypted: Uint8Array): boolean {
  if (decrypted.length < 8) {
    return false;
  }
  for (let i = 0; i < 8; i++) {
    if (decrypted[i] !== CNTRPRTY_PREFIX[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Type guard for parsed script elements: true if the element is pushdata (Uint8Array), not an opcode.
 */
function isData(el: number | Uint8Array): el is Uint8Array {
  return typeof el !== 'number';
}

// Mainnet activation of the short (1-byte) message-type-id encoding. Before
// this block every type id is 4-byte big-endian.
// Source: counterpartycore/protocol_changes.json -> short_tx_type_id.block_index
const SHORT_TX_TYPE_ID_BLOCK = 489956;

/**
 * Parses the message type ID and payload from a Counterparty data buffer
 * (the bytes after the CNTRPRTY prefix).
 *
 * Exact port of counterpartycore/lib/parser/messagetype.py `unpack`
 * (github.com/CounterpartyXCP/counterparty-core):
 *
 *   if len(packed_data) > 1:
 *       if protocol.enabled("short_tx_type_id", block_index):
 *           message_type_id = packed_data[0]           # 1-byte id
 *           if message_type_id > 0:
 *               return (message_type_id, packed_data[1:])
 *   if len(packed_data) > 4:                            # first byte 0, or
 *       message_type_id = uint32_be(packed_data[:4])   # short ids not yet enabled
 *       return (message_type_id, packed_data[4:])
 *   return (None, None)
 *
 * short_tx_type_id activates at mainnet block SHORT_TX_TYPE_ID_BLOCK; before it,
 * type ids are always 4-byte big-endian. protocol.enabled() treats a missing
 * block_index (mempool) as the current tip, i.e. enabled -- so an undefined
 * blockHeight here means "short ids enabled". A (None, None) return maps to null.
 */
function parseMessageTypeId(
  data: Uint8Array,
  blockHeight: number | undefined,
): { messageTypeId: number, messageData: Uint8Array } | null {

  const shortTypeEnabled = blockHeight === undefined || blockHeight >= SHORT_TX_TYPE_ID_BLOCK;

  if (data.length > 1 && shortTypeEnabled) {
    const id = data[0];
    if (id > 0) {
      return { messageTypeId: id, messageData: data.subarray(1) };
    }
    // id 0 falls through to the 4-byte read
  }

  if (data.length > 4) {
    // uint32 big-endian; >>> 0 keeps it unsigned to match struct.unpack(">I")
    const messageTypeId = bigEndianBytesToNumber(data.subarray(0, 4)) >>> 0;
    return { messageTypeId, messageData: data.subarray(4) };
  }

  return null;
}

/**
 * Maps a Counterparty message type ID to its human-readable name.
 *
 * Source: counterparty-core/counterpartycore/lib/messages/__init__.py
 * https://github.com/CounterpartyXCP/counterparty-core
 */
export function mapMessageType(id: number): CounterpartyMessageType {
  switch (id) {
    case 0: return 'send';                 // send1.py — classic send (4-byte ID encoding)
    case 2: return 'enhanced_send';        // versions/enhancedsend.py
    case 3: return 'mpma';                 // versions/mpma.py — Multi-Peer Multi-Asset
    case 4: return 'sweep';                // sweep.py
    case 10: return 'order';               // order.py
    case 11: return 'btcpay';              // btcpay.py
    case 12: return 'dispenser';           // dispenser.py
    case 13: return 'dispense';            // dispenser.py — DISPENSE_ID (auto-triggered)
    case 20: return 'issuance';            // issuance.py — standard issuance
    case 21: return 'issuance_subasset';   // issuance.py — SUBASSET_ID
    case 22: return 'issuance';            // issuance.py — LR_ISSUANCE_ID (lock/reset)
    case 23: return 'issuance_subasset';   // issuance.py — LR_SUBASSET_ID (lock/reset)
    case 30: return 'broadcast';           // broadcast.py
    case 40: return 'bet';                 // bet.py
    case 50: return 'dividend';            // dividend.py
    // 60 (burn.py ID) is deliberately absent: messagetype.py's `type_by_id`
    // has no entry for it, so a data message with type id 60 is "unknown".
    // A burn is classified by destination instead (tryDetectBurn), or, before
    // 333500, by the plaintext "CNTRPRTY\x00\x00\x00<ProofOfBurn" payload
    // (messagetype.py:86-91), which only the legacy parser reads.
    case 70: return 'cancel';              // cancel.py
    case 80: return 'rps';                 // rps.py
    case 81: return 'rps_resolve';         // rpsresolve.py
    case 90: return 'fairminter';          // fairminter.py
    case 91: return 'fairmint';            // fairmint.py
    case 100: return 'utxo';              // utxo.py — was the active utxo-message format from
                                           // Aug 27, 2024 (introduced) through Oct 30, 2024 (split
                                           // into attach 101 / detach 102). Real mainnet txs exist
                                           // in that 64-day window (e.g. 5c5496c4..., block 866,026).
                                           // Format: source|destination_utxo|asset|quantity (UTF-8,
                                           // pipe-separated). After Oct 30, 2024 the protocol uses
                                           // 101/102; pure UTXO moves (no message data) are tracked
                                           // statefully via the indexer's UTXO->asset ledger.
    case 101: return 'attach';             // attach.py
    case 102: return 'detach';             // detach.py
    case 110: return 'destroy';            // destroy.py
    default: return 'unknown';
  }
}

/**
 * Detects a Counterparty proof-of-burn transaction.
 *
 * NOTE: This is XCP CREATION, not generic asset destruction. The mechanism
 * that bootstrapped XCP supply: between blocks 278,310 and 283,810 (Jan 2 -
 * Feb 5, 2014, ~5,500 blocks), users sent BTC to a hardcoded unspendable
 * address and the protocol minted XCP for them at a time-decaying rate
 * (multiplier 1500 -> 1000). Total ~2,124 BTC burned, ~2.6M XCP created.
 * Generic token destruction is a different message type (110, 'destroy').
 *
 * Detection is by destination: a tx paying UNSPENDABLE_MAINNET
 * (1CounterpartyXXXXXXXXXXXXXXXUWLpVr) whose txid counterparty-core lists in
 * mainnet_burns.csv (see counterparty-mainnet-burns.ts). The
 * address is unspendable by construction -- its bytes encode the literal
 * string "Counterparty" so no private key exists. Anyone paying it is
 * doing this intentionally.
 *
 * Window-based early exit: if blockHeight is provided and outside the burn
 * window [278,310, 283,810], we skip the destination scan entirely. The
 * burn protocol is dead post-window -- counterparty-core's burn.py
 * validate() rejects with "too late". Skipping is the right behavior: a
 * 2026 send to UNSPENDABLE is just lost BTC, not a Counterparty event.
 * If blockHeight is undefined (mempool tx), we also skip -- modern unconfirmed
 * txs cannot land in a 2014 block.
 *
 * Maps to message_type_id 60 (burn.py ID = 60). The message data is empty:
 * burn.py compose() returns (source, [(destination, quantity)], None) -- the
 * third tuple element is the on-chain message, which is None.
 */
export function tryDetectBurn(
  txid: string,
  vout: { scriptpubkey: string }[],
  blockHeight: number | undefined
): CounterpartyPayload | null {
  // Early exit: outside the burn window (or unconfirmed). Skip the vout scan
  // entirely. This is correct (post-window sends to UNSPENDABLE earn 0 XCP and
  // are flagged invalid by the indexer) and fast (the common case for any
  // modern transaction).
  if (
    blockHeight === undefined
    || blockHeight < BURN_START_MAINNET
    || blockHeight > BURN_END_MAINNET
  ) {
    return null;
  }

  // Mainnet burns are hard-coded: burn.py credits only the txids listed in
  // mainnet_burns.csv and marks every other burn invalid (burn.py:141-152).
  // The list holds only first-output burns inside the window, so it also
  // covers the "destination is the first output" rule of the output parser.
  if (!isListedMainnetBurn(txid)) {
    return null;
  }

  for (const output of vout) {
    if (output.scriptpubkey === UNSPENDABLE_MAINNET_SCRIPTPUBKEY) {
      return {
        encoding: 'destination',
        messageTypeId: 60,
        messageType: 'burn',
        messageData: new Uint8Array(0),
      };
    }
  }
  return null;
}


// Opcodes the output parser matches on (Bitcoin script).
const OP_EQUAL = 0x87;          // 135
const OP_HASH160 = 0xa9;        // 169
const OP_CHECKSIG = 0xac;       // 172
const OP_CHECKMULTISIG = 0xae;  // 174

// Mainnet activation heights the output parser branches on.
// Source: counterparty-rs/src/indexer/config.rs `Heights` for Network::Mainnet
// (counterparty-core 1cad18a5843bdbb58070060deaf293ef8c7b92fe).
export const CP_MULTISIG_ADDRESSES_BLOCK = 333500;
export const CP_P2SH_ADDRESSES_BLOCK = 423888;
export const CP_SEGWIT_BLOCK = 557236;
// protocol_changes.json `p2sh_encoding` / `p2sh_disabled` (mainnet)
export const CP_P2SH_ENCODING_BLOCK = 585538;
export const CP_P2SH_DISABLED_BLOCK = 902000;
export const CP_TAPROOT_SUPPORT_BLOCK = 902000;
export const CP_CORRECT_TRANSACTION_FEE_BLOCK = 966200;

/**
 * True when a protocol change is active at this height. An undefined height
 * (unconfirmed tx) is above every activation height, like
 * `protocol.enabled()` treating a missing block index as the current tip.
 */
function enabledAt(activation: number, blockHeight: number | undefined): boolean {
  return blockHeight === undefined || blockHeight >= activation;
}

/**
 * One script instruction in rust-bitcoin's model: a data push (OP_0 is an
 * EMPTY push, not an opcode) or any other opcode (OP_PUSHNUM_1..16 and
 * OP_1NEGATE included).
 */
type Instruction = { push: Uint8Array } | { op: number };

/**
 * Splits a script into instructions, or null when a push runs past the end.
 * rust-bitcoin yields `Err` there and stops; no branch of `parse_vout`
 * accepts a script whose instructions end in `Err` (the segwit branch reads
 * only the first instruction, but its address derivation then fails).
 */
function instructions(script: Uint8Array): Instruction[] | null {
  const result: Instruction[] = [];
  let pointer = 0;
  while (pointer < script.length) {
    let ins: ScriptInstruction;
    try {
      ins = readInstruction(script, pointer);
    } catch {
      return null;
    }
    const isNumberOp = ins.opcode === OP_1NEGATE || (ins.opcode >= OP_PUSHNUM_1 && ins.opcode <= OP_PUSHNUM_16);
    result.push(ins.data !== null && !isNumberOp ? { push: ins.data } : { op: ins.opcode });
    pointer = ins.next;
  }
  return result;
}

function pushOf(i: Instruction | undefined): Uint8Array | null {
  return i !== undefined && 'push' in i ? i.push : null;
}

function isOp(i: Instruction | undefined, op: number): boolean {
  return i !== undefined && 'op' in i && i.op === op;
}

/** Output of one vout, as `ParseOutput` in bitcoin_client.rs. */
type VoutResult =
  | { kind: 'data', data: Uint8Array, encoding: CounterpartyEncoding }
  | { kind: 'destination', unspendable: boolean }
  | { kind: 'error' };

/**
 * Decrypts a data chunk that carries `[length][CNTRPRTY][payload...]`, as the
 * OP_CHECKSIG and OP_CHECKMULTISIG branches of `parse_vout` do. Returns the
 * payload after the prefix, an empty array when the declared length is
 * shorter than the prefix, or null when the prefix is absent (a destination).
 */
function decryptLengthPrefixedChunk(key: Uint8Array, encrypted: Uint8Array): Uint8Array | null {
  const bytes = new Arc4(key).processBytes(encrypted);
  if (bytes.length <= CNTRPRTY_PREFIX.length || !hasCntrprtyPrefix(bytes.subarray(1))) {
    return null;
  }
  const chunkLen = Math.min(bytes[0], bytes.length - 1);
  if (chunkLen < CNTRPRTY_PREFIX.length) {
    return new Uint8Array(0);
  }
  return bytes.slice(1 + CNTRPRTY_PREFIX.length, 1 + chunkLen);
}

/**
 * The data-carrying pubkeys of a bare multisig script, for the exact shapes
 * counterparty-core accepts (bitcoin_client.rs:271-333); null for any other
 * shape, which makes the whole transaction invalid.
 */
function multisigDataPubkeys(ins: Instruction[]): Uint8Array[] | null {
  const n = ins.length;
  const pk = (i: number) => pushOf(ins[i]);
  const allPush = (from: number, to: number) => {
    for (let i = from; i <= to; i++) {
      if (!pk(i)) {
        return false;
      }
    }
    return true;
  };

  if (n === 5) {
    // [push pk0, pk1, pk2, push pk3, CHECKMULTISIG] -> pk1, pk2
    if (allPush(0, 3)) {
      return [pk(1)!, pk(2)!];
    }
    // [OP_1|OP_2|OP_3, pk1, pk2, OP_2, CHECKMULTISIG] -> pk1, pk2
    if ((isOp(ins[0], OP_PUSHNUM_1) || isOp(ins[0], OP_PUSHNUM_2) || isOp(ins[0], OP_PUSHNUM_3)) &&
        allPush(1, 2) && isOp(ins[3], OP_PUSHNUM_2)) {
      return [pk(1)!, pk(2)!];
    }
    return null;
  }

  if (n === 6) {
    // [push pk0, pk1, pk2, pk3, push pk4, CHECKMULTISIG] -> pk1, pk2, pk3
    if (allPush(0, 4)) {
      return [pk(1)!, pk(2)!, pk(3)!];
    }
    // [OP_1|OP_2|OP_3, pk1, pk2, pk3, OP_3, CHECKMULTISIG] -> pk1, pk2, pk3
    if ((isOp(ins[0], OP_PUSHNUM_1) || isOp(ins[0], OP_PUSHNUM_2) || isOp(ins[0], OP_PUSHNUM_3)) &&
        allPush(1, 3) && isOp(ins[4], OP_PUSHNUM_3)) {
      return [pk(1)!, pk(2)!, pk(3)!];
    }
  }

  return null;
}

/**
 * Port of `parse_vout` (counterparty-rs/src/indexer/bitcoin_client.rs:150-470):
 * classifies one output as Counterparty data, a destination, or an error that
 * invalidates the whole transaction. Exported for the per-output tests.
 */
export function parseVout(
  scriptpubkey: string,
  key: Uint8Array,
  blockHeight: number | undefined,
): VoutResult {
  const script = hexToBytes(scriptpubkey);
  const ins = instructions(script);
  const last = ins && ins.length ? ins[ins.length - 1] : undefined;

  // OP_RETURN: exactly [OP_RETURN, push]. Anything else (a runestone's
  // OP_RETURN OP_PUSHNUM_13, two pushes, a bare OP_RETURN) is an error.
  if (script.length > 0 && script[0] === OP_RETURN) {
    const pb = ins && ins.length === 2 && isOp(ins[0], OP_RETURN) ? pushOf(ins[1]) : null;
    if (pb) {
      if (enabledAt(CP_TAPROOT_SUPPORT_BLOCK, blockHeight) && isAscii(pb, 'CNTRPRTY')) {
        return { kind: 'data', data: pb, encoding: 'p2tr' };
      }
      const bytes = new Arc4(key).processBytes(pb);
      if (hasCntrprtyPrefix(bytes)) {
        return { kind: 'data', data: bytes.slice(CNTRPRTY_PREFIX.length), encoding: 'opreturn' };
      }
    }
    return { kind: 'error' };
  }

  if (!ins) {
    return { kind: 'error' };
  }

  // OP_CHECKSIG: the third instruction (the hash of a P2PKH script) is either
  // encrypted data (pubkeyhash encoding) or the destination.
  if (isOp(last, OP_CHECKSIG)) {
    if (ins.length < 3) {
      return { kind: 'error' };
    }
    const third = ins[2];
    const pb = 'push' in third ? third.push : new Uint8Array([third.op === OP_PUSHNUM_1 ? 1 : third.op]);
    const data = decryptLengthPrefixedChunk(key, pb);
    if (data) {
      return { kind: 'data', data, encoding: 'pubkeyhash' };
    }
    return { kind: 'destination', unspendable: scriptpubkey === UNSPENDABLE_MAINNET_SCRIPTPUBKEY };
  }

  // OP_CHECKMULTISIG: data in every listed pubkey except the last, sign byte
  // and nonce byte stripped, decrypted as one chunk.
  if (isOp(last, OP_CHECKMULTISIG)) {
    const pubkeys = multisigDataPubkeys(ins);
    if (!pubkeys) {
      return { kind: 'error' };
    }
    const parts: Uint8Array[] = [];
    for (const pubkey of pubkeys.slice(0, -1)) {
      if (pubkey.length < 2) {
        return { kind: 'error' };
      }
      parts.push(pubkey.subarray(1, pubkey.length - 1));
    }
    const data = decryptLengthPrefixedChunk(key, concatUint8Arrays(parts));
    if (data) {
      return { kind: 'data', data, encoding: 'multisig' };
    }
    return { kind: 'destination', unspendable: false };
  }

  // P2SH: [OP_HASH160, push, OP_EQUAL], a destination once P2SH addresses are supported.
  const isP2sh = ins.length === 3 && isOp(ins[0], OP_HASH160) && pushOf(ins[1]) !== null && isOp(ins[2], OP_EQUAL);
  if (isP2sh && enabledAt(CP_P2SH_ADDRESSES_BLOCK, blockHeight)) {
    return { kind: 'destination', unspendable: false };
  }

  // Segwit: first instruction an empty push (witness v0); from taproot
  // support also an opcode whose name contains "OP_PUSHNUM_1", which is
  // OP_PUSHNUM_1 and OP_PUSHNUM_10 to OP_PUSHNUM_16 (`is_valid_segwit_script`
  // matches on the Debug string). The output must then convert to an address.
  const first = ins[0];
  const emptyPush = first !== undefined && 'push' in first && first.push.length === 0;
  const pushnum1 = first !== undefined && 'op' in first &&
    (first.op === OP_PUSHNUM_1 || (first.op >= OP_PUSHNUM_10 && first.op <= OP_PUSHNUM_16));
  const taproot = enabledAt(CP_TAPROOT_SUPPORT_BLOCK, blockHeight);
  if ((enabledAt(CP_SEGWIT_BLOCK, blockHeight) && emptyPush) || (taproot && (emptyPush || pushnum1))) {
    return segwitAddressDerivable(script, taproot)
      ? { kind: 'destination', unspendable: false }
      : { kind: 'error' };
  }

  return { kind: 'error' };
}

/**
 * rust-bitcoin `Script::is_witness_program`: a version opcode (OP_0 or
 * OP_PUSHNUM_1..16) followed by one direct push of 2 to 40 bytes that ends
 * the script.
 */
function isWitnessProgram(script: Uint8Array): boolean {
  if (script.length < 4 || script.length > 42) {
    return false;
  }
  const version = script[0];
  const push = script[1];
  return (version === 0x00 || (version >= OP_PUSHNUM_1 && version <= OP_PUSHNUM_16)) &&
    push >= 2 && push <= 40 && script.length - 2 === push;
}

/**
 * Whether the segwit branch of `parse_vout` gets an address for this output
 * instead of an `Err` (utils.rs `script_to_address` / `script_to_address_legacy`).
 * From taproot support: `Address::from_script`, which for a script starting
 * with OP_0 or OP_PUSHNUM_n needs a witness program, v0 of 20 or 32 bytes.
 * Before: a witness program of at least 22 bytes (the legacy path truncates
 * the program to 20 bytes, so its length is not checked).
 */
function segwitAddressDerivable(script: Uint8Array, taproot: boolean): boolean {
  if (!isWitnessProgram(script)) {
    return false;
  }
  if (taproot) {
    const programLength = script.length - 2;
    return script[0] !== 0x00 || programLength === 20 || programLength === 32;
  }
  return script.length >= 22;
}

function isAscii(bytes: Uint8Array, expected: string): boolean {
  if (bytes.length !== expected.length) {
    return false;
  }
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== expected.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts Counterparty data from a transaction's outputs: a port of the
 * output loop of `parse_transaction` (bitcoin_client.rs:760-905) plus the
 * message-type read of `get_tx_info_new` / `messagetype.py`.
 *
 * - Outputs are read in order. Destinations come first; data outputs append
 *   their payload; the first destination AFTER data ends the message
 *   (`outputs_parsed`, or `break` before `correct_transaction_fee`), so data
 *   in a later output is never spliced in.
 * - Any output that is not one of the recognised shapes (an OP_RETURN that
 *   does not decrypt to the prefix, a multisig outside the pattern list, a
 *   P2PK script, a segwit output before 557236, ...) makes the whole
 *   transaction not a Counterparty transaction.
 * - The literal "CNTRPRTY" OP_RETURN of a taproot reveal (from 902000) pulls
 *   the payload from the first input's witness envelope.
 *
 * Before 333500 counterparty-core uses its legacy parser (plaintext data,
 * gettxinfolegacy.py), which is not modelled; this port runs at every height.
 * P2SH data encoding (585538 to 901999, payload in the input scriptSigs) is
 * not modelled either: inside that window the 4 bytes "P2SH" are read as
 * message data.
 */
export function parseCounterpartyOutputs(
  transaction: {
    vin: { txid: string, scriptsig?: string, witness?: string[] }[],
    vout: { scriptpubkey: string }[],
  },
  blockHeight: number | undefined,
): CounterpartyPayload | null {

  if (!transaction.vin.length) {
    return null;
  }

  // Only OP_RETURN, OP_CHECKSIG and OP_CHECKMULTISIG outputs can carry data;
  // a transaction without one has no message (most of today's transactions).
  if (!transaction.vout.some(v =>
    v.scriptpubkey.startsWith('6a') || v.scriptpubkey.endsWith('ac') || v.scriptpubkey.endsWith('ae'))) {
    return null;
  }

  // ARC4 key: the first input's prevout txid in display order (esplora's
  // `vin[0].txid`); bitcoin_client.rs reverses the internal byte order to get it.
  const key = hexToBytes(transaction.vin[0].txid);

  const chunks: Uint8Array[] = [];
  let encoding: CounterpartyEncoding | undefined;
  let destinationIsUnspendableOnly = false;
  let destinationCount = 0;

  for (const vout of transaction.vout) {
    const result = parseVout(vout.scriptpubkey, key, blockHeight);

    if (result.kind === 'error') {
      return null;
    }

    const hasData = chunks.length > 0;

    if (result.kind === 'destination') {
      if (!hasData && !(destinationCount === 1 && destinationIsUnspendableOnly)) {
        destinationCount++;
        destinationIsUnspendableOnly = destinationCount === 1 && result.unspendable;
        continue;
      }
      // First destination after the data (or after the lone UNSPENDABLE
      // destination): the message ends here.
      break;
    }

    // Data output.
    if (enabledAt(CP_TAPROOT_SUPPORT_BLOCK, blockHeight) && isAscii(result.data, 'CNTRPRTY') &&
        transaction.vin[0].witness?.length === 3) {
      const fromWitness = extractDataFromWitness(transaction.vin[0].witness[1]);
      if (fromWitness === null) {
        return null;
      }
      if (fromWitness.length > 0) {
        chunks.push(fromWitness);
        encoding = encoding ?? 'p2tr';
      }
      continue;
    }

    chunks.push(result.data);
    encoding = encoding ?? result.encoding;
  }

  let data = concatUint8Arrays(chunks);

  // P2SH encoding: the outputs carry only the 4 bytes "P2SH", the message
  // sits in the input scriptSigs (gettxinfo.py `get_tx_info_new`, active
  // from p2sh_encoding until p2sh_disabled).
  if (encoding !== undefined && isAscii(data, 'P2SH') &&
      enabledAt(CP_P2SH_ENCODING_BLOCK, blockHeight) && !enabledAt(CP_P2SH_DISABLED_BLOCK, blockHeight)) {
    const fromInputs = dataFromP2shInputs(transaction.vin);
    if (fromInputs === null) {
      return null;
    }
    data = fromInputs;
    encoding = 'p2sh';
  }

  if (data.length === 0 || encoding === undefined) {
    return null;
  }

  // messagetype.py strips a (second) prefix before unpacking.
  if (hasCntrprtyPrefix(data)) {
    data = data.subarray(CNTRPRTY_PREFIX.length);
  }

  const parsed = parseMessageTypeId(data, blockHeight);
  if (!parsed) {
    return null;
  }

  return {
    encoding,
    messageTypeId: parsed.messageTypeId,
    messageType: mapMessageType(parsed.messageTypeId),
    messageData: parsed.messageData,
  };
}

/**
 * Port of `extract_data_from_witness` (bitcoin_client.rs:472-705). Returns the
 * message bytes (type id first), or null where the reference returns `Err`,
 * which invalidates the whole transaction.
 *
 * Two envelope formats exist:
 * 1. Generic: OP_FALSE OP_IF <data chunks> OP_ENDIF <pubkey> OP_CHECKSIG.
 *    The data is every push between OP_IF and the last three instructions.
 * 2. ord: OP_FALSE OP_IF "ord" [7] "xcp" [1] <mime> [5] <metadata>... [0] <description>... OP_ENDIF <pubkey> OP_CHECKSIG.
 *    The metadata is a CBOR array `[type_id, ...fields]`; the node appends
 *    the mime type and the description to the remaining fields and
 *    re-encodes them as CBOR. The CBOR map form with an "xcp" key (from
 *    971700, `ordinals_metadata_support`) is not modelled.
 */
function extractDataFromWitness(scriptHex: string): Uint8Array | null {
  let elements: Array<number | Uint8Array>;
  try {
    elements = parseScript(hexToBytes(scriptHex));
  } catch {
    return null;
  }

  // Envelope: OP_FALSE(0x00) OP_IF(0x63) ... OP_CHECKSIG(0xac)
  if (elements.length < 5 ||
      elements[0] !== 0x00 || elements[1] !== 0x63 ||
      elements[elements.length - 1] !== 0xac) {
    return null;
  }

  const isOrd = elements.length >= 7 &&
    isPushString(elements[2], 'ord') &&
    isSingleBytePush(elements[3], 7);

  if (!isOrd) {
    const dataChunks: Uint8Array[] = [];
    for (let i = 2; i < elements.length - 3; i++) {
      const el = elements[i];
      if (isData(el)) {
        dataChunks.push(el);
      }
    }
    return concatUint8Arrays(dataChunks);
  }

  return extractOrdEnvelopeData(elements);
}

/**
 * Checks if a parsed script element is pushdata matching the given ASCII string.
 */
function isPushString(el: number | Uint8Array, expected: string): boolean {
  return isData(el) && isAscii(el, expected);
}

/**
 * Checks if a parsed script element is a single-byte push with the given value.
 */
function isSingleBytePush(el: number | Uint8Array, value: number): boolean {
  return isData(el) && el.length === 1 && el[0] === value;
}

/**
 * The ord envelope branch of `extract_data_from_witness`.
 * Returns `[type_id as u8] ++ CBOR(fields ++ [mime] ++ [description?])`, or null on `Err`.
 */
function extractOrdEnvelopeData(elements: Array<number | Uint8Array>): Uint8Array | null {
  // elements layout: [OP_FALSE, OP_IF, "ord", [7], "xcp", [1], <mime>, ...tags..., OP_ENDIF, <pk>, OP_CHECKSIG]

  // mime type at elements[6]; invalid UTF-8 or a non-push gives ""
  let mimeType = '';
  if (elements.length > 6 && isData(elements[6])) {
    try {
      mimeType = new TextDecoder('utf-8', { fatal: true }).decode(elements[6]);
    } catch {
      mimeType = '';
    }
  }

  // From elements[7]: tag 5 starts the metadata, an empty push / [0] / OP_0
  // starts the description.
  const metadataChunks: Uint8Array[] = [];
  const descriptionChunks: Uint8Array[] = [];
  let currentSection: 'none' | 'metadata' | 'description' = 'none';

  // Stop before last 3 elements (OP_ENDIF + pubkey + OP_CHECKSIG)
  for (let i = 7; i < elements.length - 3; i++) {
    const el = elements[i];

    if (isData(el)) {
      if (el.length === 1 && el[0] === 5) {
        currentSection = 'metadata';
        continue;
      }
      if ((el.length === 1 && el[0] === 0) || el.length === 0) {
        currentSection = 'description';
        continue;
      }
    } else if (el === 0x00) {
      // OP_0 / OP_FALSE -- description separator
      currentSection = 'description';
      continue;
    }

    if (currentSection !== 'none' && isData(el)) {
      if (currentSection === 'metadata') {
        metadataChunks.push(el);
      } else {
        descriptionChunks.push(el);
      }
    }
  }

  if (metadataChunks.length === 0) {
    return null;
  }

  let decoded: unknown;
  try {
    // strictUtf8: counterparty-core decodes with serde_cbor into
    // Value::Text(String) (counterparty-rs/src/indexer/bitcoin_client.rs),
    // so invalid UTF-8 takes the Err branch.
    decoded = CBOR.decode(concatUint8Arrays(metadataChunks), undefined, undefined, false, false, true);
  } catch {
    return null;
  }

  if (!Array.isArray(decoded) || decoded.length === 0) {
    return null;
  }

  // `Value::Integer(id) => id as u8`; any other CBOR value is an `Err`.
  const typeId = decoded[0];
  if (typeof typeId !== 'number' || !Number.isInteger(typeId)) {
    return null;
  }

  const remaining = decoded.slice(1);
  remaining.push(mimeType);
  if (descriptionChunks.length > 0) {
    remaining.push(concatUint8Arrays(descriptionChunks));
  }

  let reEncoded: Uint8Array;
  try {
    reEncoded = new Uint8Array(CBOR.encode(remaining));
  } catch {
    return null;
  }

  return concatUint8Arrays([new Uint8Array([typeId & 0xff]), reEncoded]);
}

// Opcodes of the P2SH data redeem script.
const OP_DROP = 0x75;
const OP_DEPTH = 0x74;
const OP_CHECKSIGVERIFY = 0xad;
const OP_CHECKMULTISIGVERIFY = 0xaf;
const OP_PUSHDATA1 = 0x4c;
const OP_PUSHDATA2 = 0x4d;
const OP_PUSHDATA4 = 0x4e;
const OP_PUSHNUM_15 = 0x5f;

/** Python `bytes[i]`: raises IndexError past the end (no negative index is formed here). */
function at(bytes: Uint8Array, i: number): number {
  if (i < 0 || i >= bytes.length) {
    throw new Error('index out of range');
  }
  return bytes[i];
}

/**
 * Port of `decode_data_push` (p2sh.py:43-59). Python slicing clamps, so a
 * push longer than the script yields a short chunk instead of an error; a
 * non-push opcode yields an empty chunk and does not advance.
 */
function decodeDataPush(arr: Uint8Array, pos: number): [number, Uint8Array] {
  let pushlen = 0;
  const opcode = at(arr, pos);
  if (opcode > 0 && opcode < OP_PUSHDATA1) {
    pushlen = opcode;
    pos += 1;
  } else if (opcode === OP_PUSHDATA1) {
    pushlen = at(arr, pos + 1);
    pos += 2;
  } else if (opcode === OP_PUSHDATA2) {
    const b = arr.subarray(pos + 1, pos + 3);
    if (b.length !== 2) {
      throw new Error('struct.error');
    }
    pushlen = b[0] | (b[1] << 8);
    pos += 3;
  } else if (opcode === OP_PUSHDATA4) {
    const b = arr.subarray(pos + 1, pos + 5);
    if (b.length !== 4) {
      throw new Error('struct.error');
    }
    pushlen = (b[0] | (b[1] << 8) | (b[2] << 16)) + b[3] * 0x1000000;
    pos += 5;
  }
  return [pos + pushlen, arr.slice(pos, pos + pushlen)];
}

/**
 * Port of `decode_data_redeem_script` (p2sh.py:62-168), reduced to what the
 * message needs: whether the redeem script is valid, and the data push it
 * starts with. Any exception inside the generic branch makes the script
 * invalid, as the reference's broad `except` does.
 */
function decodeDataRedeemScript(redeemScript: Uint8Array): { valid: boolean, data: Uint8Array } {
  const len = redeemScript.length;
  const empty = new Uint8Array(0);

  // OP_DROP [push] [33-byte pubkey] OP_CHECKSIGVERIFY [n] OP_DROP OP_DEPTH 0 OP_EQUAL
  if (len === 41 && redeemScript[0] === OP_DROP && redeemScript[35] === OP_CHECKSIGVERIFY &&
      redeemScript[37] === OP_DROP && redeemScript[38] === OP_DEPTH && redeemScript[39] === 0x00 &&
      redeemScript[40] === OP_EQUAL) {
    return { valid: true, data: empty };
  }
  // OP_DROP {arbitrary multisig script} [n] OP_DROP OP_DEPTH 0 OP_EQUAL
  if (len > 41 && redeemScript[0] === OP_DROP && redeemScript[len - 4] === OP_DROP &&
      redeemScript[len - 3] === OP_DEPTH && redeemScript[len - 2] === 0x00 && redeemScript[len - 1] === OP_EQUAL) {
    return { valid: true, data: empty };
  }

  try {
    const first = at(redeemScript, 0);
    if (!((first > 0 && first < OP_PUSHDATA1) || first === OP_PUSHDATA1 || first === OP_PUSHDATA2 || first === OP_PUSHDATA4)) {
      return { valid: false, data: empty };
    }
    const [afterData, foundData] = decodeDataPush(redeemScript, 0);
    let pos = afterData;
    if (at(redeemScript, pos) !== OP_DROP) {
      return { valid: false, data: foundData };
    }
    pos += 1;
    let validSig: boolean;
    const opcode = at(redeemScript, pos);
    if (opcode >= OP_PUSHNUM_2 && opcode <= OP_PUSHNUM_15) {
      // Multisig: pubkeys until the next byte is OP_<number of pubkeys so far>.
      pos += 1;
      let numSigs = 0;
      for (;;) {
        [pos] = decodeDataPush(redeemScript, pos);
        numSigs += 1;
        if (at(redeemScript, pos) - OP_PUSHNUM_1 + 1 === numSigs) {
          break;
        }
        // The reference loops without bound when that byte never matches;
        // no script holds more pubkeys than it has bytes.
        if (numSigs > len) {
          return { valid: false, data: foundData };
        }
      }
      pos += 1;
      validSig = at(redeemScript, pos) === OP_CHECKMULTISIGVERIFY;
    } else {
      // P2PKH: one pubkey push.
      [pos] = decodeDataPush(redeemScript, pos);
      validSig = at(redeemScript, pos) === OP_CHECKSIGVERIFY;
    }
    pos += 1;

    if (!validSig) {
      return { valid: false, data: foundData };
    }
    let uniqueOffsetLength = 0;
    for (let i = pos + 1; i < len; i++) {
      if (redeemScript[i] === OP_DROP) {
        uniqueOffsetLength = i - pos - 1;
        break;
      }
    }
    const valid =
      at(redeemScript, pos + 1 + uniqueOffsetLength) === OP_DROP &&
      at(redeemScript, pos + 2 + uniqueOffsetLength) === OP_DEPTH &&
      at(redeemScript, pos + 3 + uniqueOffsetLength) === 0x00 &&
      at(redeemScript, pos + 4 + uniqueOffsetLength) === OP_EQUAL;
    return { valid, data: foundData };
  } catch {
    return { valid: false, data: empty };
  }
}

/**
 * Port of `get_transaction_source_from_p2sh` (gettxinfo.py:392-430) and
 * `decode_p2sh_input` (p2sh.py:171-200), data half only. For every input the
 * last scriptSig instruction is the redeem script; a valid one yields the
 * data push it starts with, which is empty (no data in this input) or begins
 * with "CNTRPRTY" (stripped). Returns the concatenated message, or null where
 * the reference raises: "unrecognised P2SH output", an undecodable or empty
 * scriptSig (`script_to_asm` error, `asm[-1]` on an empty list).
 */
function dataFromP2shInputs(vin: { scriptsig?: string }[]): Uint8Array | null {
  const parts: Uint8Array[] = [];
  for (const input of vin) {
    const ins = instructions(hexToBytes(input.scriptsig ?? ''));
    if (ins === null || ins.length === 0) {
      return null;
    }
    const last = ins[ins.length - 1];
    const redeemScript = 'push' in last ? last.push : new Uint8Array([last.op]);
    const { valid, data } = decodeDataRedeemScript(redeemScript);
    if (!valid || data.length === 0) {
      continue;
    }
    if (!hasCntrprtyPrefix(data)) {
      return null;
    }
    parts.push(data.subarray(CNTRPRTY_PREFIX.length));
  }
  return concatUint8Arrays(parts);
}
