import { bytesToUnicodeString } from '../lib/conversions';
import { hasReservedKeyInJson } from '../lib/reserved-keys';
import { StampClass, isNumericAsset, stampClass } from './stamp-class';
import { announcesStamp, stampBase64, stampDescription } from './stamp-description';
import { stampFileType } from './stamp-file-type';
import { StampOutputs, issuanceFile, multisigText, stampOutputs, witnessText } from './stamp-outputs';
import { decodeStrictUtf8, parseExtendedJson, parseJson, trimWide } from './text';

/** A Counterparty issuance. */
export interface StampIssuance {
  assetName: string;
  quantity: bigint;
  description: string | null;
}

export interface StampInput {
  /** Block height, undefined while the transaction is unconfirmed. */
  height: number | undefined;
  /** The output scripts as hex, in output order. */
  scripts: string[];
  /** Txid of the first input, undefined without inputs. */
  firstInputTxid: string | undefined;
  issuance?: StampIssuance;
}

export type TokenKind = 'src-20' | 'src-721' | 'src-101';

export type StampReading =
  | { kind: TokenKind; text: string }
  | {
    kind: 'stamp';
    file: Uint8Array;
    mimeType: string | null;
    suffix: string | null;
    class: StampClass | null;
  };

export const FIRST_STAMP_HEIGHT = 779652;
export const FIRST_MULTISIG_TEXT_HEIGHT = 793068;
export const FIRST_FILE_IN_OUTPUTS_HEIGHT = 833000;

/** From this height an issuance cannot carry SRC-20. */
export const SRC20_ISSUANCE_END_HEIGHT = 796000;

export const FIRST_SRC721_HEIGHT = 792370;
export const FIRST_SRC101_HEIGHT = 870652;

/** The height from which each protocol counts in a token text. */
const TOKEN_START_HEIGHTS: ReadonlyMap<string, { kind: TokenKind; height: number }> = new Map([
  ['src-20', { kind: 'src-20', height: 0 }],
  ['src-721', { kind: 'src-721', height: FIRST_SRC721_HEIGHT }],
  ['src-101', { kind: 'src-101', height: FIRST_SRC101_HEIGHT }],
]);

const TOKEN_PROTOCOLS = ['SRC-20', 'SRC-721', 'SRC-101'];

/** An SRC-721 issuance that declares one of these types is a picture or a page, no token. */
const NON_TOKEN_MIME_TYPES: readonly (string | null)[] = ['text/html', 'image/svg+xml'];

/** Reads the stamp or the token text of a transaction, null when it carries none. */
export function readStamp(input: StampInput): StampReading | null {
  const outputs = stampOutputs(input.scripts);
  if (!outputs) {
    return null;
  }
  const { issuance } = input;
  return issuance && announcesStamp(issuance.description)
    ? readIssuance(issuance, outputs, input.height)
    : readTokenText(input, outputs);
}

// Token texts in the outputs

function readTokenText(input: StampInput, outputs: StampOutputs): StampReading | null {
  const height = input.height ?? Infinity;
  const payload = tokenPayload(input, outputs);
  if (!payload) {
    return null;
  }
  const text = bytesToUnicodeString(payload);
  const protocol = tokenProtocol(parseJson(text)?.value);
  const token = protocol === undefined ? undefined : TOKEN_START_HEIGHTS.get(protocol);
  return token && height >= token.height && !hasReservedKeyInJson(text) ? { kind: token.kind, text } : null;
}

/** Witness data has precedence, even when it is not valid. */
function tokenPayload(input: StampInput, outputs: StampOutputs): Uint8Array | null {
  const witness = witnessText(outputs, input.height);
  if (witness !== undefined) {
    return witness;
  }
  return (input.height ?? Infinity) >= FIRST_MULTISIG_TEXT_HEIGHT
    ? multisigText(outputs, input.firstInputTxid)
    : null;
}

/** The protocol in lower case. `P` counts when `p` is absent or null. */
function tokenProtocol(value: unknown): string | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const protocol = value['p'] ?? value['P'];
  return typeof protocol === 'string' ? protocol.toLowerCase() : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Issuances

/** Everything about a stamp issuance that the rules for its file ask for. */
interface IssuanceContext {
  issuance: StampIssuance;
  height: number | undefined;
  declaredMimeType: string | null;
  burned: boolean;
  /** True when the file is in the outputs and not in the description. */
  fileIsInOutputs: boolean;
  viaOpReturn: boolean;
}

