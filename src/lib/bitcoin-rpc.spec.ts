import { warn } from 'console';
import { readFileSync } from 'fs';
import { join } from 'path';

import { getBlock840000Txns } from '../../testdata/block_840000_txns';
import { getRawBlock840000 } from '../../testdata/block_84000_from_rpc';
import { BitcoinRpcVerboseBlock, BitcoinRpcVerboseTransaction } from '../types/bitcoin-rpc';
import { IEsploraApi } from '../types/mempool';
import { addInnerScripts, convertCoreOutput, convertCoreTransaction, convertVerboseBlockToSimplePlus } from './bitcoin-rpc';
import { translateScriptPubKeyType } from './esplora-script';

/**
 * Real transactions, each once as Bitcoin Core v30.2 reports it (`getblock` with
 * verbosity 3) and once as rbitcoin 12ce9baf does. Captured on 2026-12-29.
 */
const PAIRS: { core: BitcoinRpcVerboseTransaction; esplora: IEsploraApi.Transaction }[] =
  JSON.parse(readFileSync(join(__dirname, '../../testdata/core-and-esplora-transactions.json'), 'utf8'));

function pair(txid: string) {
  const found = PAIRS.find(p => p.core.txid === txid);
  if (!found) {
    throw new Error(`${txid} is not in core-and-esplora-transactions.json`);
  }
  return found;
}

/** The transaction as `getblock` with verbosity 2 sends it: without the spent outputs */
function withoutPrevouts(tx: BitcoinRpcVerboseTransaction): BitcoinRpcVerboseTransaction {
  return { ...tx, vin: tx.vin.map(({ prevout: _prevout, ...vin }) => vin) };
}

function withoutFee({ fee: _fee, ...tx }: BitcoinRpcVerboseTransaction): BitcoinRpcVerboseTransaction {
  return tx;
}

describe('translateScriptPubKeyType', () => {
  it('should correctly map Bitcoin Core scriptPubKey types to Esplora types', () => {
      expect(translateScriptPubKeyType('pubkey')).toBe('p2pk');
      expect(translateScriptPubKeyType('pubkeyhash')).toBe('p2pkh');
      expect(translateScriptPubKeyType('scripthash')).toBe('p2sh');
      expect(translateScriptPubKeyType('witness_v0_keyhash')).toBe('v0_p2wpkh');
      expect(translateScriptPubKeyType('witness_v0_scripthash')).toBe('v0_p2wsh');
      expect(translateScriptPubKeyType('witness_v1_taproot')).toBe('v1_p2tr');
      expect(translateScriptPubKeyType('nonstandard')).toBe('unknown');
      expect(translateScriptPubKeyType('multisig')).toBe('multisig');
      expect(translateScriptPubKeyType('nulldata')).toBe('op_return');
      expect(translateScriptPubKeyType('anchor')).toBe('anchor');

      // expect(translateScriptPubKeyType('witness_unknown')).toBe('witness_unknown');
      expect(translateScriptPubKeyType('witness_unknown')).toBe('unknown');
  });

  it('should return "unknown" for unrecognized scriptPubKey types', () => {

      expect(translateScriptPubKeyType('random_type')).toBe('unknown');
      expect(translateScriptPubKeyType('new_future_type')).toBe('unknown');
  });
});

