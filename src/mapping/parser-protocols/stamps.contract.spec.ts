import { readTransaction } from '../../../testdata/test.helper';
import { Src20ParserService } from '../../src20/src20-parser.service';
import { knownKeyBurnAddresses } from '../../src20/src20-parser.service.helper';
import { StampParserService } from '../../stamp/stamp-parser.service';
import { STAMP_BURNKEYS, STAMP_HEIGHTS } from '../../stamp/stamp-parser.service.helper';
import { ParsedSrc101 } from '../../types/parsed-src101';
import { getSrc101Flaws, parseSrc101Content } from '../../types/parsed-src101';
import { getSrc20Flaws, parseSrc20Content } from '../../types/parsed-src20';
import { parseSrc721Content } from '../../types/parsed-src721';
import { ParsedStamp } from '../../types/parsed-stamp';

/**
 * Contract tests for section "Stamps and the SRC family" of
 * docs/parser-protocols-mapping.md. Each test runs the real parser on real
 * mainnet transactions (captured from https://api.ordpool.space/api/tx/<txid>);
 * the title starts with the row id. Source: stampchain-io/btc_stamps
 * b6366fd2198667884d7b5946d6979b1132c79607.
 *
 * Where a test needs a transaction at another height, it keeps the bytes and
 * sets only `status.block_height`: the decode rules depend on the confirming
 * height, and every transaction was unconfirmed (no height) first.
 */

/** SRC-20 transfer via OLGA (P2WSH after the first output), block 866,000. */
const SRC20_OLGA = '04460b129b970e53de19860f52a276358b5fe7dffc2bb25f7d35cefa62a1755e';
/** SRC-20 transfer via OLGA, block 949,225. */
const SRC20_OLGA_DEFAI = '5972bbcab0b6b3da8f5a68b237cc54fd6f1fd8ed9460357fb0923cc233f75a14';
/** Earliest ARC4 multisig SRC-20 among the fixtures, block 793,487. */
const SRC20_ARC4 = '50aeb77245a9483a5b077e4e7506c331dc2f628c22046e7d2b4c6ad6c6236ae1';
/** ARC4 SRC-20 mint with the tick 💎🙌🏽, block 796,332. */
const SRC20_ARC4_EMOJI = '5ba7f995341b9eb70c0cec4f893912f1d853d25d43ade4d3d7739d43bda85a87';
/** ARC4 SRC-20 mint whose declared length (62) overruns its 60 decrypted bytes, block 852,131. */
const SRC20_ARC4_OVERRUN = '0e1c4d6fcf195d2f46d166455a6766f43523487b261da4be0dc6b14df2e759c7';
/** SRC-101 deploy (BitNameService), ARC4, block 871,022. */
const SRC101_DEPLOY = '5d18994d0981c421c115bf18a1ec0047cf63c06a4c94384a560ab74d6d0552f9';
/** SRC-101 mint, ARC4, block 871,152 (before 872,200: exact key set with `img`). */
const SRC101_MINT = 'c18be47b3dc5c7a74487dd8baec7c1c4c5ff664235b757260864cc7b34250ef8';
/** Counterparty stamp issuance whose OLGA file is SRC-721 JSON, block 933,541. */
const CP_OLGA_SRC721 = 'b74313d300902c0cdf88dc101fb8f4c9ab7ad89c978edd30ca4ee7987cccdedd';
/** Counterparty stamp issuance, OLGA GIF, block 933,536. */
const CP_OLGA_GIF = '9dbdb2ef0f84f8852f1abc3e0f39f6e223ee64ae1452ecceaea9eaf0a9ae9669';
/** Counterparty stamp issuance, OLGA SVG, block 936,467. */
const CP_OLGA_SVG = '085e0ccbf674dfd5934eb635d392250afb4b6ce41ceb1347335f6f0e64c2f7d6';
/** Counterparty issuance, block 793,069: the stamp is `stamp:<base64>` in the description, no OLGA. */
const CP_DESCRIPTION_STAMP = 'd90721e3e232f94877d6baac4ee93f8d496895bccbbafb41496389a380783958';

function atHeight<T extends { status?: object }>(tx: T, blockHeight: number): T {
  return { ...tx, status: { ...tx.status, confirmed: true, block_height: blockHeight } };
}

