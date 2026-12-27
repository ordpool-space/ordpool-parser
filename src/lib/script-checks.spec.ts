import { readTransaction } from '../../testdata/test.helper';
import { getRedeemScript, hasOpSuccess, isPushOnly, isWitnessStandard, solveScript } from './script-checks';

/**
 * Real transactions first. The blocks marked SYNTHETIC INPUT hold constructed
 * scripts for cases without a real example: a scan of 234 blocks between 767505
 * and 980655 with 794,581 transactions found no P2WSH witness over the limits,
 * no anchor spent with a witness, no OP_RETURN followed by anything but pushes,
 * no future witness version inside P2SH, no scriptSig that is not push only and
 * no pay-to-pubkey with a wrong key header.
 *
 * Every expected value is the answer of Bitcoin Core: `decodescript` for the
 * type, the reject reason of `testmempoolaccept` for the other checks.
 */

const outputScript = (txid: string, vout: number) => readTransaction(txid).vout[vout].scriptpubkey;

function input(txid: string, vin: number) {
  const { prevout, scriptsig, witness } = readTransaction(txid).vin[vin];
  return { scriptPubKey: prevout!.scriptpubkey, scriptSig: scriptsig, witness: witness ?? [] };
}

function isInputStandard(txid: string, vin: number): boolean {
  const { scriptPubKey, scriptSig, witness } = input(txid, vin);
  return isWitnessStandard(scriptPubKey, scriptSig, witness);
}

const bytes = (count: number, byte = '11') => byte.repeat(count);

// 02 and 03 start a compressed key, 04, 06 and 07 an uncompressed one
const compressedKey = (header = '02') => '21' + header + bytes(32); // OP_PUSHBYTES_33
const uncompressedKey = (header = '04') => '41' + header + bytes(64); // OP_PUSHBYTES_65

const P2WSH = '0020' + bytes(32); // OP_0 OP_PUSHBYTES_32
const P2WPKH = '0014' + bytes(20); // OP_0 OP_PUSHBYTES_20
const P2TR = '5120' + bytes(32); // OP_1 OP_PUSHBYTES_32
const P2SH = 'a914' + bytes(20) + '87'; // OP_HASH160 OP_PUSHBYTES_20 ... OP_EQUAL
const P2PKH = '76a914' + bytes(20) + '88ac'; // OP_DUP OP_HASH160 OP_PUSHBYTES_20 ... OP_EQUALVERIFY OP_CHECKSIG
const ANCHOR = '51024e73'; // OP_1 OP_PUSHBYTES_2 4e73

