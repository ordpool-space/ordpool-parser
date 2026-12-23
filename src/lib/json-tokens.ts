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
