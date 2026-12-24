import { readTransaction } from '../../../testdata/test.helper';
import { Src20ParserService } from '../../src20/src20-parser.service';
import { knownKeyBurnAddresses } from '../../src20/src20-parser.service.helper';
import { StampParserService } from '../../stamp/stamp-parser.service';
import { BURN_KEYS, FIRST_WITNESS_TEXT_HEIGHT, stampOutputs } from '../../stamp/stamp-outputs';
import {
  FIRST_FILE_IN_OUTPUTS_HEIGHT, FIRST_MULTISIG_TEXT_HEIGHT, FIRST_SRC101_HEIGHT, FIRST_SRC721_HEIGHT, FIRST_STAMP_HEIGHT, SRC20_ISSUANCE_END_HEIGHT,
} from '../../stamp/stamp-reader';
import { ParsedSrc101 } from '../../types/parsed-src101';
import { getSrc101Flaws, parseSrc101Content } from '../../types/parsed-src101';
import { getSrc20Flaws, parseSrc20Content } from '../../types/parsed-src20';
import { parseSrc721Content } from '../../types/parsed-src721';
import { ParsedStamp } from '../../types/parsed-stamp';
import { createHash } from 'crypto';
import { DigitalArtifactAnalyserService } from '../../digital-artifact-analyser.service';
import { bytesToHex } from '../../lib/conversions';
import { CP_TAPROOT_SUPPORT_BLOCK } from '../../counterparty/counterparty-parser.service.helper';
import { CounterpartyParserService } from '../../counterparty/counterparty-parser.service';
import { POOR_SUFFIXES, stampClass } from '../../stamp/stamp-class';
import { decodeCounterpartyIssuance } from '../../stamp/counterparty-issuance';
import { FIRST_STRICT_HEIGHT, LAST_HEIGHT_WITH_FILLED_PADDING } from '../../stamp/stamp-description';
import { stampFileType } from '../../stamp/stamp-file-type';
import { isSrc20TickerCharacter } from '../../stamp/src20-ticker-characters';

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

/** The activation heights by their stampchain config.py names. */
const HEIGHTS = {
  CP_STAMP_GENESIS_BLOCK: FIRST_STAMP_HEIGHT,
  CP_SRC20_END_BLOCK: SRC20_ISSUANCE_END_HEIGHT,
  CP_P2WSH_FEAT_BLOCK_START: FIRST_FILE_IN_OUTPUTS_HEIGHT,
  BTC_SRC20_GENESIS_BLOCK: FIRST_MULTISIG_TEXT_HEIGHT,
  BTC_SRC20_OLGA_BLOCK: FIRST_WITNESS_TEXT_HEIGHT,
  CP_SRC721_GENESIS_BLOCK: FIRST_SRC721_HEIGHT,
  BTC_SRC101_GENESIS_BLOCK: FIRST_SRC101_HEIGHT,
};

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
/** Counterparty issuance, block 793,069: SRC-20 JSON as `stamp:<base64>` in the description, key burn, quantity 0 (stampchain SRC-20 mint DYOR, stamp 64344). */
const CP_DESCRIPTION_STAMP = 'd90721e3e232f94877d6baac4ee93f8d496895bccbbafb41496389a380783958';

/** Counterparty stamp issuance, OLGA BMN audio file, block 911,729. */
const CP_OLGA_BMN = 'da9f7bc49861d4ab6e0933f539538963ada17c88440048519bf015305c38989d';
/** Counterparty stamp issuance, OLGA gzip, block 906,705. */
const CP_OLGA_GZIP = '9660860095ba470a9622b41ad7b594cb53dce5ade3c79cd2b226b27619bcd40a';
/** Counterparty stamp issuance on the named asset PROOFOFLOVE, OLGA SVG, block 928,438 (POSH -1830). */
const CP_OLGA_POSH_SVG = '0925670b646daafc59d503ae6b1799fe7b46d9ee076ca5b0b4d0d65110ed538d';
/** Counterparty stamp issuance, OLGA SRC-101 JSON padded with NULs, block 882,410 (cursed -1810). */
const CP_OLGA_SRC101_PADDED = '7307e0155adcc14e76478db62fc88a48e67ba89f9cdeb04acb729e6793582430';
/** Counterparty stamp issuance, OLGA WebP, legacy `>QQ???` message, block 897,731 (stamp 1061571). */
const CP_OLGA_WEBP = '2825437c2d6cf4250eca8b7bbc487107cc0ee4dfcd765a2dcf33ce31c7db2f45';