describe('convertVerboseBlockToSimplePlus', () => {
  it('should correctly convert a verbose block to TransactionSimplePlus format and match known data', () => {

    const verboseBlock = getRawBlock840000();
    const expectedTransactions = getBlock840000Txns();

    const start = performance.now();
    const actualTransactions = convertVerboseBlockToSimplePlus(verboseBlock);
    const end = performance.now();
    warn(`Block 840,000 txns (convertVerboseBlockToSimplePlus) – Execution time: ${(end - start) / 100} ms`);

    // Ensure the number of transactions matches
    expect(actualTransactions.length).toEqual(expectedTransactions.length);

    // Compare known properties for every transaction
    actualTransactions.forEach((actual, index) => {
      const expected = expectedTransactions[index];

      // Compare each property explicitly to ensure correctness
      expect(actual.txid).toEqual(expected.txid);
      expect(actual.locktime).toEqual(expected.locktime);
      expect(actual.weight).toEqual(expected.weight);
      expect(actual.size).toEqual(expected.size);
      expect(actual.fee).toEqual(expected.fee);

      // Compare vin
      expect(actual.vin.length).toEqual(expected.vin.length);
      actual.vin.forEach((actualVin, vinIndex) => {
        const expectedVin = expected.vin[vinIndex];
        expect(actualVin.txid).toEqual(expectedVin.txid);
        expect(actualVin.witness).toEqual(expectedVin.witness);
        expect(actualVin.scriptsig).toEqual(expectedVin.scriptsig);
      });

      // Compare vout
      expect(actual.vout.length).toEqual(expected.vout.length);
      actual.vout.forEach((actualVout, voutIndex) => {
        const expectedVout = expected.vout[voutIndex];
        expect(actualVout.scriptpubkey).toEqual(expectedVout.scriptpubkey);
        expect(actualVout.scriptpubkey_type).toEqual(expectedVout.scriptpubkey_type);
        expect(actualVout.scriptpubkey_address).toEqual(expectedVout.scriptpubkey_address);
        expect(actualVout.value).toEqual(expectedVout.value);
      });

      // Compare status
      expect(actual.status.confirmed).toBe(true);
      expect(actual.status.block_hash).toEqual(expected.status.block_hash);
      expect(actual.status.block_height).toEqual(expected.status.block_height);
      expect(actual.status.block_time).toEqual(expected.status.block_time);
    });
  });

  it('names the types of the outputs as rbitcoin does', () => {
    const { core, esplora } = pair('6d5088c138e2fbf4ea7a8c2cb1b57a76c4b0a5fab5f4c188696aad807a5ba6d8');
    const [actual] = convertVerboseBlockToSimplePlus({ tx: [core] } as BitcoinRpcVerboseBlock);
    expect(core.vout[0].scriptPubKey.type).toBe('nonstandard');
    expect(actual.vout[0].scriptpubkey_type).toBe('unknown');
    expect(actual.vout.map(vout => vout.scriptpubkey_type)).toEqual(esplora.vout.map(vout => vout.scriptpubkey_type));
  });

  it('throws when Core reports no fee', () => {
    const { core } = pair('d3029e78b86baa9b7838caf8871616b5ee587e4f56b878cb1bcb831b9899d994');
    const block = { hash: 'the hash', tx: [withoutFee(withoutPrevouts(core))] } as BitcoinRpcVerboseBlock;
    expect(() => convertVerboseBlockToSimplePlus(block)).toThrow(`Bitcoin Core reports no fee for transaction ${core.txid} of block the hash`);
  });
});

