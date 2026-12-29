import {
  OPS_BY_NAME, OP_0, OP_1NEGATE, OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4, OP_PUSHNUM_1, OP_PUSHNUM_16, OP_RESERVED, OP_RETURN,
} from './op-codes';

/**
 * Script checks that answer exactly as Bitcoin Core v30.2 does. Each function
 * names the Core function it follows.
 *
 * Input is hex, as in the Esplora fields `scriptpubkey`, `scriptsig` and
 * `witness`. The checks run over every transaction of a block, so they read
 * single bytes out of the hex string and jump over push data instead of
 * converting or copying it.
 */

/** Core's names for the output types: `GetTxnOutputType`, src/script/solver.cpp */
export type CoreScriptType =
  | 'nonstandard'
  | 'anchor'
  | 'pubkey'
  | 'pubkeyhash'
  | 'scripthash'
  | 'multisig'
  | 'nulldata'
  | 'witness_v0_keyhash'
  | 'witness_v0_scripthash'
  | 'witness_v1_taproot'
  | 'witness_unknown';

/** `m` of `n` keys have to sign a multisig script. */
export type SolvedScript =
  | { type: 'multisig'; m: number; n: number }
  | { type: Exclude<CoreScriptType, 'multisig'> };

const { OP_DUP, OP_EQUAL, OP_EQUALVERIFY, OP_HASH160, OP_CHECKSIG, OP_CHECKMULTISIG } = OPS_BY_NAME;

// src/script/script.h
const MAX_SCRIPT_ELEMENT_SIZE = 520;
const MAX_PUBKEYS_PER_MULTISIG = 20;
const MAX_SCRIPT_SIZE = 10_000;
const MAX_STACK_SIZE = 1_000;
const ANNEX_TAG = 0x50;

// src/script/interpreter.h
const TAPROOT_LEAF_MASK = 0xfe;
const TAPROOT_LEAF_TAPSCRIPT = 0xc0;

// src/policy/policy.h
const MAX_STANDARD_P2WSH_SCRIPT_SIZE = 3_600;
const MAX_STANDARD_P2WSH_STACK_ITEMS = 100;
const MAX_STANDARD_P2WSH_STACK_ITEM_SIZE = 80;
const MAX_STANDARD_TAPSCRIPT_STACK_ITEM_SIZE = 80;

/** Value of one hex digit, given as its char code. 0x30 to 0x39 are '0' to '9', `| 0x20` turns 'A' to 'F' into 'a' to 'f' (0x61 to 0x66). */
function hexDigit(charCode: number): number {
  return charCode <= 0x39 ? charCode - 0x30 : (charCode | 0x20) - 0x57;
}

function byteAt(hex: string, index: number): number {
  return hexDigit(hex.charCodeAt(index * 2)) * 16 + hexDigit(hex.charCodeAt(index * 2 + 1));
}

function byteLength(hex: string): number {
  return Math.floor(hex.length / 2);
}

/**
 * Walks through a script one instruction at a time.
 * Follows `GetScriptOp`, src/script/script.cpp
 */
export class ScriptWalker {
  readonly length: number;
  opcode = -1;
  /** Start and size of the push data, in bytes. The size is 0 when the instruction pushes no data. */
  dataStart = 0;
  dataSize = 0;

  constructor(readonly hex: string, public position = 0) {
    this.length = byteLength(hex);
  }

  atEnd(): boolean {
    return this.position >= this.length;
  }

  /** Reads the next instruction. False at the end of the script and for a push that runs past it. */
  next(): boolean {
    this.opcode = -1;
    this.dataSize = 0;
    if (this.atEnd()) {
      return false;
    }

    const opcode = byteAt(this.hex, this.position);
    let dataStart = this.position + 1;
    let dataSize = 0;

    if (opcode < OP_PUSHDATA1) {
      dataSize = opcode;
    } else if (opcode <= OP_PUSHDATA4) {
      const sizeBytes = opcode === OP_PUSHDATA1 ? 1 : opcode === OP_PUSHDATA2 ? 2 : 4;
      if (dataStart + sizeBytes > this.length) {
        return false;
      }
      // little endian; multiplied instead of shifted, because a shift turns sizes from 2^31 on negative
      for (let i = sizeBytes - 1; i >= 0; i--) {
        dataSize = dataSize * 256 + byteAt(this.hex, dataStart + i);
      }
      dataStart += sizeBytes;
    }

    // Text that is not hex can yield a negative size. The walker only ever moves forward, so it always ends.
    if (dataSize < 0 || dataStart + dataSize > this.length) {
      return false;
    }

    this.opcode = opcode;
    this.dataStart = dataStart;
    this.dataSize = dataSize;
    this.position = dataStart + dataSize;
    return true;
  }
}

