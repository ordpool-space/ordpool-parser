import { hasReservedKeyInJson, hasReservedKeyInValue } from './reserved-keys';

const asMaps = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(asMaps)
    : typeof value === 'object' && value !== null ? new Map(Object.entries(value).map(([key, item]) => [key, asMaps(item)]))
      : value;

/**
 * SYNTHETIC INPUT, no real transaction with a reserved key is known: none of the
 * 120,365 JSON texts, 1,325 metadata values and 1,284 atomicals in a sample of
 * 216 mainnet blocks (heights 767505 to 980655) has one.
 */
describe('SYNTHETIC INPUT: reserved keys', () => {

  it.each([
    '{"__proto__":{"a":1}}', '{"__proto__":null}', '{"__PROTO__":1}', '{"a":[1,[{"b":2,"__proto__":3}]]}',
    '{"constructor":{"prototype":{"a":1}}}', '{"a":{"Constructor":{"b":1,"PROTOTYPE":1}}}',
    '{"$serde_json::private::Number":"1"}', '{"$serde_json::private::RawValue":1}', '{"a":{"$serde_json::private::":1}}',
    String.raw`{"\u005f_proto__":1}`, String.raw`{"\u0024serde\u005fjson::private::Number":"a"}`,
    '{ "__proto__" \n\t : 1 }',
  ])('finds one in %s', json => {
    expect(hasReservedKeyInJson(json)).toBe(true);
    expect(hasReservedKeyInValue(JSON.parse(json))).toBe(true);
    expect(hasReservedKeyInValue(asMaps(JSON.parse(json)))).toBe(true);
  });

  it.each([
    '{"a":"__proto__"}', '["__proto__"]', '"__proto__"', '{"a":"$serde_json::private::Number"}', '{"proto":1,"_proto_":1,"__proto__ ":1}',
    '{"prototype":"yes","constructor":"Bob"}', '{"constructor":[{"prototype":1}]}', '{"constructor":{"a":{"prototype":1}}}',
    '{"constructor":{},"prototype":1}', '{"constructor":1,"a":{"prototype":1}}', '{"constructor":{"a":1},"b":{"prototype":1}}',
    '[{"constructor":1},{"prototype":1}]',
    '{"serde_json::private::Number":1}', '{"$serde_json":1}', String.raw`{"\\u005f_proto__":1}`, String.raw`{"a":"\"__proto__\":1"}`,
    '{}', '[]', '1', 'null',
  ])('finds none in %s', json => {
    expect(hasReservedKeyInJson(json)).toBe(false);
    expect(hasReservedKeyInValue(JSON.parse(json))).toBe(false);
    expect(hasReservedKeyInValue(asMaps(JSON.parse(json)))).toBe(false);
  });

  it('finds one in a value that a repeated key overwrites', () => {
    expect(hasReservedKeyInJson('{"a":{"__proto__":1},"a":1}')).toBe(true);
  });

  it('reads 100,000 levels', () => {
    const levels = 100_000;
    const nest = (inner: string) => '{"a":'.repeat(levels) + inner + '}'.repeat(levels);
    expect(hasReservedKeyInJson(nest('1'))).toBe(false);
    expect(hasReservedKeyInJson(nest('{"__proto__":1}'))).toBe(true);
    let value: unknown = JSON.parse('{"__proto__":1}');
    for (let level = 0; level < levels; level++) {
      value = [value];
    }
    expect(hasReservedKeyInValue(value)).toBe(true);
  });

  it('compares only text keys', () => {
    let key: unknown = '__proto__';
    for (let level = 0; level < 100_000; level++) {
      key = [key];
    }
    expect(hasReservedKeyInValue(new Map([[key, 1]]))).toBe(false);
    expect(hasReservedKeyInValue(new Map([[key, new Map([['__proto__', 1]])]]))).toBe(true);
  });

  it('skips binary data and keys that are no text', () => {
    expect(hasReservedKeyInValue(new Map<unknown, unknown>([[0, new Uint8Array(3)], [null, 1]]))).toBe(false);
  });
});
