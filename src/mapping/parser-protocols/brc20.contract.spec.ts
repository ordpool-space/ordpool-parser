/**
 * @jest-environment node
 */
import { brotliCompressSync } from 'zlib';
import { readTransaction } from '../../../testdata/test.helper';
import { DigitalArtifactAnalyserService } from '../../digital-artifact-analyser.service';
import { InscriptionParserService } from '../../inscription/inscription-parser.service';
import {
  BRC20_FIRST_HEIGHT,
  BRC20_PROG_PHASE_ONE_HEIGHT,
  BRC20_SELF_MINT_HEIGHT,
  getBrc20Flaws,
  parseBrc20Inscription,
} from '../../types/parsed-brc20';
import { OrdpoolTransactionFlags } from '../../types/ordpool-transaction-flags';

/**
 * Contract tests for section "BRC-20" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser and analyser; the title starts with the row id.
 * Source: bestinslot-xyz/OPI b1eea5ca18979d7b566f3136020efde791ad2f72.
 *
 * Every fixture is a real mainnet BRC-20 inscription. Where a rule needs a
 * value no fixture carries, the test changes exactly that value of a real
 * body and says which.
 */

const ORDI_DEPLOY = 'b61b0172d95e266c18aea0c624db987e971a5d6d4ebc2aaed85da4642d635735';      // block 779832, {"tick":"ordi"}
const MEME_MINT = 'fd1f01dc91580ebeb75fd8ecb3ee4efa9f9d3e94c726139cbd706192ad0edb03';        // block 783274, text/plain;charset=utf-8
const SYMM_DEPLOY = '49cbc5cbac92cf917dd4539d62720a3e528d17e22ef5fc47070a17ec0d3cf307';      // block 821487, "dec":"8"
const ONE_CHAR_MINT = 'fc084093c0be3fd3220003830486d742ca8c15ba8e9186a9e35716725549af4b';    // block 800000, "tick":"x"
const SIX_BYTE_DEPLOY = 'ab3ecec87ee2a0d616a0a5b7d1dba016303a43adcc9b3a1c3ae9985219780bb7';  // block 837090, "tick":"noster"
const SELF_MINT_DEPLOY = '023459452ca2e85ae78d7214fccc25d683695bea48c65f56c013b26dfbb2a855'; // block 840000, "tick":"B☮C", "self_mint":"true"
const FIVE_BYTE_NO_SELF_MINT = '7ba7853849cafd42a4e85c085d13847d7ffa7b0fba944e66800adfb9afc28619'; // block 837090, "tick":"runes"
const SELF_MINT_BOOLEAN = 'fa7eebf8eae0c280435215c626363107cc6a7bc792004b4850a35d367e724368';   // block 837090, "self_mint":true
const MAX_TRAILING_SPACE = '86527447917a7fb793ebbdfefb643e59d7dbcf9dcd32cf62626f309291ca5f90';  // block 837090, "max":"8400000000 "
const LIM_ZERO = 'fd9cb9ee6259812ea4ded471172e7efe9aba91828b76768c1a0bf91497d176ea';           // block 837090, "max":"0","lim":"0"

type Tx = ReturnType<typeof readTransaction>;

function atHeight(tx: Tx, height: number): Tx {
  return { ...tx, status: { ...tx.status, block_height: height } };
}

async function flagsOf(tx: Tx): Promise<bigint> {
  return DigitalArtifactAnalyserService.analyseTransaction(tx, 0n);
}

const BRC20_OPS = OrdpoolTransactionFlags.ordpool_brc20_deploy |
  OrdpoolTransactionFlags.ordpool_brc20_mint |
  OrdpoolTransactionFlags.ordpool_brc20_transfer;

/** The BRC-20 flags only: `ordpool_brc20` plus the operation flag OPI would act on. */
async function brc20FlagsOf(tx: Tx): Promise<bigint> {
  return (await flagsOf(tx)) & (OrdpoolTransactionFlags.ordpool_brc20 | BRC20_OPS);
}