function isPushOnlyFrom(script: string, start: number): boolean {
  const walker = new ScriptWalker(script, start);
  while (!walker.atEnd()) {
    if (!walker.next() || walker.opcode > OP_PUSHNUM_16) {
      return false;
    }
  }
  return true;
}

/**
 * True if the script only pushes data. An empty script is push only.
 *
 * OP_RESERVED counts as a push, as in Core, although executing it fails. A push
 * that runs past the end of the script makes the answer false.
 *
 * Follows `CScript::IsPushOnly`, src/script/script.cpp
 */
export function isPushOnly(script: string): boolean {
  return isPushOnlyFrom(script, 0);
}

/** Follows `CPubKey::ValidSize`, src/pubkey.h. 06 and 07 mark the hybrid form of an uncompressed key. */
function isPubkeySize(header: number, size: number): boolean {
  return size === 33 ? header === 0x02 || header === 0x03
    : size === 65 && (header === 0x04 || header === 0x06 || header === 0x07);
}

/** <pubkey> OP_CHECKSIG. Follows `MatchPayToPubkey`, src/script/solver.cpp */
function isPayToPubkey(script: string, length: number): boolean {
  const keySize = length - 2;
  return (keySize === 33 || keySize === 65)
    && byteAt(script, 0) === keySize
    && byteAt(script, length - 1) === OP_CHECKSIG
    && isPubkeySize(byteAt(script, 1), keySize);
}

/** OP_DUP OP_HASH160 <20 bytes> OP_EQUALVERIFY OP_CHECKSIG. Follows `MatchPayToPubkeyHash`, src/script/solver.cpp */
function isPayToPubkeyHash(script: string, length: number): boolean {
  return length === 25
    && byteAt(script, 0) === OP_DUP
    && byteAt(script, 1) === OP_HASH160
    && byteAt(script, 2) === 20
    && byteAt(script, 23) === OP_EQUALVERIFY
    && byteAt(script, 24) === OP_CHECKSIG;
}

/** OP_HASH160 <20 bytes> OP_EQUAL. Follows `CScript::IsPayToScriptHash`, src/script/script.cpp */
function isPayToScriptHash(script: string): boolean {
  return byteLength(script) === 23
    && byteAt(script, 0) === OP_HASH160
    && byteAt(script, 1) === 20
    && byteAt(script, 22) === OP_EQUAL;
}

/** OP_1 <4e73>. Follows `CScript::IsPayToAnchor`, src/script/script.cpp */
function isPayToAnchor(script: string): boolean {
  return byteLength(script) === 4
    && byteAt(script, 0) === OP_PUSHNUM_1
    && byteAt(script, 1) === 2
    && byteAt(script, 2) === 0x4e
    && byteAt(script, 3) === 0x73;
}

/**
 * A version (OP_0 or OP_1 to OP_16) followed by one direct push of 2 to 40 bytes.
 * Follows `CScript::IsWitnessProgram`, src/script/script.cpp
 */
function getWitnessProgram(script: string): { version: number; size: number } | null {
  const length = byteLength(script);
  if (length < 4 || length > 42) {
    return null;
  }
  const opcode = byteAt(script, 0);
  if (opcode !== OP_0 && (opcode < OP_PUSHNUM_1 || opcode > OP_PUSHNUM_16)) {
    return null;
  }
  const size = byteAt(script, 1);
  if (size + 2 !== length) {
    return null;
  }
  return { version: opcode === OP_0 ? 0 : opcode - OP_PUSHNUM_1 + 1, size };
}

/**
 * The number of required signatures or of keys, or null if the instruction is
 * no such number in its shortest form.
 *
 * OP_1 to OP_16 are the only short form of 1 to 16. 17 to 20 have no opcode of
 * their own, their short form is a direct push of one byte.
 *
 * Follows `GetScriptNumber`, src/script/solver.cpp, for the range 1 to 20.
 */
