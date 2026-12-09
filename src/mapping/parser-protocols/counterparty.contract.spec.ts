import fs from 'fs';
import { readTransaction } from '../../../testdata/test.helper';
import { isListedMainnetBurn, listedMainnetBurnCount } from '../../counterparty/counterparty-mainnet-burns';
import { CounterpartyParserService } from '../../counterparty/counterparty-parser.service';
import { mapMessageType } from '../../counterparty/counterparty-parser.service.helper';
import { bytesToHex } from '../../lib/conversions';
import { DigitalArtifactType } from '../../types/digital-artifact';

/**
 * Contract tests for section "Counterparty" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser on a real mainnet transaction; the title
 * starts with the row id. Source: counterparty-core
 * 1cad18a5843bdbb58070060deaf293ef8c7b92fe.
 *
 * `testdata/counterparty-api/<txid>.json` holds counterparty-core's own
 * decode of the same transaction (`GET /v2/transactions/<txid>` on
 * api.counterparty.io, captured 2026-12-09). Its `data` is the message the
 * node unpacks: the type id (1 byte from short_tx_type_id at 489956, 4 bytes
 * before) followed by the message bytes.
 */

type Tx = ReturnType<typeof readTransaction>;

function parse(tx: Tx) {
  const parsed = CounterpartyParserService.parse(tx);
  if (!parsed) {
    throw new Error(`${tx.txid} not parsed as Counterparty`);
  }
  return parsed;
}

function upstream(txid: string): { block_index: number, transaction_type: string, data: string | null } {
  return JSON.parse(fs.readFileSync(`testdata/counterparty-api/${txid}.json`, 'utf8')).result;
}

/** counterparty-core's `data`, split into the type id and the message bytes (hex). */
function upstreamMessage(txid: string): { typeId: number, message: string } {
  const { block_index, data: upstreamData } = upstream(txid);
  if (upstreamData === null) {
    throw new Error(`${txid} has no upstream data`);
  }
  const data = upstreamData;
  const idBytes = block_index >= 489956 && data.slice(0, 2) !== '00' ? 1 : 4;
  return { typeId: parseInt(data.slice(0, idBytes * 2), 16), message: data.slice(idBytes * 2) };
}

function withHeight(tx: Tx, blockHeight: number | undefined): Tx {
  return { ...tx, status: { ...tx.status, block_height: blockHeight } } as Tx;
}