function readIssuance(
  issuance: StampIssuance,
  outputs: StampOutputs,
  height: number | undefined,
): StampReading | null {
  const effectiveHeight = height ?? Infinity;
  if (effectiveHeight < FIRST_STAMP_HEIGHT) {
    return null;
  }
  const { declaredMimeType, data } = stampDescription(issuance.description);
  const fileIsInOutputs = effectiveHeight >= FIRST_FILE_IN_OUTPUTS_HEIGHT && outputs.hasP2wsh;
  const context: IssuanceContext = {
    issuance,
    height,
    declaredMimeType,
    burned: outputs.burned,
    fileIsInOutputs,
    viaOpReturn: outputs.hasOpReturn && !fileIsInOutputs,
  };
  const file = fileIsInOutputs ? nonEmpty(issuanceFile(outputs)) : data === null ? null : stampBase64(data, height);
  return file ? readFile(file, context) : makeStamp(context, new Uint8Array(), null, null, false);
}

function nonEmpty(file: Uint8Array | null): Uint8Array | null {
  return file && file.length > 0 ? file : null;
}

function makeStamp(
  context: IssuanceContext,
  file: Uint8Array,
  mimeType: string | null,
  suffix: string | null,
  known: boolean,
): StampReading {
  const { issuance, viaOpReturn } = context;
  return { kind: 'stamp', file, mimeType, suffix, class: stampClass(issuance.assetName, known, suffix, viaOpReturn) };
}

function readFile(file: Uint8Array, context: IssuanceContext): StampReading | null {
  const text = decodeStrictUtf8(file);
  if (text !== undefined && isJsonContainer(trimWide(text))) {
    return readJsonFile(file, text, context);
  }
  const { mimeType, suffix } = stampFileType(file, context.height);
  return makeStamp(context, file, mimeType, suffix, true);
}

/** True for the text of a JSON object or array. */
function isJsonContainer(text: string): boolean {
  const hasBrackets = (text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'));
  return hasBrackets && parseExtendedJson(text) !== undefined;
}

function readJsonFile(file: Uint8Array, text: string, context: IssuanceContext): StampReading | null {
  // Some characters around the JSON are white space for a stamp and not for JSON. Such a file does not parse here.
  const value = parseExtendedJson(text)?.value;
  if (!isPlainObject(value)) {
    return null;
  }
  const protocol = lastProtocol(value);
  if (protocol && typeof protocol !== 'string') {
    return null;
  }
  const protocolName = typeof protocol === 'string' ? protocol.toUpperCase() : '';
  const isToken = TOKEN_PROTOCOLS.includes(protocolName);
  if (isToken && hasReservedKeyInJson(text)) {
    return null;
  }
  if (protocolName === 'SRC-20' && isSrc20Issuance(context)) {
    return { kind: 'src-20', text: bytesToUnicodeString(file) };
  }
  if (protocolName === 'SRC-721' && isSrc721Issuance(context)) {
    return readSrc721(file, context);
  }
  return makeStamp(context, file, 'application/json', 'json', isToken);
}

/** The value of `p` or `P`, whichever comes last in the object. */
function lastProtocol(value: Record<string, unknown>): unknown {
  let protocol: unknown;
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'p' || key === 'P') {
      protocol = entry;
    }
  }
  return protocol;
}

function isSrc20Issuance({ burned, issuance, height }: IssuanceContext): boolean {
  return burned
    && isNumericAsset(issuance.assetName)
    && height !== undefined
    && height < SRC20_ISSUANCE_END_HEIGHT
    && issuance.quantity === 0n;
}

function isSrc721Issuance(context: IssuanceContext): boolean {
  return (context.height ?? Infinity) >= FIRST_SRC721_HEIGHT
    && !NON_TOKEN_MIME_TYPES.includes(context.declaredMimeType)
    && (context.burned || context.fileIsInOutputs)
    && context.issuance.quantity <= 1n;
}

/** An SRC-721 token is classed as the SVG picture it stands for, not as the JSON file it is. */
function readSrc721(file: Uint8Array, context: IssuanceContext): StampReading {
  const stamp = makeStamp(context, file, 'application/json', 'svg', true);
  return stamp.kind === 'stamp' && stamp.class === 'stamp'
    ? { kind: 'src-721', text: bytesToUnicodeString(file) }
    : stamp;
}
