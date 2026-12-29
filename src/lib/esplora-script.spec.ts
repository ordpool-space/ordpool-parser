import { readTransaction } from '../../testdata/test.helper';
import { getEsploraScriptType, getInnerScripts } from './esplora-script';
import { ESPLORA_SCRIPT_TYPE_CASES } from './esplora-script-type-cases';
import { solveScript } from './script-checks';

describe('getEsploraScriptType', () => {

  // SYNTHETIC INPUT, see the header of esplora-script-type-cases.ts
  it.each(ESPLORA_SCRIPT_TYPE_CASES.map(c => [c.name, c] as const))('SYNTHETIC INPUT: %s', (_name, { script, core, rbitcoin, ordpool }) => {
    expect(getEsploraScriptType(script)).toBe(ordpool);
    expect(ordpool).toBe(rbitcoin);
    expect(solveScript(script).type).toBe(core);
  });

  it('reads upper case hex', () => {
    const upper = ESPLORA_SCRIPT_TYPE_CASES.map(c => getEsploraScriptType(c.script.toUpperCase()));
    expect(upper).toEqual(ESPLORA_SCRIPT_TYPE_CASES.map(c => c.ordpool));
  });
});

describe('getInnerScripts', () => {

  // Scripts of an input are compared with rbitcoin in bitcoin-rpc.spec.ts. Here are
  // the scriptSigs whose last instruction is no complete push of bytes.
  const p2sh = 'a914' + '11'.repeat(20) + '87'; // OP_HASH160 OP_PUSHBYTES_20 ... OP_EQUAL

  it.each([
    ['the last of two pushes', '01aa02bbcc', 'bbcc'],
    ['OP_PUSHDATA1', '4c02bbcc', 'bbcc'],
    ['OP_0 pushes nothing', '01aa00', ''],
    ['a number opcode at the end is no push of bytes', '01aa51', undefined],
    ['a push that runs past the end, the one before it counts', '01aa05bb', 'aa'],
    ['an empty scriptSig', '', undefined],
  ])('SYNTHETIC INPUT: redeem script, %s', (_name, scriptSig, redeemScript) => {
    expect(getInnerScripts(p2sh, scriptSig, [])).toEqual({ redeemScript, witnessScript: undefined });
  });

  it('SYNTHETIC INPUT: a taproot program inside P2SH has no leaf script', () => {
    const program = '5120' + '11'.repeat(32); // OP_1 OP_PUSHBYTES_32
    expect(getInnerScripts(p2sh, '22' + program, ['51', 'c0'])).toEqual({ redeemScript: program, witnessScript: undefined });
  });

  it('gives no script for an output that reveals none', () => {
    const { prevout, scriptsig, witness } = readTransaction('04460b129b970e53de19860f52a276358b5fe7dffc2bb25f7d35cefa62a1755e').vin[0];
    expect(prevout?.scriptpubkey_type).toBe('v0_p2wpkh');
    expect(getInnerScripts(prevout!.scriptpubkey, scriptsig, witness!)).toEqual({ redeemScript: undefined, witnessScript: undefined });
  });
});
