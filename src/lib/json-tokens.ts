const STRUCTURAL = '{}[]:,';
const ENDS_LITERAL = '{}[]:," \t\r\n';

/**
 * Reads the tokens of a JSON text in order, each exactly as it is written:
 * a bracket, a colon, a comma, a string with its quotes, or a number, `true`,
 * `false` or `null`. White space between tokens is skipped.
 *
 * JSON.parse rounds numbers above 2^53, drops repeated keys and reorders keys
 * that look like numbers; the tokens keep all of it.
 *
 * @param json - Valid JSON. The caller checks it, tokens of other text mean nothing.
 */
export function* jsonTokens(json: string): Generator<string> {
  let position = 0;
  while (position < json.length) {
    const start = position;
    const first = json[position++];
    if (isJsonWhitespace(first)) {
      continue;
    }
    if (first === '"') {
      while (position < json.length && json[position] !== '"') {
        position += json[position] === '\\' ? 2 : 1;
      }
      position++;
    } else if (!STRUCTURAL.includes(first)) {
      while (position < json.length && !ENDS_LITERAL.includes(json[position])) {
        position++;
      }
    }
    yield json.slice(start, position);
  }
}

/** The four characters JSON allows between tokens (RFC 8259, section 2). */
export function isJsonWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r';
}

/**
 * One escape of a JSON string: a surrogate pair, half of one (captured), or
 * any other escape by its first two characters, so that the text of an
 * escaped backslash is never read as an escape.
 */
const JSON_ESCAPE = /\\(?:u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F][0-9a-fA-F]{2}|(u[dD][89a-fA-F][0-9a-fA-F]{2})|.)/g;

/**
 * True when a key or a value holds half of a surrogate pair as an escape
 * (`\ud800`). Such a string has no UTF-8 form. JSON.parse accepts it, stricter
 * readers reject the whole text. A value that a repeated key overwrites counts
 * as well, which is why this reads the text and not the parsed object.
 *
 * @param json - Valid JSON, decoded from UTF-8. The caller checks it.
 */
export function hasLoneSurrogateEscape(json: string): boolean {
  for (const [, half] of json.matchAll(JSON_ESCAPE)) {
    if (half !== undefined) {
      return true;
    }
  }
  return false;
}

/**
 * True when objects and arrays are nested more than `limit` levels deep. Stops
 * at the first level too many.
 *
 * @param json - Valid JSON. The caller checks it.
 */
export function isJsonDeeperThan(json: string, limit: number): boolean {
  let depth = 0;
  for (const token of jsonTokens(json)) {
    if (token === '{' || token === '[') {
      if (++depth > limit) {
        return true;
      }
    } else if (token === '}' || token === ']') {
      depth--;
    }
  }
  return false;
}