describe('convertCoreTransaction', () => {

  it.each([
    ['0e3e2357e806b6cdb1f70b54c3a3a17b6714ee1f0e68bebb44a74b1efd512098', 'coinbase, p2pk output'],
    ['1cd85c6030afa779d1befd31211a7c8062985671b7977a3eced35e5834a88812', 'p2pk input'],
    ['6d5088c138e2fbf4ea7a8c2cb1b57a76c4b0a5fab5f4c188696aad807a5ba6d8', 'output that Core calls nonstandard'],
    ['d3029e78b86baa9b7838caf8871616b5ee587e4f56b878cb1bcb831b9899d994', '1 of 2 multisig, one key is Counterparty data without a key header'],
    ['a8d0c0184dde994a09ec054286f1ce581bebf46446a512166eae7628734ea0a5', 'coinbase whose script ends within a push'],
    ['460e0477813961b574b3434a7913d9acf6ad5593cf26f810d1aab0c81ea7c070', 'multisig output'],
    ['da917699942e4a96272401b534381a75512eeebe8403084500bd637bd47168b3', 'coinbase with a witness'],
    ['36a754291c1f5ae6809cd887fccb6a1e1f45dfcc03b0231b912f422fab3fcc76', 'a fee of 0'],
    ['5f24b168c01ae0cd83889729d7b963b6a66eb9e583421e2afea9aa2d0755c374', 'redeem script, op_return output'],
    ['3a8bd5a1717062cd4f0052a5f1255ab44c5142fbdb59d9308f84dade930dd987', 'P2WSH inside P2SH'],
    ['05f8584cf4dbe34ef677f8f316fcac9e6e4ccb0e298d53fd21edaac7787660ee', 'tapscript'],
    ['9722a5546014a2bb222c7e27d1348393511546576b9888b43e70eb46dfd0eb33', 'anchor input'],
    ['5e1b4d3e88b3ae01fac42a10390b0f0b658832f037580b2ae54251fa6b3ae240', 'witness script'],
    ['381bf3af05f1d2134f1c33173c573d937dbd92659b738d5fa6dd3179b34b660b', 'taproot key path with an annex'],
    ['57a84a93f2ea77b3e3b5fa6ffdcb598977309ff2f839d90fe213310c51a0ada5', 'tapscript with an annex'],
    ['6af36eec52696f05a272c0836b8cc9d93f1d478706232bdd72b3ee03273d530b', 'anchor output'],
  ])('gives what rbitcoin gives for %s (%s)', txid => {
    const { core, esplora } = pair(txid);
    // The backend of ordpool counts the sigops itself
    const { sigops: _sigops, ...expected } = esplora;
    // toStrictEqual: a field that is undefined is not the same as a field that is left out
    expect(convertCoreTransaction(core, esplora.status)).toStrictEqual(expected);
  });

  it('marks the input of a coinbase', () => {
    const { core } = pair('0e3e2357e806b6cdb1f70b54c3a3a17b6714ee1f0e68bebb44a74b1efd512098');
    const { fee, vin } = convertCoreTransaction(core, { confirmed: true });
    expect(fee).toBe(0);
    expect(vin[0]).toMatchObject({ is_coinbase: true, txid: '0'.repeat(64), vout: 4294967295, prevout: null, scriptsig: core.vin[0].coinbase });
  });

  describe('without the spent outputs (getblock with verbosity 2, getrawtransaction with verbosity 1)', () => {
    const { core, esplora } = pair('3a8bd5a1717062cd4f0052a5f1255ab44c5142fbdb59d9308f84dade930dd987');

    it('has no prevout and no inner scripts, and is no coinbase', () => {
      const [vin] = convertCoreTransaction(withoutPrevouts(core), { confirmed: false }).vin;
      expect(vin.prevout).toBe(null);
      expect(vin.is_coinbase).toBe(false);
      expect(Object.keys(vin).filter(key => key.startsWith('inner_'))).toEqual([]);
    });

    it('takes the inner scripts once the prevout is filled in', () => {
      const converted = convertCoreTransaction(withoutPrevouts(core), esplora.status);
      const completed = converted.vin.map((vin, i) => addInnerScripts({ ...vin, prevout: esplora.vin[i].prevout }));
      expect(completed).toStrictEqual(esplora.vin);
      expect(addInnerScripts(completed[0])).toStrictEqual(esplora.vin[0]);
    });

    it('drops the inner scripts when the prevout is gone', () => {
      const vin = addInnerScripts({ ...esplora.vin[0], prevout: null });
      expect(Object.keys(vin).filter(key => key.startsWith('inner_'))).toEqual([]);
    });
  });

  describe('fee', () => {
    const { core, esplora } = pair('1cd85c6030afa779d1befd31211a7c8062985671b7977a3eced35e5834a88812');
    const { core: free } = pair('36a754291c1f5ae6809cd887fccb6a1e1f45dfcc03b0231b912f422fab3fcc76');
    const feeOf = (tx: BitcoinRpcVerboseTransaction) => convertCoreTransaction(tx, { confirmed: true }).fee;

    it('is what Core reports', () => {
      expect(feeOf(withoutPrevouts(core))).toBe(esplora.fee);
      expect(feeOf(withoutPrevouts(free))).toBe(0);
    });

    it('comes from the amounts if Core reports the spent outputs only', () => {
      expect(PAIRS.map(p => feeOf(withoutFee(p.core)))).toEqual(PAIRS.map(p => p.esplora.fee));
    });

    it('is undefined, and not 0, if it cannot be known', () => {
      expect(feeOf(withoutFee(withoutPrevouts(core)))).toBe(undefined);
      expect(feeOf(withoutFee(withoutPrevouts(free)))).toBe(undefined);
    });

    it('is undefined if one of several spent outputs is missing', () => {
      const { core: several } = PAIRS.find(p => p.core.vin.length > 1)!; // why: the fixture holds one
      const { prevout: _prevout, ...last } = several.vin[several.vin.length - 1];
      expect(feeOf(withoutFee({ ...several, vin: [...several.vin.slice(0, -1), last] }))).toBe(undefined);
    });
  });
});

describe('convertCoreOutput', () => {

  it('converts an output without its transaction, as gettxout sends it', () => {
    const { core, esplora } = pair('d3029e78b86baa9b7838caf8871616b5ee587e4f56b878cb1bcb831b9899d994');
    expect(core.vout.map(convertCoreOutput)).toStrictEqual(esplora.vout);
  });

  it('rounds the amount to whole satoshis', () => {
    const { core } = pair('d3029e78b86baa9b7838caf8871616b5ee587e4f56b878cb1bcb831b9899d994');
    // 0.07 * 100000000 is 7000000.000000001
    expect(convertCoreOutput({ ...core.vout[0], value: 0.07 }).value).toBe(7_000_000);
  });
});