describe('counterparty mapping contracts', () => {

  it('CP-01: the message starts with the prefix "CNTRPRTY" after ARC4 decryption (dispenser 98c2165a)', () => {
    const txid = '98c2165a58f7d62201f6264a91db38424a24b4d71ce25ee63c50497646092cfa';
    const parsed = parse(readTransaction(txid));
    expect(parsed.type).toBe(DigitalArtifactType.Counterparty);
    expect(parsed.encoding).toBe('opreturn');
    expect(parsed.messageTypeId).toBe(12);
    expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
  });

  it('CP-02: the ARC4 key is the first input\'s prevout txid; another key decrypts to no prefix', () => {
    const tx = readTransaction('98c2165a58f7d62201f6264a91db38424a24b4d71ce25ee63c50497646092cfa');
    expect(parse(tx).messageType).toBe('dispenser');
    const otherKey = { ...tx, vin: [{ ...tx.vin[0], txid: '00'.repeat(32) }, ...tx.vin.slice(1)] } as Tx;
    expect(CounterpartyParserService.parse(otherKey)).toBe(null);
  });

  it('CP-03: the type id is 4 bytes before short_tx_type_id (489956) and 1 byte from it', () => {
    // send at 489000: 4-byte id 0
    const before = readTransaction('6335eefb68f5e57eddb95b329c368615e53cf5efe346be14d271c88a63b5461e');
    expect(before.status?.block_height).toBe(489000);
    const parsedBefore = parse(before);
    expect(parsedBefore.messageTypeId).toBe(0);
    expect(parsedBefore.messageType).toBe('send');
    expect(bytesToHex(parsedBefore.getMessageData())).toBe(upstreamMessage(before.txid).message);

    // enhanced send at 942619: 1-byte id 2
    const after = readTransaction('f3981dac3d2d43abf6c3bb059fbd998bcd8f76c4174fd1e2668599b9713649c9');
    const parsedAfter = parse(after);
    expect(parsedAfter.messageTypeId).toBe(2);
    expect(bytesToHex(parsedAfter.getMessageData())).toBe(upstreamMessage(after.txid).message);
  });

  it('CP-04: message type ids map to the msg_*.py ID constants', () => {
    expect([0, 2, 3, 4, 10, 11, 12, 13, 20, 22, 30, 40, 50, 70, 80, 81, 90, 91, 101, 102, 110].map(mapMessageType)).toEqual([
      'send', 'enhanced_send', 'mpma', 'sweep', 'order', 'btcpay', 'dispenser', 'dispense', 'issuance', 'issuance',
      'broadcast', 'bet', 'dividend', 'cancel', 'rps', 'rps_resolve', 'fairminter', 'fairmint', 'attach', 'detach', 'destroy',
    ]);
  });

  it('CP-05: id 100 is labelled "utxo" and 21/23 "issuance_subasset" (upstream: attach/detach by source format, and "issuance")', () => {
    expect(mapMessageType(100)).toBe('utxo');
    expect(mapMessageType(21)).toBe('issuance_subasset');
    expect(mapMessageType(23)).toBe('issuance_subasset');
    // 5c5496c4 (block 866026): counterparty-core reports transaction_type "attach"
    const txid = '5c5496c4a9f2bf98dcaad2c2b67fa446b37468668ddcc503d6120d482672153d';
    const parsed = parse(readTransaction(txid));
    expect(upstream(txid).transaction_type).toBe('attach');
    expect(parsed.messageTypeId).toBe(100);
    expect(parsed.messageType).toBe('utxo');
    expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
  });

  it('CP-06: inside 585538..901999 the outputs signal "P2SH" and the message comes from the input scriptSigs', () => {
    for (const txid of [
      'a862e708fd031afa3ee664492ad5520cecaa488231943e898344414bd149ca15', // block 699951
      '5f30fed4a4a512f965b4f52b573c8daf54c33f7108d01129cda498950ab1b1e9', // block 699948
    ]) {
      const parsed = parse(readTransaction(txid));
      expect(parsed.encoding).toBe('p2sh');
      expect(parsed.messageTypeId).toBe(3);
      expect(parsed.messageType).toBe('mpma');
      expect(upstream(txid).transaction_type).toBe('mpma');
      expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
    }
  });

  it('CP-06: from p2sh_disabled (902000) the literal "P2SH" marker is message data: type 80 (rps) with message "2SH"', () => {
    const txid = '58de8f604b563904ee76dd784003feacd87256cda014d3ad5e84610f54b2b22c';
    const parsed = parse(readTransaction(txid));
    expect(parsed.encoding).toBe('opreturn');
    expect(parsed.messageTypeId).toBe(80);
    expect(new TextDecoder().decode(parsed.getMessageData())).toBe('2SH');
    expect(upstream(txid).transaction_type).toBe('rps');
    expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
  });

  it('CP-08: bare multisig data comes from every pubkey but the last, sign and nonce bytes stripped (bitcoin_client.rs:271-344)', () => {
    for (const txid of [
      '627ae48d6b4cffb2ea734be1016dedef4cee3f8ffefaea5602dd58c696de6b74', // OLGA, OP_1 pk pk pk OP_3, block 369466
      '4bbd0d08aa85cdee4b863fdec2b602a57e1f9388572e326a3fac567945ac49df', // block 763846
      '2c01d2a018c1b31bf1211dc60d8c6aa44fbbae03fec6c733574cf726d975fb47', // block 945627
    ]) {
      const parsed = parse(readTransaction(txid));
      expect(parsed.encoding).toBe('multisig');
      expect(parsed.messageTypeId).toBe(upstreamMessage(txid).typeId);
      expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
    }
  });

  it('CP-09: the literal "CNTRPRTY" OP_RETURN is a reveal marker only from taproot_support (902000)', () => {
    const tx = readTransaction('dee5acb8d9a859c731ea32a1b5defbc744450effd7fd53bd12791f21dc4b149f');
    expect(tx.status?.block_height).toBe(939464);
    expect(parse(tx).encoding).toBe('p2tr');
    // Below 902000 the plain OP_RETURN does not decrypt to the prefix, which
    // invalidates the whole transaction (bitcoin_client.rs:188-192).
    expect(CounterpartyParserService.parse(withHeight(tx, 901999))).toBe(null);
    expect(parse(withHeight(tx, 902000)).encoding).toBe('p2tr');
  });

  it('CP-10: the taproot reveal reads the envelope of the first input\'s 3-element witness', () => {
    const txid = 'dee5acb8d9a859c731ea32a1b5defbc744450effd7fd53bd12791f21dc4b149f';
    const tx = readTransaction(txid);
    expect(tx.vin[0].witness?.length).toBe(3);
    const parsed = parse(tx);
    expect(parsed.messageTypeId).toBe(90);
    expect(upstream(txid).transaction_type).toBe('fairminter');
    expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
  });

  it('CP-12: mpma_taproot_support changes composing only; a taproot mpma decodes like any other', () => {
    const txid = 'a671933874e11bcf664326ec36dbf3c927538dd6802acd047218bffbe6cd4641';
    const parsed = parse(readTransaction(txid));
    expect(parsed.encoding).toBe('p2tr');
    expect(parsed.messageTypeId).toBe(3);
    expect(bytesToHex(parsed.getMessageData())).toBe(upstreamMessage(txid).message);
  });

  it('CP-13: a burn is reported only for the 2576 txids of mainnet_burns.csv', () => {
    // Every CSV row is recognised and the table holds nothing else.
    const rows = fs.readFileSync('testdata/counterparty_mainnet_burns_1cad18a5.csv', 'utf8').trim().split('\n').slice(1);
    expect(rows.length).toBe(2576);
    expect(rows.filter(r => !isListedMainnetBurn(r.split(',')[1]))).toEqual([]);
    expect(listedMainnetBurnCount()).toBe(2576);

    // Listed: 4560d0e3 at 283810 (BURN_END)
    const listed = parse(readTransaction('4560d0e3d04927108b615ab106040489aca9c4aceedcf69d2b71f63b3139c7ae'));
    expect(listed.messageType).toBe('burn');
    expect(listed.encoding).toBe('destination');

    // Unlisted burns to UNSPENDABLE inside the window: counterparty-core marks them invalid.
    expect(CounterpartyParserService.parse(readTransaction('08937a2534a3f30fdb1ef6572b11e7e38e843f56a316f6fefacfdf8f0b09e23d'))).toBe(null);
    expect(CounterpartyParserService.parse(readTransaction('762186445d55c2d513016062c134df72387ca6b895de63444a3adfd46db4f987'))).toBe(null);
  });

  it('CP-14: type id 60 in message data is "unknown"; the ProofOfBurn burn is the listed UNSPENDABLE output', () => {
    // messagetype.py type_by_id has no id 60
    expect(mapMessageType(60)).toBe('unknown');
    // 30038ae0 (block 278517): plaintext OP_RETURN "CNTRPRTY\0\0\0<ProofOfBurn", listed in the CSV
    const txid = '30038ae0d045ebb638be14daaf2703033e83f71f1fd641743afa76550b54b3e3';
    const parsed = parse(readTransaction(txid));
    expect(upstream(txid).transaction_type).toBe('burn');
    expect(parsed.messageType).toBe('burn');
    expect(parsed.encoding).toBe('destination');
  });

  it('CP-15: a tx without message data is not Counterparty here; counterparty-core\'s dispense and utxomove need its ledger', () => {
    // e2f00a4f (block 865000): two P2PKH outputs, no data; the node calls it a
    // vanilla dispense because output 0 pays a dispenser it knows.
    const dispense = 'e2f00a4fd2c8b99ec49e468ffa623b3e14a07cbdb59db721d458e54d19de4cf7';
    expect(upstream(dispense).transaction_type).toBe('dispense');
    expect(CounterpartyParserService.parse(readTransaction(dispense))).toBe(null);
    // 175671c6 (block 900000): three P2WPKH outputs, no data; the node calls it
    // a utxomove because input 0 spends 468fa3a2..:0, which holds assets.
    const utxomove = '175671c6ca3953fbc31c1c4ab2e571f68957a0a2b3186e4d924ab8f2d971b27c';
    expect(upstream(utxomove).transaction_type).toBe('utxomove');
    expect(upstream(utxomove).data).toBe(null);
    expect(CounterpartyParserService.parse(readTransaction(utxomove))).toBe(null);
  });

  it('CP-16: before 333500 counterparty-core uses its legacy parser; the plaintext data it reads is not decoded here', () => {
    const txid = '30038ae0d045ebb638be14daaf2703033e83f71f1fd641743afa76550b54b3e3';
    // upstream data: plaintext "CNTRPRTY" + 0x0000003c + "ProofOfBurn"
    expect(upstream(txid).data).toBe('434e5452505254590000003c50726f6f664f664275726e');
    const parsed = parse(readTransaction(txid));
    expect(parsed.messageTypeId).toBe(60);
    expect(parsed.getMessageData().length).toBe(0);
  });
});
