import { Arc4 } from '../lib/arc4';
import { bytesToHex, concatUint8Arrays, hexToBytes } from '../lib/conversions';
import { OPS_BY_NAME, OP_0, OP_PUSHNUM_1, OP_PUSHNUM_3, OP_RETURN } from '../lib/op-codes';
import { parseScript } from '../lib/script';

const { OP_CHECKMULTISIG } = OPS_BY_NAME;

/** An output that can carry stamp data. */
export type DataOutput =
  /** The 32 bytes where a P2WSH output has the hash of its script. */
  | { type: 'p2wsh'; outputIndex: number; program: Uint8Array }
  /** The first two keys of a 1-of-3 multisig output. */
  | { type: 'multisig'; keys: readonly [Uint8Array, Uint8Array] };

export interface StampOutputs {
  /** True when some multisig output has a burn key as its third key. */
  burned: boolean;
  hasOpReturn: boolean;
  /** True when at least one output is a P2WSH output. */
  hasP2wsh: boolean;
  /** The data outputs in output order. */
  dataOutputs: DataOutput[];
}

/** Public keys with an obvious pattern, which shows that nobody derived them from a private key. */
export const BURN_KEYS: ReadonlySet<string> = new Set([
  '02' + '22'.repeat(32),
  '03' + '33'.repeat(32),
  '02'.repeat(33),
  '03'.repeat(33),
  '03'.repeat(32) + '02',
]);

/** Length of a compressed public key. */
const KEY_LENGTH = 33;

/** From this height P2WSH outputs carry token texts. */
export const FIRST_WITNESS_TEXT_HEIGHT = 865000;

const STAMP_PREFIX = 'stamp:';

/** Token texts start with a 2-byte length. The length covers the prefix and the payload. */
const LENGTH_SIZE = 2;
const PAYLOAD_START = LENGTH_SIZE + STAMP_PREFIX.length;

type ScriptElement = number | Uint8Array;

/**
 * Reads the output scripts of a transaction.
 *
 * @param scripts - The scripts as hex, in output order.
 * @returns Null when one of the scripts rules out any stamp.
 */
export function stampOutputs(scripts: string[]): StampOutputs | null {
  const outputs: StampOutputs = { burned: false, hasOpReturn: false, hasP2wsh: false, dataOutputs: [] };
  for (const [outputIndex, script] of scripts.entries()) {
    const elements = parseOutputScript(script);
    if (!elements || !addOutput(outputs, elements, outputIndex)) {
      return null;
    }
  }
  return outputs;
}

/** The elements of a script, or undefined when it is empty or a push runs past its end. */
function parseOutputScript(script: string): ScriptElement[] | undefined {
  if (script === '') {
    return undefined;
  }
  try {
    return parseScript(hexToBytes(script));
  } catch {
    return undefined;
  }
}

/** Adds what one script carries. False when the script is a multisig of another shape than 1-of-3. */
function addOutput(outputs: StampOutputs, elements: ScriptElement[], outputIndex: number): boolean {
  if (elements[elements.length - 1] === OP_CHECKMULTISIG) {
    const keys = oneOfThreeKeys(elements);
    if (!keys) {
      return false;
    }
    const [first, second, third] = keys;
    outputs.dataOutputs.push({ type: 'multisig', keys: [first, second] });
    outputs.burned ||= isBurnKey(third);
    return true;
  }
  const program = p2wshProgram(elements);
  if (program) {
    outputs.dataOutputs.push({ type: 'p2wsh', outputIndex, program });
    outputs.hasP2wsh = true;
  }
  outputs.hasOpReturn ||= elements[0] === OP_RETURN;
  return true;
}

/** The keys of `OP_1 <key> <key> <key> OP_3 OP_CHECKMULTISIG`. */
function oneOfThreeKeys(elements: ScriptElement[]): [Uint8Array, Uint8Array, Uint8Array] | undefined {
  const [required, first, second, third, total] = elements;
  const hasShape = elements.length === 6 && required === OP_PUSHNUM_1 && total === OP_PUSHNUM_3;
  if (!hasShape || typeof first === 'number' || typeof second === 'number' || typeof third === 'number') {
    return undefined;
  }
  return [first, second, third];
}

