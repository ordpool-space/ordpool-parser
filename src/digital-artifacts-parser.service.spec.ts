import { readTransaction } from '../testdata/test.helper';
import { CounterpartyParserService } from './counterparty/counterparty-parser.service';
import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { DigitalArtifactsParserService } from './digital-artifacts-parser.service';
import { convertVerboseBlockToSimplePlus } from './lib/bitcoin-rpc';
import { StampParserService } from './stamp/stamp-parser.service';
import { BitcoinRpcVerboseBlock } from './types/bitcoin-rpc';
import { DigitalArtifactType } from './types/digital-artifact';
import { TransactionSimplePlus } from './types/transaction-simple';

// Real mainnet SRC-101 deploy in multisig encoding
const SRC101_DEPLOY = '5d18994d0981c421c115bf18a1ec0047cf63c06a4c94384a560ab74d6d0552f9';
// Real mainnet SRC-20 transfer in multisig encoding
const SRC20_TRANSFER = '50aeb77245a9483a5b077e4e7506c331dc2f628c22046e7d2b4c6ad6c6236ae1';

describe('DigitalArtifactsParserService: a Stamps payload the reference refuses is no artifact', () => {

  it('SRC-101 below its activation height is neither SRC-101 nor SRC-20 and counts nowhere', async () => {
    const tx = readTransaction(SRC101_DEPLOY);
    expect(DigitalArtifactsParserService.parse(tx).map(a => a.type)).toEqual([DigitalArtifactType.Src101]);

    const early = { ...tx, status: { ...tx.status, block_height: 850_000 } };
    expect(StampParserService.parse(early)).toBeNull();
    expect(DigitalArtifactsParserService.parse(early)).toEqual([]);

    const stats = await DigitalArtifactAnalyserService.analyseTransactions([early as unknown as TransactionSimplePlus]);
    expect(stats.amounts.stamp).toBe(0);
    expect(stats.amounts.src20).toBe(0);
  });

  it('SRC-20 in multisig encoding is found', () => {
    expect(DigitalArtifactsParserService.parse(readTransaction(SRC20_TRANSFER)).map(a => a.type)).toEqual([DigitalArtifactType.Src20]);
  });
});

describe('DigitalArtifactsParserService: a block from the Bitcoin Core RPC', () => {

  it.each([
    '5f30fed4a4a512f965b4f52b573c8daf54c33f7108d01129cda498950ab1b1e9',
    'a862e708fd031afa3ee664492ad5520cecaa488231943e898344414bd149ca15',
  ])('gives the same Counterparty message in P2SH encoding as Esplora: %s', txid => {
    const tx = readTransaction(txid);
    // The transaction as `getblock` with verbosity 2 names its fields
    const [converted] = convertVerboseBlockToSimplePlus({
      hash: tx.status.block_hash,
      height: tx.status.block_height,
      time: tx.status.block_time,
      tx: [{
        txid,
        locktime: tx.locktime,
        weight: tx.weight,
        size: tx.size,
        fee: tx.fee / 100_000_000,
        vin: tx.vin.map(vin => ({ txid: vin.txid, vout: vin.vout, scriptSig: { asm: '', hex: vin.scriptsig }, txinwitness: vin.witness, sequence: 0 })),
        vout: tx.vout.map((vout, n) => ({ value: vout.value / 100_000_000, n, scriptPubKey: { asm: '', hex: vout.scriptpubkey, type: 'nulldata' } })),
      }],
    } as unknown as BitcoinRpcVerboseBlock);

    const expected = CounterpartyParserService.parse(tx);
    const actual = CounterpartyParserService.parse(converted);
    expect(expected?.encoding).toBe('p2sh');
    expect([actual?.messageType, actual?.encoding, actual?.getMessageData()])
      .toEqual([expected?.messageType, expected?.encoding, expected?.getMessageData()]);
  });
});
