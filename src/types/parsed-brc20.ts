import { hasLoneSurrogateEscape, isJsonDeeperThan } from '../lib/json-tokens';
import { parseProtocolJson } from './parsed-protocol';

export type BrC20Operation = 'deploy' | 'mint' | 'transfer';

export interface BrC20Deploy {
  p: 'brc-20';
  op: 'deploy';
  tick: string;
  max: string;
  lim: string;
  dec: string; // max 18
}

export interface BrC20Mint {
  p: 'brc-20';
  op: 'mint';
  tick: string;
  amt: string;
}

export interface BrC20Transfer {
  p: 'brc-20';
  op: 'transfer';
  tick: string;
  amt: string;
}

export type BrC20Parsed = BrC20Deploy | BrC20Mint | BrC20Transfer;

/**
 * Flaw types for invalid BRC-20 inscriptions (cenotaph-style, same pattern as Rune cenotaphs).
 * A BRC-20 with flaws is structurally recognizable as BRC-20, but OPI (the
 * reference indexer, bestinslot-xyz/OPI) skips the operation.
 */
export type BrC20Flaw =
  | 'missing_ticker'         // tick absent or not a JSON string (OPI `as_str()` is None)
  | 'invalid_ticker'         // tick contains a NUL character
  | 'invalid_ticker_length'  // tick is not 4 or 5 UTF-8 bytes (or 6 alphanumeric/dash bytes from brc20-prog phase one)
  | 'self_mint_required'     // 5-byte deploy before height 837090, or without `"self_mint":"true"`
  | 'missing_max_supply'     // deploy without max as a JSON string
  | 'invalid_max_supply'     // max is not a valid amount for the deploy's own dec
  | 'invalid_limit'          // lim present but not a valid non-zero amount for the deploy's own dec
  | 'missing_amount'         // mint/transfer without amt as a JSON string
  | 'invalid_amount'         // amt is not a positive decimal with at most 18 fraction digits, or above MAX_AMOUNT
  | 'invalid_decimals';      // dec is a string but not ASCII digits in 0..18

const BRC20_OPS = ['deploy', 'mint', 'transfer'] as const;

/** OPI `FIRST_BRC20_HEIGHTS` mainnet (config.rs:18-26): no BRC-20 below it. */
export const BRC20_FIRST_HEIGHT = 779_832;

/** OPI `SELF_MINT_ACTIVATION_HEIGHTS` mainnet (config.rs:29-37): 5-byte deploys from here on. */
export const BRC20_SELF_MINT_HEIGHT = 837_090;

/** OPI `FIRST_BRC20_PROG_PHASE_1_HEIGHTS` mainnet (config.rs): 6-byte tickers from here on. */
export const BRC20_PROG_PHASE_ONE_HEIGHT = 912_690;

/** OPI `MAX_DECIMALS` (config.rs). */
const MAX_DECIMALS = 18;

/** OPI `MAX_AMOUNT = (2^64 - 1) * 10^18` (config.rs), in 18-decimal base units. */
const MAX_AMOUNT = ((1n << 64n) - 1n) * 10n ** 18n;

/** Digits of 2^64 - 1, the integer part of MAX_AMOUNT. */
const MAX_INTEGER_DIGITS = 20;

/** The levels of objects and arrays serde_json reads, its `remaining_depth: 128` has to stay above 0 (de.rs). */
const MAX_JSON_DEPTH = 127;

/** The JSON NUL escape `\u0000` as text. OPI rejects content holding it anywhere (opi-core brc20.rs:31-46). */
const NUL_ESCAPE = '\\u0000';

/**
 * Type guard: parses raw content string and returns typed BRC-20 object or null.
 *
 * OPI reads the whole content with `serde_json::from_slice` (opi-core
 * brc20.rs:56), so what serde_json rejects is no BRC-20, wherever it stands,
 * in a value that a repeated key overwrites as well:
 * - half of a surrogate pair as an escape (read.rs, `parse_unicode_escape`),
 * - more than 127 levels of objects and arrays (de.rs, `remaining_depth: 128`).
 *
 * A number beyond f64 counts only in the values that remain, see
 * `hasOnlyFiniteNumbers`.
 */
export function parseBrc20Content(content: string): BrC20Parsed | null {
  const parsed = parseProtocolJson<BrC20Parsed>(content, 'brc-20', BRC20_OPS);
  if (!parsed || hasLoneSurrogateEscape(content) || isJsonDeeperThan(content, MAX_JSON_DEPTH) || !hasOnlyFiniteNumbers(parsed)) {
    return null;
  }
  return parsed;
}

