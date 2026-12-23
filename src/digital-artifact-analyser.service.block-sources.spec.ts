/**
 * @test-kind unit
 * Real:   convertVerboseBlockToSimplePlus and the analyser over two mainnet transactions
 * Faked:  nothing. testdata/counterparty-p2sh/<txid>.core.json is the transaction as
 *         Bitcoin Core lists it in `getblock <hash> 2`, <txid>.esplora.json is the same
 *         transaction from GET https://api.ordpool.space/api/block/<hash>/txs
 *         (both captured 2026-12-23)
 * Proves: a block read from Bitcoin Core and the same block read from Esplora give the
 *         same statistics, for transactions whose message is only in the scriptSig
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { convertVerboseBlockToSimplePlus } from './lib/bitcoin-rpc';
import { BitcoinRpcVerboseBlock } from './types/bitcoin-rpc';

const read = (file: string) => JSON.parse(readFileSync(join(__dirname, '../testdata/counterparty-p2sh', file), 'utf8'));

describe('block statistics from Bitcoin Core and from Esplora', () => {
  it.each([
    '8114d00931f5922168514f30868986663a7bc374fa910456fb944adf0a21471b',
    '8c73541191b9d3cc56ef4cc96cb58d0fd5433892fb1893c566c5eefbe8721378',
  ])('reads the P2SH-encoded Counterparty message of %s from both', async txid => {
    const esplora = read(`${txid}.esplora.json`);
    const { block_hash: hash, block_height: height, block_time: time } = esplora.status;
    const block = { hash, height, time, tx: [read(`${txid}.core.json`)] } as BitcoinRpcVerboseBlock;

    const fromCore = await DigitalArtifactAnalyserService.analyseTransactions(convertVerboseBlockToSimplePlus(block));
    const fromEsplora = await DigitalArtifactAnalyserService.analyseTransactions([esplora]);

    expect(fromCore.counterparty.counterpartyMessages).toEqual([
      { txId: txid, messageType: 'mpma', messageTypeId: 3, encoding: 'p2sh' },
    ]);
    expect(fromCore).toEqual(fromEsplora);
  });

  it('marks the statistics with the analyser version', async () => {
    expect((await DigitalArtifactAnalyserService.analyseTransactions([])).version).toBe(2);
  });
});
