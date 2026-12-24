import { Arc4 } from '../lib/arc4';
import { bytesToHex, concatUint8Arrays, hexToBytes } from '../lib/conversions';
import { isSrc20TickerCharacter } from './src20-ticker-characters';
import { readStamp, StampInput } from './stamp-reader';

/**
 * Rules of `readStamp` on SYNTHETIC INPUT, one per test. Real transactions are
 * covered in src/mapping/parser-protocols/stamps.contract.spec.ts.
 */

const TXID = '5f'.repeat(32);
const BURN_KEY = '02' + '22'.repeat(32);
const OTHER_KEY = '02' + '11'.repeat(32);
const SRC20 = '{"p":"src-20","op":"mint","tick":"TEST","amt":"1"}';
const SRC721 = '{"p":"src-721","op":"mint"}';

const ascii = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0));

/** Length, content, then zeros up to a multiple of `size`, cut into pieces of `size`. */
function pieces(content: string, size: number): Uint8Array[] {
  const data = concatUint8Arrays([Uint8Array.of(content.length >> 8, content.length & 0xff), ascii(content)]);
  const count = Math.ceil(data.length / size);
  const padded = new Uint8Array(count * size);
  padded.set(data);
  return Array.from({ length: count }, (_, i) => padded.slice(i * size, (i + 1) * size));
}

const p2wsh = (program: Uint8Array) => '0020' + bytesToHex(program);
const witnessOutputs = (content: string) => pieces(content, 32).map(p2wsh);

/** 1-of-3 multisig outputs with encrypted content, two keys of 31 data bytes each. */
function multisigOutputs(content: string, thirdKey = BURN_KEY): string[] {
  const plain = concatUint8Arrays(pieces(content, 62));
  const data = new Arc4(hexToBytes(TXID)).processBytes(plain);
  return Array.from({ length: data.length / 62 }, (_, i) => {
    const key = (offset: number) => '21' + '02' + bytesToHex(data.slice(i * 62 + offset, i * 62 + offset + 31)) + '00';
    return '51' + key(0) + key(31) + '21' + thirdKey + '53ae';
  });
}

const read = (scripts: string[], rest: Partial<StampInput> = {}) =>
  readStamp({ height: 900_000, scripts, firstInputTxid: TXID, ...rest });

const issuance = (quantity: bigint, description = 'stamp:') => ({ assetName: 'A95428956661682177', quantity, description });

describe('readStamp without a stamp issuance', () => {

  it('reads the text from the P2WSH outputs behind output 0', () => {
    const scripts = witnessOutputs(`stamp:${SRC20}`);
    expect(read([p2wsh(ascii('x'.repeat(32))), ...scripts])).toEqual({ kind: 'src-20', text: SRC20 });
    expect(read(['6a', ...scripts])).toEqual({ kind: 'src-20', text: SRC20 });
  });

  it('reads encrypted multisig outputs only with a burn key in the third slot', () => {
    expect(read(multisigOutputs(`stamp:${SRC20}`))).toEqual({ kind: 'src-20', text: SRC20 });
    expect(read(multisigOutputs(`stamp:${SRC20}`, OTHER_KEY))).toBeNull();
  });

  it('witness data decides alone, even when it is not valid', () => {
    const multisig = multisigOutputs(`stamp:${SRC20}`);
    const invalid = p2wsh(ascii('no length and no prefix in here.'));
    expect(read([...multisig, invalid])).toBeNull();
    // In output 0 it is no witness data, so the multisig outputs count
    expect(read([invalid, ...multisig])).toEqual({ kind: 'src-20', text: SRC20 });
  });

  it('takes the protocol from `P` when `p` is absent or null', () => {
    const text = (json: string) => read(['6a', ...witnessOutputs(`stamp:${json}`)]);
    expect(text('{"P":"SRC-20"}')).toEqual({ kind: 'src-20', text: '{"P":"SRC-20"}' });
    expect(text('{"p":null,"P":"src-20"}')).toEqual({ kind: 'src-20', text: '{"p":null,"P":"src-20"}' });
    expect(text('{"p":"other","P":"src-20"}')).toBeNull();
  });
});

