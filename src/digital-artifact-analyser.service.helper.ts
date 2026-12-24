import { MAX_DECOMPRESSED_SIZE } from "./lib/brotli-decode";
import { RuneEtchingSpec } from "./rune/src/etching";
import { Brc20DeployAttempt, Src20DeployAttempt, MintActivities, RuneEtchAttempt, Cat21Mint, MinimalCat21Mint } from "./types/ordpool-stats";
import { OrdpoolTransactionFlag } from "./types/ordpool-transaction-flags";
import { CatTraits, ParsedCat21 } from "./types/parsed-cat21";
import { TransactionSimplePlus } from "./types/transaction-simple";

/**
 * Checks if a specific flag is set on the provided flags number.
 *
 * @param flags - The flags value to check (can be null or undefined).
 * @param flag - The specific flag to check for.
 * @returns True if the flag is set, false otherwise.
 */
export function isFlagSet(flags: string | number, flag: OrdpoolTransactionFlag): boolean {
  // `flags` is BigInt()-parsed, so a decimal-string bigint (the wire format for
  // ordpool's bit-82 flags) or a legacy number both work.
  return (BigInt(flags) & flag) === flag;
}

/**
 * Checks if a specific flag is set on a transaction (which may or may not have the flags property).
 *
 * @param tx - The transaction to check.
 * @param flag - The flag to check for.
 * @returns True if the flag is set, false otherwise.
 */
export function isFlagSetOnTransaction(tx: { flags?: string | number | null }, flag: OrdpoolTransactionFlag): boolean {

  // `flags` is the OR-combined TransactionFlags value. ordpool's own flags reach
  // bit 82, past a JS number's 53-bit mantissa, so the wire carries it as a
  // decimal-string bigint; BigInt() parses either a string or a legacy number.
  if (!tx.flags) {
    return false;
  }

  return (BigInt(tx.flags) & flag) === flag;
}

/**
 * Parses the content and returns the parsed object or null if invalid.
 *
 * Efficiently checks if a string is valid JSON object first, to avoid exceptions.
 *
 * @param content - The content to validate and parse.
 * @returns The parsed JSON object if valid, or null if invalid.
 */
