import { OP_0, OP_1NEGATE, OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4, OP_PUSHNUM_1, OP_PUSHNUM_16, OP_RESERVED } from '../lib/op-codes';

/**
 * Reads a specified number of bytes from a Uint8Array starting from a given pointer.
 *
 * @param raw - The Uint8Array from which bytes are to be read.
 * @param pointer - The position in the array from where to start reading.
 * @param n - The number of bytes to read.
 * @returns A tuple containing the read bytes as Uint8Array and the updated pointer position.
 */
export function readBytes(raw: Uint8Array, pointer: number, n: number): [Uint8Array, number] {
  return [raw.subarray(pointer, pointer + n), pointer + n];
}

/**
 * One decoded script instruction.
 */
export interface ScriptInstruction {
  /** The opcode byte. */
  opcode: number;
  /** The pushed bytes, or null for an opcode that pushes nothing (OP_IF, OP_ENDIF, ...). */
  data: Uint8Array | null;
  /** Position right after this instruction. */
  next: number;
}

/**
 * Reads the next script instruction, the way ord walks a script
 * (`Script::instructions()` in rust-bitcoin, which does NOT enforce minimal
 * pushes). Data pushes report their bytes, every other opcode reports none.
 *
 * OP_1NEGATE and OP_PUSHNUM_1 to OP_PUSHNUM_16 count as data pushes here,
 * because ord puts their numeric value into the envelope payload.
 *
 * @throws When a push runs past the end of the script. ord treats such a
 *         script as undecodable and then ignores every envelope of that input.
 */
export function readInstruction(raw: Uint8Array, pointer: number): ScriptInstruction {

  const opcode = raw[pointer];

  if (isPushOpcode(opcode)) {
    const [data, next] = readPushdata(raw, pointer);
    return { opcode, data, next };
  }

  return { opcode, data: null, next: pointer + 1 };
}

/** The opcodes that ord counts as a push, see readInstruction. */
export function isPushOpcode(opcode: number): boolean {
  return opcode === OP_0 ||
    (1 <= opcode && opcode <= 75) ||
    opcode === OP_PUSHDATA1 || opcode === OP_PUSHDATA2 || opcode === OP_PUSHDATA4 ||
    opcode === OP_1NEGATE ||
    (opcode >= OP_PUSHNUM_1 && opcode <= OP_PUSHNUM_16);
}

/**
 * Where the data of a push lies. Whoever only walks over pushes, or joins them,
 * needs no array for each of them.
 */
export interface PushPosition {
  /** The byte that the opcode itself stands for (OP_1NEGATE, OP_PUSHNUM_1 to OP_PUSHNUM_16), or -1. */
  literal: number;
  /** Position of the first pushed byte; the data ends at next. Equal to next for a literal. */
  start: number;
  /** Position right after the push. Always greater than the position of the push. */
  next: number;
}

/**
 * Reads data based on the Bitcoin script push opcode starting from a specified pointer in the raw data.
 * Handles different opcodes and direct push (where the opcode itself signifies the number of bytes to push).
 *
 * Hint: ord can read minimal data-pushes, but does NOT create inscriptions with them.
 * But chisel.xyz already supports this feature!
 *
 * see https://github.com/ordpool-space/ordpool-parser/pull/2
 * see https://github.com/ordinals/ord/issues/1403 (Use minimal data-pushes)
 * see https://github.com/ordinals/ord/issues/2505 (Make docs more precise)
 * see https://github.com/ordinals/ord/pull/1769 (Correctly parse inscriptions when using minimal opcodes)
 *
 * @param raw - The raw transaction data as a Uint8Array.
 * @param pointer - The current position in the raw data array.
 * @returns A tuple containing the read data as Uint8Array and the updated pointer position.
 */
export function readPushdata(raw: Uint8Array, pointer: number): [Uint8Array, number] {

  const { literal, start, next } = locatePush(raw, pointer);

  if (literal !== -1) {
    return [new Uint8Array([literal]), next];
  }

  // OP_0 (0x00) pushes an empty array (interpreted as zero)
  // fixes #18
  if (raw[pointer] === OP_0) {
    return [new Uint8Array(), next];
  }

  return [raw.subarray(start, next), next];
}

