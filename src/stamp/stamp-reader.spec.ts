import { readTransaction } from '../../testdata/test.helper';
import { Arc4 } from '../lib/arc4';
import { bytesToHex, concatUint8Arrays, hexToBytes } from '../lib/conversions';
import { isSrc20TickerCharacter } from './src20-ticker-characters';
import { readStamp, StampInput } from './stamp-reader';

/**
 * Rules of `readStamp`, one per test, on the outputs of real transactions.
 * Where a rule needs a counterpart that differs in one point, that point is
 * changed. Fully constructed outputs are marked SYNTHETIC INPUT: a sample of
 * 236 mainnet blocks (heights 767505 to 980655) has no such stamp.
 */

/** SRC-20 transfer in P2WSH outputs, block 866,000 */
const SRC20_WITNESS = '04460b129b970e53de19860f52a276358b5fe7dffc2bb25f7d35cefa62a1755e';
const SRC20_WITNESS_TEXT = '{"p":"src-20","op":"transfer","tick":"mbtc","amt":150100}';
/** SRC-20 transfer in encrypted multisig outputs, block 793,487 */
const SRC20_MULTISIG = '50aeb77245a9483a5b077e4e7506c331dc2f628c22046e7d2b4c6ad6c6236ae1';
const SRC20_MULTISIG_TEXT = '{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}';
/** SRC-721 mint in a Counterparty issuance, block 933,541 */
const SRC721_ISSUANCE = 'b74313d300902c0cdf88dc101fb8f4c9ab7ad89c978edd30ca4ee7987cccdedd';
const SRC721_ISSUANCE_TEXT = '{"p":"src-721","op":"mint","c":"A1473703777372088053","ts":[1,4,8,4,5,4,7,0,6,6]}';
/** SRC-20 mint in the description of a Counterparty issuance, block 793,069 */
const SRC20_ISSUANCE = 'd90721e3e232f94877d6baac4ee93f8d496895bccbbafb41496389a380783958';
const SRC20_ISSUANCE_TEXT = '{"p":"src-20","op":"mint","tick":"DYOR","amt":"1000000"}';

/** The input of `readStamp` for a real transaction, without its issuance. */
function inputOf(txid: string): StampInput {
  const { status, vin, vout } = readTransaction(txid);
  return { height: status.block_height, scripts: vout.map(output => output.scriptpubkey), firstInputTxid: vin[0].txid };
}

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
    const real = inputOf(SRC20_WITNESS);
    const [, ...scripts] = real.scripts;
    expect(readStamp(real)).toEqual({ kind: 'src-20', text: SRC20_WITNESS_TEXT });
    expect(readStamp({ ...real, scripts: [p2wsh(ascii('x'.repeat(32))), ...scripts] })).toEqual({ kind: 'src-20', text: SRC20_WITNESS_TEXT });
  });

  it('reads encrypted multisig outputs only with a burn key in the third slot', () => {
    const real = inputOf(SRC20_MULTISIG);
    const scripts = real.scripts.map(script => script.replace('020202020202020202020202020202020202020202020202020202020202020202', OTHER_KEY));
    expect(readStamp(real)).toEqual({ kind: 'src-20', text: SRC20_MULTISIG_TEXT });
    expect(scripts.filter((script, i) => script !== real.scripts[i]).length).toBe(2);
    expect(readStamp({ ...real, scripts })).toBeNull();
  });

  it('witness data decides alone, even when it is not valid', () => {
    const real = { ...inputOf(SRC20_MULTISIG), height: 900_000 };
    const invalid = p2wsh(ascii('no length and no prefix in here.'));
    expect(readStamp({ ...real, scripts: [...real.scripts, invalid] })).toBeNull();
    // In output 0 it is no witness data, so the multisig outputs count
    expect(readStamp({ ...real, scripts: [invalid, ...real.scripts] })).toEqual({ kind: 'src-20', text: SRC20_MULTISIG_TEXT });
  });

  it('SYNTHETIC INPUT: takes the protocol from `P` when `p` is absent or null', () => {
    const text = (json: string) => read(['6a', ...witnessOutputs(`stamp:${json}`)]);
    expect(text('{"P":"SRC-20"}')).toEqual({ kind: 'src-20', text: '{"P":"SRC-20"}' });
    expect(text('{"p":null,"P":"src-20"}')).toEqual({ kind: 'src-20', text: '{"p":null,"P":"src-20"}' });
    expect(text('{"p":"other","P":"src-20"}')).toBeNull();
  });
});

describe('readStamp with a stamp issuance', () => {

  const jsonStamp = { kind: 'stamp', mimeType: 'application/json', suffix: 'json', class: 'cursed' };

  it('SRC-721 needs a quantity of at most 1 and a declared type other than HTML or SVG', () => {
    const file = ascii(SRC721_ISSUANCE_TEXT);
    const readAs = (quantity: bigint, description = 'STAMP:') =>
      readStamp({ ...inputOf(SRC721_ISSUANCE), issuance: { assetName: 'A863311966656466479', quantity, description } });
    // The real issuance
    expect(readAs(1n)).toEqual({ kind: 'src-721', text: SRC721_ISSUANCE_TEXT });
    expect(readAs(2n)).toEqual({ ...jsonStamp, file });
    expect(readAs(1n, 'stamp:text/html;QUJD')).toEqual({ ...jsonStamp, file });
    expect(readAs(1n, 'stamp:image/svg+xml;QUJD')).toEqual({ ...jsonStamp, file });
    expect(readAs(1n, 'stamp:image/png;QUJD')).toEqual({ kind: 'src-721', text: SRC721_ISSUANCE_TEXT });
  });

  it('SRC-20 needs quantity 0', () => {
    const description = 'stamp:eyJwIjoic3JjLTIwIiwib3AiOiJtaW50IiwidGljayI6IkRZT1IiLCJhbXQiOiIxMDAwMDAwIn0=';
    const readAs = (quantity: bigint) =>
      readStamp({ ...inputOf(SRC20_ISSUANCE), issuance: { assetName: 'A5906372801089403525', quantity, description } });
    // The real issuance
    expect(readAs(0n)).toEqual({ kind: 'src-20', text: SRC20_ISSUANCE_TEXT });
    expect(readAs(1n)).toEqual({ ...jsonStamp, file: ascii(SRC20_ISSUANCE_TEXT) });
  });

  it('SYNTHETIC INPUT: a JSON array is no stamp, a JSON object without a protocol is a cursed one', () => {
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
