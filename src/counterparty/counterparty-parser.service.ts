import { assertEsploraShape } from '../lib/transaction-shape';
import { DigitalArtifactType } from '../types/digital-artifact';
import { ParsedCounterparty } from '../types/parsed-counterparty';
import { OnParseError } from '../types/parser-options';
import {
  parseCounterpartyOutputs,
  tryDetectBurn,
} from './counterparty-parser.service.helper';

/** The Esplora transaction fields the Counterparty parser reads. */
export interface CounterpartyTransaction {
  txid: string;
  vin: { txid: string, scriptsig?: string, witness?: string[] }[];
  vout: { scriptpubkey: string, scriptpubkey_type: string }[];
  status?: { block_height?: number };
}

/**
 * Extracts Counterparty messages from Bitcoin transactions.
 *
 * Counterparty (2014) is the oldest Bitcoin meta-protocol. Home of Rare Pepes,
 * Spells of Genesis, and the first DEX on Bitcoin. Data is ARC4-encrypted
 * using vin[0].txid as key, prefixed with "CNTRPRTY".
 *
 * Two detection paths:
 * 1. Message data in the outputs, read in output order as counterparty-core's
 *    parse_vout / parse_transaction do: ARC4-encrypted OP_RETURN (<= 80
 *    bytes), bare multisig, pubkeyhash (P2PKH hash), P2SH data encoding
 *    (blocks 585,538 to 901,999, payload in the input scriptSigs), and the
 *    taproot reveal (literal "CNTRPRTY" OP_RETURN, payload in the witness
 *    envelope, from block 902,000). See parseCounterpartyOutputs.
 * 2. Destination address -- proof-of-burn (no message data, identified by
 *    output paying the hardcoded UNSPENDABLE address and a txid listed in
 *    counterparty-core's mainnet_burns.csv). Burn period was blocks
 *    278,310-283,810 (Jan-Feb 2014).
 */
export class CounterpartyParserService {

  /**
   * Parses a transaction and returns a ParsedCounterparty if Counterparty data is found.
   *
   * Message data first; the burn check is the fallback for a tx that carries
   * no message.
   */
  static parse(transaction: CounterpartyTransaction, onError?: OnParseError): ParsedCounterparty | null {

    // Outside try/catch — see InscriptionParserService.parse for rationale.
    assertEsploraShape(transaction, 'CounterpartyParserService.parse');

    try {
      if (!transaction.vin.length) {
        return null;
      }

      // block_height gates the protocol changes the output parser follows
      // (short type ids, P2SH and segwit destinations, P2SH data encoding,
      // taproot reveals); undefined for mempool txs, which the reference
      // treats as the current tip.
      const blockHeight = transaction.status?.block_height;

      // 1. Message data from the outputs (OP_RETURN, pubkeyhash, multisig),
      //    from the input scriptSigs (P2SH data encoding), or from the taproot
      //    reveal behind a literal "CNTRPRTY" OP_RETURN.
      let result = parseCounterpartyOutputs(transaction, blockHeight);

      // 2. Burn detection -- last, since it's a fallback that doesn't carry
      //    message data. A burn tx never has CNTRPRTY-prefixed data anyway,
      //    so the output parser will have returned null. Window-gated
      //    by block_height: only blocks 278,310-283,810 contain valid burns;
      //    everything else (incl. unconfirmed) skips the vout scan entirely.
      if (!result) {
        result = tryDetectBurn(transaction.txid, transaction.vout, transaction.status?.block_height);
      }

      if (!result) {
        return null;
      }

      const messageData = result.messageData;

      return {
        type: DigitalArtifactType.Counterparty,
        uniqueId: `${DigitalArtifactType.Counterparty}-${transaction.txid}`,
        transactionId: transaction.txid,
        messageType: result.messageType,
        messageTypeId: result.messageTypeId,
        encoding: result.encoding,

        getMessageData: (): Uint8Array => {
          return messageData;
        },
      };
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * Returns true if a Counterparty message or burn is found in the
   * transaction, by the same rules as `parse`.
   */
  static hasCounterparty(transaction: CounterpartyTransaction): boolean {
    return CounterpartyParserService.parse(transaction) !== null;
  }
}
