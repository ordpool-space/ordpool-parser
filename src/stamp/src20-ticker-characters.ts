/**
 * The characters an SRC-20 ticker may have, as hexadecimal code points and
 * inclusive ranges of them.
 */
const ALLOWED_RANGES = parseRanges(`
  21 23-26 28-2A 2E 30-39 3C-5A 5E-5F 61-7A 7E
  1F004 1F0CF 1F170-1F171 1F17E-1F17F 1F18E 1F191-1F19A 1F201-1F202 1F21A 1F22F 1F232-1F23A
  1F250-1F251 1F300-1F321 1F324-1F393 1F396-1F397 1F399-1F39B 1F39E-1F3F0 1F3F3-1F3F5 1F3F7-1F3FA
  1F400-1F4FD 1F4FF-1F53D 1F549-1F54E 1F550-1F567 1F56F-1F570 1F573-1F57A 1F587 1F58A-1F58D 1F590
  1F595-1F596 1F5A4-1F5A5 1F5A8 1F5B1-1F5B2 1F5BC 1F5C2-1F5C4 1F5D1-1F5D3 1F5DC-1F5DE 1F5E1 1F5E3
  1F5E8 1F5EF 1F5F3 1F5FA-1F64F 1F680-1F6C5 1F6CB-1F6D2 1F6D5-1F6D7 1F6E0-1F6E5 1F6E9 1F6EB-1F6EC
  1F6F0 1F6F3-1F6FC 1F7E0-1F7EB 1F90C-1F93A 1F93C-1F945 1F947-1F978 1F97A-1F9CB 1F9CD-1F9FF
  1FA70-1FA74 1FA78-1FA7A 1FA80-1FA86 1FA90-1FAA8 1FAB0-1FAB6 1FAC0-1FAC2 1FAD0-1FAD6
`);

/*
 * The first line of the table is ASCII: digits, letters and
 * ! # $ % & ( ) * . < = > ? @ ^ _ ~
 *
 * The other lines are the emoji of Unicode 13.0 from U+1F000 on, without the
 * regional indicators (1F1E6 to 1F1FF) and the skin tones (1F3FB to 1F3FF).
 * The table is spelled out because the emoji property of a regular expression
 * follows the Unicode version of the browser, and the answer has to be the same
 * everywhere.
 */

type CodePointRange = readonly [first: number, last: number];

function parseRanges(table: string): CodePointRange[] {
  return table.trim().split(/\s+/).map(range => {
    const [first, last = first] = range.split('-');
    return [parseInt(first, 16), parseInt(last, 16)];
  });
}

/** True when the string is one single character that an SRC-20 ticker may have. */
export function isSrc20TickerCharacter(character: string): boolean {
  const codePoint = character.codePointAt(0);
  if (codePoint === undefined || character !== String.fromCodePoint(codePoint)) {
    return false;
  }
  return ALLOWED_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);
}
