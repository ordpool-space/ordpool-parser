import { readFileSync } from 'fs';
import { keccak256 } from '../../lib/keccak256';
import { bytesToHex, hexToBytes } from '../../lib/conversions';
import { OTS_HEADER_MAGIC, parseAndCollectBitcoinAttestations, parseOtsFile } from '../../ots/ots-parser.service';

/**
 * Contract tests for section "OpenTimestamps" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser; the title starts with the row id.
 * Source: opentimestamps/python-opentimestamps 8c3dc6fbdf6fcba054e78643e9df5eccd8c9fce4.
 *
 * The base file is the reference project's own example proof
 * `examples/hello-world.txt.ots` (mainnet block 358391). Where a limit needs
 * a value no real proof carries, the test changes exactly the bytes the
 * limit reads and says which.
 */

const HELLO_WORLD_OTS = new Uint8Array(readFileSync('testdata/ots_hello-world.txt.ots'));
const HELLO_WORLD_HEX = bytesToHex(HELLO_WORLD_OTS);

/** `00` attestation marker + BitcoinBlockHeaderAttestation tag (notary.py:268). */
const BITCOIN_ATTESTATION = '000588960d73d71901';

/** The proof's only Bitcoin attestation payload: varbytes(3) = varuint 358391. */
const HELLO_WORLD_BITCOIN_PAYLOAD = '03f7ef15';

/** hello-world.txt.ots with its Bitcoin attestation payload replaced by `payloadHex` (length byte included). */
function withBitcoinPayload(payloadHex: string): Uint8Array {
  const original = BITCOIN_ATTESTATION + HELLO_WORLD_BITCOIN_PAYLOAD;
  expect(HELLO_WORLD_HEX.endsWith(original)).toBe(true);
  return hexToBytes(HELLO_WORLD_HEX.slice(0, -original.length) + BITCOIN_ATTESTATION + payloadHex);
}

/** Offset of the first operation: 31-byte magic, major version, file-hash op, 32-byte SHA-256 digest. */
const FIRST_OP_OFFSET = OTS_HEADER_MAGIC.length + 1 + 1 + 32;