/**
 * OPI `is_json_body` (finalize.rs:698-719): every number is a finite f64.
 * JSON.parse reads a number beyond f64 as Infinity. OPI walks the parsed value,
 * in which a repeated key has kept its last value only: its serde_json has the
 * feature `arbitrary_precision` (opi-brc20 Cargo.toml), with which reading
 * alone rejects no number.
 *
 * @param value - Parsed JSON of at most `MAX_JSON_DEPTH` levels.
 */
function hasOnlyFiniteNumbers(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  return typeof value !== 'object' || value === null || Object.values(value).every(hasOnlyFiniteNumbers);
}

/**
 * OPI accepts exactly `text/plain`, `application/json`, or either followed by
 * `;` and parameters (opi-core brc20.rs:47-54). `text/plainfoo` is not BRC-20.
 */
export function isBrc20ContentType(contentType: string | undefined): boolean {
  if (contentType === undefined) {
    return false;
  }
  return contentType === 'text/plain' || contentType.startsWith('text/plain;') ||
    contentType === 'application/json' || contentType.startsWith('application/json;');
}

/**
 * Decides whether an inscription carries a BRC-20 operation the way OPI's
 * `operation()` does (opi-core brc20.rs:37-66), and parses it.
 *
 * - Height: below `BRC20_FIRST_HEIGHT` there is no BRC-20. `undefined` means an
 *   unconfirmed tx, which confirms above every activation height.
 * - Content type: exact, see `isBrc20ContentType`.
 * - Body: the RAW body, never decompressed (OPI stores
 *   `payload.body.unwrap_or_default()`, finalize.rs:740-748). A brotli or gzip
 *   body is not JSON to OPI, so it is not BRC-20. It must be valid UTF-8
 *   (`serde_json::from_slice`, which rejects a leading byte order mark) and must not contain the text `\u0000`.
 *
 * Not decided here: `cursed_for_brc20`, which depends on the inscription's
 * position among the index's inscriptions.
 */
export function parseBrc20Inscription(
  contentType: string | undefined,
  rawBody: Uint8Array,
  blockHeight?: number,
): BrC20Parsed | null {
  if (blockHeight !== undefined && blockHeight < BRC20_FIRST_HEIGHT) {
    return null;
  }
  if (!isBrc20ContentType(contentType)) {
    return null;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(rawBody);
  } catch {
    return null;
  }
  if (text.includes(NUL_ESCAPE)) {
    return null;
  }
  return parseBrc20Content(text);
}

/** UTF-8 byte length, the unit OPI measures a ticker in (`original_ticker.len()`). */
function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** OPI `is_alphanumerical_or_dash` on the lowercased ticker. */
function isAlphanumericalOrDash(value: string): boolean {
  return /^[a-z0-9-]+$/.test(value);
}

/**
 * OPI `get_amount_value` (utils.rs:40-83): a non-empty string of ASCII digits
 * with at most one inner dot, at most `decimals` fraction digits, at most
 * MAX_AMOUNT in 18-decimal base units, and non-zero unless `allowZero`.
 */
export function isValidBrc20Amount(value: unknown, decimals: number, allowZero: boolean): boolean {
  if (typeof value !== 'string' || !/^[0-9]+(\.[0-9]+)?$/.test(value)) {
    return false;
  }
  const [integerPart, fractionPart = ''] = value.split('.');
  if (fractionPart.length > MAX_DECIMALS || fractionPart.length > decimals) {
    return false;
  }
  // Digits decide before the conversion, whose cost grows with their number
  if (integerPart.replace(/^0+/, '').length > MAX_INTEGER_DIGITS) {
    return false;
  }
  const baseUnits = BigInt(integerPart + fractionPart.padEnd(MAX_DECIMALS, '0'));
  if (baseUnits > MAX_AMOUNT) {
    return false;
  }
  return allowZero || baseUnits !== 0n;
}

