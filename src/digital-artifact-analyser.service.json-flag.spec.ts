import { brotliCompressSync, gzipSync } from 'zlib';

import { readTransaction } from '../testdata/test.helper';
import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { inspectedSize, yieldWhenBusy } from './digital-artifact-analyser.service.helper';
import { InscriptionParserService } from './inscription/inscription-parser.service';
import { brotliDecodeUint8Array, gzipDecode } from './inscription/inscription-parser.service.helper';
import { MAX_DECOMPRESSED_SIZE, MAX_DECOMPRESSED_SIZE_MESSAGE } from './lib/brotli-decode';
import { bytesToHex, bytesToUnicodeString } from './lib/conversions';
import { OrdpoolTransactionFlags as Flags } from './types/ordpool-transaction-flags';

/**
 * SYNTHETIC INPUT: a real BRC-20 mint (meme, block 783274) with a content
 * encoding added to its envelope and another body. In a sample of 216 mainnet
 * blocks (heights 767505 to 980655) none of the 124,871 inscriptions of type
 * text/plain or application/json has a content encoding.
 */
const MEME_MINT = 'fd1f01dc91580ebeb75fd8ecb3ee4efa9f9d3e94c726139cbd706192ad0edb03';

type Encoding = 'br' | 'gzip';

const compress = {
  br: (text: string) => new Uint8Array(brotliCompressSync(text)),
  gzip: (text: string) => new Uint8Array(gzipSync(text)),
};
const decode = { br: async (bytes: Uint8Array, max?: number) => brotliDecodeUint8Array(bytes, max), gzip: gzipDecode };

const real = readTransaction(MEME_MINT);
const mintText = bytesToUnicodeString(InscriptionParserService.parse(real)[0].getDataRaw());

/** The mint pushes its data with OP_PUSHDATA1. */
const push = (bytes: Uint8Array) => '4c' + bytesToHex(Uint8Array.of(bytes.length)) + bytesToHex(bytes);
const utf8 = (text: string) => new TextEncoder().encode(text);

function withBody(encoding: Encoding, body: Uint8Array) {
  const [first, ...rest] = real.vin;
  const witness = [...(first.witness ?? [])];
  const mark = '0063' + push(utf8('ord'));
  witness[1] = witness[1]
    .replace(mark, mark + '0109' + push(utf8(encoding)))
    .replace(push(utf8(mintText)), push(body));
  return { ...real, vin: [{ ...first, witness }, ...rest] };
}

/** JSON of exactly `size` bytes. */
const jsonOfSize = (size: number) => '{"a":"' + 'a'.repeat(size - 8) + '"}';

/** The largest uniform JSON text that is still read, and its compressed body. */
function atLimit(encoding: Encoding) {
  let size = 1024;
  while (inspectedSize(compress[encoding](jsonOfSize(size + 1)).length) >= size + 1) {
    size++;
  }
  return size;
}

const textFlags = Flags.ordpool_inscription | Flags.ordpool_inscription_mint | Flags.ordpool_inscription_text;
const jsonFlags = textFlags | Flags.ordpool_inscription_json;

async function expectFlags(encoding: Encoding, body: Uint8Array, expected: bigint) {
  const transaction = withBody(encoding, body);
  const [inscription] = InscriptionParserService.parse(transaction);
  expect(inscription.getContentEncoding()).toBe(encoding);
  expect(inscription.getDataRaw()).toEqual(body);

  expect((await DigitalArtifactAnalyserService.analyse(inscription, 783274)).flags).toBe(expected);
  expect(await DigitalArtifactAnalyserService.analyseTransaction(transaction, 0n)).toBe(expected);
  const { amounts } = await DigitalArtifactAnalyserService.analyseTransactions([transaction]);
  expect([amounts.inscriptionText, amounts.inscriptionJson]).toEqual([1, expected === jsonFlags ? 1 : 0]);
}

describe.each<Encoding>(['br', 'gzip'])('SYNTHETIC INPUT: JSON behind the content encoding %s', encoding => {

  it('is JSON', async () => {
    await expectFlags(encoding, compress[encoding](mintText), jsonFlags);
  });

  it('is read up to the inspected size and not beyond', async () => {
    const size = atLimit(encoding);
    await expectFlags(encoding, compress[encoding](jsonOfSize(size)), jsonFlags);
    await expectFlags(encoding, compress[encoding](jsonOfSize(size + 1)), textFlags);
  });

  it('is decoded up to the given number of bytes', async () => {
    const text = jsonOfSize(3000);
    const body = compress[encoding](text);
    expect(bytesToUnicodeString(await decode[encoding](body, 3000))).toBe(text);
    expect(bytesToUnicodeString(await decode[encoding](body, 2999))).toBe(MAX_DECOMPRESSED_SIZE_MESSAGE);
    expect(bytesToUnicodeString(await decode[encoding](body))).toBe(text);
  });
});

describe('inspectedSize', () => {
  it.each([[0, 1024], [1, 1056], [19_563, 627_040], [32_735, 1_048_544], [32_736, MAX_DECOMPRESSED_SIZE], [4_000_000, MAX_DECOMPRESSED_SIZE]])(
    '%i stored bytes: %i bytes', (stored, expected) => expect(inspectedSize(stored)).toBe(expected));
});

describe('SYNTHETIC INPUT: a brotli stream that declares its size', () => {
  it('is refused at the declaration, before any output', () => {
    const start = compress.br(jsonOfSize(3000)).subarray(0, 8);
    expect(bytesToUnicodeString(brotliDecodeUint8Array(start, 2999))).toBe(MAX_DECOMPRESSED_SIZE_MESSAGE);
    expect(bytesToUnicodeString(brotliDecodeUint8Array(start, 3000))).not.toBe(MAX_DECOMPRESSED_SIZE_MESSAGE);
  });
});

describe('SYNTHETIC INPUT: the analyser and other work', () => {
  it('lets a waiting timer run between compressed bodies', async () => {
    const [inscription] = InscriptionParserService.parse(withBody('br', compress.br(mintText)));
    let time = 2e9;
    const now = jest.spyOn(performance, 'now').mockImplementation(() => time += 20);
    try {
      let timerRan = false;
      setTimeout(() => timerRan = true, 0);
      await DigitalArtifactAnalyserService.analyse(inscription, 783274);
      expect(timerRan).toBe(true);
    } finally {
      now.mockRestore();
    }
  });
});

describe('yieldWhenBusy', () => {
  it('pauses once 20 ms have passed since the last pause', async () => {
    const now = jest.spyOn(performance, 'now');
    const timeout = jest.spyOn(globalThis, 'setTimeout');
    try {
      const pauses: number[] = [];
      for (const time of [3e9, 3e9 + 19, 3e9 + 20, 3e9 + 39, 3e9 + 40]) {
        now.mockReturnValue(time);
        timeout.mockClear();
        await yieldWhenBusy();
        pauses.push(timeout.mock.calls.length);
      }
      expect(pauses).toEqual([1, 0, 1, 0, 1]);
    } finally {
      now.mockRestore();
      timeout.mockRestore();
    }
  });
});