// Classic stamps: `stamp:<base64>` in the issuance description. Stamp numbers,
// cpid, MIME type and file MD5 as stampchain.io lists them (API, 2026-12-09).
/** Stamp 0, block 779,652, multisig, PNG. */
const CLASSIC_GENESIS = '17686488353b65b128d19031240478ba50f1387d0ea7e5f188ea7fda78ea06f4';
/** Cursed -29, block 783,405, OP_RETURN, PNG whose base64 lacks its `==` padding. */
const CLASSIC_OP_RETURN_UNPADDED = 'b900fb2dfdd5c6183941440471c334adad386ec1ee637343b6899b2b63fe8b09';
/** Cursed -53, block 783,473, description `stamp:data:image/png;base64,iVBOR...`. */
const CLASSIC_DATA_URI = 'bfb3b4b88c4e309ebda4c9fb258f0bbf92ac9f9fddd38094dc8427c3424f31e8';
/** Cursed -1765, block 831,574, P2WSH outputs below 833,000 and a 6-byte description file. */
const CLASSIC_P2WSH_EARLY = 'e3b77d8c825c063265d40d4ee8271d53ed0b1aa5ff996661053c8905933fffc1';
/** Cursed -1849, block 959,674, CBOR subasset issuance (type 23) via taproot, PNG. */
const CLASSIC_CBOR_SUBASSET = 'cf6689d99c1744dbf59c2eb9f9dd5f8d83e8a5e5a38e13a5f1cc39fed263a94e';
/** POSH -1852, block 966,387, CBOR issuance (type 22) of LORDFUN, GIF. */
const CLASSIC_CBOR_POSH = '476f8111dac0a522efb860815dd1ac7186f630356f8d5b7f1951d649e4814e87';
/** POSH -175, block 784,051, multisig issuance of STAMPEPETUBE, WebP. */
const CLASSIC_POSH = '11ba7b818876d3e199810152465abfcde5bc5efe1cd2717f3d83a28eb2debff1';
/** POSH -265, block 784,165, OP_RETURN issuance of LASDFGFDGSDF, PNG whose base64 lacks its padding. */
const CLASSIC_POSH_UNPADDED = '2a3a1a1ad9e84614b2df4e1dea0a39ea4822f4b61d08273eb0c7280e9d1b74d3';
/** Cursed -23, block 783,364, OP_RETURN, the JSON number `5`. */
const CLASSIC_JSON_NUMBER = '1b6a88c210344c46ea8e1f24191712939c059138e90feb0c2bf65fdf14f19844';
/** Cursed -5, block 782,215, three binary bytes; stampchain.io lists `text/plain`. */
const CLASSIC_THREE_BYTES = '0721d0b3d7ff4b040c8e5f2ae9219a8cebc8ad101aaa7d3adbe1d3e5c6b0f163';
/** Cursed -1331, block 790,426, SRC-20 JSON with a raw tab in a string; stampchain.io lists `application/json`. */
const CLASSIC_SRC20_RAW_TAB = '284cc8c49306f7ddc6d537cf63867b31ab489779f3d2e42f7987274fcfebc0da';
/** Stamp 60000, block 792,627, SRC-721 mint JSON, key burn, quantity 1. */
const CLASSIC_SRC721 = 'c9e3c5ab0ea9439edafd7003f63ecdc1fb5e2b484ae15afe27325001dea82228';
/** Cursed -1387, block 792,478, SRC-721 mint JSON without a key burn. */
const CLASSIC_SRC721_NO_KEYBURN = '15bd66705597f8efe53a0c9f934378c410ff7d9ce7714f8c1f83a95668495e0a';
/** Cursed -13 (TRAVOLTA.BitcoinStampTest), block 782,929, subasset issuance (type 21) below 866,000. */
const CLASSIC_SUBASSET_EARLY = '2e7b9b838ab5ea232d4d1dcc7baac612e7876e7d1079e522063f278e0f499721';
/** Block 784,013, reissue of WARBONDS.ONE with the description `LOCK`; stampchain lists it as cursed -123 with the earlier description's GIF. */
const CLASSIC_LOCK_REISSUE = '8534ce7eb43e1127ef52fb6666f2f3ec7440bcc6b6b0e18702844820c54c6686';

/** Every Counterparty OLGA stamp issuance among the fixtures, in a fixed order. */
const CP_OLGA_STAMPS = [
  CP_OLGA_SVG,
  '2825437c2d6cf4250eca8b7bbc487107cc0ee4dfcd765a2dcf33ce31c7db2f45', // webp, stamp 1061571
  '3dfc964777a27da2b93eddbe5a5da06923a1e1c7a80a386e884187dfb88877ff', // html, stamp 1422105
  '516e62beeffb26fb37f8e95e809274e5bbde76eb75a28357f6bbcd4eedbfe8ca', // png, stamp 1383565
  CP_OLGA_GZIP,
  CP_OLGA_GIF,
  'd88d5e4e1adfdc23117b52f35641ef5918812cf32ec3dcec54faa6d2d4dcae2e', // jpeg, stamp 1222271
  CP_OLGA_BMN,
  CP_OLGA_POSH_SVG,
  'dbe6d6d6446fffc3201f5f91d3a29931fa76a746dda6016f886ed20449913785', // BLUEBEAM html, POSH -1833
  'd249abc338e16ab1283b8a2fa779bffb76a7af3e93870aee331b66160bd85c74', // CSS text, cursed -1842
  '6a1dc6820cf76db082ee16e28b2d39dd977fd80e9e3f5950e6569c5f78da1c34', // JavaScript, cursed -1844
  CP_OLGA_SRC101_PADDED,
  'c4781364708ae4ea438a4ce61c21282d5a9650ac50c0053735f40f4484c1373f', // binary, cursed -1799
];

