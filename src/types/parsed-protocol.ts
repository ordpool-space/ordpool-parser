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
 * `caseInsensitive`: compare `p` and `op` ignoring case and return the object
 * with `op` lowercased, for protocols whose reference indexer upper- or
 * lowercases both before comparing (the Stamps family). BRC-20 stays exact.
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
    const trimmed = content.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      return null;
    }

    const parsed = JSON.parse(trimmed);
    if (caseInsensitive) {
      if (typeof parsed?.p !== 'string' || parsed.p.toLowerCase() !== protocolId) {
        return null;
      }
      const op = typeof parsed.op === 'string' ? parsed.op.toLowerCase() : undefined;
      return op !== undefined && allowedOps.includes(op) ? { ...parsed, op } as T : null;
    }

    if (parsed?.p !== protocolId) {
      return null;
    }

    if (allowedOps.includes(parsed.op)) {
      return parsed as T;
    }

    return null;
  } catch {
    return null;
  }
}
