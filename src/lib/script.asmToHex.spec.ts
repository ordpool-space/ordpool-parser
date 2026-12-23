import { readFileSync } from 'fs';

import { asmToHex } from './script';

// Each case is { name, asm-as-ord-renders-it, expected-hex-as-serde-renders-it }.
// The ASM samples are pasted from real ord HTML pages (`/output/<outpoint>`);
// the expected hex is the corresponding `script_pubkey` JSON value from
// `explorer.ordinalsbot.com` for the same outpoint. ord prints ASM in lowercase
// hex tokens; we emit lowercase to match serde_json's output.
describe('asmToHex (script ASM -> hex)', () => {
  it('P2TR: OP_PUSHNUM_1 OP_PUSHBYTES_32 <x-only-pubkey>', () => {
    expect(asmToHex(
      'OP_PUSHNUM_1 OP_PUSHBYTES_32 6974611399f11924aab8df1fe37619122320ee8b2273baacdd6d2d954bb0aefc'
    )).toBe('51206974611399f11924aab8df1fe37619122320ee8b2273baacdd6d2d954bb0aefc');
  });

  it('P2PK: OP_PUSHBYTES_65 <uncompressed-pubkey> OP_CHECKSIG (Satoshi genesis output)', () => {
    expect(asmToHex(
      'OP_PUSHBYTES_65 04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f OP_CHECKSIG'
    )).toBe('4104678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5fac');
  });

  it('P2PKH: OP_DUP OP_HASH160 OP_PUSHBYTES_20 <hash> OP_EQUALVERIFY OP_CHECKSIG', () => {
    expect(asmToHex(
      'OP_DUP OP_HASH160 OP_PUSHBYTES_20 0000000000000000000000000000000000000000 OP_EQUALVERIFY OP_CHECKSIG'
    )).toBe('76a914000000000000000000000000000000000000000088ac');
  });

  it('P2WPKH: OP_0 OP_PUSHBYTES_20 <hash>', () => {
    expect(asmToHex(
      'OP_0 OP_PUSHBYTES_20 0000000000000000000000000000000000000000'
    )).toBe('00140000000000000000000000000000000000000000');
  });

  it('OP_RETURN: OP_RETURN OP_PUSHBYTES_5 <data>', () => {
    expect(asmToHex(
      'OP_RETURN OP_PUSHBYTES_5 deadbeef00'
    )).toBe('6a05deadbeef00');
  });

  it('rejects unknown opcodes', () => {
    expect(() => asmToHex('OP_NOT_A_REAL_OPCODE')).toThrow(/unknown/);
  });

  it('rejects OP_PUSHBYTES_N when operand length mismatches', () => {
    expect(() => asmToHex('OP_PUSHBYTES_4 deadbeef00')).toThrow(/length mismatch/);
  });

  // A bare even-length decimal is lexically indistinguishable from hex data,
  // so it must not be silently emitted as bytes -- ord never renders a bare
  // literal (data always follows a push opcode). Fail loud instead.
  it('rejects a bare decimal literal not preceded by a push opcode', () => {
    expect(() => asmToHex('2024')).toThrow(/unknown ASM token/);
  });

  it('rejects a bare hex literal not preceded by a push opcode', () => {
    expect(() => asmToHex('deadbeef')).toThrow(/unknown ASM token/);
  });
});

// testdata/script-asm/rust-bitcoin-0.32.8.tsv: script hex, tab, the text that
// `ScriptBuf::to_asm_string()` of the bitcoin crate 0.32.8 printed for it on
// 2026-12-23. That is the crate version in cat21-ord's Cargo.lock and the call
// in ord's templates/output.html. The scripts are chosen to cover every byte value
// as an opcode, every push form and every way a push can be cut off.
describe('asmToHex reads back what rust-bitcoin prints', () => {
  const rows = readFileSync('testdata/script-asm/rust-bitcoin-0.32.8.tsv', 'utf8')
    .split('\n')
    .filter(line => line !== '')
    .map(line => line.split('\t'));
  const cutOff = rows.filter(([, asm]) => asm.includes('<'));
  const complete = rows.filter(([, asm]) => !asm.includes('<'));

  it('returns the script for every text that holds all its bytes', () => {
    const firstBytes = new Set(complete.map(([hex]) => hex.slice(0, 2)));
    for (let byte = 0; byte < 256; byte++) {
      expect(firstBytes).toContain(byte.toString(16).padStart(2, '0'));
    }
    for (const [hex, asm] of complete) {
      expect({ asm, hex: asmToHex(asm) }).toEqual({ asm, hex });
    }
  });

  it('throws for every text of a script whose last push is cut off', () => {
    expect(cutOff.some(([, asm]) => asm.includes('<push past end>'))).toBe(true);
    expect(cutOff.some(([, asm]) => asm.includes('<unexpected end>'))).toBe(true);
    for (const [, asm] of cutOff) {
      expect(() => asmToHex(asm)).toThrow(/^asmToHex: /);
    }
  });

  it.each([
    ['OP_PUSHNUM_NEG1', '4f'],
    ['OP_PUSHBYTES_4 ffff001d OP_CLTV OP_DROP', '04ffff001db175'],
    ['OP_PUSHBYTES_2 9000 OP_CSV OP_DROP', '029000b275'],
    ['OP_RETURN OP_RETURN_187', '6abb'],
    ['OP_RETURN_201', 'c9'],
    ['OP_RETURN_254', 'fe'],
    ['OP_RETURN OP_PUSHDATA1', '6a4c00'],
    ['OP_RETURN OP_PUSHDATA2 OP_CHECKSIG', '6a4d0000ac'],
  ])('%s', (asm, hex) => {
    expect(asmToHex(asm)).toBe(hex);
  });

  it.each([
    'OP_SUCCESS80',
    'OP_RETURN_186',
    'OP_RETURN_255',
    'OP_RETURN_1870',
    'OP_RETURN_187<unexpected end>',
    'OP_PUSHDATA1 abc',
  ])('rejects %s', (asm) => {
    expect(() => asmToHex(asm)).toThrow(/^asmToHex: /);
  });

  it('reads a single push of four million bytes', () => {
    const data = 'ab'.repeat(4_000_000);
    // compared as a boolean: a failing toBe would print megabytes
    expect(asmToHex('OP_PUSHDATA4 ' + data) === '4e00093d00' + data).toBe(true);
  });

  it('rejects more data than the length field of the push can hold', () => {
    expect(() => asmToHex('OP_PUSHDATA1 ' + '00'.repeat(256))).toThrow(/operand too long/);
  });
});
