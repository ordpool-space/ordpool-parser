import { isJsonWhitespace } from '../lib/json-tokens';
import { hasReservedKeyInJson } from '../lib/reserved-keys';

/**
 * Parses raw JSON content for any stamps-family / inscription-family protocol
 * with a `p` discriminator field and an `op` operation field. Returns the
 * parsed object if `p` matches `protocolId` and `op` is one of `allowedOps`;
 * otherwise null.
 *
 * Shared skeleton used by parseBrc20Content / parseSrc20Content /
 * parseSrc721Content / parseSrc101Content -- they all need exactly this:
 * type-check, JSON.parse-with-trim, `p` match, `op` whitelist.
 *
 * Liberal parsing: callers run their own getXxxFlaws() afterwards to enforce
 * per-protocol field rules.
 *
 * `caseInsensitive`: read the top-level keys in lowercase (a later key wins),
 * compare `p` and `op` ignoring case and return the object with lowercase keys
 * and `op` lowercased, for protocols whose reference indexer does the same (the
 * Stamps family, models.py:338). BRC-20 stays exact.
 *
 * Only the white space JSON allows may surround the object. A byte order mark
 * or a no-break space makes it invalid JSON, for the references as well.
 *
 * Content with a reserved key is of no protocol, see `hasReservedKeyInJson`.
 */
export function parseProtocolJson<T>(
  content: string,
  protocolId: string,
  allowedOps: readonly string[],
  caseInsensitive = false,
): T | null {
  if (typeof content !== 'string' || !content) {
    return null;
  }

  try {
    if (!isWrappedInBraces(content)) {
      return null;
    }

    let parsed = JSON.parse(content);
    if (caseInsensitive) {
      parsed = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key.toLowerCase(), value]));
      if (typeof parsed?.p !== 'string' || parsed.p.toLowerCase() !== protocolId) {
        return null;
      }
      const op = typeof parsed.op === 'string' ? parsed.op.toLowerCase() : undefined;
      return op !== undefined && allowedOps.includes(op) && !hasReservedKeyInJson(content) ? { ...parsed, op } as T : null;
    }

    if (parsed?.p !== protocolId) {
      return null;
    }

    if (allowedOps.includes(parsed.op) && !hasReservedKeyInJson(content)) {
      return parsed as T;
    }

    return null;
  } catch {
    return null;
  }
}

/** Cheap check before JSON.parse, which is slow on text that is no JSON. */
function isWrappedInBraces(content: string): boolean {
  let start = 0;
  let end = content.length - 1;
  while (start < end && isJsonWhitespace(content[start])) {
    start++;
  }
  while (end > start && isJsonWhitespace(content[end])) {
    end--;
  }
  return content[start] === '{' && content[end] === '}';
}
