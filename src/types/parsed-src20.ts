import { bytesToStrictUnicodeString } from "../lib/conversions";
import { jsonTokens } from "../lib/json-tokens";
import { DigitalArtifact } from "./digital-artifact";
import { parseProtocolJson } from "./parsed-protocol";
import { isSrc20TickerCharacter } from "../stamp/src20-ticker-characters";

export interface ParsedSrc20 extends DigitalArtifact {

  /**
   * Returns decoded SRC-20 JSON data
   */
  getContent: () => string;
}

// -- Structured types for SRC-20 content validation --

export type Src20Operation = 'deploy' | 'mint' | 'transfer';

// Numeric fields on SRC-20 may be encoded as a JSON string OR a JSON number.
// The canonical spec lists both forms as valid -- see the parser docs link in
// `src20-parser.service.ts` (stampchain-io/stamps_sdk/docs/src20specs.md,
// "Valid Examples"):
//   {"p":"src-20","op":"mint","tick":"X","amt":"100"}   <- string-form
//   {"p":"src-20","op":"mint","tick":"X","amt":100}     <- number-form
// "Only numeric values are allowed in the 'max', 'amt', 'lim' fields" --
// the spec means the VALUE must be numeric; JSON quoting is irrelevant.
// (This is the SRC-20 / BRC-20 divergence: BRC-20 enforces string-only.)
export type Src20Numeric = string | number;

export interface Src20Deploy {
  p: 'src-20';
  op: 'deploy';
  tick: string;
  max: Src20Numeric;
  lim: Src20Numeric;
  dec?: Src20Numeric;
}

export interface Src20Mint {
  p: 'src-20';
  op: 'mint';
  tick: string;
  amt: Src20Numeric;
}

export interface Src20Transfer {
  p: 'src-20';
  op: 'transfer';
  tick: string;
  amt: Src20Numeric;
}

export type Src20Parsed = Src20Deploy | Src20Mint | Src20Transfer;

/**
 * Flaw types for invalid SRC-20 transactions (cenotaph-style, same pattern as Rune cenotaphs).
 */
export type Src20Flaw =
  | 'missing_ticker'
  | 'ticker_too_long'      // more than 5 characters (src20.py:667)
  | 'invalid_ticker'       // a character outside TICK_PATTERN_SET (src20.py:667)
  | 'missing_max_supply'   // deploy without max
  | 'missing_mint_limit'   // deploy without lim (required for SRC-20, unlike BRC-20)
  | 'missing_amount'       // mint/transfer without amt
  | 'invalid_decimals';    // dec not digits only, or not in 0-18 (src20.py:31, :85)

const SRC20_OPS = ['deploy', 'mint', 'transfer'] as const;

/**
 * Parses raw SRC-20 JSON content string into a typed object. Liberal -- accepts
 * anything with p 'src-20' and a known op, both compared ignoring case as the
 * reference does (`p` lowercased, src20.py:660; `op` uppercased, :105-106,
 * :458-479); `op` comes back lowercased. Let getSrc20Flaws() decide whether
 * the content is actually usable.
 *
 * An amount written as a JSON number that a JavaScript number cannot hold
 * exactly comes back as the string it is written as: Python, which the
 * reference runs on, reads integers of any size.
 *
 * The ticker comes back as the reference converts it before it checks length
 * and characters, see `convertSrc20Ticker`.
 */
export function parseSrc20Content(content: string): Src20Parsed | null {
  const parsed = parseProtocolJson<Src20Parsed>(content, 'src-20', SRC20_OPS, true);
  if (!parsed) {
    return null;
  }
  const fields = parsed as unknown as Record<string, unknown>;
  for (const field of ['max', 'lim', 'amt']) {
    if (typeof fields[field] === 'number' && !Number.isSafeInteger(fields[field])) {
      const written = topLevelValueToken(content, field);
      if (written !== undefined && PLAIN_NUMBER_REGEX.test(written) && written.length > MAX_EXACT_DIGITS) {
        fields[field] = written;
      }
    }
  }
  if (typeof parsed.tick === 'string') {
    parsed.tick = convertSrc20Ticker(parsed.tick);
  }
  return parsed;
}

/**
 * `convert_to_utf8_string` (src20.py:602-618): a ticker whose characters are
 * all below U+0100 is read as the bytes of a UTF-8 text, so the four characters
 * U+00F0 U+009F U+0098 U+0080 are the ticker U+1F600.
 *
 * Characters below U+0100 that are no UTF-8 make the reference drop the
 * transaction (UnicodeDecodeError is a ValueError, stamp.py:48). They stay as
 * they are here: one of them is above U+007F and thereby no ticker character.
 */
function convertSrc20Ticker(ticker: string): string {
  if (!/^[\x00-\xff]*$/.test(ticker)) {
    return ticker;
  }
  return bytesToStrictUnicodeString(Uint8Array.from(ticker, character => character.charCodeAt(0))) ?? ticker;
}

/** A JavaScript number holds every decimal number of up to 15 digits. */
const MAX_EXACT_DIGITS = 15;

/** A JSON number without sign and exponent. */
const PLAIN_NUMBER_REGEX = /^[0-9]+(\.[0-9]+)?$/;

/**
 * The first token of a top-level value, as written. Keys are compared in
 * lowercase and the last one wins, as in parseProtocolJson.
 *
 * @param json - A valid JSON object.
 */
