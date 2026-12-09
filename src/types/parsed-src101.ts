import { DigitalArtifact } from './digital-artifact';
import { parseProtocolJson } from './parsed-protocol';

/**
 * SRC-101: Bitcoin Name Service (Bitname) on Bitcoin Stamps.
 *
 * SRC-101 registers and manages domain names on Bitcoin L1.
 * Encoded via OLGA P2WSH (raw JSON in P2WSH outputs).
 *
 * First appeared at block 870,652.
 */
export interface ParsedSrc101 extends DigitalArtifact {

  /**
   * The raw JSON content string.
   */
  getContent: () => string;

  /**
   * Height of the block that confirmed the transaction, `undefined` while it is
   * unconfirmed. The mint key set depends on it (getSrc101Flaws).
   */
  blockHeight: number | undefined;
}

// -- Structured types for SRC-101 content validation --

// Canonical ops per stampchain-io/btc_stamps src101.py (handle_deploy /
// handle_mint / handle_transfer / handle_renew / handle_setrecord).
// `check_src101_inputs` lowercases `p` and `op` before comparing
// (src101.py:1052, :1076); parseSrc101Content does the same.
export type Src101Operation = 'deploy' | 'mint' | 'transfer' | 'renew' | 'setrecord';

export interface Src101Deploy {
  p: 'src-101';
  op: 'deploy';
  name?: string;       // e.g. "BitNameService"
  root?: string;       // TLD root, e.g. "btc"
  lim?: string | number;
  pri?: unknown;
  desc?: string;
  // Other optional fields exist on real deploys but the structural minimum
  // here is `name` + `root`.
}

export interface Src101Mint {
  p: 'src-101';
  op: 'mint';
  // Deploy hash this mint registers against. Canonical: must reference an
  // existing deploy. We don't enforce existence here.
  hash?: string;
  // Token id list (UTF-8 byte arrays). Canonical: must be a non-empty list.
  tokenid?: unknown;
  tokenid_utf8?: unknown;
  // Coefficient int 0-1000, length-of-name pricing multiplier. Canonical
  // enforces but is a business rule; we only check the structural shape.
  coef?: unknown;
  dua?: unknown;
  img?: unknown;
  destination?: unknown;
}

export interface Src101Transfer {
  p: 'src-101';
  op: 'transfer';
  hash?: string;
  tokenid?: unknown;
  destination?: unknown;
  toaddress?: unknown;
}

export interface Src101Renew {
  p: 'src-101';
  op: 'renew';
  hash?: string;
  tokenid?: unknown;
  dua?: unknown;
}

export interface Src101SetRecord {
  p: 'src-101';
  op: 'setrecord';
  hash?: string;
  tokenid?: unknown;
  type?: unknown;
  data?: unknown;
}

export type Src101Parsed =
  | Src101Deploy
  | Src101Mint
  | Src101Transfer
  | Src101Renew
  | Src101SetRecord;

/**
 * Flaw types for invalid SRC-101 transactions. Cenotaph-style: parseable but
 * structurally invalid; the parent ordpool_src101 flag should NOT fire.
 */
export type Src101Flaw =
  | 'unknown_op'
  | 'missing_name'              // deploy without name
  | 'missing_root'              // deploy without root TLD
  | 'missing_tokenid'           // mint/transfer/renew/setrecord without tokenid array
  | 'missing_hash'              // mint/transfer/renew/setrecord without deploy hash
  | 'invalid_keys';             // key set differs from the op's set (src101.py:1053-1103)

const SRC101_OPS = ['deploy', 'mint', 'transfer', 'renew', 'setrecord'] as const;

/** `BTC_SRC101_IMG_OPTIONAL_BLOCK` (stampchain config.py:470): from here a mint may carry `img` and further keys. */
export const BTC_SRC101_IMG_OPTIONAL_BLOCK = 872_200;

