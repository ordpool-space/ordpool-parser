import { readTransaction } from '../testdata/test.helper';
import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { DigitalArtifactsParserService } from './digital-artifacts-parser.service';
import { brotliDecode } from './lib/brotli-decode';
import { CBOR } from './lib/cbor';
import { bytesToHex } from './lib/conversions';
import { assembleOtsFile, parseOtsFile, sliceOpsBeforeAttestation } from './ots/ots-parser.service';
import { OtsNode } from './ots/parsed-ots';
import { isStampJavascript } from './stamp/stamp-mime';
import { isValidBrc20Amount } from './types/parsed-brc20';
import { TransactionSimplePlus } from './types/transaction-simple';

/**
 * Length limits, item counts and running time of the parsers. The data is
 * synthetic, built to sit at or just beyond a limit.
 */

const ascii = (text: string) => new TextEncoder().encode(text);
const bytes = (...parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap(part => Array.from(part)));

/** A transaction whose only input spends through the given leaf script. */
function txWithLeafScript(leafHex: string): TransactionSimplePlus {
  return {
    txid: 'ab'.repeat(32),
    vin: [{ txid: 'cd'.repeat(32), scriptsig: '', witness: ['aa'.repeat(64), leafHex, 'c0' + '22'.repeat(32)] }],
    vout: [{ scriptpubkey: '5120' + '33'.repeat(32), scriptpubkey_type: 'v1_p2tr', value: 546 }],
    size: leafHex.length / 2,
    status: { block_height: 920_000 },
  } as unknown as TransactionSimplePlus;
}