describe('SCR-01 solveScript (Core: Solver, src/script/solver.cpp)', () => {

  it.each([
    ['pubkey, the first Bitcoin payment', 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16', 0, 'pubkey'],
    ['pubkeyhash', '0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163', 1, 'pubkeyhash'],
    ['scripthash', '04460b129b970e53de19860f52a276358b5fe7dffc2bb25f7d35cefa62a1755e', 0, 'scripthash'],
    ['witness_v0_keyhash', '023459452ca2e85ae78d7214fccc25d683695bea48c65f56c013b26dfbb2a855', 0, 'witness_v0_keyhash'],
    ['witness_v0_scripthash', '04460b129b970e53de19860f52a276358b5fe7dffc2bb25f7d35cefa62a1755e', 2, 'witness_v0_scripthash'],
    ['witness_v1_taproot', '054cc18a8162887917a1e6e5c60389bb4b6647167e6936d231466d7b2710f413', 0, 'witness_v1_taproot'],
    ['nulldata, a runestone: OP_RETURN OP_13 and one push', '0b2054579064f5564defd315e8311f10001c6272eba89a10872a19c365572718', 1, 'nulldata'],
    ['witness version 16 that ends in ae (OP_CHECKMULTISIG)', '8161a8694d46b01b292bd7047ff986c74839354a20ae8813adf299ab782fa135', 0, 'witness_unknown'],
    ['witness version 12 that ends in af (OP_CHECKMULTISIGVERIFY)', 'f8fe58e790444dd17a086f34138f56ca566e72e3cf182564da383749cff623b7', 1, 'witness_unknown'],
    ['1 of 2 multisig whose second key starts with 20', 'a919c6044fbe9586f87cc015c3f6681aa2d4f8eefe90dd3e5d33cb1a6070c1cb', 0, 'nonstandard'],
    ['1 of 2 multisig whose second key starts with 16', 'a919c6044fbe9586f87cc015c3f6681aa2d4f8eefe90dd3e5d33cb1a6070c1cb', 1, 'nonstandard'],
  ])('%s', (_name, txid, vout, type) => {
    expect(solveScript(outputScript(txid, vout))).toEqual({ type });
  });

  it('anchor, read from the output that an input spends', () => {
    expect(solveScript(input('f606e93c310a9d5b3ba6f997632439fa12142656628b27969f8284e12d1d01e7', 0).scriptPubKey)).toEqual({ type: 'anchor' });
  });

  it('1 of 3 multisig', () => {
    expect(solveScript(outputScript('0476e678a445db415dd88502aca9d29b5bff1f8de923c6b1c6de107ccf775017', 1))).toEqual({ type: 'multisig', m: 1, n: 3 });
  });

  it('1 of 3 multisig that Esplora calls unknown', () => {
    const { scriptpubkey, scriptpubkey_type } = readTransaction('4bbd0d08aa85cdee4b863fdec2b602a57e1f9388572e326a3fac567945ac49df').vout[0];
    expect(scriptpubkey_type).toBe('unknown');
    expect(solveScript(scriptpubkey)).toEqual({ type: 'multisig', m: 1, n: 3 });
  });

  describe('SYNTHETIC INPUT: types', () => {
    it.each([
      ['an empty script', '', 'nonstandard'],
      ['OP_RETURN alone', '6a', 'nulldata'],
      ['OP_RETURN with OP_RESERVED, which counts as a push', '6a50', 'nulldata'],
      ['OP_RETURN with OP_16, the last push opcode', '6a60', 'nulldata'],
      ['OP_RETURN with OP_NOP, the first opcode that is no push', '6a61', 'nonstandard'],
      ['OP_RETURN with a push that runs past the end', '6a0211', 'nonstandard'],
      ['pubkey, compressed, header 02', compressedKey('02') + 'ac', 'pubkey'],
      ['pubkey, compressed, header 03', compressedKey('03') + 'ac', 'pubkey'],
      ['pubkey, uncompressed, header 04', uncompressedKey('04') + 'ac', 'pubkey'],
      ['pubkey, hybrid, header 06', uncompressedKey('06') + 'ac', 'pubkey'],
      ['pubkey, hybrid, header 07', uncompressedKey('07') + 'ac', 'pubkey'],
      ['33 byte key with header 04', compressedKey('04') + 'ac', 'nonstandard'],
      ['65 byte key with header 02', uncompressedKey('02') + 'ac', 'nonstandard'],
      ['65 byte key with header 05', uncompressedKey('05') + 'ac', 'nonstandard'],
      ['pubkeyhash with OP_EQUAL instead of OP_EQUALVERIFY', '76a914' + bytes(20) + '87ac', 'nonstandard'],
      ['scripthash length, but the push takes only 19 of the 20 bytes', 'a913' + bytes(20) + '87', 'nonstandard'],
      ['scripthash with a 21 byte hash', 'a915' + bytes(21) + '87', 'nonstandard'],
      ['witness version 0 with a program of 21 bytes', '0015' + bytes(21), 'nonstandard'],
      ['witness version 1 with a program of 2 bytes that is no anchor', '51024e74', 'witness_unknown'],
      ['anchor program under witness version 2', '52024e73', 'witness_unknown'],
      ['witness program of 40 bytes, the longest', '5128' + bytes(40), 'witness_unknown'],
      ['witness program of 41 bytes', '5129' + bytes(41), 'nonstandard'],
      ['witness program of 1 byte', '510111', 'nonstandard'],
      ['witness program pushed with OP_PUSHDATA1', '514c20' + bytes(32), 'nonstandard'],
      ['OP_1NEGATE is no witness version', '4f20' + bytes(32), 'nonstandard'],
      ['OP_RESERVED is no witness version', '5020' + bytes(32), 'nonstandard'],
    ])('%s', (_name, script, type) => {
      expect(solveScript(script)).toEqual({ type });
    });

    it('reads upper case hex', () => {
      expect(solveScript(P2PKH.toUpperCase())).toEqual({ type: 'pubkeyhash' });
    });
  });

  describe('SYNTHETIC INPUT: multisig', () => {
    const keys = (count: number) => compressedKey().repeat(count);

    it.each([
      ['2 of 2 with both key sizes', '52' + compressedKey('03') + uncompressedKey('07') + '52ae', 2, 2],
      ['a key pushed with OP_PUSHDATA1', '514c' + compressedKey() + '51ae', 1, 1],
      ['16 keys, the last count with its own opcode', '60' + keys(16) + '60ae', 16, 16],
      ['17 keys, the first count that is a push', '51' + keys(17) + '0111ae', 1, 17],
      ['20 of 20, the most Core accepts', '0114' + keys(20) + '0114ae', 20, 20],
    ])('%s', (_name, script, m, n) => {
      expect(solveScript(script)).toEqual({ type: 'multisig', m, n });
    });

    it.each([
      ['21 keys', '51' + keys(21) + '0115ae'],
      ['0 of 1', '00' + keys(1) + '51ae'],
      ['2 of 1', '52' + keys(1) + '51ae'],
      ['no keys', '5151ae'],
      ['fewer keys than n', '51' + keys(1) + '52ae'],
      ['more keys than n', '51' + keys(2) + '51ae'],
      ['n = 16 as a push instead of OP_16', '51' + keys(16) + '0110ae'],
      ['n = 17 with a longer push than needed', '51' + keys(17) + '4c0111ae'],
      ['n = 17 with a leading zero byte', '51' + keys(17) + '021100ae'],
      ['OP_CHECKMULTISIGVERIFY at the end', '51' + keys(1) + '51af'],
      ['an opcode between n and OP_CHECKMULTISIG', '51' + keys(1) + '5161ae'],
      ['the last key runs past the end', '51' + keys(1) + '21ae'],
    ])('%s is nonstandard', (_name, script) => {
      expect(solveScript(script)).toEqual({ type: 'nonstandard' });
    });
  });
});

describe('SCR-02 isPushOnly (Core: CScript::IsPushOnly, src/script/script.cpp)', () => {

  it('is true for the scriptSig of a P2PKH spend', () => {
    expect(isPushOnly(input('0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163', 0).scriptSig)).toBe(true);
  });

  it('is false for a P2PKH output', () => {
    expect(isPushOnly(outputScript('0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163', 1))).toBe(false);
  });

  describe('SYNTHETIC INPUT: edges', () => {
    it.each([
      ['an empty script', '', true],
      ['OP_0', '00', true],
      ['OP_1NEGATE', '4f', true],
      ['OP_RESERVED', '50', true],
      ['OP_16, the last push opcode', '60', true],
      ['OP_NOP, the first opcode that is no push', '61', false],
      ['OP_CHECKSIG as push data', '01ac', true],
      ['OP_CHECKSIG behind a push', '0111ac', false],
      ['a push that runs past the end', '0211', false],
      ['OP_PUSHDATA1 with 1 byte', '4c0111', true],
      ['OP_PUSHDATA1 without a size', '4c', false],
      ['OP_PUSHDATA2 with 256 bytes, size in little endian', '4d0001' + bytes(256), true],
      ['OP_PUSHDATA2 with half a size', '4d01', false],
      ['OP_PUSHDATA4 with 1 byte', '4e0100000011', true],
      ['OP_PUSHDATA4 with a size of 2^31', '4e00000080', false],
      ['OP_PUSHDATA4 with a size of 2^32 - 1', '4effffffff', false],
    ])('%s: %s', (_name, script, expected) => {
      expect(isPushOnly(script)).toBe(expected);
    });
  });
});

describe('SCR-03 getRedeemScript (Core: EvalScript, src/script/interpreter.cpp)', () => {

  it('returns the P2WPKH program of a P2SH-P2WPKH spend', () => {
    const { scriptSig } = input('08c9d06afba86dbd72b40b733d37f2796e4d7aaa9fe837606333c010ab609ef3', 0);
    expect(getRedeemScript(scriptSig)).toBe('0014c62ad01274c9e6d4b9ebfde6192e78b35705f8d1');
  });

  it('returns a redeem script of 519 bytes that is pushed with OP_PUSHDATA2', () => {
    // <signature> OP_PUSHDATA2 0702 (0x0207 = 519 bytes) <redeem script>
    const { scriptSig } = input('58de8f604b563904ee76dd784003feacd87256cda014d3ad5e84610f54b2b22c', 0);
    const redeemScript = getRedeemScript(scriptSig)!;
    expect(redeemScript.length / 2).toBe(519);
    expect(scriptSig.endsWith('4d0702' + redeemScript)).toBe(true);
  });

  describe('SYNTHETIC INPUT: edges', () => {
    it.each([
      ['an empty script has no element', '', null],
      ['OP_0 pushes an empty element', '00', ''],
      ['OP_1NEGATE', '4f', '81'],
      ['OP_1', '51', '01'],
      ['OP_16', '60', '10'],
      ['the last of two elements', '0111' + '0222ab', '22ab'],
      ['OP_0 behind another element', '011100', ''],
      ['OP_RESERVED fails when it runs', '500111', null],
      ['a script that is not push only', '011161', null],
      ['a broken push behind a good one', '01110211', null],
      ['520 bytes, the largest element', '4d0802' + bytes(520), bytes(520)],
      ['521 bytes', '4d0902' + bytes(521), null],
      ['521 bytes below the last element', '4d0902' + bytes(521) + '0111', null],
      ['1000 elements, the most the stack holds', bytes(1000, '51'), '01'],
      ['1001 elements', bytes(1001, '51'), null],
      ['10000 bytes, the largest script', ('4d0802' + bytes(520)).repeat(19) + '3d' + bytes(61) + '00', ''],
      ['10001 bytes', ('4d0802' + bytes(520)).repeat(19) + '3d' + bytes(61) + '0000', null],
    ])('%s', (_name, scriptSig, expected) => {
      expect(getRedeemScript(scriptSig)).toBe(expected);
    });
  });
});

describe('SCR-04 hasOpSuccess (Core: ExecuteWitnessScript, src/script/interpreter.cpp)', () => {

  /** The second to last witness element of a script path spend without annex. */
  const tapscript = (txid: string) => input(txid, 0).witness.at(-2)!;

  it('finds the only opcode of a one byte tapscript', () => {
    const script = tapscript('00c1af8f7d9e2bfe854d1718db078eb6740920f702bc00d4a9f205d3a084c40e');
    expect(script.length / 2).toBe(1);
    expect(hasOpSuccess(script)).toBe(true);
  });

  it('ignores the content of an 18 KB inscription', () => {
    const script = tapscript('8161a8694d46b01b292bd7047ff986c74839354a20ae8813adf299ab782fa135');
    expect(script.length / 2).toBe(18303);
    expect(hasOpSuccess(script)).toBe(false);
  });

  describe('SYNTHETIC INPUT: edges', () => {
    it('knows exactly the opcodes of BIP 342', () => {
      const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
      // a push opcode without data ends the script before it counts, so every opcode stands alone here
      const found = range(0, 255).filter(opcode => hasOpSuccess(opcode.toString(16).padStart(2, '0')));
      expect(found).toEqual([
        80, 98, ...range(126, 129), ...range(131, 134), ...range(137, 138), ...range(141, 142), ...range(149, 153), ...range(187, 254),
      ]);
    });

    it.each([
      ['an empty script', '', false],
      ['OP_SUCCESS80 before a push that runs past the end', '5002', true],
      ['OP_SUCCESS80 inside a push that runs past the end', '0250', false],
      ['a broken push size before OP_SUCCESS80', '4d50', false],
      ['OP_SUCCESS80 as push data', '0150', false],
      ['OP_SUCCESS80 behind push data', '015050', true],
    ])('%s: %s', (_name, script, expected) => {
      expect(hasOpSuccess(script)).toBe(expected);
    });
  });
});

describe('SCR-05 isWitnessStandard (Core: IsWitnessStandard, src/policy/policy.cpp)', () => {

  it.each([
    ['P2PKH without a witness', '0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163', 0, true],
    ['an anchor without a witness', 'f606e93c310a9d5b3ba6f997632439fa12142656628b27969f8284e12d1d01e7', 0, true],
    ['P2SH-P2WPKH', '08c9d06afba86dbd72b40b733d37f2796e4d7aaa9fe837606333c010ab609ef3', 0, true],
    ['P2WPKH', '82db047db6f70c22edcb36b824ac30701bc3d7342e9e09c7945714b4d570c63b', 1, true],
    ['P2WSH', '60ea585b064ea891125ba6116c1834d3d8c49c924bb124b1d3ec1f8c01da94ca', 0, true],
    ['P2TR, a tapscript of 18 KB, which has no limit', '8161a8694d46b01b292bd7047ff986c74839354a20ae8813adf299ab782fa135', 0, true],
    ['P2TR with an element of 208 bytes', '82db047db6f70c22edcb36b824ac30701bc3d7342e9e09c7945714b4d570c63b', 0, false],
    ['P2TR with an annex', '1b400b080e8d492db80e49c5bcf5f965ef27c32e44bbfc29375878e037e0b5b2', 0, false],
  ])('%s', (_name, txid, vin, expected) => {
    expect(isInputStandard(txid, vin)).toBe(expected);
  });

  const witnessScript = bytes(100);

  describe('SYNTHETIC INPUT: P2WSH limits, bare and inside P2SH', () => {
    const cases: [string, string[], boolean][] = [
      ['a witness script of 3600 bytes', [bytes(3600)], true],
      ['a witness script of 3601 bytes', [bytes(3601)], false],
      ['100 elements', [...Array(100).fill('11'), witnessScript], true],
      ['101 elements', [...Array(101).fill('11'), witnessScript], false],
      ['an element of 80 bytes', [bytes(80), witnessScript], true],
      ['an element of 81 bytes at the start', [bytes(81), '11', witnessScript], false],
      ['an element of 81 bytes before the witness script', ['11', bytes(81), witnessScript], false],
    ];

    it.each(cases)('%s', (_name, witness, expected) => {
      expect(isWitnessStandard(P2WSH, '', witness)).toBe(expected);
      expect(isWitnessStandard(P2SH, '22' + P2WSH, witness)).toBe(expected); // OP_PUSHBYTES_34
    });
  });

  describe('SYNTHETIC INPUT: outputs that take no witness', () => {
    it.each([
      ['an anchor', ANCHOR, ''],
      ['P2PKH', P2PKH, ''],
      ['P2SH with a redeem script that is no witness program', P2SH, '0151'],
      ['P2SH with an empty scriptSig', P2SH, ''],
      ['P2SH with an empty redeem script', P2SH, '00'],
      ['P2SH with a scriptSig that is not push only', P2SH, '16' + P2WPKH + '61'],
    ])('%s', (_name, scriptPubKey, scriptSig) => {
      expect(isWitnessStandard(scriptPubKey, scriptSig, ['11'])).toBe(false);
      expect(isWitnessStandard(scriptPubKey, scriptSig, [])).toBe(true);
    });
  });

  it('SCR-06 SYNTHETIC INPUT: a P2SH scriptSig that is not push only is not executed', () => {
    // OP_NOP leaves the redeem script on the stack, so Core's IsWitnessStandard goes on and VerifyScript rejects the spend
    expect(isWitnessStandard(P2SH, '16' + P2WPKH + '61', ['11'])).toBe(false);
  });

  describe('SYNTHETIC INPUT: P2TR', () => {
    const tapscriptControl = 'c0' + bytes(32);
    const oddTapscriptControl = 'c1' + bytes(32); // the lowest bit is the parity of the output key, not the leaf version
    const otherLeafControl = 'c2' + bytes(32);

    it.each([
      ['a key path spend has no limits', [bytes(81)], true],
      ['a single element that starts with 50 is no annex', ['50'], true],
      ['a signature with an annex', [bytes(64), '50'], false],
      ['an empty control block', ['51', ''], false],
      ['an element of 80 bytes', [bytes(80), '51', tapscriptControl], true],
      ['an element of 81 bytes', [bytes(81), '51', tapscriptControl], false],
      ['an element of 81 bytes, odd output key', [bytes(81), '51', oddTapscriptControl], false],
      ['an element of 81 bytes under another leaf version', [bytes(81), '51', otherLeafControl], true],
      ['more than 100 elements', [...Array(101).fill('11'), '51', tapscriptControl], true],
    ])('%s', (_name, witness, expected) => {
      expect(isWitnessStandard(P2TR, '', witness)).toBe(expected);
    });

    it('has no limits inside P2SH', () => {
      expect(isWitnessStandard(P2SH, '22' + P2TR, [bytes(81), '51', tapscriptControl, '50'])).toBe(true);
    });
  });

  it('SYNTHETIC INPUT: P2WPKH and future witness versions have no limits here', () => {
    expect(isWitnessStandard(P2WPKH, '', [bytes(81), bytes(3601)])).toBe(true);
    expect(isWitnessStandard('5220' + bytes(32), '', [bytes(81), '50'])).toBe(true); // OP_2, witness version 2
    expect(isWitnessStandard(P2SH, '22' + '5220' + bytes(32), [bytes(81), '50'])).toBe(true);
  });
});

describe('SYNTHETIC INPUT: text that is not hex', () => {
  it.each(['  ', '01  ', '4c  ', '4e  000011', 'zz', '\u20ac\u20ac', '5'])('%j ends without an exception', text => {
    expect(solveScript(text)).toEqual({ type: 'nonstandard' });
    expect(hasOpSuccess(text)).toBe(false);
    expect(getRedeemScript(text) ?? '').not.toContain('NaN');
    expect(isWitnessStandard(text, text, [text])).toBe(false);
  });

  it('a blank is no push', () => {
    expect(isPushOnly('  ')).toBe(false);
    expect(getRedeemScript('  ')).toBe(null);
  });
});