function unconfirmed<T extends { status?: object }>(tx: T): T {
  return { ...tx, status: { confirmed: false } };
}

function contentOf(txid: string): string | undefined {
  return StampParserService.parse(readTransaction(txid))?.getContent?.();
}

describe('stamps mapping contracts', () => {

  it('STAMP-01: the stamp prefix is `stamp:` and is removed from SRC OLGA and ARC4 content', () => {
    expect(contentOf(SRC20_OLGA)).toBe('{"p":"src-20","op":"transfer","tick":"mbtc","amt":150100}');
    expect(contentOf(SRC20_ARC4)).toBe('{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}');
  });

  it('STAMP-02: activation heights gate each path, an unconfirmed transaction is above all of them', () => {
    expect(STAMP_HEIGHTS).toEqual({
      CP_P2WSH_FEAT_BLOCK_START: 833_000,
      BTC_SRC20_GENESIS_BLOCK: 793_068,
      BTC_SRC20_OLGA_BLOCK: 865_000,
      CP_SRC721_GENESIS_BLOCK: 792_370,
      BTC_SRC101_GENESIS_BLOCK: 870_652,
    });

    const olga = readTransaction(SRC20_OLGA);
    expect(StampParserService.parse(atHeight(olga, 865_000))?.type).toBe('Src20');
    expect(StampParserService.parse(atHeight(olga, 864_999))).toBeNull();
    expect(StampParserService.parse(unconfirmed(olga))?.type).toBe('Src20');

    const arc4 = readTransaction(SRC20_ARC4);
    expect(StampParserService.parse(atHeight(arc4, 793_068))?.type).toBe('Src20');
    expect(StampParserService.parse(atHeight(arc4, 793_067))).toBeNull();
    expect(Src20ParserService.parse(atHeight(arc4, 793_067))).toBeNull();
    expect(StampParserService.parse(unconfirmed(arc4))?.type).toBe('Src20');

    const cpGif = readTransaction(CP_OLGA_GIF);
    expect((StampParserService.parse(atHeight(cpGif, 833_000)) as ParsedStamp)?.contentType).toBe('image/gif');
    expect(StampParserService.parse(atHeight(cpGif, 832_999))).toBeNull();

    const src101 = readTransaction(SRC101_DEPLOY);
    expect(StampParserService.parse(atHeight(src101, 870_652))?.type).toBe('Src101');
    // Before SRC-101 activation the same SRC-101 JSON is no SRC artifact at all
    expect(StampParserService.parse(atHeight(src101, 870_651))).toBeNull();

    const src721 = readTransaction(CP_OLGA_SRC721);
    expect(StampParserService.parse(src721)?.type).toBe('Src721');
  });

  it('STAMP-03: test networks are not modelled, heights are mainnet heights', () => {
    expect(StampParserService.parse(atHeight(readTransaction(SRC20_OLGA), 865_000))?.type).toBe('Src20');
    expect(Object.values(STAMP_HEIGHTS)).not.toContain(2_979_826);
  });

  it('STAMP-04: a Counterparty stamp issuance reads every P2WSH output, an SRC transaction only those after the first', () => {
    // The issuance's file starts in its first P2WSH output (vout 1, after the
    // CNTRPRTY OP_RETURN) and runs through all of them
    const svg = StampParserService.parse(readTransaction(CP_OLGA_SVG)) as ParsedStamp;
    expect(svg.contentType).toBe('image/svg+xml');
    expect(svg.getDataRaw().length).toBe(240);
    // The SRC-20 OLGA transfer has its payload in vouts 2-4; vout 0 is P2SH
    expect(contentOf(SRC20_OLGA_DEFAI)).toBe('{"p":"src-20","op":"transfer","tick":"DEFAI","amt":50000}');
  });

  it('STAMP-05: SRC OLGA needs the `stamp:` prefix after the length and yields only SRC protocol JSON', () => {
    const src20 = StampParserService.parse(readTransaction(SRC20_OLGA));
    expect(src20?.type).toBe('Src20');
    expect(src20?.getContent()).toBe('{"p":"src-20","op":"transfer","tick":"mbtc","amt":150100}');
  });

  it('STAMP-06: a Counterparty stamp issuance\'s OLGA file has no prefix and is cut at the declared length', () => {
    const gif = StampParserService.parse(readTransaction(CP_OLGA_GIF)) as ParsedStamp;
    expect(gif.contentType).toBe('image/gif');
    expect(gif.getDataRaw().length).toBe(93);
    expect(Array.from(gif.getDataRaw().subarray(0, 6))).toEqual([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // "GIF89a"
  });

  it('STAMP-07: with P2WSH data present the multisig path is not tried', () => {
    // An SRC OLGA transaction without multisig outputs: the result comes from OLGA
    expect(StampParserService.parse(readTransaction(SRC20_OLGA_DEFAI))?.type).toBe('Src20');
    // Below 865,000 its P2WSH outputs are not SRC data, and there is no multisig to fall back to
    expect(StampParserService.parse(atHeight(readTransaction(SRC20_OLGA_DEFAI), 864_999))).toBeNull();
  });

  it('STAMP-08: ARC4 data comes from 1-of-3 multisig outputs with a burnkey in the third slot', () => {
    expect(contentOf(SRC20_ARC4)).toBe('{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}');
    expect(StampParserService.parse(readTransaction(SRC101_DEPLOY))?.type).toBe('Src101');
  });

  it('STAMP-09: the five burnkeys of config.py:603-609', () => {
    expect(STAMP_BURNKEYS).toEqual([
      '022222222222222222222222222222222222222222222222222222222222222222',
      '033333333333333333333333333333333333333333333333333333333333333333',
      '020202020202020202020202020202020202020202020202020202020202020202',
      '030303030303030303030303030303030303030303030303030303030303030302',
      '030303030303030303030303030303030303030303030303030303030303030303',
    ]);
    expect(knownKeyBurnAddresses).toBe(STAMP_BURNKEYS);
  });

  it('STAMP-10: the ARC4 key is the first input\'s txid in display order', () => {
    expect(Src20ParserService.parse(readTransaction(SRC20_ARC4))?.getContent())
      .toBe('{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}');
  });

  it('STAMP-11: each data key contributes `pubkey[1:-1]`', () => {
    expect(contentOf(SRC20_ARC4_EMOJI)).toBe('{"p":"src-20","op":"mint","tick":"💎🙌🏽","amt":"420"}');
  });

  it('STAMP-12: an ARC4 payload shorter than its declared length is no stamp', () => {
    expect(StampParserService.parse(readTransaction(SRC20_ARC4_OVERRUN))).toBeNull();
    expect(Src20ParserService.parse(readTransaction(SRC20_ARC4_OVERRUN))).toBeNull();
  });

  it('STAMP-13: the ARC4 prefix must sit at bytes 2-8, so a Counterparty message is not a stamp', () => {
    // ARC4 decrypts this issuance to a CNTRPRTY message that holds `stamp:` further in
    expect(Src20ParserService.parse(readTransaction(CP_DESCRIPTION_STAMP))).toBeNull();
    expect(StampParserService.parse(readTransaction(CP_DESCRIPTION_STAMP))).toBeNull();
  });

  it('SRC20-01: numeric values need a leading digit (stampchain also accepts empty and a leading dot)', () => {
    const transfer = parseSrc20Content('{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}');
    expect(transfer && getSrc20Flaws(transfer)).toEqual([]);
    const leadingDot = parseSrc20Content('{"p":"src-20","op":"transfer","tick":"STEVE","amt":".5"}');
    expect(leadingDot && getSrc20Flaws(leadingDot)).toEqual(['missing_amount']);
  });

  it('SRC20-02: a tick has at most 5 characters, each in TICK_PATTERN_SET', () => {
    const emojiMint = parseSrc20Content(contentOf(SRC20_ARC4_EMOJI) ?? '');
    // U+1F3FD (skin tone modifier) is not in SUPPORTED_UNICODE
    expect(emojiMint && getSrc20Flaws(emojiMint)).toEqual(['invalid_ticker']);
    const deploy = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"SILLY","max":"2100000000000000","lim":"100000000"}');
    expect(deploy && getSrc20Flaws(deploy)).toEqual([]);
    const sixChars = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"SILLYS","max":"2100000000000000","lim":"100000000"}');
    expect(sixChars && getSrc20Flaws(sixChars)).toEqual(['ticker_too_long']);
  });

  it('SRC20-03: `p` and `op` are compared ignoring case', () => {
    expect(parseSrc20Content('{"p":"SRC-20","op":"TRANSFER","tick":"STEVE","amt":"1"}'))
      .toEqual({ p: 'SRC-20', op: 'transfer', tick: 'STEVE', amt: '1' });
    expect(parseSrc20Content(contentOf(SRC20_ARC4) ?? '')?.op).toBe('transfer');
  });

  it('SRC20-04: `dec` is digits only and at most 18', () => {
    const base = '{"p":"src-20","op":"deploy","tick":"SILLY","max":"2100000000000000","lim":"100000000","dec":';
    for (const dec of ['"18"', '"0"', '8']) {
      const deploy = parseSrc20Content(`${base}${dec}}`);
      expect(deploy && getSrc20Flaws(deploy)).toEqual([]);
    }
    for (const dec of ['"19"', '"8.0"', '" 8"', '"1e1"', '"0x8"']) {
      const deploy = parseSrc20Content(`${base}${dec}}`);
      expect(deploy && getSrc20Flaws(deploy)).toEqual(['invalid_decimals']);
    }
  });

  it('SRC20-05: the ops are deploy, mint and transfer; BULK_XFER is unsupported upstream too', () => {
    expect(parseSrc20Content('{"p":"src-20","op":"bulk_xfer","tick":"STEVE","amt":"1","destinations":[]}')).toBeNull();
    expect(parseSrc20Content(contentOf(SRC20_OLGA) ?? '')?.op).toBe('transfer');
  });

  it('SRC101-01: ops deploy, mint, transfer, renew, setrecord, compared ignoring case', () => {
    expect(parseSrc101Content('{"p":"SRC-101","op":"RENEW","hash":"h","tokenid":["t"],"dua":1}')?.op).toBe('renew');
    expect(parseSrc101Content('{"p":"src-101","op":"transferownership","hash":"h"}')).toBeNull();
    expect(parseSrc101Content(contentOf(SRC101_MINT) ?? '')?.op).toBe('mint');
  });

  it('SRC101-02: each op has its exact key set; a mint before 872,200 also needs `img`, from then on it may add keys', () => {
    const deploy = StampParserService.parse(readTransaction(SRC101_DEPLOY)) as ParsedSrc101;
    expect(deploy.blockHeight).toBe(871_022);
    const deployParsed = parseSrc101Content(deploy.getContent());
    expect(deployParsed && getSrc101Flaws(deployParsed, deploy.blockHeight)).toEqual([]);

    const mint = StampParserService.parse(readTransaction(SRC101_MINT)) as ParsedSrc101;
    expect(mint.blockHeight).toBe(871_152);
    const mintParsed = parseSrc101Content(mint.getContent());
    if (!mintParsed) {
      throw new Error('SRC-101 mint not parsed');
    }
    expect(getSrc101Flaws(mintParsed, 871_152)).toEqual([]);
    const withExtraKey = { ...mintParsed, extra: 1 };
    expect(getSrc101Flaws(withExtraKey, 871_152)).toEqual(['invalid_keys']);
    expect(getSrc101Flaws(withExtraKey, 872_200)).toEqual([]);
    expect(getSrc101Flaws(withExtraKey, undefined)).toEqual([]);
    const { img: _img, ...withoutImg } = mintParsed as typeof mintParsed & { img?: unknown };
    expect(getSrc101Flaws(withoutImg, 871_152)).toEqual(['invalid_keys']);
    expect(getSrc101Flaws(withoutImg, 872_200)).toEqual([]);
  });

  it('SRC721-01: SRC-721 from block 792,370, `p` and `op` compared ignoring case', () => {
    const src721 = readTransaction(CP_OLGA_SRC721);
    expect(StampParserService.parse(src721)?.getContent())
      .toBe('{"p":"src-721","op":"mint","c":"A1473703777372088053","ts":[1,4,8,4,5,4,7,0,6,6]}');
    // Before 792,370 the same JSON is a plain JSON stamp of the issuance, not SRC-721.
    // That height is also below 833,000, where an issuance's OLGA data is not read at all.
    expect(StampParserService.parse(atHeight(src721, 792_369))).toBeNull();
    expect(parseSrc721Content('{"p":"SRC-721","op":"MINT","c":"A1"}')?.op).toBe('mint');
  });
});