export function parseJsonObject(content: string): Record<string, unknown> | null {

  if (typeof content !== 'string' || !content) {
    return null;
  }

  content = content.trim();

  // Quick check to ensure the content is likely a JSON object (starts with '{' and ends with '}')
  if (content.startsWith('{') && content.endsWith('}')) {

    try {
      const parsed: unknown = JSON.parse(content);
      // Reject arrays and primitives -- the function name promises an OBJECT
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * How many bytes of a compressed body the analyser reads to tell what it is:
 * 32 bytes for each stored byte and 1 KB more for short texts, at most
 * MAX_DECOMPRESSED_SIZE. The work for a transaction follows its size that way,
 * and the answer depends on nothing but the body itself.
 *
 * JSON does not come near it: of the JSON inscriptions in a sample of 216
 * mainnet blocks (heights 767505 to 980655) the most uniform one, 186,954
 * bytes, shrinks to a tenth with brotli.
 */
export function inspectedSize(storedSize: number): number {
  return Math.min(1024 + 32 * storedSize, MAX_DECOMPRESSED_SIZE);
}

/** Longest time in ms the analyser decodes before other work gets its turn. */
const BUSY_TIME = 20;

let busySince = 0;

/** Lets other work run when the last pause is longer ago than BUSY_TIME. */
export async function yieldWhenBusy(): Promise<void> {
  if (performance.now() - busySince >= BUSY_TIME) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    busySince = performance.now();
  }
}

/**
 * The key under which a BRC-20 or SRC-20 token is one and the same: its ticker
 * in full Unicode lowercase, so `ordi` and `ORDI` are one token while `café`
 * and `cafe` are two. OPI (`to_lowercase`, brc20_indexer.rs:1966) and
 * stampchain (`lower`, src20.py:101) compare the same way.
 *
 * The key of a valid ticker has at most 6 characters: a BRC-20 ticker has at
 * most 6 UTF-8 bytes, an SRC-20 ticker at most 5 characters, and the only
 * character whose lowercase is longer (İ) takes two bytes itself.
 */
export function tickerKey(ticker: string): string {
  return ticker.toLowerCase();
}

/**
 * Returns one spelling for all spellings of a ticker with the same `tickerKey`:
 * the first one that was asked for.
 *
 * @param spellings - `tickerKey` to the spelling that stands for it, filled by this function.
 */
export function oneSpelling(spellings: Map<string, string>, ticker: string): string {
  const key = tickerKey(ticker);
  const known = spellings.get(key);
  if (known !== undefined) {
    return known;
  }
  spellings.set(key, ticker);
  return ticker;
}

/**
 * Converts a Map of identifier to count into Activities format.
 *
 * @param data - A Map whose keys are identifiers and whose values are counts.
 * @returns A multi-dimensional array of Activities, where each entry is [identifier, count].
 *
 * Takes a `Map` rather than a plain object so a mint identifier that collides
 * with an `Object.prototype` member (a BRC-20/SRC-20 tick is arbitrary text, so
 * "constructor", "__proto__", "toString" are all valid ticks) counts as an
 * ordinary key instead of walking the prototype chain and corrupting the tally.
 *
 * @example
 * const data = new Map([['id1', 10], ['id2', 20]]);
 * const result = convertToActivities(data);
 * // result: [['id1', 10], ['id2', 20]]
 */
export function convertToActivities(data: Map<string, number>): MintActivities {
  return [...data.entries()];
}

/**
 * Escapes a text field of the compact formats. A ticker is any text, a rune
 * symbol any character, and the supply, limit and decimals of a deploy are the
 * text of the inscription (`21,000,000`). All of them can hold the separators
 * `,` and `|`: these two and `%` itself are written as in a URL.
 *
 * ordpool's backend builds the same strings in SQL
 * (OrdpoolBlocksRepository.ts, ORDPOOL_ACTIVITY_DB_FIELDS) and has to escape
 * the same three characters in the same fields there, `%` first. The
 * `compactTo...` functions undo it, a caller must not do so again.
 */
export function escapeCompactField(text: string): string {
  return text.replace(/%/g, '%25').replace(/,/g, '%2C').replace(/\|/g, '%7C');
}

/** Reads a text field written by `escapeCompactField`. Any other `%` stays as it is. */
export function unescapeCompactField(text: string): string {
  return text.replace(/%(25|2C|7C)/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}

/**
 * Splits a compact list into its entries and each entry into its fields. An
 * entry with fewer fields than `fieldCount` (a list that was cut off) is left
 * out, further fields are ignored.
 */
function splitCompactEntries(data: string, fieldCount: number): string[][] {
  if (!data) {
    return [];
  }

  return data.split(',')
    .map(entry => entry.split('|', fieldCount))
    .filter(fields => fields.length === fieldCount);
}

/**
 * Converts an array of mint activities into a compact comma-separated string format.
 * Each activity is represented as `identifier,count`, the identifier escaped (`escapeCompactField`).
 *
 * @param data - The array of mint activities to compact.
 * @returns A comma-separated string where each activity is represented as `identifier,count`.
 */
export function mintActivityToCompact(data: MintActivities): string {
  return data.map(([identifier, count]) => `${escapeCompactField(identifier)},${count}`).join(',');
}

/**
 * Converts a compact comma-separated string of mint activities into an array of mint activities.
 * Each activity in the string is represented as `identifier,count`. One without a count is left out.
 *
 * @param data - A comma-separated string where each activity is represented as `identifier,count`.
 * @returns An array of mint activities as tuples `[identifier, count]`.
 */
export function compactToMintActivity(data: string): MintActivities {
  if (!data) {
    return [];
  }

  return data.split(',').reduce<MintActivities>((acc, entry, index, array) => {
    if (index % 2 === 0) {
      const identifier = unescapeCompactField(entry);
      const count = array[index + 1];
      if (count) {
        acc.push([identifier, Number(count)]);
      }
    }
    return acc;
  }, []);
}

/**
 * Constructs a flat RuneEtchAttempt object from the given parameters.
 *
 * @param txId - The transaction ID of the etching attempt.
 * @param blockHeight - The block height where the transaction occurred.
 * @param txIndex - The index of the transaction within the block.
 * @param etchingSpec - The complete specification of the rune etching.
 * @returns A flat RuneEtchAttempt object or null if the etchingSpec is undefined.
 */
export function contructRuneEtchAttempt(
  txId: string,
  blockHeight: number,
  txIndex: number,
  etchingSpec: RuneEtchingSpec | undefined
): RuneEtchAttempt | null {
  if (!etchingSpec) {
    return null;
  }

  return {
    txId,
    runeId: `${blockHeight}:${txIndex}`,
    runeName: etchingSpec.runeName,
    divisibility: etchingSpec.divisibility,
    premine: etchingSpec.premine?.toString(),
    symbol: etchingSpec.symbol,
    cap: etchingSpec.terms?.cap?.toString(),
    amount: etchingSpec.terms?.amount?.toString(),
    offsetStart: etchingSpec.terms?.offset?.start?.toString(),
    offsetEnd: etchingSpec.terms?.offset?.end?.toString(),
    heightStart: etchingSpec.terms?.height?.start?.toString(),
    heightEnd: etchingSpec.terms?.height?.end?.toString(),
    turbo: etchingSpec.turbo,
  };
}

/**
 * Converts an array of RuneEtchAttempt objects to a compact string format.
 * Each property is separated by a pipe (`|`), and each attempt is separated by a comma (`,`).
 * Undefined values are replaced with empty strings, the symbol is escaped (`escapeCompactField`).
 *
 * @param attempts - Array of RuneEtchAttempt objects to be converted.
 * @returns A compact string representing the array of RuneEtchAttempt objects.
 */
export function runeEtchAttemptsToCompact(attempts: RuneEtchAttempt[]): string {
  return attempts
    .map(a =>
      [
        a.txId,
        a.runeId,
        a.runeName || '',
        a.divisibility ?? '',
        a.premine ?? '',
        escapeCompactField(a.symbol || ''),
        a.cap ?? '',
        a.amount ?? '',
        a.offsetStart ?? '',
        a.offsetEnd ?? '',
        a.heightStart ?? '',
        a.heightEnd ?? '',
        a.turbo ? '1' : '' // Turbo is represented as '1' for true and empty for false.
      ].join('|')
    )
    .join(',');
}

/**
 * Converts a compact string format back to an array of RuneEtchAttempt objects.
 *
 * @param data - Compact string representing RuneEtchAttempt objects.
 * @returns An array of parsed RuneEtchAttempt objects.
 */
export function compactToRuneEtchAttempts(data: string): RuneEtchAttempt[] {
  return splitCompactEntries(data, 13).map(fields => {
    const [
      txId,
      runeId,
      runeName,
      divisibility,
      premine,
      symbol,
      cap,
      amount,
      offsetStart,
      offsetEnd,
      heightStart,
      heightEnd,
      turbo
    ] = fields;

    return {
      txId,
      runeId,
      runeName: runeName || undefined,
      divisibility: divisibility ? Number(divisibility) : undefined,
      premine: premine || undefined,
      symbol: symbol ? unescapeCompactField(symbol) : undefined,
      cap: cap || undefined,
      amount: amount || undefined,
      offsetStart: offsetStart || undefined,
      offsetEnd: offsetEnd || undefined,
      heightStart: heightStart || undefined,
      heightEnd: heightEnd || undefined,
      turbo: turbo === '1',
    };
  });
}

/**
 * Converts an array of BRC-20 deploy attempts into a compact comma-separated string format.
 * Each attempt's values are separated by pipes (|), the texts are escaped (`escapeCompactField`).
 *
 * @param data - The array of BRC-20 deploy attempts to compact.
 * @returns A comma-separated string where each attempt is represented as `txId|ticker|maxSupply|mintLimit|decimals`.
 */
export function brc20DeployAttemptsToCompact(data: Brc20DeployAttempt[]): string {
  return data
    .map(a => `${a.txId}|${[a.ticker, a.maxSupply, a.mintLimit ?? '', a.decimals ?? ''].map(escapeCompactField).join('|')}`)
    .join(',');
}

/**
 * Converts a compact comma-separated string of BRC-20 deploy attempts into an array of BRC-20 deploy attempts.
 *
 * @param data - A comma-separated string where each attempt is represented as `txId|ticker|maxSupply|mintLimit|decimals`.
 * @returns An array of BRC-20 deploy attempts.
 */
export function compactToBrc20DeployAttempts(data: string): Brc20DeployAttempt[] {
  return compactToSrc20DeployAttempts(data).map(attempt => ({
    ...attempt,
    mintLimit: attempt.mintLimit || undefined,
  }));
}

/**
 * Converts an array of SRC-20 deploy attempts into a compact comma-separated string format.
 * Each attempt's values are separated by pipes (|), the texts are escaped (`escapeCompactField`).
 *
 * @param data - The array of SRC-20 deploy attempts to compact.
 * @returns A comma-separated string where each attempt is represented as `txId|ticker|maxSupply|mintLimit|decimals`.
 */
export function src20DeployAttemptsToCompact(data: Src20DeployAttempt[]): string {
  return data
    .map(a => `${a.txId}|${[a.ticker, a.maxSupply, a.mintLimit, a.decimals ?? ''].map(escapeCompactField).join('|')}`)
    .join(',');
}

/**
 * Converts a compact comma-separated string of SRC-20 deploy attempts into an array of SRC-20 deploy attempts.
 *
 * @param data - A comma-separated string where each attempt is represented as `txId|ticker|maxSupply|mintLimit|decimals`.
 * @returns An array of SRC-20 deploy attempts.
 */
export function compactToSrc20DeployAttempts(data: string): Src20DeployAttempt[] {
  return splitCompactEntries(data, 5).map(([txId, ...texts]) => {
    const [ticker, maxSupply, mintLimit, decimals] = texts.map(unescapeCompactField);
    return {
      txId,
      ticker,
      maxSupply,
      mintLimit,
      decimals: decimals || undefined
    };
  });
}

/**
 * Converts CatTraits into a compact format with all colors suitable for storage in the database.
 *
 * @param traits The CatTraits object to convert.
 * @returns Compact representation of the cat colors.
 */
export function traitsToCompactColors(traits: CatTraits): {
  catColors: string;
  backgroundColors: string;
  glassesColors: string;
} {
  return {
    catColors: traits.catColors.join(';').replace(/#/g, ''),
    backgroundColors: traits.backgroundColors.join(';').replace(/#/g, ''),
    glassesColors: traits.glassesColors.join(';').replace(/#/g, ''),
  };
}

/**
 * Converts compact database fields back into a CatTraits object.
 *
 * @param catColors Compact cat colors.
 * @param backgroundColors Compact background colors.
 * @param glassesColors Compact glasses colors.
 * @returns The full CatTraits object.
 */
export function compactColorsToTraits(
  catColors: string,
  backgroundColors: string,
  glassesColors: string
): Partial<CatTraits> {
  return {
    catColors: catColors.split(';').map(color => `#${color}`),
    backgroundColors: backgroundColors.split(';').map(color => `#${color}`),
    glassesColors: glassesColors.split(';').map(color => `#${color}`)
  };
}

/**
 * Constructs a `Cat21Mint` object from a parsed CAT-21 object and its associated transaction details.
 *
 * @param cat - The parsed CAT-21 object containing the traits of the CAT-21 mint.
 * @param txIndex - The index of the transaction within the block.
 * @param tx - The detailed transaction object containing status, outputs, and other metadata.
 * @returns A `Cat21Mint` object if traits are present; otherwise, `null`.
 *
 * @remarks
 * - The `number` field will be populated later based on the ordering of transactions.
 * - The `sat` field requires an external query to determine the number of the first satoshi in the transaction.
 * - Uses 'ERROR' as a fallback for missing or invalid `blockId` and `firstOwner`. These cases should never happen in practice.
 * - Returns `null` if the CAT-21 traits are unavailable (should never happen in practice).
 */
export function constructCat21Mint(
  cat: ParsedCat21,
  txIndex: number,
  tx: TransactionSimplePlus): Cat21Mint | null {

    const traits = cat.getTraits();

    if (!traits) {
      return null;
    }

    const catMint: Cat21Mint = {
      transactionId: tx.txid,
      blockId: tx.status.block_hash || 'ERROR', // 'ERROR' should never happen
      txIndex,
      number: undefined, // Numbering will be done later
      feeRate: tx.fee / (tx.weight / 4),
      blockHeight: tx.status.block_height || -1, // -1 should never happen
      blockTime: tx.status.block_time || -1, // -1 should never happen
      fee: tx.fee,
      size: tx.size,
      weight: tx.weight,
      value: tx.vout[0]?.value ?? -1, // -1 should never happen
      sat: undefined, // must be added later -- requires external query for sat number
      firstOwner: tx.vout[0]?.scriptpubkey_address ?? 'ERROR', // 'ERROR' should never happen
      traits,
    };

    return catMint;
}

/**
 * Converts a compact string to an array of MinimalCat21Mint objects.
 *
 * @param compact - A string in the format: "transactionId|fee|weight,transactionId2|fee2|weight2,...".
 * @returns An array of MinimalCat21Mint objects.
 */
export function compactToMinimalCat21Mints(compact: string): MinimalCat21Mint[] {
  return splitCompactEntries(compact, 3)
    .filter(([, fee, weight]) => fee && weight)
    .map(([transactionId, fee, weight]) => ({
      transactionId,
      fee: parseInt(fee, 10),
      weight: parseInt(weight, 10),
    }));
}

/**
 * Converts an array of MinimalCat21Mint objects to a compact string.
 *
 * @param mints - An array of MinimalCat21Mint objects.
 * @returns A string in the format: "transactionId|fee|weight,transactionId2|fee2|weight2,...".
 */
export function minimalCat21MintsToCompact(mints: MinimalCat21Mint[]): string {
  return mints
    .map((mint) => `${mint.transactionId}|${mint.fee}|${mint.weight}`)
    .join(',');
}