/** CPU time of a call in milliseconds. Unlike the clock it does not count the time other processes take. */
function cpuMs(run: () => void): number {
  const start = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

const PUBKEY_CHECKSIG = '20' + '07'.repeat(32) + 'ac';

describe('CBOR lengths that the input cannot satisfy', () => {
  // An array header that claims 0x01ffffff items and carries none
  const HUGE_ARRAY = [0x9a, 0x01, 0xff, 0xff, 0xff];

  it.each([
    ['array', HUGE_ARRAY],
    ['array one item short', [0x82, 0x01]],
    ['map', [0xba, 0x01, 0xff, 0xff, 0xff]],
    ['map one value short', [0xa1, 0x01]],
  ])('rejects the %s before reading an item', (_name, data) => {
    expect(() => CBOR.decode(new Uint8Array(data)))
      .toThrow('Insufficient data: the CBOR item claims more items than are available');
  });

  it('accepts a length that uses the input up to the last byte', () => {
    expect(CBOR.decode(new Uint8Array([0x82, 0x01, 0x02]))).toEqual([1, 2]);
    expect(CBOR.decode(new Uint8Array([0xa1, 0x01, 0x02]))).toEqual({ 1: 2 });
  });

  it('allocates nothing for nested arrays that each claim the rest of the input', () => {
    const levels = 1000;
    const data = new Uint8Array(2_000_000);
    for (let i = 0; i < levels; i++) {
      data.set([0x9a, 0x00, 0x1e, 0x00, 0x00], i * 5);
    }
    // The innermost array takes all zero bytes there are; the one around it runs dry
    expect(() => CBOR.decode(data)).toThrow(RangeError);
  });

  it('reports an atomical with a nested huge array and goes on', () => {
    const payload = bytes(...Array.from({ length: 20 }, () => HUGE_ARRAY));
    const envelope = '0063' + '04' + '61746f6d' + '03' + '646174' + '4c64' + bytesToHex(payload) + '68';
    const errors: unknown[] = [];

    const artifacts = DigitalArtifactsParserService.parse(txWithLeafScript(PUBKEY_CHECKSIG + envelope), e => errors.push(e));

    expect(artifacts).toEqual([]);
    expect(errors.map(String)).toEqual(['Error: Insufficient data: the CBOR item claims more items than are available']);
  });
});

describe('a transaction with 200,000 inscriptions', () => {
  const COUNT = 200_000;
  const transaction = txWithLeafScript(PUBKEY_CHECKSIG + '0063036f726468'.repeat(COUNT));

  it('returns every inscription, in order', () => {
    const artifacts = DigitalArtifactsParserService.parse(transaction);
    expect(artifacts.length).toBe(COUNT);
    expect(artifacts[0].uniqueId).toContain('i0');
    expect(artifacts[COUNT - 1].uniqueId).toContain(`i${COUNT - 1}`);
  });

  it('is analysed', async () => {
    const stats = await DigitalArtifactAnalyserService.analyseTransactions([transaction]);
    expect(stats.amounts.inscription).toBe(COUNT);
  });
});

describe('stamp files that look like the start of a script', () => {
  // Four times the largest stamp file, so a quadratic scan stands out clearly
  const LONG_TEXT = 4 * 65_535;
  // CPU time, far above what a linear scan needs for the long text
  const LIMIT_MS = 2000;

  // The small size comes first, so a scan that is not linear fails there
  it.each([
    ['import and white space', 'import', ' ', 'x'],
    ['many imports', '', 'import a from ', 'x'],
    ['many opening if', '', 'if(', 'x'],
    ['many catch', '', 'catch()', 'x'],
  ])('classifies %s in linear time', (_name, start, filler, end) => {
    for (const size of [3_000, LONG_TEXT]) {
      const text = (start + filler.repeat(size)).slice(0, size - end.length) + end;
      const data = ascii(text);
      let result: boolean | undefined;
      expect(cpuMs(() => { result = isStampJavascript(data); })).toBeLessThan(LIMIT_MS);
      expect(result).toBe(false);
    }
  });

  it('parses a whole stamp transaction with such a file', () => {
    const real = readTransaction('085e0ccbf674dfd5934eb635d392250afb4b6ce41ceb1347335f6f0e64c2f7d6');
    const isP2wsh = (output: { scriptpubkey: string }) => output.scriptpubkey.startsWith('0020');
    const first = real.vout.findIndex(isP2wsh);
    const others = real.vout.filter(output => !isP2wsh(output));

    for (const size of [3_000, 65_000]) {
      const file = ascii('import' + ' '.repeat(size - 7) + 'x');
      const data = new Uint8Array(Math.ceil((file.length + 2) / 32) * 32);
      data.set([file.length >> 8, file.length & 0xff]);
      data.set(file, 2);
      const chunks = Array.from({ length: data.length / 32 }, (_, i) => ({
        ...real.vout[first],
        scriptpubkey: '0020' + bytesToHex(data.subarray(i * 32, i * 32 + 32)),
      }));
      const transaction = { ...real, vout: [...others.slice(0, first), ...chunks, ...others.slice(first)] };
      let artifacts: ReturnType<typeof DigitalArtifactsParserService.parse> = [];
      expect(cpuMs(() => { artifacts = DigitalArtifactsParserService.parse(transaction); })).toBeLessThan(LIMIT_MS);
      expect(artifacts.map(artifact => artifact.type)).toEqual(['Counterparty', 'Stamp']);
    }
  });

  // Expected values: the patterns of models.py:304-324, where `.` excludes a
  // line feed and `\s` includes it.
  it.each([
    ['if (a) {', true],
    ['if\n(a)\n{', true],
    ['if (a\n) {', false],
    ['if (a\nif (b) {', true],
    ['if (a) b) {', true],
    ['if (a) b', false],
    ['xif (a) {', false],
    ['for (;;) {', true],
    ['while (a) {', true],
    ['catch (e) {', true],
    ['import a from "b"', true],
    ['import a from b', false],
    ['import a\nfrom "b"', true],
    ['import a\nb from "c"', false],
    ['import\n\na from\n"c"', true],
    ['import from "a"', false],
    ['import  from "a"', true],
    ['import import from "a"', true],
    ['import a afrom "b"', false],
    ['import a from from "b"', true],
  ])('reads %j as script: %s', (text, expected) => {
    expect(isStampJavascript(ascii(text))).toBe(expected);
  });
});

describe('brotli streams that end early', () => {
  it.each([
    ['a stream of five bytes', '0130000405'],
  ])('refuses %s', (_name, hex) => {
    const data = Int8Array.from(Buffer.from(hex, 'hex'));
    expect(() => brotliDecode(data)).toThrow();
  });
});

describe('OpenTimestamps length limits', () => {
  const HEXLIFY = 0xf3;
  const APPEND = 0xf0;
  // Bitcoin attestation for block 1
  const ATTESTATION = [0x00, 0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01, 0x01, 0x01];
  const file = (...ops: number[]) => assembleOtsFile(new Uint8Array(32), [Uint8Array.from([...ops, ...ATTESTATION])]);

  function lastMessage(node: OtsNode): Uint8Array {
    return node.children.length ? lastMessage(node.children[0].node) : node.msg;
  }

  it('accepts a result of exactly 4096 bytes', async () => {
    // 32 bytes doubled seven times
    const parsed = await parseOtsFile(file(...Array(7).fill(HEXLIFY)));
    expect(lastMessage(parsed.root).length).toBe(4096);
  });

  it('refuses to hexlify a message longer than 2048 bytes', async () => {
    await expect(parseOtsFile(file(...Array(8).fill(HEXLIFY))))
      .rejects.toThrow('OTS: message too long for hexlify; 4096 > 2048');
  });

  it('refuses a result longer than 4096 bytes', async () => {
    await expect(parseOtsFile(file(...Array(7).fill(HEXLIFY), APPEND, 0x01, 0xaa)))
      .rejects.toThrow('OTS: result of append too long; 4097 > 4096');
  });

  it('cuts the ops off before the attestation', () => {
    const ops = [0x08, APPEND, 0x02, 0x00, 0xff, 0x08];
    expect(Array.from(sliceOpsBeforeAttestation(Uint8Array.from([...ops, ...ATTESTATION])))).toEqual(ops);
  });

  it.each([
    ['longer than the limit', [APPEND, 0xfa, 0xff, 0xff, 0xff, 0x0f, 0x00]],
    ['longer than the input', [APPEND, 0x05, 0xaa, 0x00]],
    ['cut off', [APPEND, 0x80]],
  ])('refuses an argument length that is %s', (_name, body) => {
    expect(() => sliceOpsBeforeAttestation(Uint8Array.from(body))).toThrow(/^OTS/);
  });
});

describe('BRC-20 amounts with many digits', () => {
  const MAX = '18446744073709551615'; // 2^64 - 1

  it('accepts the largest amount, also behind leading zeros', () => {
    expect(isValidBrc20Amount(MAX, 18, false)).toBe(true);
    expect(isValidBrc20Amount('0'.repeat(1000) + MAX, 18, false)).toBe(true);
  });

  it('refuses the next larger amount and one more digit', () => {
    expect(isValidBrc20Amount('18446744073709551616', 18, false)).toBe(false);
    expect(isValidBrc20Amount('1' + '0'.repeat(20), 18, false)).toBe(false);
  });

  it('decides on the digits without converting them', () => {
    const convert = jest.spyOn(globalThis, 'BigInt');
    try {
      expect(isValidBrc20Amount('9'.repeat(1_000_000), 18, false)).toBe(false);
      expect(convert).not.toHaveBeenCalled();
    } finally {
      convert.mockRestore();
    }
  });
});