/**
 * Finds the data of the push at the given position, see readPushdata.
 *
 * @throws When there is no push at this position, or it runs past the end of the script.
 */
export function locatePush(raw: Uint8Array, pointer: number): PushPosition {

  const opcode = raw[pointer];
  const afterOpcode = pointer + 1;

  if (opcode === OP_0) {
    return { literal: -1, start: afterOpcode, next: afterOpcode };
  }

  // OP_1NEGATE pushes the value -1 onto the stack, represented as 0x81 in Bitcoin Script
  if (opcode === OP_1NEGATE) {
    return { literal: 0x81, start: afterOpcode, next: afterOpcode };
  }

  // Minimal push numbers OP_PUSHNUM_1 (0x51) to OP_PUSHNUM_16 (0x60)
  // push the values 0x01 (decimal 1) through 0x10 (decimal 16) onto the stack.
  // To get the value, we can subtract OP_RESERVED (0x50) from the opcode.
  if (opcode >= OP_PUSHNUM_1 && opcode <= OP_PUSHNUM_16) {
    return { literal: opcode - OP_RESERVED, start: afterOpcode, next: afterOpcode };
  }

  // Direct push of 1 to 75 bytes (OP_PUSHBYTES_1 to OP_PUSHBYTES_75)
  if (1 <= opcode && opcode <= 75) {
    assertPushFits(raw, pointer, afterOpcode + opcode);
    return { literal: -1, start: afterOpcode, next: afterOpcode + opcode };
  }

  let numBytes: number;
  switch (opcode) {
    case OP_PUSHDATA1: numBytes = 1; break;
    case OP_PUSHDATA2: numBytes = 2; break;
    case OP_PUSHDATA4: numBytes = 4; break;
    default:
      throw new Error(`Invalid push opcode ${ opcode } at position ${pointer}`);
  }

  const start = afterOpcode + numBytes;
  assertPushFits(raw, pointer, start);

  // Little endian. Multiplied and not shifted: OP_PUSHDATA4 carries a 4 byte
  // length, and a shift is a 32-bit signed operation, so a length with the high
  // bit set would come back NEGATIVE and yield a position that walks backwards
  // through the script.
  let dataSize = 0;
  for (let i = start - 1; i >= afterOpcode; i--) {
    dataSize = dataSize * 256 + raw[i];
  }

  assertPushFits(raw, pointer, start + dataSize);
  return { literal: -1, start, next: start + dataSize };
}

/**
 * The data of all pushes from pointer up to end, joined.
 *
 * @throws Like locatePush.
 */
export function joinPushes(raw: Uint8Array, pointer: number, end: number): Uint8Array {

  // The data of a push is never longer than the push itself
  const joined = new Uint8Array(Math.max(end - pointer, 0));
  let length = 0;

  while (pointer < end) {
    const { literal, start, next } = locatePush(raw, pointer);
    if (literal !== -1) {
      joined[length++] = literal;
    }
    for (let i = start; i < next; i++) {
      joined[length++] = raw[i];
    }
    pointer = next;
  }

  // a copy, so that the caller does not hold on to the unused rest
  return joined.slice(0, length);
}

/**
 * A push that claims more bytes than the script holds is not a push. Without
 * this, readBytes clamps via subarray and the caller receives the REST OF THE
 * SCRIPT as one chunk while the pointer jumps past the end: an inscription
 * body, an Atomicals CBOR payload or the pubkey list a Stamps / SRC-20 /
 * Counterparty decode builds its RC4 key from would all silently take on
 * attacker-chosen shape. Every caller treats a throw as "not parseable".
 */
function assertPushFits(raw: Uint8Array, pointer: number, end: number): void {
  if (end > raw.length) {
    throw new Error(`Push at position ${pointer} runs past the end of the script`);
  }
}