function readKeyCount(walker: ScriptWalker): number | null {
  if (walker.opcode >= OP_PUSHNUM_1 && walker.opcode <= OP_PUSHNUM_16) {
    return walker.opcode - OP_PUSHNUM_1 + 1;
  }
  if (walker.opcode === 1) {
    const value = byteAt(walker.hex, walker.dataStart);
    return value > 16 && value <= MAX_PUBKEYS_PER_MULTISIG ? value : null;
  }
  return null;
}

/** <m> <pubkey>... <n> OP_CHECKMULTISIG. Follows `MatchMultisig`, src/script/solver.cpp */
function matchMultisig(script: string, length: number): { m: number; n: number } | null {
  if (length === 0 || byteAt(script, length - 1) !== OP_CHECKMULTISIG) {
    return null;
  }

  const walker = new ScriptWalker(script);
  const m = walker.next() ? readKeyCount(walker) : null;
  if (m === null) {
    return null;
  }

  let keys = 0;
  while (walker.next() && isPubkeySize(byteAt(script, walker.dataStart), walker.dataSize)) {
    keys++;
  }

  // The loop stops at the instruction behind the last key, which has to be n.
  const n = readKeyCount(walker);
  if (n === null || n < m || n !== keys || walker.position + 1 !== length) {
    return null;
  }
  return { m, n };
}

/**
 * The type of a scriptPubKey, or of a redeem or witness script.
 *
 * This is the type only. The limits a type has to keep to be relayed (at most 3
 * keys in a multisig, the size of an OP_RETURN) are in `IsStandard`,
 * src/policy/policy.cpp, and are not checked here.
 *
 * Witness programs are matched before everything else that could end in the same
 * byte, so a future witness version stays `witness_unknown` when its last byte
 * happens to be OP_CHECKSIG or OP_CHECKMULTISIG.
 *
 * Follows `Solver`, src/script/solver.cpp
 */
export function solveScript(scriptPubKey: string): SolvedScript {
  if (isPayToScriptHash(scriptPubKey)) {
    return { type: 'scripthash' };
  }

  const program = getWitnessProgram(scriptPubKey);
  if (program) {
    if (program.version === 0) {
      return { type: program.size === 20 ? 'witness_v0_keyhash' : program.size === 32 ? 'witness_v0_scripthash' : 'nonstandard' };
    }
    if (program.version === 1 && program.size === 32) {
      return { type: 'witness_v1_taproot' };
    }
    return { type: isPayToAnchor(scriptPubKey) ? 'anchor' : 'witness_unknown' };
  }

  const length = byteLength(scriptPubKey);
  if (length >= 1 && byteAt(scriptPubKey, 0) === OP_RETURN && isPushOnlyFrom(scriptPubKey, 1)) {
    return { type: 'nulldata' };
  }
  if (isPayToPubkey(scriptPubKey, length)) {
    return { type: 'pubkey' };
  }
  if (isPayToPubkeyHash(scriptPubKey, length)) {
    return { type: 'pubkeyhash' };
  }

  const multisig = matchMultisig(scriptPubKey, length);
  return multisig ? { type: 'multisig', ...multisig } : { type: 'nonstandard' };
}

/**
 * The element that is on top of the stack after a push only scriptSig ran. For
 * a P2SH input this is the redeem script.
 *
 * An empty string is an empty element (OP_0). null means there is no element:
 * the script is empty, is not push only, or Core fails to execute it
 * (OP_RESERVED, a push past the end, an element or a script over the size
 * limit, too many elements).
 *
 * Follows `EvalScript`, src/script/interpreter.cpp, for push only scripts. P2SH
 * spends have to be push only by consensus (`VerifyScript`, same file).
 */
export function getRedeemScript(scriptSig: string): string | null {
  const walker = new ScriptWalker(scriptSig);
  if (walker.length > MAX_SCRIPT_SIZE) {
    return null;
  }

  let elements = 0;
  while (!walker.atEnd()) {
    if (!walker.next()
      || walker.opcode > OP_PUSHNUM_16
      || walker.opcode === OP_RESERVED
      || walker.dataSize > MAX_SCRIPT_ELEMENT_SIZE
      || ++elements > MAX_STACK_SIZE) {
      return null;
    }
  }

  if (elements === 0) {
    return null;
  }
  if (walker.opcode === OP_1NEGATE) {
    return '81'; // -1 as a script number: 1 with the sign bit set
  }
  if (walker.opcode >= OP_PUSHNUM_1) {
    return (walker.opcode - OP_PUSHNUM_1 + 1).toString(16).padStart(2, '0');
  }
  return scriptSig.slice(walker.dataStart * 2, (walker.dataStart + walker.dataSize) * 2);
}