/**
 * The exact key set of each op, `check_src101_inputs` (src101.py:1053-1074).
 * A mint before BTC_SRC101_IMG_OPTIONAL_BLOCK must have exactly
 * SRC101_MINT_KEYS plus `img`; from that block on it must contain at least
 * SRC101_MINT_KEYS.
 */
const SRC101_KEYS: Record<Exclude<Src101Operation, 'mint'>, readonly string[]> = {
  deploy: ['p', 'root', 'op', 'name', 'lim', 'owner', 'rec', 'tick', 'pri', 'desc', 'mintstart', 'mintend', 'wla', 'imglp', 'imgf', 'idua'],
  transfer: ['p', 'op', 'hash', 'toaddress', 'tokenid'],
  setrecord: ['p', 'op', 'hash', 'tokenid', 'type', 'data', 'prim'],
  renew: ['p', 'op', 'hash', 'tokenid', 'dua'],
};
const SRC101_MINT_KEYS: readonly string[] = ['p', 'op', 'hash', 'toaddress', 'tokenid', 'dua', 'prim', 'sig', 'coef'];

function sameKeySet(actual: string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && expected.every(key => actual.includes(key));
}

function hasValidKeySet(parsed: Src101Parsed, blockHeight: number | undefined): boolean {
  const keys = Object.keys(parsed);
  if (parsed.op !== 'mint') {
    return sameKeySet(keys, SRC101_KEYS[parsed.op]);
  }
  if (blockHeight !== undefined && blockHeight < BTC_SRC101_IMG_OPTIONAL_BLOCK) {
    return sameKeySet(keys, [...SRC101_MINT_KEYS, 'img']);
  }
  return SRC101_MINT_KEYS.every(key => keys.includes(key));
}

/**
 * Parses raw SRC-101 JSON content into a typed object. Liberal -- accepts
 * anything with p 'src-101' and a known op, both compared ignoring case;
 * `op` comes back lowercased.
 */
export function parseSrc101Content(content: string): Src101Parsed | null {
  return parseProtocolJson<Src101Parsed>(content, 'src-101', SRC101_OPS, true);
}

/**
 * Validates a parsed SRC-101 object. Empty array = valid; non-empty = caller
 * should NOT set ordpool_src101.
 *
 * `blockHeight` is the confirming block, `undefined` for an unconfirmed
 * transaction (it lands above every activation height). The key set of each
 * op is checked exactly as `check_src101_inputs` does.
 *
 * Mirrors the structural minimums in stampchain-io/btc_stamps
 * (src101.py:handle_*): deploy needs name + root; non-deploy ops need
 * tokenid (list) + hash (deploy reference). We do NOT replicate canonical's
 * isinstance(coef, int) / isinstance(img, list) gates because real deploys
 * sometimes use string-form ints, and our consumers don't read these fields.
 */
export function getSrc101Flaws(parsed: Src101Parsed, blockHeight: number | undefined): Src101Flaw[] {
  const flaws: Src101Flaw[] = [];

  if (!SRC101_OPS.includes(parsed.op)) {
    flaws.push('unknown_op');
    return flaws;
  }
  if (!hasValidKeySet(parsed, blockHeight)) {
    flaws.push('invalid_keys');
  }

  if (parsed.op === 'deploy') {
    const deploy = parsed as Src101Deploy;
    if (typeof deploy.name !== 'string' || deploy.name.trim() === '') {
      flaws.push('missing_name');
    }
    if (typeof deploy.root !== 'string' || deploy.root.trim() === '') {
      flaws.push('missing_root');
    }
    return flaws;
  }

  // mint, transfer, renew, setrecord all reference an existing deploy and
  // a tokenid array.
  const nonDeploy = parsed as Src101Mint | Src101Transfer | Src101Renew | Src101SetRecord;

  if (typeof nonDeploy.hash !== 'string' || nonDeploy.hash.trim() === '') {
    flaws.push('missing_hash');
  }
  if (!Array.isArray(nonDeploy.tokenid) || nonDeploy.tokenid.length === 0) {
    flaws.push('missing_tokenid');
  }

  return flaws;
}
