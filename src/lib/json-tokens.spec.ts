import { jsonTokens } from './json-tokens';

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