function inscriptionOf(txid: string) {
  const [inscription] = InscriptionParserService.parse(readTransaction(txid));
  return inscription;
}

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('parser-protocols mapping contracts: BRC-20', () => {

  it('BRC-01: exact content type, the raw body and no `\\u0000` text (opi-core brc20.rs:37-56, finalize.rs:740-748)', async () => {
    const meme = inscriptionOf(MEME_MINT);
    const body = meme.getDataRaw();
    expect(meme.contentType).toBe('text/plain;charset=utf-8');
    expect(parseBrc20Inscription(meme.contentType, body, 783274)).toEqual({ p: 'brc-20', op: 'mint', tick: 'meme', amt: '1' });
    expect(await brc20FlagsOf(readTransaction(MEME_MINT))).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_mint);

    // Content types OPI accepts and one it does not.
    expect(parseBrc20Inscription('text/plain', body, 783274)).not.toBeNull();
    expect(parseBrc20Inscription('application/json', body, 783274)).not.toBeNull();
    expect(parseBrc20Inscription('application/json;charset=utf-8', body, 783274)).not.toBeNull();
    expect(parseBrc20Inscription('text/plainfoo', body, 783274)).toBeNull();
    expect(parseBrc20Inscription('text/html', body, 783274)).toBeNull();
    expect(parseBrc20Inscription(undefined, body, 783274)).toBeNull();

    // The same body brotli-compressed is not JSON to OPI, which never decompresses.
    const compressed = new Uint8Array(brotliCompressSync(body));
    expect(parseBrc20Inscription(meme.contentType, compressed, 783274)).toBeNull();
    // Through the analyser: an inscription whose raw body is the compressed
    // bytes and whose decoded content is the JSON counts as no BRC-20.
    const brEncoded = { ...meme, getDataRaw: () => compressed, getContentEncoding: () => 'br' };
    expect(await brEncoded.getContent()).toBe(decode(body));
    const { flags } = await DigitalArtifactAnalyserService.analyse(brEncoded, 783274);
    expect(flags & (OrdpoolTransactionFlags.ordpool_brc20 | BRC20_OPS)).toBe(0n);
    expect(flags & OrdpoolTransactionFlags.ordpool_inscription_json).toBe(OrdpoolTransactionFlags.ordpool_inscription_json);

    // serde_json allows the four white space characters of JSON around the
    // object, and neither a byte order mark nor a no-break space.
    expect(parseBrc20Inscription(meme.contentType, encode(` \t\r\n${decode(body)}\n `), 783274)).toEqual({ p: 'brc-20', op: 'mint', tick: 'meme', amt: '1' });
    for (const invalid of ['\ufeff', '\u00a0', '\u2028', '\v']) {
      expect(parseBrc20Inscription(meme.contentType, encode(invalid + decode(body)), 783274)).toBeNull();
      expect(parseBrc20Inscription(meme.contentType, encode(decode(body) + invalid), 783274)).toBeNull();
    }

    // The real body with a `\u0000` escape added in a string value.
    const withNul = decode(body).replace('"amt"', '"x":"\\u0000","amt"');
    expect(withNul).toContain('\\u0000');
    expect(parseBrc20Inscription(meme.contentType, encode(withNul), 783274)).toBeNull();
  });

  it('BRC-03: no BRC-20 below FIRST_BRC20_HEIGHTS mainnet 779832 (config.rs:18-26)', async () => {
    expect(BRC20_FIRST_HEIGHT).toBe(779_832);
    const ordi = readTransaction(ORDI_DEPLOY);
    expect(ordi.status.block_height).toBe(779_832);
    expect(await brc20FlagsOf(ordi)).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_deploy);
    expect(await brc20FlagsOf(atHeight(ordi, 779_831))).toBe(0n);
    const unconfirmed = { ...ordi, status: { confirmed: false } as Tx['status'] };
    expect(await brc20FlagsOf(unconfirmed)).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_deploy);
  });

  it('BRC-04: tick of 4 or 5 UTF-8 bytes, 6 alphanumeric/dash bytes from 912690 (brc20_indexer.rs:1957-1989, config.rs:40-45)', async () => {
    expect(BRC20_PROG_PHASE_ONE_HEIGHT).toBe(912_690);

    // "x": a BRC-20 attempt, no operation.
    const oneChar = readTransaction(ONE_CHAR_MINT);
    expect(await brc20FlagsOf(oneChar)).toBe(OrdpoolTransactionFlags.ordpool_brc20);

    // "noster" at 837090: no operation; the same deploy at 912690 is one.
    const sixBytes = readTransaction(SIX_BYTE_DEPLOY);
    expect(sixBytes.status.block_height).toBe(837_090);
    expect(await brc20FlagsOf(sixBytes)).toBe(OrdpoolTransactionFlags.ordpool_brc20);
    expect(await brc20FlagsOf(atHeight(sixBytes, 912_689))).toBe(OrdpoolTransactionFlags.ordpool_brc20);
    expect(await brc20FlagsOf(atHeight(sixBytes, 912_690))).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_deploy);

    // "B☮C" is 3 characters and 5 UTF-8 bytes: a valid self-mint tick.
    const selfMint = readTransaction(SELF_MINT_DEPLOY);
    expect(await brc20FlagsOf(selfMint)).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_deploy);
  });

  it('BRC-05: a 5-byte deploy needs `"self_mint":"true"` and height 837090 (brc20_indexer.rs:2167-2196, config.rs:29-37)', async () => {
    expect(BRC20_SELF_MINT_HEIGHT).toBe(837_090);
    const selfMint = readTransaction(SELF_MINT_DEPLOY);
    expect(await brc20FlagsOf(atHeight(selfMint, 837_090))).toBe(OrdpoolTransactionFlags.ordpool_brc20 | OrdpoolTransactionFlags.ordpool_brc20_deploy);
    expect(await brc20FlagsOf(atHeight(selfMint, 837_089))).toBe(OrdpoolTransactionFlags.ordpool_brc20);

    // "runes" without self_mint, and "MINER" with the JSON boolean true.
    expect(await brc20FlagsOf(readTransaction(FIVE_BYTE_NO_SELF_MINT))).toBe(OrdpoolTransactionFlags.ordpool_brc20);
    expect(await brc20FlagsOf(readTransaction(SELF_MINT_BOOLEAN))).toBe(OrdpoolTransactionFlags.ordpool_brc20);
  });

  it('BRC-06: dec is read only as a string of ASCII digits up to 18; a non-string dec counts as absent (utils.rs:84-100, brc20_indexer.rs:2120-2128)', () => {
    const symm = inscriptionOf(SYMM_DEPLOY);
    const text = decode(symm.getDataRaw());
    expect(text).toContain('"dec": "8"');
    const deployWithDec = (dec: string) => {
      const parsed = parseBrc20Inscription(symm.contentType, encode(text.replace('"dec": "8"', `"dec": ${dec}`)), 821487);
      if (!parsed) {
        throw new Error('not BRC-20');
      }
      return getBrc20Flaws(parsed, 821487);
    };
    expect(deployWithDec('"8"')).toEqual([]);
    expect(deployWithDec('"18"')).toEqual([]);
    expect(deployWithDec('"19"')).toEqual(['invalid_decimals']);
    expect(deployWithDec('""')).toEqual(['invalid_decimals']);
    expect(deployWithDec('"8.0"')).toEqual(['invalid_decimals']);
    expect(deployWithDec('" 8"')).toEqual(['invalid_decimals']);
    // A JSON number is no string: dec defaults to 18 and the deploy stands.
    expect(deployWithDec('8')).toEqual([]);
  });

  it('BRC-07: max, lim and amt are decimal strings within dec digits and MAX_AMOUNT; max may be 0, lim and amt may not (utils.rs:5-83, brc20_indexer.rs:2131-2165)', async () => {
    // "max":"8400000000 " (trailing space): no deploy.
    expect(await brc20FlagsOf(readTransaction(MAX_TRAILING_SPACE))).toBe(OrdpoolTransactionFlags.ordpool_brc20);
    // "max":"0","lim":"0": lim may not be zero, no deploy.
    expect(await brc20FlagsOf(readTransaction(LIM_ZERO))).toBe(OrdpoolTransactionFlags.ordpool_brc20);

    // The real SYMM deploy ("dec":"8") with one amount changed.
    const symm = inscriptionOf(SYMM_DEPLOY);
    const text = decode(symm.getDataRaw());
    const flawsWith = (from: string, to: string) => {
      expect(text).toContain(from);
      const parsed = parseBrc20Inscription(symm.contentType, encode(text.replace(from, to)), 821487);
      if (!parsed) {
        throw new Error('not BRC-20');
      }
      return getBrc20Flaws(parsed, 821487);
    };
    expect(flawsWith('"max": "21000000"', '"max": "0"')).toEqual([]);
    expect(flawsWith('"max": "21000000"', '"max": "21000000.12345678"')).toEqual([]);
    expect(flawsWith('"max": "21000000"', '"max": "21000000.123456789"')).toEqual(['invalid_max_supply']);
    expect(flawsWith('"max": "21000000"', '"max": ".5"')).toEqual(['invalid_max_supply']);
    expect(flawsWith('"max": "21000000"', '"max": "5."')).toEqual(['invalid_max_supply']);
    expect(flawsWith('"max": "21000000"', '"max": "18446744073709551615"')).toEqual([]);
    expect(flawsWith('"max": "21000000"', '"max": "18446744073709551616"')).toEqual(['invalid_max_supply']);
    expect(flawsWith('"max": "21000000"', `"max": "${'9'.repeat(50)}"`)).toEqual(['invalid_max_supply']);
    expect(flawsWith('"lim": "1000"', '"lim": "18446744073709551616"')).toEqual(['invalid_limit']);
    expect(flawsWith('"lim": "1000"', '"lim": "0"')).toEqual(['invalid_limit']);
    expect(flawsWith('"lim": "1000",', '')).toEqual([]);

    // The real meme mint ("amt":"1") with its amount changed.
    const meme = inscriptionOf(MEME_MINT);
    const mint = decode(meme.getDataRaw());
    const mintFlaws = (amt: string) => {
      const parsed = parseBrc20Inscription(meme.contentType, encode(mint.replace('"amt":"1"', `"amt":${amt}`)), 783274);
      if (!parsed) {
        throw new Error('not BRC-20');
      }
      return getBrc20Flaws(parsed, 783274);
    };
    expect(mintFlaws('"1.5"')).toEqual([]);
    expect(mintFlaws('"0"')).toEqual(['invalid_amount']);
    expect(mintFlaws('"abc"')).toEqual(['invalid_amount']);
    expect(mintFlaws('"-1"')).toEqual(['invalid_amount']);
    expect(mintFlaws('1')).toEqual(['missing_amount']);
  });

  it('BRC-09: cursed_for_brc20 is not decided by the parser (opi-core brc20.rs:37-39)', () => {
    // Pins today's behaviour: the curse depends on the inscription's place
    // among the index's inscriptions, so the parse reads only content type,
    // raw body and height.
    expect(parseBrc20Inscription.length).toBe(3);
    const ordi = inscriptionOf(ORDI_DEPLOY);
    expect(parseBrc20Inscription(ordi.contentType, ordi.getDataRaw(), 779_832)?.tick).toBe('ordi');
  });

  it('BRC-10: an inscription is counted without checking that it lands in an output (finalize.rs:457)', async () => {
    // Pins today's behaviour: OPI tracks only inscriptions with a location;
    // the analyser counts the operation from the reveal alone.
    const ordi = readTransaction(ORDI_DEPLOY);
    const stats = await DigitalArtifactAnalyserService.analyseTransactions([ordi]);
    expect(stats.amounts.brc20Deploy).toBe(1);
  });

  it('BRC-11: half of a surrogate pair as an escape in any key or value is no BRC-20 (opi-core brc20.rs:56, serde_json read.rs)', async () => {
    const meme = inscriptionOf(MEME_MINT);
    const body = decode(meme.getDataRaw());
    const tick = '"tick":"meme"';
    const amt = '"amt":"1"';
    expect(body).toContain(tick);
    expect(body).toContain(amt);
    const parse = (text: string) => parseBrc20Inscription(meme.contentType, encode(text), 783274);
    const mint = { p: 'brc-20', op: 'mint', tick: 'meme', amt: '1' };

    // The real meme mint with one part of its body changed; OPI's reader
    // rejects each of these texts.
    for (const invalid of [
      body.replace(tick, String.raw`"tick":"\ud800a"`),
      body.replace(tick, String.raw`"tick":"\udc00a"`),
      body.replace(tick, String.raw`"tick":"\uDE00\uD83D"`),
      body.replace(tick, String.raw`"tick":"\ud83d\ud83d\ude00"`),
      body.replace(amt, String.raw`"amt":"1","x":"\\\ud800"`),
      body.replace(amt, String.raw`"amt":"1","x":"\ud83d\\ude00"`),
      body.replace(amt, String.raw`"amt":"1","x":[{"y":"\udfff"}]`),
      body.replace(amt, String.raw`"amt":"1","\ud800":"x"`),
      // JSON.parse drops the first value of a repeated key
      body.replace(tick, String.raw`"tick":"\ud800a",${tick}`),
    ]) {
      expect(() => JSON.parse(invalid)).not.toThrow();
      expect(parse(invalid)).toBeNull();
    }

    // A complete pair, the neighbours of the surrogate range and the text of
    // an escaped backslash are valid for OPI.
    expect(parse(body.replace(tick, String.raw`"tick":"\ud83d\ude00"`))).toEqual({ ...mint, tick: '😀' });
    expect(parse(body.replace(tick, String.raw`"tick":"\uD83D\uDE00"`))).toEqual({ ...mint, tick: '😀' });
    expect(parse(body.replace(amt, String.raw`"amt":"1","x":"\ud7ff\ue000"`))).toEqual({ ...mint, x: '\ud7ff\ue000' });
    expect(parse(body.replace(amt, String.raw`"amt":"1","x":"\\ud800"`))).toEqual({ ...mint, x: String.raw`\ud800` });

    // Through the analyser: neither the operation nor the BRC-20 flag.
    const changed = { ...meme, getDataRaw: () => encode(body.replace(tick, String.raw`"tick":"\ud800a"`)) };
    const { flags, brc20 } = await DigitalArtifactAnalyserService.analyse(changed, 783274);
    expect(flags & (OrdpoolTransactionFlags.ordpool_brc20 | BRC20_OPS)).toBe(0n);
    expect(brc20).toBeUndefined();
  });

  it('BRC-11: every ticker the parser returns is the same after encoding it as UTF-8 and back', () => {
    const meme = inscriptionOf(MEME_MINT);
    const body = decode(meme.getDataRaw());
    const keepingBom = new TextDecoder('utf-8', { ignoreBOM: true });
    let returned = 0;
    for (let unit = 0; unit <= 0xffff; unit++) {
      const escape = '\\u' + unit.toString(16).padStart(4, '0');
      const parsed = parseBrc20Inscription(meme.contentType, encode(body.replace('"tick":"meme"', `"tick":"${escape}a"`)), 783274);
      if (parsed) {
        returned++;
        if (keepingBom.decode(encode(parsed.tick)) !== parsed.tick) {
          throw new Error(`the ticker ${escape}a does not survive UTF-8`);
        }
      }
    }
    // All of them except the 2,048 surrogates and \u0000
    expect(returned).toBe(0x10000 - 0x800 - 1);
  });

  it('BRC-14: SYNTHETIC INPUT, a reserved key makes the content no BRC-20 (serde_json number.rs, raw.rs: `TOKEN`)', async () => {
    const meme = inscriptionOf(MEME_MINT);
    const body = decode(meme.getDataRaw());
    // SYNTHETIC INPUT: no transaction with a reserved key is known, so real data is changed here.
    // The real meme mint with one more field in front of its amount
    const mintWith = (field: string) => body.replace('"amt":"1"', `${field},"amt":"1"`);
    const parse = (text: string) => parseBrc20Inscription(meme.contentType, encode(text), 783274);

    for (const field of [
      '"x":{"$serde_json::private::Number":"a"}', // serde_json fails on these three
      '"x":{"$serde_json::private::Number":"a"},"x":1',
      String.raw`"x":{"\u0024serde_json::private::Number":1}`,
      '"x":{"$serde_json::private::Number":"1"}', // and reads these
      '"x":{"y":1,"$serde_json::private::Number":"a"}',
      '"$serde_json::private::RawValue":"1"',
      '"__proto__":{"op":"deploy"}',
      '"x":[{"__proto__":null}]',
      '"constructor":{"prototype":{"op":"deploy"}}',
    ]) {
      const text = mintWith(field);
      expect(() => JSON.parse(text)).not.toThrow();
      expect(parse(text)).toBeNull();
      const changed = { ...meme, getDataRaw: () => encode(text) };
      const { flags, brc20 } = await DigitalArtifactAnalyserService.analyse(changed, 783274);
      expect(flags & (OrdpoolTransactionFlags.ordpool_brc20 | BRC20_OPS)).toBe(0n);
      expect(flags & OrdpoolTransactionFlags.ordpool_inscription).toBe(OrdpoolTransactionFlags.ordpool_inscription);
      expect(brc20).toBeUndefined();
    }

    expect(parse(mintWith('"prototype":"1","constructor":"2"')))
      .toEqual({ p: 'brc-20', op: 'mint', tick: 'meme', amt: '1', prototype: '1', constructor: '2' });
    expect(parse(mintWith('"x":"$serde_json::private::Number"')))
      .toEqual({ p: 'brc-20', op: 'mint', tick: 'meme', amt: '1', x: '$serde_json::private::Number' });
  });

  describe('values serde_json does not read', () => {
    const meme = inscriptionOf(MEME_MINT);
    const body = decode(meme.getDataRaw());
    /** The real meme mint with more fields in front of its amount. */
    const mintWith = (fields: string) => {
      expect(body).toContain('"amt":"1"');
      return body.replace('"amt":"1"', `${fields},"amt":"1"`);
    };
    const isBrc20 = (text: string) => parseBrc20Inscription(meme.contentType, encode(text), 783274) !== null;

    /** Arrays, objects or both in turn, `levels` deep. */
    const nested: Record<string, (levels: number) => string> = {
      arrays: levels => '['.repeat(levels) + ']'.repeat(levels),
      objects: levels => '{"a":'.repeat(levels) + '1' + '}'.repeat(levels),
      both: levels => {
        let json = '1';
        for (let level = 0; level < levels; level++) {
          json = level % 2 ? `[${json}]` : `{"a":${json}}`;
        }
        return json;
      },
    };

    for (const [name, nest] of Object.entries(nested)) {
      it(`BRC-12: 127 levels are BRC-20 and 128 are not, ${name} (serde_json de.rs, remaining_depth)`, () => {
        // The inscription's own object is the first level
        expect(isBrc20(mintWith(`"x":${nest(126)}`))).toBe(true);
        expect(isBrc20(mintWith(`"x":${nest(127)}`))).toBe(false);
        // A repeated key overwrites the value, serde_json has read it by then
        expect(isBrc20(mintWith(`"x":${nest(126)},"x":1`))).toBe(true);
        expect(isBrc20(mintWith(`"x":${nest(127)},"x":1`))).toBe(false);
      });
    }

    it('BRC-12: 100,000 levels are no BRC-20 and do not stop the analyser', async () => {
      for (const nest of Object.values(nested).slice(0, 2)) {
        const text = mintWith(`"x":${nest(100_000)}`);
        expect(isBrc20(text)).toBe(false);
        const changed = { ...meme, getDataRaw: () => encode(text), getContent: async () => text };
        const { flags } = await DigitalArtifactAnalyserService.analyse(changed, 783274);
        expect(flags & (OrdpoolTransactionFlags.ordpool_brc20 | BRC20_OPS)).toBe(0n);
      }
    });

    it('BRC-13: every number is a finite f64 (finalize.rs:698-719)', () => {
      for (const number of ['1.7976931348623157e308', '-1.7976931348623157e308', '1.7976931348623158e308', '1e-400', '-1e-400', '0e999999999999', '1' + '0'.repeat(308)]) {
        expect([number, isBrc20(mintWith(`"x":${number}`))]).toEqual([number, true]);
      }
      for (const number of ['1.7976931348623159e308', '-1.7976931348623159e308', '1e400', '-1e400', '1e999999999999', '1' + '0'.repeat(309)]) {
        expect([number, isBrc20(mintWith(`"x":${number}`))]).toEqual([number, false]);
        expect([number, isBrc20(mintWith(`"x":[{"y":${number}}]`))]).toEqual([number, false]);
        // As text it is no number
        expect([number, isBrc20(mintWith(`"x":"${number}"`))]).toEqual([number, true]);
      }
      // OPI checks the parsed value, in which the last value of a repeated key remains
      expect(isBrc20(mintWith('"x":1e400,"x":1'))).toBe(true);
      expect(isBrc20(mintWith('"x":1,"x":1e400'))).toBe(false);
    });
  });
});
