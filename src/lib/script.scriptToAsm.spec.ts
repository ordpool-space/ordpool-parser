import { asmToHex, scriptToAsm } from './script';

/**
 * The asm fields of whole transactions are compared with rbitcoin in
 * bitcoin-rpc.spec.ts. Here are the rules that need a script of their own.
 * Expected texts follow `bytes_to_asm_fmt` in rust-bitcoin 0.32.8.
 */
describe('scriptToAsm (hex -> script ASM)', () => {

  it.each([
    ['an empty script', '', ''],
    ['OP_0 and the direct pushes', '0001aa', 'OP_0 OP_PUSHBYTES_1 aa'],
    ['OP_PUSHDATA1', '4c02aabb', 'OP_PUSHDATA1 aabb'],
    ['OP_PUSHDATA2, little endian', '4d0100aa51', 'OP_PUSHDATA2 aa OP_PUSHNUM_1'],
    ['OP_PUSHDATA4, little endian', '4e01000000aa51', 'OP_PUSHDATA4 aa OP_PUSHNUM_1'],
    ['OP_PUSHDATA1 without data', '4c0051', 'OP_PUSHDATA1 OP_PUSHNUM_1'],
    ['upper case hex', '01AB', 'OP_PUSHBYTES_1 ab'],
    ['a push that runs past the end', '5102aa', 'OP_PUSHNUM_1 OP_PUSHBYTES_2 <push past end>'],
    ['a length of 2^32 - 1 that runs past the end', '4effffffffaa', 'OP_PUSHDATA4 <push past end>'],
    ['the end within a length, written without the opcode and without a space', '514d01', 'OP_PUSHNUM_1<unexpected end>'],
    ['nothing but the start of a length', '4c', '<unexpected end>'],
  ])('SYNTHETIC INPUT: %s', (_name, script, asm) => {
    expect(scriptToAsm(script)).toBe(asm);
  });

  it.each([
    ['4f', 'OP_PUSHNUM_NEG1'],
    ['60', 'OP_PUSHNUM_16'],
    ['b1', 'OP_CLTV'],
    ['b2', 'OP_CSV'],
    ['ba', 'OP_CHECKSIGADD'],
    ['bb', 'OP_RETURN_187'],
    ['fd', 'OP_RETURN_253'],
    ['fe', 'OP_RETURN_254'],
    ['ff', 'OP_INVALIDOPCODE'],
  ])('%s has the name of rust-bitcoin, %s', (script, name) => {
    expect(scriptToAsm(script)).toBe(name);
  });

  it('is undone by asmToHex for every opcode', () => {
    const scripts = Array.from({ length: 256 }, (_, opcode) => {
      const hex = opcode.toString(16).padStart(2, '0');
      if (opcode <= 75) { return hex + 'aa'.repeat(opcode); }
      return opcode === 0x4c ? '4c01aa' : opcode === 0x4d ? '4d0100aa' : opcode === 0x4e ? '4e01000000aa' : hex;
    });
    expect(scripts.map(script => asmToHex(scriptToAsm(script)))).toEqual(scripts);
  });
});
