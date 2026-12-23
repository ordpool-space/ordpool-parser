import { AtomicalParserService } from '../atomical/atomical-parser.service';
import { TransactionSimple } from '../types/transaction-simple';
import { CBOR } from './cbor';
import { bytesToHex, hexToBytes } from './conversions';

/**
 * Every key of a CBOR map is an own property of the decoded object, whatever
 * its name. The data is synthetic.
 */

const text = (value: string) => (0x60 + value.length).toString(16) + bytesToHex(new TextEncoder().encode(value));
const PROTO = text('__proto__');
const decode = (hex: string) => CBOR.decode(hexToBytes(hex)) as Record<string, unknown>;

describe('CBOR map keys', () => {
  it.each([
    ['a map', 'a1' + text('x') + '01', { x: 1 }],
    ['a number', '07', 7],
    ['null', 'f6', null],
  ])('keeps the key __proto__ with %s as value', (_name, valueHex, value) => {
    const decoded = decode('a2' + PROTO + valueHex + text('b') + '02');
    expect(Object.entries(decoded)).toEqual([['__proto__', value], ['b', 2]]);
    expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype);
    expect(decoded['x']).toBeUndefined();
  });

  it('keeps it in a map of indefinite length and when the key is a list', () => {
    expect(Object.keys(decode('bf' + PROTO + '01' + 'ff'))).toEqual(['__proto__']);
    expect(Object.keys(decode('a1' + '81' + PROTO + 'a0'))).toEqual(['__proto__']);
  });

  it('writes it to JSON', () => {
    expect(JSON.stringify(decode('a1' + PROTO + 'a1' + text('x') + '01'))).toBe('{"__proto__":{"x":1}}');
  });

  it('leaves ordinary objects alone', () => {
    decode('a1' + PROTO + 'a1' + text('x') + '01');
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
  });

  it('takes the last value of a repeated key, in the place of the first', () => {
    expect(Object.entries(decode('a3' + text('a') + '01' + text('b') + '02' + text('a') + '03'))).toEqual([['a', 3], ['b', 2]]);
  });

  it('returns properties that can be changed and deleted', () => {
    const decoded = decode('a1' + text('a') + '01');
    expect(Object.getOwnPropertyDescriptor(decoded, 'a')).toEqual({ value: 1, writable: true, enumerable: true, configurable: true });
  });

  it('reads the args of an atomical only from its own keys', () => {
    const args = 'a1' + text('request_ticker') + text('abc');
    const parse = (payloadHex: string) => {
      const envelope = '0063' + '04' + '61746f6d' + '03' + '646674' + (payloadHex.length / 2).toString(16).padStart(2, '0') + payloadHex + '68';
      const leaf = '20' + '07'.repeat(32) + 'ac' + envelope;
      const transaction = {
        txid: 'ab'.repeat(32),
        vin: [{ txid: 'cd'.repeat(32), scriptsig: '', witness: ['aa'.repeat(64), leaf, 'c0' + '22'.repeat(32)] }],
        vout: [],
      } as unknown as TransactionSimple;
      return AtomicalParserService.parse(transaction);
    };
    expect(parse('a1' + text('args') + args)?.getArgs()).toEqual({ request_ticker: 'abc' });
    expect(parse('a1' + PROTO + 'a1' + text('args') + args)?.getArgs()).toBeNull();
  });
});