function parsedStamps(): Array<[string, ParsedStamp]> {
  return CP_OLGA_STAMPS.map(txid => [txid.slice(0, 8), StampParserService.parse(readTransaction(txid)) as ParsedStamp]);
}

function stampFileTypes(): Array<[string, string, string | null]> {
  return parsedStamps().map(([id, stamp]) => [id, stamp.contentType, stamp.fileSuffix]);
}

function stampClassifications(): Array<[string, string | null]> {
  return parsedStamps().map(([id, stamp]) => [id, stamp.classification]);
}

function stampCpids(): Array<[string, string]> {
  return parsedStamps().map(([id, stamp]) => [id, stamp.cpid]);
}

function md5(bytes: Uint8Array): string {
  return createHash('md5').update(bytes).digest('hex');
}

function stampOf(txid: string): ParsedStamp {
  return StampParserService.parse(readTransaction(txid)) as ParsedStamp;
}

/** Content type, suffix, cpid, classification, file size and MD5 of a stamp. */
function stampSummary(stamp: ParsedStamp | null): [string, string | null, string, string | null, number, string] | null {
  if (!stamp || stamp.type !== 'Stamp') {
    return null;
  }
  const raw = stamp.getDataRaw();
  return [stamp.contentType, stamp.fileSuffix, stamp.cpid, stamp.classification, raw.length, md5(raw)];
}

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
    expect(HEIGHTS).toEqual({
      CP_STAMP_GENESIS_BLOCK: 779_652,
      CP_SRC20_END_BLOCK: 796_000,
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
    // Below 833,000 the OLGA file is not read; the description `stamp:` holds
    // no base64, so the issuance is a cursed stamp without a file
    expect(stampSummary(StampParserService.parse(atHeight(cpGif, 832_999)) as ParsedStamp))
      .toEqual(['application/octet-stream', null, 'A974830637701131585', 'cursed', 0, 'd41d8cd98f00b204e9800998ecf8427e']);

    const genesis = readTransaction(CLASSIC_GENESIS);
    expect((StampParserService.parse(atHeight(genesis, 779_652)) as ParsedStamp).contentType).toBe('image/png');
    expect(StampParserService.parse(atHeight(genesis, 779_651))).toBeNull();

    const src101 = readTransaction(SRC101_DEPLOY);
    expect(StampParserService.parse(atHeight(src101, 870_652))?.type).toBe('Src101');
    // Before SRC-101 activation the same SRC-101 JSON is no SRC artifact at all
    expect(StampParserService.parse(atHeight(src101, 870_651))).toBeNull();

    const src721 = readTransaction(CP_OLGA_SRC721);
    expect(StampParserService.parse(src721)?.type).toBe('Src721');
  });

  it('STAMP-03: test networks are not modelled, heights are mainnet heights', () => {
    expect(StampParserService.parse(atHeight(readTransaction(SRC20_OLGA), 865_000))?.type).toBe('Src20');
    expect(Object.values(HEIGHTS)).not.toContain(2_979_826);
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
    const burnkeys = [
      '022222222222222222222222222222222222222222222222222222222222222222',
      '033333333333333333333333333333333333333333333333333333333333333333',
      '020202020202020202020202020202020202020202020202020202020202020202',
      '030303030303030303030303030303030303030303030303030303030303030302',
      '030303030303030303030303030303030303030303030303030303030303030303',
    ];
    expect([...BURN_KEYS].sort()).toEqual([...burnkeys].sort());
    expect([...knownKeyBurnAddresses].sort()).toEqual([...burnkeys].sort());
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

  it('STAMP-13: the ARC4 prefix must sit at bytes 2-8, so a Counterparty message is not read as ARC4 SRC data', () => {
    // ARC4 decrypts this issuance to a CNTRPRTY message that holds `stamp:` further in
    expect(Src20ParserService.parse(readTransaction(CP_DESCRIPTION_STAMP))).toBeNull();
    // The stamp comes from the issuance description instead (STAMP-21, SRC20-06)
    const viaIssuance = StampParserService.parse(readTransaction(CP_DESCRIPTION_STAMP));
    expect(viaIssuance?.type).toBe('Src20');
    expect(viaIssuance?.getContent()).toBe('{"p":"src-20","op":"mint","tick":"DYOR","amt":"1000000"}');
  });

  it('STAMP-14: a stamp file gets the MIME type and suffix of update_file_suffix_and_mime_type', () => {
    // Expected values are what stamp_mime.classify and is_legitimate_html at
    // b6366fd return for each payload (run under Python), plus is_javascript.
    expect(stampFileTypes()).toEqual([
      ['085e0ccb', 'image/svg+xml', 'svg'],
      ['2825437c', 'image/webp', 'webp'],
      ['3dfc9647', 'text/html', 'html'],
      ['516e62be', 'image/png', 'png'],
      ['96608600', 'application/gzip', 'gzip'],
      ['9dbdb2ef', 'image/gif', 'gif'],
      ['d88d5e4e', 'image/jpeg', 'jpeg'],
      ['da9f7bc4', 'application/octet-stream', 'bmn'],
      ['0925670b', 'image/svg+xml', 'svg'],
      ['dbe6d6d6', 'text/html', 'html'],
      ['d249abc3', 'text/plain', 'plain'],
      ['6a1dc682', 'application/javascript', 'js'],
      // JSON followed by NUL padding: not JSON for json.loads and binary for
      // the classifier. stampchain's table shows application/json, written by
      // libmagic before stamp_mime.py; both are cursed suffixes.
      ['7307e015', 'application/octet-stream', 'octet-stream'],
      ['c4781364', 'application/octet-stream', 'octet-stream'],
    ]);
  });

  it('STAMP-15: a payload starting `BMN` is a BMN file above block 815,130, with no MIME type', () => {
    const bmn = StampParserService.parse(readTransaction(CP_OLGA_BMN)) as ParsedStamp;
    expect(bmn.fileSuffix).toBe('bmn');
    expect(bmn.contentType).toBe('application/octet-stream');
    expect(bmn.classification).toBe('stamp');
    // The OLGA path starts at 833,000, so the gate itself is shown on the payload
    const payload = bmn.getDataRaw();
    expect(stampFileType(payload, 815_131).suffix).toBe('bmn');
    expect(stampFileType(payload, 815_130).suffix).toBe('octet-stream');
  });

  it('STAMP-16: stamp, cursed or POSH by ident, asset and suffix, as stampchain numbers them', () => {
    // Positive stamp numbers on stampchain.io: 1392451, 1061571, 1422105,
    // 1383565, 1175067, 1383556, 1222271, 1220118; negative: -1842, -1844,
    // -1810, -1799 (cursed), -1830, -1833 (POSH)
    expect(stampClassifications()).toEqual([
      ['085e0ccb', 'stamp'],
      ['2825437c', 'stamp'],
      ['3dfc9647', 'stamp'],
      ['516e62be', 'stamp'],
      ['96608600', 'stamp'],
      ['9dbdb2ef', 'stamp'],
      ['d88d5e4e', 'stamp'],
      ['da9f7bc4', 'stamp'],
      ['0925670b', 'posh'],
      ['dbe6d6d6', 'posh'],
      ['d249abc3', 'cursed'],
      ['6a1dc682', 'cursed'],
      ['7307e015', 'cursed'],
      ['c4781364', 'cursed'],
    ]);
    expect([...POOR_SUFFIXES].sort()).toEqual(['css', 'js', 'json', 'octet-stream', 'plain', 'x-empty']);
  });

  it('STAMP-17: the cpid is the issuance\'s asset name, read as CBOR from block 902,000 and as `>Q` before', () => {
    // Values as stampchain.io lists them
    expect(stampCpids()).toEqual([
      ['085e0ccb', 'A110011001100110011'],          // type 22, CBOR
      ['2825437c', 'A894002981133793411'],          // type 20 at 897,731, legacy
      ['3dfc9647', 'A9053731318514377000'],         // type 22, CBOR
      ['516e62be', 'A197900000000002026'],          // type 20 at 933,540, legacy bytes after 902,000
      ['96608600', 'A13957936468262593000'],
      ['9dbdb2ef', 'A974830637701131585'],
      ['d88d5e4e', 'A213800000000000000'],
      ['da9f7bc4', 'A1759739891709857804'],
      ['0925670b', 'PROOFOFLOVE'],                  // named asset, CBOR
      ['dbe6d6d6', 'BLUEBEAM'],
      ['d249abc3', 'A14254031724254392000'],
      ['6a1dc682', 'A15716034302284605000'],
      ['7307e015', 'A4100303150100060672'],
      ['c4781364', 'A346770932004173592'],
    ]);
    expect(CP_TAPROOT_SUPPORT_BLOCK).toBe(902_000);
  });

  it('STAMP-18: issuance JSON with an SRC `p` routes by protocol, other content is a file', () => {
    expect(StampParserService.parse(readTransaction(CP_OLGA_SRC721))?.type).toBe('Src721');
    // SRC-101 JSON padded with NULs fails `is_valid_json_object_or_array` and is a cursed file
    const padded = StampParserService.parse(readTransaction(CP_OLGA_SRC101_PADDED)) as ParsedStamp;
    expect(padded.type).toBe('Stamp');
    expect(padded.getContent().startsWith('{"p":"SRC-101","op":"MINT"')).toBe(true);
    expect(padded.fileSuffix).toBe('octet-stream');
  });

  it('STAMP-19: ledger state is not consulted: issuance validity, reissues, subasset names', () => {
    // The classification comes from the transaction alone; the same bytes give
    // the same answer at every height from 866,000 on
    const svg = readTransaction(CP_OLGA_SVG);
    expect((StampParserService.parse(svg) as ParsedStamp).classification).toBe('stamp');
    const webp = readTransaction(CP_OLGA_WEBP);
    expect((StampParserService.parse(webp) as ParsedStamp).classification).toBe('stamp');
    expect((StampParserService.parse(atHeight(webp, 866_000)) as ParsedStamp).classification).toBe('stamp');
    expect((StampParserService.parse(readTransaction(CP_OLGA_POSH_SVG)) as ParsedStamp).classification).toBe('posh');
    // A subasset below 866,000: stampchain lists TRAVOLTA.BitcoinStampTest as
    // POSH -13 from the asset_longname in its Counterparty record; the
    // transaction alone gives the numeric asset and a regular stamp
    const subasset = stampOf(CLASSIC_SUBASSET_EARLY);
    expect([subasset.cpid, subasset.classification, subasset.contentType]).toEqual(['A785267172174394398', 'stamp', 'image/png']);
    // `LOCK` keeps the asset's earlier description in Counterparty
    // (issuance.py:1141-1144); the message itself holds no `stamp:`
    expect(StampParserService.parse(readTransaction(CLASSIC_LOCK_REISSUE))).toBeNull();
  });

  it('STAMP-20: zlib payloads are not classified, and detection stays below ENHANCED_MIME_DETECTION for unconfirmed transactions', () => {
    expect(stampClass('A110011001100110011', true, 'zlib', false)).toBeNull();
    // From 999,999 stampchain would inflate a gzipped SVG; an unconfirmed
    // transaction keeps the classifier's answer
    const gzip = StampParserService.parse(unconfirmed(readTransaction(CP_OLGA_GZIP))) as ParsedStamp;
    expect(gzip.contentType).toBe('application/gzip');
    expect(gzip.fileSuffix).toBe('gzip');
  });

  it('STAMP-21: a classic stamp is the base64 after `stamp:` in the issuance description, from block 779,652', () => {
    // [content type, suffix, cpid, classification, file size, file MD5]; each
    // MD5 is stampchain.io's file_hash for the stamp
    expect([
      CLASSIC_GENESIS, CLASSIC_OP_RETURN_UNPADDED, CLASSIC_DATA_URI, CLASSIC_P2WSH_EARLY,
      CLASSIC_CBOR_SUBASSET, CLASSIC_CBOR_POSH, CLASSIC_POSH,
    ].map(txid => stampSummary(stampOf(txid)))).toEqual([
      ['image/png', 'png', 'A7337447728884561000', 'stamp', 85, 'b60ab2708daec7685f3d412a5e05191a'],
      ['image/png', 'png', 'A6657078881954998000', 'cursed', 34, '7d89c8f59a27feac6f7da52b80507a19'],
      ['application/octet-stream', 'octet-stream', 'A300758243251973950', 'cursed', 576, 'c77c8a963359725b4d591d2673971e67'],
      ['text/plain', 'plain', 'A5688624179233012000', 'cursed', 6, '51e3195353ed76d3a735b692e720ac28'],
      ['image/png', 'png', 'A8699880411563928855', 'cursed', 322, '1da68108c77da41f6c9fc673d8e69896'],
      ['image/gif', 'gif', 'LORDFUN', 'posh', 2808, '563fd828d40ac3576332eaeddac048f4'],
      ['image/webp', 'webp', 'STAMPEPETUBE', 'posh', 174, '8267d1691f3f9c84a56c91db9760bdb4'],
    ]);
    expect(LAST_HEIGHT_WITH_FILLED_PADDING).toBe(784_550);
    expect(FIRST_STRICT_HEIGHT).toBe(833_000);

    // Missing `=` padding is repaired up to block 784,550; above it the
    // base64 does not decode and the stamp has no file (handle_unknown_type)
    const unpadded = readTransaction(CLASSIC_OP_RETURN_UNPADDED);
    expect(stampSummary(StampParserService.parse(atHeight(unpadded, 784_550)) as ParsedStamp)?.[4]).toBe(34);
    expect(stampSummary(StampParserService.parse(atHeight(unpadded, 784_551)) as ParsedStamp))
      .toEqual(['application/octet-stream', null, 'A6657078881954998000', 'cursed', 0, 'd41d8cd98f00b204e9800998ecf8427e']);

    // `data:image/png` is the text before `;`; `base64,iVBOR...` decodes
    // leniently, the comma skipped, to bytes that are no PNG. From 833,000
    // the base64 must be canonical, and the comma fails it
    const dataUri = readTransaction(CLASSIC_DATA_URI);
    expect(stampSummary(StampParserService.parse(atHeight(dataUri, 832_999)) as ParsedStamp)?.[4]).toBe(576);
    // No file and no ident: cursed on an `A` asset even without an OP_RETURN
    expect(stampOutputs(dataUri.vout.map(output => output.scriptpubkey))?.hasOpReturn).toBe(false);
    expect(stampSummary(StampParserService.parse(atHeight(dataUri, 833_000)) as ParsedStamp))
      .toEqual(['application/octet-stream', null, 'A300758243251973950', 'cursed', 0, 'd41d8cd98f00b204e9800998ecf8427e']);
    // On a named asset a stamp without a file is POSH: no suffix is a valid suffix
    const poshUnpadded = readTransaction(CLASSIC_POSH_UNPADDED);
    expect(stampSummary(stampOf(CLASSIC_POSH_UNPADDED))?.slice(0, 4)).toEqual(['image/png', 'png', 'LASDFGFDGSDF', 'posh']);
    expect(stampSummary(StampParserService.parse(atHeight(poshUnpadded, 784_551)) as ParsedStamp))
      .toEqual(['application/octet-stream', null, 'LASDFGFDGSDF', 'posh', 0, 'd41d8cd98f00b204e9800998ecf8427e']);

    // P2WSH outputs count from 833,000 only; before, the description is the file
    const early = readTransaction(CLASSIC_P2WSH_EARLY);
    expect(stampSummary(StampParserService.parse(atHeight(early, 833_000)) as ParsedStamp))
      .toEqual(['image/svg+xml', 'svg', 'A5688624179233012000', 'stamp', 183, 'a716cbacf33936d541130ea2337eda83']);

    // A description that is the JSON number `5` is a JSON file (json.loads accepts it)
    expect(stampSummary(stampOf(CLASSIC_JSON_NUMBER)))
      .toEqual(['application/json', 'json', 'A7489052365012181000', 'cursed', 1, 'e4da3b7fbbce2345d7772b0674a318d5']);
  });

  it('STAMP-22: the issuance description is decoded as counterparty-core unpacks it', () => {
    const decode = (txid: string, blockHeight?: number) => {
      const tx = readTransaction(txid);
      const counterparty = CounterpartyParserService.parse(tx);
      if (!counterparty) {
        return null;
      }
      const issuance = decodeCounterpartyIssuance(counterparty.getMessageData(), counterparty.messageTypeId, blockHeight ?? tx.status?.block_height);
      return issuance && [counterparty.messageTypeId, String(issuance.assetId), String(issuance.quantity), issuance.subasset, issuance.description?.slice(0, 24)];
    };
    expect(decode(CLASSIC_GENESIS)).toEqual([20, '7337447728884561000', '1', false, 'stamp:iVBORw0KGgoAAAANSU']);
    // `>QQ???B`, the compacted subasset name, then the description
    expect(decode(CLASSIC_SUBASSET_EARLY)).toEqual([21, '785267172174394398', '100', true, 'STAMP:iVBORw0KGgoAAAANSU']);
    // CBOR from block 902,000: type 23 with 9 fields, type 22 with 7
    expect(decode(CLASSIC_CBOR_SUBASSET)).toEqual([23, '8699880411563928855', '1', true, 'STAMP:iVBORw0KGgoAAAANSU']);
    expect(decode(CLASSIC_CBOR_POSH)).toEqual([22, '3572238033', '0', false, 'STAMP:R0lGODlhUABQAPcAAA']);
    // Before 902,000 the same bytes are read as `>QQ???B`, and the
    // description is whatever follows the misread subasset name
    expect(decode(CLASSIC_CBOR_SUBASSET, 901_999)).toEqual([23, '9879622957207383973', '12472438792554286156', true, 'AADtzqC8nXIilsRMULeRNaMc']);
    expect(StampParserService.parse(atHeight(readTransaction(CLASSIC_CBOR_SUBASSET), 901_999))).toBeNull();
    expect(decode(CLASSIC_LOCK_REISSUE)).toEqual([20, '1722608663971546112', '0', false, 'LOCK']);
  });

  it('STAMP-23: an OP_RETURN output curses a classic stamp; OLGA resets it', () => {
    // Same suffix and asset kind, multisig against OP_RETURN
    expect(stampOf(CLASSIC_GENESIS).classification).toBe('stamp');
    expect(stampOf(CLASSIC_OP_RETURN_UNPADDED).classification).toBe('cursed');
    // An OLGA issuance carried in an OP_RETURN is a regular stamp (stamp 1392451)
    expect(CounterpartyParserService.parse(readTransaction(CP_OLGA_SVG))?.encoding).toBe('opreturn');
    expect(stampOf(CP_OLGA_SVG).classification).toBe('stamp');
  });

  it('STAMP-24: SRC JSON inside an issuance reports application/json; stampchain keeps the description\'s MIME prefix', () => {
    // stampchain.io lists cursed -1387 with stamp_mimetype '' (the text
    // before `;` in `stamp:<base64>`, which is empty)
    expect(stampSummary(stampOf(CLASSIC_SRC721_NO_KEYBURN))?.slice(0, 4))
      .toEqual(['application/json', 'json', 'A9389083128658240000', 'cursed']);
  });

  it('STAMP-25: stampchain.io records written by earlier indexer versions differ from b6366fd\'s code; the parser follows the code', () => {
    // stampchain.io: 7307e015 application/json, -5 text/plain, -1331 application/json
    expect([CP_OLGA_SRC101_PADDED, CLASSIC_THREE_BYTES, CLASSIC_SRC20_RAW_TAB].map(txid => stampSummary(stampOf(txid))?.slice(0, 2))).toEqual([
      ['application/octet-stream', 'octet-stream'],
      ['application/octet-stream', 'octet-stream'],
      ['text/plain', 'plain'],
    ]);
    // All three stay cursed, as stampchain numbers them
    expect([CP_OLGA_SRC101_PADDED, CLASSIC_THREE_BYTES, CLASSIC_SRC20_RAW_TAB].map(txid => stampOf(txid).classification))
      .toEqual(['cursed', 'cursed', 'cursed']);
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
    // The keys are lowercased as well (models.py:338)
    expect(parseSrc20Content('{"P":"src-20","OP":"mint","Tick":"STEVE","AMT":"1"}')).toEqual({ p: 'src-20', op: 'mint', tick: 'STEVE', amt: '1' });
    expect(parseSrc721Content('{"P":"src-721","OP":"MINT","C":"A1"}')).toEqual({ p: 'src-721', op: 'mint', c: 'A1' });
    expect(parseSrc101Content('{"P":"src-101","OP":"RENEW","Hash":"h"}')).toEqual({ p: 'src-101', op: 'renew', hash: 'h' });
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

  it('SRC20-06: SRC-20 JSON in an issuance is SRC-20 with a key burn, an `A` asset, quantity 0 and below block 796,000', () => {
    const dyor = readTransaction(CP_DESCRIPTION_STAMP);
    expect(StampParserService.parse(dyor)?.type).toBe('Src20');
    expect(stampOutputs(dyor.vout.map(output => output.scriptpubkey))?.burned).toBe(true);
    // From 796,000 the same issuance is a cursed JSON stamp with ident SRC-20
    expect(stampSummary(StampParserService.parse(atHeight(dyor, 796_000)) as ParsedStamp))
      .toEqual(['application/json', 'json', 'A5906372801089403525', 'cursed', 56, 'cf60eb2a0d8adc9387fdd07f58163922']);
    // SRC-20 text that json.loads rejects (a raw tab in a string) is a text file
    expect(stampSummary(stampOf(CLASSIC_SRC20_RAW_TAB))?.slice(0, 4)).toEqual(['text/plain', 'plain', 'A17530031427905705555', 'cursed']);
  });

  it('SRC20-07: half of a surrogate pair is no ticker character, every ticker character is the same after UTF-8 and back', () => {
    const flawsOf = (tick: string, more = '') => {
      const mint = parseSrc20Content(`{"p":"src-20","op":"mint","tick":"${tick}","amt":"1"${more}}`);
      return mint && getSrc20Flaws(mint);
    };
    for (let unit = 0xd800; unit <= 0xdfff; unit++) {
      const flaws = flawsOf(`\\u${unit.toString(16)}a`);
      if (flaws?.join() !== 'invalid_ticker') {
        throw new Error(`U+${unit.toString(16)}: ${flaws}`);
      }
    }
    expect(flawsOf(String.raw`\ud83d\ude00`)).toEqual([]);
    // Python reads the half in any other field, and the reference ignores it there
    expect(flawsOf('STEVE', String.raw`,"x":"\ud800"`)).toEqual([]);

    let valid = 0;
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
      const character = String.fromCodePoint(codePoint);
      if (isSrc20TickerCharacter(character)) {
        valid++;
        if (new TextDecoder().decode(new TextEncoder().encode(character)) !== character) {
          throw new Error(`U+${codePoint.toString(16)} does not survive UTF-8`);
        }
      }
    }
    expect(valid).toBeGreaterThan(0);
  });

  it('SRC20-09: SYNTHETIC INPUT, SRC-20, SRC-721 and SRC-101 text with a reserved key is no token', () => {
    // SYNTHETIC INPUT: no transaction with a reserved key is known, so real data is changed here.
    const texts: [string, (text: string) => unknown][] = [
      [contentOf(SRC20_OLGA) ?? '', parseSrc20Content],
      [contentOf(CP_OLGA_SRC721) ?? '', parseSrc721Content],
      [contentOf(SRC101_MINT) ?? '', parseSrc101Content],
    ];
    for (const [text, parse] of texts) {
      // The real text with one more field in front
      const withField = (field: string) => text.replace('{', `{${field},`);
      expect(parse(withField('"x":{"$serde_json::private::Number":"a"}'))).toBeNull();
      expect(parse(withField('"$serde_json::private::RawValue":"1"'))).toBeNull();
      expect(parse(withField('"__proto__":{"op":"deploy"}'))).toBeNull();
      expect(parse(withField('"__PROTO__":{"op":"deploy"}'))).toBeNull();
      expect(parse(withField('"constructor":{"prototype":{"op":"deploy"}}'))).toBeNull();
      expect(parse(withField('"x":"$serde_json::private::Number"')))
        .toEqual({ ...parse(text) as object, x: '$serde_json::private::Number' });
    }
  });

  it('SRC20-08: a ticker with characters below U+0100 only is read as UTF-8 bytes, before its length and characters are checked', async () => {
    const mintOf = (tick: string) => {
      const mint = parseSrc20Content(`{"p":"src-20","op":"mint","tick":"${tick}","amt":"1"}`);
      return mint && [mint.tick, getSrc20Flaws(mint)];
    };
    const asBytes = (text: string) => String.fromCharCode(...new TextEncoder().encode(text));

    expect(mintOf(String.raw`\u00f0\u009f\u0098\u0080`)).toEqual(['😀', []]);
    expect(mintOf(asBytes('A😀b'))).toEqual(['A😀b', []]);
    // 20 characters as written, 5 after the conversion; 24 and 6
    expect(mintOf(asBytes('😀'.repeat(5)))).toEqual(['😀'.repeat(5), []]);
    expect(mintOf(asBytes('😀'.repeat(6)))).toEqual(['😀'.repeat(6), ['ticker_too_long']]);
    expect(mintOf('😀')).toEqual(['😀', []]);
    expect(mintOf('STEVE')).toEqual(['STEVE', []]);
    // Converted once, and what is no ticker character afterwards is a flaw
    expect(mintOf(asBytes(asBytes('😀')))).toEqual([asBytes('😀'), ['invalid_ticker']]);
    expect(mintOf(asBytes('é'))).toEqual(['é', ['invalid_ticker']]);
    // No UTF-8: UnicodeDecodeError in the reference
    expect(mintOf('é')).toEqual(['é', ['invalid_ticker']]);
    expect(mintOf(asBytes('😀').slice(0, 3))?.[1]).toEqual(['invalid_ticker']);
    // One character above U+00FF: nothing is converted
    expect(mintOf('😀' + asBytes('😀'))?.[1]).toEqual(['invalid_ticker']);
    // The low byte of U+0141 is the letter A
    expect(mintOf('\u0141')).toEqual(['\u0141', ['invalid_ticker']]);
  });

  it('SRC20-08: both spellings of a ticker are one token in the statistics of a block', async () => {
    /** The real OLGA transfer with another JSON in its P2WSH outputs. */
    const withJson = (json: string, txid: string) => {
      const tx = readTransaction(SRC20_OLGA);
      const text = new TextEncoder().encode(`stamp:${json}`);
      const data = new Uint8Array(Math.ceil((text.length + 2) / 32) * 32);
      data.set([text.length >> 8, text.length & 0xff]);
      data.set(text, 2);
      const programs = [];
      for (let start = 0; start < data.length; start += 32) {
        programs.push({ ...tx.vout[1], scriptpubkey: '0020' + bytesToHex(data.subarray(start, start + 32)), scriptpubkey_type: 'v0_p2wsh' });
      }
      return { ...tx, txid, vout: [tx.vout[0], ...programs] };
    };
    const mint = (tick: string) => `{"p":"src-20","op":"mint","tick":"${tick}","amt":"1"}`;
    const deploy = `{"p":"src-20","op":"deploy","tick":"${String.raw`\u00f0\u009f\u0098\u0080`}","max":"100","lim":"1"}`;
    const stats = await DigitalArtifactAnalyserService.analyseTransactions([
      withJson(mint(String.raw`\u00f0\u009f\u0098\u0080`), '1'.repeat(64)),
      withJson(mint('😀'), '2'.repeat(64)),
      withJson(deploy, '3'.repeat(64)),
    ]);
    expect(stats.amounts.src20Mint).toBe(2);
    expect(stats.src20.src20MintActivity).toEqual([['😀', 2]]);
    expect(stats.src20.mostActiveMint).toBe('😀');
    expect(stats.src20.src20DeployAttempts.map(attempt => attempt.ticker)).toEqual(['😀']);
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
    // Below 833,000 an issuance's OLGA data is not read at all: at 792,369 the
    // description `stamp:` has no base64, a cursed stamp without a file
    const early = StampParserService.parse(atHeight(src721, 792_369)) as ParsedStamp;
    expect([early.type, early.fileSuffix, early.classification]).toEqual(['Stamp', null, 'cursed']);
    // The same SRC-721 JSON from a description is SRC-721 from 792,370 and a
    // JSON stamp before
    const classic = readTransaction(CLASSIC_SRC721);
    expect(StampParserService.parse(atHeight(classic, 792_370))?.type).toBe('Src721');
    expect(stampSummary(StampParserService.parse(atHeight(classic, 792_369)) as ParsedStamp))
      .toEqual(['application/json', 'json', 'A4298275621676909000', 'cursed', 93, 'f94a7a8281cf3628cd28a3c13671d71c']);
    expect(parseSrc721Content('{"p":"SRC-721","op":"MINT","c":"A1"}')?.op).toBe('mint');
  });

  it('SRC721-02: SRC-721 JSON in an issuance needs a key burn or OLGA and quantity at most 1, and only a regular stamp is SRC-721', () => {
    // Stamp 60000: key burn, quantity 1
    expect(StampParserService.parse(readTransaction(CLASSIC_SRC721))?.getContent())
      .toBe('{"p":"src-721","op":"mint","c":"A9286823293586848000","symbol":"AVIME","ts":[10,1,0,9,8,0,0]}');
    // Cursed -1387: no key burn, a cursed JSON stamp with ident SRC-721
    expect(stampSummary(stampOf(CLASSIC_SRC721_NO_KEYBURN))?.slice(1, 4)).toEqual(['json', 'A9389083128658240000', 'cursed']);
    // OLGA counts as the key burn's alternative (b74313d3 has none)
    expect(StampParserService.parse(readTransaction(CP_OLGA_SRC721))?.type).toBe('Src721');
  });
});