function topLevelValueToken(json: string, key: string): string | undefined {
  let depth = 0;
  let previous = '';
  let matches = false; // the value of `key` comes next
  let value: string | undefined;
  for (const token of jsonTokens(json)) {
    if (matches) {
      value = token;
      matches = false;
    }
    if (token === ':' && depth === 1) {
      matches = (JSON.parse(previous) as string).toLowerCase() === key;
    } else if (token === '{' || token === '[') {
      depth++;
    } else if (token === '}' || token === ']') {
      depth--;
    }
    previous = token;
  }
  return value;
}

// Numeric regex for `amt`, `max`, `lim`. stampchain's NUMERIC_REGEX is
// `^[0-9]*(\.[0-9]*)?$` (src20.py:30), which also matches the empty string and
// a leading dot; ours requires a digit first. Recorded as a deliberate
// deviation (SRC20-01): the empty string is a missing value for us.
const SRC20_NUMERIC_REGEX = /^[0-9]+(\.[0-9]*)?$/;

// `DECIMAL_REGEX` (src20.py:31): `dec` is digits only.
const SRC20_DECIMAL_REGEX = /^[0-9]+$/;

// uint64 maximum (2^64 - 1). Canonical rejects values outside [0, uint64_max]
// per index_core/src20.py:721.
const SRC20_UINT64_MAX = 18446744073709551615n;

// uint64 max as a Number, used as a fast-path threshold below.
// 2^53 - 1 fits in a JS double without precision loss; anything wider
// must take the BigInt route to compare against SRC20_UINT64_MAX.
const SRC20_NUMBER_SAFE_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * True when `v` is a valid SRC-20 numeric: either a JSON string matching
 * /^[0-9]+(\.[0-9]*)?$/ or a JSON number that stringifies to that same
 * pattern. Value must fall in [0, 2^64-1]. Mirrors the canonical indexer's
 * NUMERIC_REGEX + range check (index_core/src20.py:76, 721).
 */
function isCanonicalSrc20Numeric(v: unknown): boolean {
  let str: string;
  if (typeof v === 'number') {
    // String(v) for large numbers becomes '1e+21', which the regex
    // correctly rejects below.
    if (!Number.isFinite(v)) {
      return false;
    }
    str = String(v);
  } else if (typeof v === 'string') {
    str = v;
  } else {
    return false;
  }

  if (!SRC20_NUMERIC_REGEX.test(str)) {
    return false;
  }

  // Range check against uint64 max on the integer part only -- canonical
  // bounds decimals via `dec`, not the regex.
  const dot = str.indexOf('.');
  const integerPart = dot < 0 ? str : str.substring(0, dot);

  // Fast path: short numerics fit in a JS double exactly.
  if (integerPart.length <= 15) {
    return Number(integerPart) <= SRC20_NUMBER_SAFE_LIMIT;
  }
  try {
    return BigInt(integerPart) <= SRC20_UINT64_MAX;
  } catch {
    return false;
  }
}

/**
 * Validates a parsed SRC-20 object and returns a list of flaws (cenotaph-style).
 * Empty array = valid SRC-20. Non-empty = cenotaph (parsed but structurally invalid).
 */
/* jscpd:ignore-start -- deliberately parallel to getBrc20Flaws (see parsed-brc20.ts):
   SRC-20 and BRC-20 are independent token protocols whose validators must evolve
   separately. SRC-20 requires lim and uses isCanonicalSrc20Numeric for max/amt, where
   BRC-20 does not. A shared validator would couple them, so this is intentional. */
export function getSrc20Flaws(parsed: Src20Parsed): Src20Flaw[] {
  const flaws: Src20Flaw[] = [];

  // tick is required for all operations: at most 5 characters (code points,
  // as Python's len counts them), each in TICK_PATTERN_SET (src20.py:667)
  if (!parsed.tick || typeof parsed.tick !== 'string' || parsed.tick.trim() === '') {
    flaws.push('missing_ticker');
  } else {
    const tickChars = [...parsed.tick];
    if (tickChars.length > 5) {
      flaws.push('ticker_too_long');
    }
    if (!tickChars.every(isSrc20TickerCharacter)) {
      flaws.push('invalid_ticker');
    }
  }

  if (parsed.op === 'deploy') {
    const deploy = parsed as Src20Deploy;

    if (!isCanonicalSrc20Numeric(deploy.max)) {
      flaws.push('missing_max_supply');
    }

    // lim is required for SRC-20 deploy (unlike BRC-20 where it's optional).
    if (!isCanonicalSrc20Numeric(deploy.lim)) {
      flaws.push('missing_mint_limit');
    }

    // dec is optional; empty string / null / undefined => spec default of 18.
    // When specified: `DECIMAL_REGEX.match(str(value)) and 0 <= int(value) <= 18`
    // (src20.py:84-86), so "8.0", " 8" and "1e1" are invalid.
    if (deploy.dec !== undefined && deploy.dec !== null && deploy.dec !== '') {
      const decStr = String(deploy.dec);
      if (!SRC20_DECIMAL_REGEX.test(decStr) || Number(decStr) > 18) {
        flaws.push('invalid_decimals');
      }
    }
  }

  if (parsed.op === 'mint' || parsed.op === 'transfer') {
    const mintOrTransfer = parsed as Src20Mint | Src20Transfer;

    if (!isCanonicalSrc20Numeric(mintOrTransfer.amt)) {
      flaws.push('missing_amount');
    }
  }

  return flaws;
}
/* jscpd:ignore-end */