/**
 * Validates a parsed BRC-20 object and returns a list of flaws (cenotaph-style).
 * Empty array = OPI would act on the operation as far as the inscription
 * alone decides it. Non-empty = cenotaph (parsed but invalid).
 *
 * Follows the same pattern as Rune cenotaphs in the analyser:
 * cenotaphs still get the top-level ordpool_brc20 flag, but operation-specific
 * flags (deploy/mint/transfer) are NOT set, so they don't pollute stats or DB inserts.
 *
 * Index-state rules stay with the indexer: whether the ticker is already
 * deployed, a mint's amount against the deployed `dec` and `lim`, the
 * remaining supply, a 6-byte deploy's predeploy commitment and a self-mint's
 * parent. Amounts of mints and transfers are checked against 18 decimals,
 * the most any ticker can have.
 *
 * @param blockHeight - Height of the inscription's block; `undefined` for an
 *   unconfirmed tx, which confirms above every activation height.
 */
/* jscpd:ignore-start -- BRC-20 and SRC-20 are independent token protocols. Their
   flaw validators (getBrc20Flaws / getSrc20Flaws) read alike today but enforce
   per-protocol rules that diverge: ticker length, required fields (SRC-20 needs
   lim, BRC-20 does not), and max/amt validation (SRC-20 uses isCanonicalSrc20Numeric).
   A shared validator would couple two protocols that must evolve separately, so the
   parallel structure is deliberate, not accidental duplication. */
export function getBrc20Flaws(parsed: BrC20Parsed, blockHeight?: number): BrC20Flaw[] {
  const flaws: BrC20Flaw[] = [];
  const reached = (height: number) => blockHeight === undefined || blockHeight >= height;

  // OPI brc20_indexer.rs:1957-1989: tick must be a string, free of NUL, and
  // 4 or 5 bytes long, or 6 alphanumeric/dash bytes from brc20-prog phase one.
  let tickLength = 0;
  if (typeof parsed.tick !== 'string') {
    flaws.push('missing_ticker');
  } else if (parsed.tick.includes('\x00')) {
    flaws.push('invalid_ticker');
  } else {
    tickLength = utf8Length(parsed.tick);
    const sixByteAllowed = tickLength === 6 &&
      isAlphanumericalOrDash(parsed.tick.toLowerCase()) &&
      reached(BRC20_PROG_PHASE_ONE_HEIGHT);
    if (tickLength !== 4 && tickLength !== 5 && !sixByteAllowed) {
      flaws.push('invalid_ticker_length');
    }
  }

  if (parsed.op === 'deploy') {
    const deploy = parsed as BrC20Deploy;

    // OPI reads dec only as a JSON string (`.and_then(|d| d.as_str())`); a
    // non-string dec counts as absent and defaults to 18 (utils.rs:84-100).
    let decimals = MAX_DECIMALS;
    if (typeof deploy.dec === 'string') {
      if (!/^[0-9]+$/.test(deploy.dec) || Number(deploy.dec) > MAX_DECIMALS) {
        flaws.push('invalid_decimals');
      } else {
        decimals = Number(deploy.dec);
      }
    }

    // max: required, ALLOW_ZERO (brc20_indexer.rs:2131-2143).
    if (typeof deploy.max !== 'string') {
      flaws.push('missing_max_supply');
    } else if (!isValidBrc20Amount(deploy.max, decimals, true)) {
      flaws.push('invalid_max_supply');
    }

    // lim: optional; when the key is present it must be a valid non-zero
    // amount, a non-string included (brc20_indexer.rs:2145-2165).
    if ('lim' in deploy && !isValidBrc20Amount(deploy.lim, decimals, false)) {
      flaws.push('invalid_limit');
    }

    // 5-byte tickers are self-mint deploys: from 837090 and only with
    // `"self_mint":"true"` (brc20_indexer.rs:2167-2196).
    if (tickLength === 5) {
      const selfMint = (deploy as unknown as Record<string, unknown>).self_mint;
      if (!reached(BRC20_SELF_MINT_HEIGHT) || selfMint !== 'true') {
        flaws.push('self_mint_required');
      }
    }
  }

  if (parsed.op === 'mint' || parsed.op === 'transfer') {
    const mintOrTransfer = parsed as BrC20Mint | BrC20Transfer;

    // amt: required, DISALLOW_ZERO, at most the ticker's dec fraction digits.
    if (typeof mintOrTransfer.amt !== 'string') {
      flaws.push('missing_amount');
    } else if (!isValidBrc20Amount(mintOrTransfer.amt, MAX_DECIMALS, false)) {
      flaws.push('invalid_amount');
    }
  }

  return flaws;
}
/* jscpd:ignore-end */
