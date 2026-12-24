import { hasLoneSurrogateEscape, isJsonDeeperThan, jsonTokens } from './json-tokens';

describe('jsonTokens', () => {
  it('reads every token as it is written', () => {
    expect([...jsonTokens('{"a" : [1.0,\t-2e5, true,null],\r\n"b\\"}":"\\\\"}')]).toEqual([
      '{', '"a"', ':', '[', '1.0', ',', '-2e5', ',', 'true', ',', 'null', ']', ',', '"b\\"}"', ':', '"\\\\"', '}',
    ]);
  });

  it('reads a single value and an empty text', () => {
    expect([...jsonTokens(' 12345678901234567890 ')]).toEqual(['12345678901234567890']);
    expect([...jsonTokens('')]).toEqual([]);
  });
});

describe('hasLoneSurrogateEscape', () => {
  it('finds half of a surrogate pair in keys and values', () => {
    for (const json of [
      String.raw`"\ud800"`, String.raw`"\uDFFF"`, String.raw`"\ude00\ud83d"`, String.raw`"\ud83d\ud83d\ude00"`,
      String.raw`"\\\ud800"`, String.raw`"\ud83d\\ude00"`, String.raw`"\ud83d \ude00"`, String.raw`{"\ud800":1}`, String.raw`{"a":"\ud800","a":1}`,
    ]) {
      expect(hasLoneSurrogateEscape(json)).toBe(true);
    }
  });

  it('accepts pairs, other escapes and the text of an escaped backslash', () => {
    for (const json of [
      String.raw`"\ud83d\ude00"`, String.raw`"\uDBFF\uDFFF\ud800\udc00"`, String.raw`"\ud7ff\ue000"`, String.raw`"\\ud800"`,
      String.raw`"\\\\udc00"`, String.raw`"\"\/\b\f\n\r\t"`, '"😀 ud800"', '{}', '',
    ]) {
      expect(hasLoneSurrogateEscape(json)).toBe(false);
    }
  });

  it('agrees with the parsed string for every mix of up to four parts', () => {
    const parts = [String.raw`\ud83d`, String.raw`\uDE00`, String.raw`\\`, 'ude00', String.raw`\n`, 'a'];
    let mixes = [''];
    for (let length = 1; length <= 4; length++) {
      mixes = mixes.flatMap(mix => parts.map(part => mix + part));
      for (const mix of mixes) {
        const parsed: string = JSON.parse(`"${mix}"`);
        const survives = new TextDecoder().decode(new TextEncoder().encode(parsed)) === parsed;
        expect([mix, hasLoneSurrogateEscape(`"${mix}"`)]).toEqual([mix, !survives]);
      }
    }
  });
});

describe('isJsonDeeperThan', () => {
  it('counts the levels that are open at the same time, not the brackets', () => {
    expect(isJsonDeeperThan('[[1],[2],{"a":[]}]', 3)).toBe(false);
    expect(isJsonDeeperThan('[[1],[2],{"a":[]}]', 2)).toBe(true);
    expect(isJsonDeeperThan('"[[[["', 0)).toBe(false);
    expect(isJsonDeeperThan(String.raw`["\"[[[["]`, 1)).toBe(false);
  });
});
