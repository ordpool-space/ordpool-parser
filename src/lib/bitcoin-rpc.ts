import { BitcoinRpcOutput, BitcoinRpcVerboseBlock, BitcoinRpcVerboseTransaction } from "../types/bitcoin-rpc";
import { IEsploraApi } from "../types/mempool";
import { TransactionSimplePlus } from "../types/transaction-simple";
import { getEsploraScriptType, getInnerScripts } from "./esplora-script";
import { scriptToAsm } from "./script";

const COINBASE_TXID = '0'.repeat(64);
const COINBASE_VOUT = 0xffffffff;

type CoreVin = BitcoinRpcVerboseTransaction['vin'][number];

/** BTC as a JSON number to satoshis. Rounded, because 0.07 * 100000000 is 7000000.000000001. */
function toSats(btc: number): number {
  return Math.round(btc * 100_000_000);
}

function isCoinbaseTransaction(tx: BitcoinRpcVerboseTransaction): boolean {
  return tx.vin[0]?.coinbase !== undefined;
}

/**
 * The fee in satoshis, or undefined if the answer of Core does not tell it.
 *
 * Core leaves the fee out where it has no undo data, and always for a coinbase,
 * which pays none. The outputs that the inputs spend give the same number. If
 * one of them is missing, the fee is unknown, which is not the same as 0.
 */
function getFee(tx: BitcoinRpcVerboseTransaction): number | undefined {
  if (isCoinbaseTransaction(tx)) {
    return 0;
  }
  if (tx.fee !== undefined) {
    return toSats(tx.fee);
  }
  let fee = 0;
  for (const vin of tx.vin) {
    if (!vin.prevout) {
      return undefined;
    }
    fee += toSats(vin.prevout.value);
  }
  for (const vout of tx.vout) {
    fee -= toSats(vout.value);
  }
  return fee;
}

/**
 * Converts one output of Bitcoin Core into the format of Esplora.
 *
 * Takes an entry of `vout`, the `prevout` of an input or the answer of `gettxout`.
 * `scriptpubkey_address` is left out where the script has no address, as in Esplora.
 */
export function convertCoreOutput(output: BitcoinRpcOutput): IEsploraApi.Vout {
  const { hex, address } = output.scriptPubKey;
  return {
    scriptpubkey: hex,
    scriptpubkey_asm: scriptToAsm(hex),
    scriptpubkey_type: getEsploraScriptType(hex),
    ...(address !== undefined && { scriptpubkey_address: address }),
    value: toSats(output.value),
  };
}

/**
 * Adds the scripts that an input reveals as asm text: `inner_redeemscript_asm`
 * and `inner_witnessscript_asm`. Both depend on the spent output, so an input
 * whose `prevout` is filled in after the conversion goes through here again.
 *
 * Returns a new input. A field without a script, or with an empty one, is left
 * out, as in Esplora. Without a `prevout` both are.
 */
export function addInnerScripts(vin: IEsploraApi.Vin): IEsploraApi.Vin {
  const { inner_redeemscript_asm: _redeem, inner_witnessscript_asm: _witness, ...input } = vin;
  if (!input.prevout) {
    return input;
  }
  const { redeemScript, witnessScript } = getInnerScripts(input.prevout.scriptpubkey, input.scriptsig, input.witness ?? []);
  return {
    ...input,
    ...(redeemScript && { inner_redeemscript_asm: scriptToAsm(redeemScript) }),
    ...(witnessScript && { inner_witnessscript_asm: scriptToAsm(witnessScript) }),
  };
}

function convertInput(vin: CoreVin): IEsploraApi.Vin {
  const isCoinbase = vin.coinbase !== undefined;
  const scriptsig = vin.coinbase ?? vin.scriptSig?.hex ?? '';

  return addInnerScripts({
    txid: isCoinbase ? COINBASE_TXID : vin.txid!, // why: Core leaves the txid out for a coinbase only
    vout: isCoinbase ? COINBASE_VOUT : vin.vout!, // why: same as txid
    is_coinbase: isCoinbase,
    scriptsig,
    scriptsig_asm: scriptToAsm(scriptsig),
    sequence: vin.sequence,
    ...(vin.txinwitness && { witness: vin.txinwitness }),
    prevout: vin.prevout ? convertCoreOutput(vin.prevout) : null,
  });
}