function isBurnKey(key: Uint8Array): boolean {
  return key.length === KEY_LENGTH && BURN_KEYS.has(bytesToHex(key));
}

/** The 32 bytes of `OP_0 <32 bytes>`. */
function p2wshProgram(elements: ScriptElement[]): Uint8Array | undefined {
  const [version, program] = elements;
  const hasShape = elements.length === 2 && version === OP_0;
  return hasShape && typeof program !== 'number' && program.length === 32 ? program : undefined;
}

/**
 * The file that an issuance spreads over its outputs, null without a P2WSH
 * output. The file is shorter than announced when the data ends earlier.
 */
export function issuanceFile(outputs: StampOutputs): Uint8Array | null {
  if (!outputs.hasP2wsh) {
    return null;
  }
  const data = concatUint8Arrays(outputs.dataOutputs.flatMap(output =>
    output.type === 'p2wsh' ? [output.program] : [output.keys[0], output.keys[1]]));
  return data.slice(LENGTH_SIZE, LENGTH_SIZE + announcedLength(data));
}

/**
 * The token text in the P2WSH outputs. A P2WSH script in output 0 is not part
 * of the data.
 *
 * @returns Undefined without witness data, null when the data holds no valid text.
 */
export function witnessText(outputs: StampOutputs, height: number | undefined): Uint8Array | null | undefined {
  if ((height ?? Infinity) < FIRST_WITNESS_TEXT_HEIGHT) {
    return undefined;
  }
  const programs = outputs.dataOutputs.flatMap(output =>
    output.type === 'p2wsh' && output.outputIndex > 0 ? [output.program] : []);
  return programs.length === 0 ? undefined : witnessPayload(withoutTrailingZeros(concatUint8Arrays(programs)));
}

/** Here the prefix has to lie within the announced length. */
function witnessPayload(data: Uint8Array): Uint8Array | null {
  return LENGTH_SIZE + announcedLength(data) < PAYLOAD_START ? null : prefixedPayload(data);
}

/**
 * The token text in the keys of the multisig outputs. The first and the last
 * byte of a key are not part of the data.
 *
 * @param firstInputTxid - Txid of the first input as hex. It is the key of the encryption.
 * @returns Null when there is no valid text.
 */
export function multisigText(outputs: StampOutputs, firstInputTxid: string | undefined): Uint8Array | null {
  if (!outputs.burned || firstInputTxid === undefined) {
    return null;
  }
  const encrypted = concatUint8Arrays(outputs.dataOutputs.flatMap(output =>
    output.type === 'multisig' ? output.keys.map(key => key.subarray(1, -1)) : []));
  return prefixedPayload(new Arc4(hexToBytes(firstInputTxid)).processBytes(encrypted));
}

/** The payload behind length and prefix. Null when the prefix is missing or the data is cut off. */
function prefixedPayload(data: Uint8Array): Uint8Array | null {
  const end = LENGTH_SIZE + announcedLength(data);
  if (data.length < PAYLOAD_START || data.length < end || !hasStampPrefix(data)) {
    return null;
  }
  return data.slice(PAYLOAD_START, Math.max(PAYLOAD_START, end));
}

function hasStampPrefix(data: Uint8Array): boolean {
  return new TextDecoder().decode(data.subarray(LENGTH_SIZE, PAYLOAD_START)) === STAMP_PREFIX;
}

/** The big-endian number in the first two bytes, missing bytes count as 0. */
function announcedLength(data: Uint8Array): number {
  return ((data[0] ?? 0) << 8) | (data[1] ?? 0);
}

function withoutTrailingZeros(data: Uint8Array): Uint8Array {
  let end = data.length;
  while (end > 0 && data[end - 1] === 0) {
    end--;
  }
  return data.subarray(0, end);
}
