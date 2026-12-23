import { DigitalArtifactAnalyserService } from './digital-artifact-analyser.service';
import { DigitalArtifactsParserService } from './digital-artifacts-parser.service';
import { TransactionSimplePlus } from './types/transaction-simple';
import { DigitalArtifactType } from './types/digital-artifact';
import { ParsedInscription } from './types/parsed-inscription';
import { ParsedRunestone } from './types/parsed-runestone';
import { ParsedSrc20 } from './types/parsed-src20';
import { ParsedCat21 } from './types/parsed-cat21';

jest.mock('./digital-artifacts-parser.service');

/**
 * Inscription body stub: getContent and getDataRaw over the same text, as a
 * parsed uncompressed inscription returns them. BRC-20 detection reads the
 * RAW body (getDataRaw), like OPI.
 */
const bodyOf = (text: string) => ({
  getContent: () => Promise.resolve(text),
  getDataRaw: () => new TextEncoder().encode(text),
});


describe('DigitalArtifactAnalyserService.analyseTransactions - Advanced Test Cases', () => {
  let transactions: TransactionSimplePlus[];

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('should handle artifacts with malformed JSON content gracefully', async () => {
    const malformedJsonInscription: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'inscription1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf('{"invalidJson": true'), // Malformed JSON
    } as ParsedInscription;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([malformedJsonInscription]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.brc20Mint).toBe(0); // Should not be considered a valid BRC-20 mint
    expect(result.inscriptions.totalContentSize).toBe(100);
    expect(result.fees.inscriptionMints).toBe(1000);
  });

  it('should handle zero-fee transactions correctly', async () => {
    const zeroFeeInscription: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'inscription2',
      contentType: 'text/plain',
      contentSize: 50,
      envelopeSize: 100,
      ...bodyOf('plain text content'),
    } as ParsedInscription;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([zeroFeeInscription]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 0, // Edge case: Zero fee
      } as TransactionSimplePlus,
      {
        txid: 'tx2',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.inscriptionMint).toBe(2); // Should count two inscriptions
    expect(result.fees.inscriptionMints).toBe(1000); // Fee should still be 0 + 1000 == 1000
  });

  it('should handle multiple artifacts of the same type in a single transaction', async () => {
    const duplicateInscription1: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'inscription1',
      contentType: 'text/plain',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf('inscription 1 content'),
    } as ParsedInscription;

    const duplicateInscription2: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'inscription2',
      contentType: 'text/plain',
      contentSize: 200,
      envelopeSize: 250,
      ...bodyOf('inscription 2 content'),
    } as ParsedInscription;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([duplicateInscription1, duplicateInscription2]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.inscriptionMint).toBe(2); // Two inscriptions should be counted
    expect(result.inscriptions.totalEnvelopeSize).toBe(400); // Sum of 150 and 250
    expect(result.inscriptions.totalContentSize).toBe(300);  // Sum of 100 and 200
    expect(result.fees.inscriptionMints).toBe(1000);
  });

  it('should handle artifacts with missing fields gracefully', async () => {
    const missingFieldsRunestone: ParsedRunestone = {
      type: DigitalArtifactType.Runestone,
      runestone: null, // No valid runestone data
    } as ParsedRunestone;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([missingFieldsRunestone]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.runeMint).toBe(0); // Should not count the mint since it’s invalid
    expect(result.fees.runeMints).toBe(0); // No fees should be counted
  });

  it('should handle overlapping and non-overlapping artifact flags correctly', async () => {
    const overlappingArtifacts: (ParsedInscription | ParsedRunestone)[] = [
      {
        type: DigitalArtifactType.Inscription,
        inscriptionId: 'overlap1',
        contentType: 'application/json',
        contentSize: 100,
        envelopeSize: 150,
        ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'BRC20', amt: '1000' })),
      } as ParsedInscription,
      {
        type: DigitalArtifactType.Runestone,
        runestone: {
          mint: {
            block: 2n,
            tx: 1,
          },
        },
      } as ParsedRunestone,
    ];

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue(overlappingArtifacts);

    var transactions = [
      {
        txid: 'tx2',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.inscriptionMint).toBe(1); // Counts the inscription
    expect(result.amounts.brc20Mint).toBe(1); // Also a BRC-20 mint
    expect(result.amounts.runeMint).toBe(1); // Separate rune mint
    expect(result.fees.inscriptionMints).toBe(1000); // Fee should be counted only once
    expect(result.fees.brc20Mints).toBe(1000); // Fee should be counted only once for BRC-20 mint
    expect(result.fees.runeMints).toBe(1000); // Fee should be counted once for the rune mint
  });

  it('should correctly track the most active Rune mint and Non-UncommonGoods Rune mint', async () => {
    const runeMint1: ParsedRunestone = {
      type: DigitalArtifactType.Runestone,
      runestone: {
        mint: { block: 1n, tx: 0 } // Uncommon Goods
      },
    } as ParsedRunestone;

    const runeMint2: ParsedRunestone = {
      type: DigitalArtifactType.Runestone,
      runestone: {
        mint: { block: 1n, tx: 0 } // Uncommon Goods
      },
    } as ParsedRunestone;

    const runeMint3: ParsedRunestone = {
      type: DigitalArtifactType.Runestone,
      runestone: {
        mint: {
          block: 840000n,
          tx: 1,
        },
      },
    } as ParsedRunestone;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([runeMint1, runeMint2, runeMint3]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 0, // Edge case: Zero fee
      } as TransactionSimplePlus,
      {
        txid: 'tx2',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.runes.mostActiveMint).toBe('1:0'); // Most active mint key
    expect(result.runes.mostActiveNonUncommonMint).toBe('840000:1'); // Should match for non-uncommon mint as well
    expect(result.fees.runeMints).toBe(1000); // Fee should only be counted once
  });

  it('should correctly track most active BRC-20 mint', async () => {

    const brc20Mint: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'brc20Mint1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'AAAA', amt: '100' })),
    } as ParsedInscription;

    const brc20Mint2: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'brc20Mint1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'AAAA', amt: '100' })),
    } as ParsedInscription;

    const brc20Mint3: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'brc20Mint1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'BBBB', amt: '100' })),
    } as ParsedInscription;

    (DigitalArtifactsParserService.parse as jest.Mock)
      .mockReturnValueOnce([brc20Mint])
      .mockReturnValueOnce([brc20Mint2])
      .mockReturnValueOnce([brc20Mint3]);

    transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
      {
        txid: 'tx2',
        fee: 1000,
      } as TransactionSimplePlus,
      {
        txid: 'tx3',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.brc20.mostActiveMint).toBe('AAAA'); // Most active ticker should be 'AAAA'
    expect(result.amounts.brc20Mint).toBe(3);
  });

  // Regression: mint activity used to sit inside the once-per-tx fee guard, so
  // a single tx batching mints of different ticks recorded only the first tick.
  // Activity now counts every mint artifact; the fee is still added once.
  it('counts every ticker when one tx batches BRC-20 mints of different ticks', async () => {

    const makeMint = (tick: string): ParsedInscription => ({
      type: DigitalArtifactType.Inscription,
      inscriptionId: `mint-${tick}`,
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick, amt: '100' })),
    } as ParsedInscription);

    // ONE tx, three mint artifacts: AAAA once, BBBB twice.
    (DigitalArtifactsParserService.parse as jest.Mock)
      .mockReturnValueOnce([makeMint('AAAA'), makeMint('BBBB'), makeMint('BBBB')]);

    // Local array on purpose: other tests read the shared `transactions`
    // variable positionally, so don't reassign it here.
    const batchTx = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(batchTx);
    expect(result.amounts.brc20Mint).toBe(3);                          // every mint artifact counted
    expect(result.brc20.mostActiveMint).toBe('BBBB');                   // BBBB (2) beats AAAA (1) within the tx
    expect(result.brc20.brc20MintActivity).toEqual([['BBBB', 2], ['AAAA', 1]]);
    expect(result.fees.brc20Mints).toBe(1000);                         // fee counted once per tx
  });

  it('counts tickers that differ only in case as one token, shown in the first spelling', async () => {
    const brc20 = (tick: string): ParsedInscription => ({
      type: DigitalArtifactType.Inscription,
      inscriptionId: `mint-${tick}`,
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick, amt: '100' })),
    } as ParsedInscription);
    const src20 = (tick: string) => ({
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick, amt: '100' }),
    } as ParsedSrc20);

    (DigitalArtifactsParserService.parse as jest.Mock)
      .mockReturnValueOnce([brc20('sats'), brc20('sats'), brc20('Ordi'), brc20('ORDI'), brc20('ordi')])
      .mockReturnValueOnce([src20('kevin'), src20('kevin'), src20('Stamp'), src20('STAMP'), src20('stamp')]);

    const result = await DigitalArtifactAnalyserService.analyseTransactions([
      { txid: 'tx1', fee: 1000 } as TransactionSimplePlus,
      { txid: 'tx2', fee: 1000 } as TransactionSimplePlus,
    ]);
    expect(result.brc20.mostActiveMint).toBe('Ordi');
    expect(result.brc20.brc20MintActivity).toEqual([['Ordi', 3], ['sats', 2]]);
    expect(result.src20.mostActiveMint).toBe('Stamp');
    expect(result.src20.src20MintActivity).toEqual([['Stamp', 3], ['kevin', 2]]);
  });

  it('records the decimals of a BRC-20 deploy only when they are a string, as OPI reads them', async () => {
    const deploy = (tick: string, dec: unknown): ParsedInscription => ({
      type: DigitalArtifactType.Inscription,
      inscriptionId: `deploy-${tick}`,
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'deploy', tick, max: '1000', lim: '10', dec })),
    } as ParsedInscription);

    (DigitalArtifactsParserService.parse as jest.Mock)
      .mockReturnValueOnce([deploy('aaaa', '8'), deploy('bbbb', 8), deploy('cccc', undefined)]);

    const result = await DigitalArtifactAnalyserService.analyseTransactions([{ txid: 'tx1', fee: 1000 } as TransactionSimplePlus]);
    expect(result.brc20.brc20DeployAttempts).toEqual([
      { txId: 'tx1', ticker: 'aaaa', maxSupply: '1000', mintLimit: '10', decimals: '8' },
      { txId: 'tx1', ticker: 'bbbb', maxSupply: '1000', mintLimit: '10', decimals: undefined },
      { txId: 'tx1', ticker: 'cccc', maxSupply: '1000', mintLimit: '10', decimals: undefined },
    ]);
  });

  it('should correctly track most active SRC-20 mint', async () => {
    const src20Mint: ParsedSrc20 = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick: 'SRC', amt: '100' }),
    } as ParsedSrc20;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([src20Mint]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.src20.mostActiveMint).toBe('SRC'); // Most active ticker should be 'SRC'
    expect(result.amounts.src20Mint).toBe(1); // SRC-20 mint should be counted once
  });

  it('should handle transactions with no digital artifacts gracefully', async () => {
    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([]);

    var transactions = [
      {
        txid: 'tx1',
        fee: 1000,
      } as TransactionSimplePlus,
    ];

    const result = await DigitalArtifactAnalyserService.analyseTransactions(transactions);
    expect(result.amounts.inscriptionMint).toBe(0); // No inscriptions should be counted
    expect(result.amounts.runeMint).toBe(0); // No runes should be counted
    expect(result.fees.inscriptionMints).toBe(0); // No fees should be counted
  });

  it('should correctly handle multiple flags in a single artifact', async () => {
    const combinedArtifact: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'combined1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'XYZW', amt: '100' })),
    } as ParsedInscription;

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue([combinedArtifact]);

    const result = await DigitalArtifactAnalyserService.analyseTransactions([transactions[1]]);
    expect(result.amounts.inscriptionMint).toBe(1); // Counts the inscription
    expect(result.amounts.brc20Mint).toBe(1); // Also a BRC-20 mint
    expect(result.fees.inscriptionMints).toBe(1000); // Fee should be counted once
    expect(result.fees.brc20Mints).toBe(1000); // Fee should be counted once for BRC-20 mint
  });

  it('should correctly analyze multiple unique transactions with CAT-21', async () => {
    const uniqueTransaction1 = {
      txid: 'unique_tx1',
      fee: 500,
    } as TransactionSimplePlus;

    const uniqueTransaction2 = {
      txid: 'unique_tx2',
      fee: 800,
    } as TransactionSimplePlus;

    const brc20Mint1: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'brc20Mint1',
      contentType: 'application/json',
      contentSize: 100,
      envelopeSize: 150,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'AAAA', amt: '100' })),
    } as ParsedInscription;

    const brc20Mint2: ParsedInscription = {
      type: DigitalArtifactType.Inscription,
      inscriptionId: 'brc20Mint2',
      contentType: 'application/json',
      contentSize: 200,
      envelopeSize: 300,
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'BBBB', amt: '100' })),
    } as ParsedInscription;

    const cat21Mint: ParsedCat21 = {
      type: DigitalArtifactType.Cat21,
      getTraits: () => {

      }
    } as ParsedCat21;

    (DigitalArtifactsParserService.parse as jest.Mock)
      .mockReturnValueOnce([brc20Mint1, cat21Mint])
      .mockReturnValueOnce([brc20Mint2, cat21Mint]);

    const result = await DigitalArtifactAnalyserService.analyseTransactions([uniqueTransaction1, uniqueTransaction2]);
    expect(result.brc20.mostActiveMint).toBe('AAAA'); // First mint should be most active initially
    expect(result.amounts.brc20Mint).toBe(2); // Two mints should be counted
    expect(result.fees.brc20Mints).toBe(1300); // Sum of 500 and 800

    expect(result.amounts.cat21Mint).toBe(2); // Two mints should be counted
    expect(result.fees.cat21Mints).toBe(1300); // Sum of 500 and 800
  });

  it('should handle transactions with a large number of artifacts', async () => {
    const largeNumberOfArtifacts: ParsedInscription[] = Array.from({ length: 1000 }, (_, i) => ({
      type: DigitalArtifactType.Inscription,
      inscriptionId: `inscription${i}`,
      contentType: 'text/plain',
      contentSize: 50,
      envelopeSize: 100,
      ...bodyOf('content'),
    })) as ParsedInscription[];

    (DigitalArtifactsParserService.parse as jest.Mock).mockReturnValue(largeNumberOfArtifacts);

    const largeTransaction = {
      txid: 'large_tx',
      fee: 1000,
    } as TransactionSimplePlus;

    const result = await DigitalArtifactAnalyserService.analyseTransactions([largeTransaction]);
    expect(result.amounts.inscriptionMint).toBe(1000); // Should count all 1000 inscriptions
    expect(result.inscriptions.totalEnvelopeSize).toBe(100000); // 100 * 1000
    expect(result.inscriptions.totalContentSize).toBe(50000); // 50 * 1000
    expect(result.fees.inscriptionMints).toBe(1000); // Fee should be counted once
  });
});