describe('readStamp with a stamp issuance', () => {

  const jsonStamp = { kind: 'stamp', mimeType: 'application/json', suffix: 'json', class: 'cursed' };

  it('SRC-721 needs a quantity of at most 1 and a declared type other than HTML or SVG', () => {
    const scripts = witnessOutputs(SRC721);
    expect(read(scripts, { issuance: issuance(1n) })).toEqual({ kind: 'src-721', text: SRC721 });
    expect(read(scripts, { issuance: issuance(2n) })).toEqual({ ...jsonStamp, file: ascii(SRC721) });
    expect(read(scripts, { issuance: issuance(1n, 'stamp:text/html;QUJD') })).toEqual({ ...jsonStamp, file: ascii(SRC721) });
    expect(read(scripts, { issuance: issuance(1n, 'stamp:image/svg+xml;QUJD') })).toEqual({ ...jsonStamp, file: ascii(SRC721) });
    expect(read(scripts, { issuance: issuance(1n, 'stamp:image/png;QUJD') })).toEqual({ kind: 'src-721', text: SRC721 });
  });

  it('SRC-20 needs quantity 0', () => {
    const scripts = multisigOutputs('');
    const description = `stamp:${btoa(SRC20)}`;
    expect(read(scripts, { height: 795_999, issuance: issuance(0n, description) })).toEqual({ kind: 'src-20', text: SRC20 });
    expect(read(scripts, { height: 795_999, issuance: issuance(1n, description) })).toEqual({ ...jsonStamp, file: ascii(SRC20) });
  });

  it('a JSON array is no stamp, a JSON object without a protocol is a cursed one', () => {
    expect(read(witnessOutputs('[1,2]'), { issuance: issuance(1n) })).toBeNull();
    expect(read(witnessOutputs('{"a":1}'), { issuance: issuance(1n) })).toEqual({ ...jsonStamp, file: ascii('{"a":1}') });
  });
});

/** No real transaction with a reserved key is known, src/lib/reserved-keys.spec.ts names the search. */
describe('SYNTHETIC INPUT: readStamp with a reserved JSON key', () => {

  const withKey = (json: string) => json.replace('{', '{"x":{"__proto__":1},');

  it('reads no token text', () => {
    for (const protocol of ['src-20', 'src-721', 'src-101']) {
      const json = `{"p":"${protocol}"}`;
      expect(read(['6a', ...witnessOutputs(`stamp:${json}`)])).toEqual({ kind: protocol, text: json });
      expect(read(['6a', ...witnessOutputs(`stamp:${withKey(json)}`)])).toBeNull();
      expect(read(multisigOutputs(`stamp:${withKey(json)}`))).toBeNull();
    }
  });

  it('reads no token from an issuance, and any other JSON as the file it is', () => {
    const file = (json: string) => read(witnessOutputs(json), { issuance: issuance(1n) });
    expect(file(withKey(SRC721))).toBeNull();
    expect(file(withKey(SRC20))).toBeNull();
    expect(file(withKey('{"p":"src-101","y":NaN}'))).toBeNull();
    const other = withKey('{"a":1}');
    expect(file(other)).toEqual({ kind: 'stamp', mimeType: 'application/json', suffix: 'json', class: 'cursed', file: ascii(other) });
  });
});

describe('isSrc20TickerCharacter', () => {

  it('takes exactly one character', () => {
    expect(['a', '~', '\u{1f431}'].map(isSrc20TickerCharacter)).toEqual([true, true, true]);
    expect(['', 'ab', '\u{1f431}a', ' ', '"', '\u00e9'].map(isSrc20TickerCharacter)).toEqual([false, false, false, false, false, false]);
  });
});