describe('parser-protocols mapping contracts: OpenTimestamps', () => {

  it('OTS-01: a proof starts with HEADER_MAGIC (timestamp.py:276)', async () => {
    expect(bytesToHex(HELLO_WORLD_OTS.subarray(0, OTS_HEADER_MAGIC.length))).toBe(bytesToHex(OTS_HEADER_MAGIC));
    const file = await parseOtsFile(HELLO_WORLD_OTS);
    expect(file.fileHashAlgo).toBe('sha256');

    const broken = HELLO_WORLD_OTS.slice();
    broken[1] ^= 0xff;
    await expect(parseOtsFile(broken)).rejects.toThrow();
  });

  it('OTS-03: a varuint is read up to 9 bytes with no 32-bit wrap (serialize.py:192-206)', async () => {
    // The real proof: varuint f7 ef 15 = 358391.
    expect(await parseAndCollectBitcoinAttestations(HELLO_WORLD_OTS)).toEqual([
      expect.objectContaining({ blockheight: 358391 }),
    ]);

    // 358391 written with non-minimal padding as 9 bytes: python reads it as 358391.
    const nineBytes = withBitcoinPayload('09' + 'f7ef95808080808000');
    expect((await parseAndCollectBitcoinAttestations(nineBytes)).map(a => a.blockheight)).toEqual([358391]);

    // A 10th byte is "varuint exceeds 9 bytes".
    const tenBytes = withBitcoinPayload('0a' + 'f7ef9580808080808000');
    await expect(parseOtsFile(tenBytes)).rejects.toThrow('varuint exceeds 9 bytes');

    // 2^32 + 358391 does not wrap to 358391: it is read as itself and is
    // then above TimeAttestation.MAX_HEIGHT (notary.py:29, :72-73).
    const aboveTwo32 = withBitcoinPayload('05' + 'f7ef958010');
    await expect(parseOtsFile(aboveTwo32)).rejects.toThrow('block height too large');

    // 2^32 - 1 is the largest height python accepts.
    const maxHeight = withBitcoinPayload('05' + 'ffffffff0f');
    expect((await parseAndCollectBitcoinAttestations(maxHeight)).map(a => a.blockheight)).toEqual([4294967295]);
  });

  it('OTS-04: keccak256 (tag 0x67) is a unary op, Cryptodome keccak with digest_bits 256 (op.py:353-361)', async () => {
    // Insert a keccak256 op ahead of the real proof's first op.
    const withKeccak = new Uint8Array(HELLO_WORLD_OTS.length + 1);
    withKeccak.set(HELLO_WORLD_OTS.subarray(0, FIRST_OP_OFFSET), 0);
    withKeccak[FIRST_OP_OFFSET] = 0x67;
    withKeccak.set(HELLO_WORLD_OTS.subarray(FIRST_OP_OFFSET), FIRST_OP_OFFSET + 1);

    const file = await parseOtsFile(withKeccak);
    expect(file.root.children.map(c => c.op.kind)).toEqual(['keccak256']);
    expect(bytesToHex(file.root.children[0].node.msg)).toBe(bytesToHex(keccak256(file.fileHash)));
    expect(file.root.children[0].node.msg.length).toBe(32);
  });

  it('OTS-05: op result and message length limits are not enforced (op.py:41, :60, :219, :267)', async () => {
    // Pins today's behaviour: an empty append argument parses; python's
    // `read_varbytes(MAX_RESULT_LENGTH, min_len=1)` rejects it.
    const emptyAppend = new Uint8Array(HELLO_WORLD_OTS.length + 2);
    emptyAppend.set(HELLO_WORLD_OTS.subarray(0, FIRST_OP_OFFSET), 0);
    emptyAppend.set([0xf0, 0x00], FIRST_OP_OFFSET);
    emptyAppend.set(HELLO_WORLD_OTS.subarray(FIRST_OP_OFFSET), FIRST_OP_OFFSET + 2);

    const file = await parseOtsFile(emptyAppend);
    expect(file.root.children[0].op).toEqual({ kind: 'append', arg: new Uint8Array(0) });
    expect(bytesToHex(file.root.children[0].node.msg)).toBe(bytesToHex(file.fileHash));
  });

  it('OTS-06: 256 nested ops parse, 257 do not, and duplicate ops are accepted (timestamp.py:131-183)', async () => {
    // Pins today's behaviour against python, which raises at depth 256 and
    // on a duplicate op. The bodies replace everything after the real
    // proof's file digest; the attestation is the proof's own (block 358391).
    const header = bytesToHex(HELLO_WORLD_OTS.subarray(0, FIRST_OP_OFFSET));
    const attestation = BITCOIN_ATTESTATION + HELLO_WORLD_BITCOIN_PAYLOAD;
    const chain = (n: number) => hexToBytes(header + '08'.repeat(n) + attestation);

    expect((await parseAndCollectBitcoinAttestations(chain(256))).map(a => a.blockheight)).toEqual([358391]);
    await expect(parseOtsFile(chain(257))).rejects.toThrow('recursion limit');

    // ff 08 <attestation> 08 <attestation>: the same op twice under one fork.
    const duplicate = await parseOtsFile(hexToBytes(header + 'ff08' + attestation + '08' + attestation));
    expect(duplicate.root.children.map(c => c.op.kind)).toEqual(['sha256', 'sha256']);
  });

  it('OTS-08: attestation payload end, pending URI length and charset are not enforced (notary.py:26-29, :77-101, :175-196)', async () => {
    // Pins today's behaviour: trailing bytes inside a Bitcoin attestation
    // payload are ignored; python's `assert_eof` rejects them.
    const trailing = withBitcoinPayload('04' + 'f7ef15' + '00');
    expect((await parseAndCollectBitcoinAttestations(trailing)).map(a => a.blockheight)).toEqual([358391]);
  });
});