/** Follows `IsOpSuccess`, src/script/script.cpp */
function isOpSuccess(opcode: number): boolean {
  return opcode === 80 || opcode === 98
    || (opcode >= 126 && opcode <= 129)
    || (opcode >= 131 && opcode <= 134)
    || (opcode >= 137 && opcode <= 138)
    || (opcode >= 141 && opcode <= 142)
    || (opcode >= 149 && opcode <= 153)
    || (opcode >= 187 && opcode <= 254);
}

/**
 * True if a tapscript (leaf version 0xc0) contains an OP_SUCCESS opcode, which
 * makes it spendable by anyone and nonstandard.
 *
 * The first one counts even if the script is broken behind it. A push that runs
 * past the end stops the search. Bytes inside a push are data, never opcodes.
 *
 * Follows the loop in `ExecuteWitnessScript`, src/script/interpreter.cpp
 */
export function hasOpSuccess(tapscript: string): boolean {
  const walker = new ScriptWalker(tapscript);
  while (walker.next()) {
    if (isOpSuccess(walker.opcode)) {
      return true;
    }
  }
  return false;
}

/** True if one of the first `count` witness elements is larger than `maxSize` bytes. */
function hasElementOver(witness: readonly string[], count: number, maxSize: number): boolean {
  for (let i = 0; i < count; i++) {
    if (byteLength(witness[i]) > maxSize) {
      return true;
    }
  }
  return false;
}

/**
 * The policy limits for a P2TR witness: no annex, no empty control block, and
 * no element over 80 bytes for a tapscript.
 */
function isTaprootWitnessStandard(witness: readonly string[]): boolean {
  if (witness.length < 2) {
    return true; // key path spend, no policy rules apply
  }
  const last = witness[witness.length - 1]; // the annex if there is one, otherwise the control block
  if (byteLength(last) === 0) {
    return false;
  }
  const firstByte = byteAt(last, 0);
  if (firstByte === ANNEX_TAG) {
    return false;
  }
  return (firstByte & TAPROOT_LEAF_MASK) !== TAPROOT_LEAF_TAPSCRIPT
    || !hasElementOver(witness, witness.length - 2, MAX_STANDARD_TAPSCRIPT_STACK_ITEM_SIZE);
}

/**
 * True if the witness of one input keeps Core's relay limits.
 *
 * `scriptPubKey` is the one of the output that the input spends. A coinbase
 * input spends no output: Core skips it, and so does the caller.
 *
 * One difference to Core: for a P2SH output Core executes any scriptSig, this
 * function only a push only one and otherwise answers false. By consensus no
 * valid P2SH spend has another.
 *
 * Follows `IsWitnessStandard`, src/policy/policy.cpp
 */
export function isWitnessStandard(scriptPubKey: string, scriptSig: string, witness: readonly string[]): boolean {
  if (witness.length === 0) {
    return true;
  }
  if (isPayToAnchor(scriptPubKey)) {
    return false;
  }

  const p2sh = isPayToScriptHash(scriptPubKey);
  const script = p2sh ? getRedeemScript(scriptSig) : scriptPubKey;
  const program = script === null ? null : getWitnessProgram(script);
  if (!program) {
    return false; // only a witness program may come with a witness
  }

  if (program.version === 0 && program.size === 32) {
    const elements = witness.length - 1; // without the witness script
    return byteLength(witness[elements]) <= MAX_STANDARD_P2WSH_SCRIPT_SIZE
      && elements <= MAX_STANDARD_P2WSH_STACK_ITEMS
      && !hasElementOver(witness, elements, MAX_STANDARD_P2WSH_STACK_ITEM_SIZE);
  }
  if (program.version === 1 && program.size === 32 && !p2sh) {
    return isTaprootWitnessStandard(witness);
  }
  return true;
}