/** An Esplora transaction whose fee can be unknown. */
export type ConvertedTransaction = Omit<IEsploraApi.Transaction, 'fee'> & {
  /** In satoshis. undefined if Core reports neither the fee nor all spent outputs. Never 0 for unknown. */
  fee: number | undefined;
};

/**
 * Converts one transaction of Bitcoin Core into the format of Esplora.
 *
 * Takes a transaction of `getblock` (verbosity 2 or 3) or `getrawtransaction`
 * (verbosity 1 or 2). It converts what it is given and fetches nothing:
 *
 * - `prevout` is null for a coinbase and where Core did not send the spent
 *   output. Only verbosity 3 of `getblock` and verbosity 2 of
 *   `getrawtransaction` send them. Without it an input has no inner scripts,
 *   see addInnerScripts.
 * - `fee` is undefined where it cannot be known.
 * - `sigops` is not part of the result.
 *
 * @param tx - The transaction as Core reports it.
 * @param status - The block of the transaction, or `{ confirmed: false }`.
 */
export function convertCoreTransaction(tx: BitcoinRpcVerboseTransaction, status: IEsploraApi.Status): ConvertedTransaction {
  return {
    txid: tx.txid,
    version: tx.version,
    locktime: tx.locktime,
    size: tx.size,
    weight: tx.weight,
    fee: getFee(tx),
    vin: tx.vin.map(convertInput),
    vout: tx.vout.map(convertCoreOutput),
    status,
  };
}

/**
 * Converts a BitcoinRpcVerboseBlock into an array of TransactionSimplePlus objects.
 *
 * The result holds the fields that the parsers and the statistics read, in the
 * same form as convertCoreTransaction returns them. The asm texts and inner
 * scripts are left out: for a block full of inscriptions they are larger than
 * the block itself.
 *
 * @param block - The block data in verbose format, retrieved from Bitcoin Core RPC.
 * @returns Array of transactions in TransactionSimplePlus format.
 * @throws If the fee of a transaction is unknown. The statistics would count it as 0.
 */
export function convertVerboseBlockToSimplePlus(block: BitcoinRpcVerboseBlock): TransactionSimplePlus[] {
  return block.tx.map((tx) => {

    const fee = getFee(tx);
    if (fee === undefined) {
      throw new Error(`Bitcoin Core reports no fee for transaction ${tx.txid} of block ${block.hash}`);
    }

    return {
      txid: tx.txid,
      locktime: tx.locktime,
      weight: tx.weight,
      fee,
      size: tx.size,
      vin: tx.vin.map(vin => ({

        /** Zeros for a coinbase, which spends no output (Esplora convention) */
        txid: vin.coinbase !== undefined ? COINBASE_TXID : vin.txid!, // why: Core leaves the txid out for a coinbase only

        /** undefined if there is no witness, as in Esplora */
        witness: vin.txinwitness,

        /**
         * Hex-encoded scriptSig. Core has the one of a coinbase under another name.
         * Counterparty reads its P2SH-encoded messages from it.
         */
        scriptsig: vin.coinbase ?? vin.scriptSig?.hex,
      })),
      vout: tx.vout.map(vout => ({
        value: toSats(vout.value),
        scriptpubkey: vout.scriptPubKey.hex,
        scriptpubkey_type: getEsploraScriptType(vout.scriptPubKey.hex),
        scriptpubkey_address: vout.scriptPubKey.address
      })),
      status: {
        confirmed: true,
        block_hash: block.hash,
        block_height: block.height,
        block_time: block.time,
      },
    };
  });
}
