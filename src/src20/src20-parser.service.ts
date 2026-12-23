import { bytesToUnicodeString } from '../lib/conversions';
import { assertEsploraShape } from '../lib/transaction-shape';
import { multisigText, stampOutputs } from '../stamp/stamp-outputs';
import { FIRST_MULTISIG_TEXT_HEIGHT } from '../stamp/stamp-reader';
import { DigitalArtifactType } from "../types/digital-artifact";
import { OnParseError } from '../types/parser-options';
import { ParsedSrc20 } from "../types/parsed-src20";

/**
 * Service to parse SRC-20 Bitcoin Transactions.
 *
 * The full offical specification can be found here:
 * https://github.com/hydren-crypto/stampchain/blob/main/docs/src20.md#src-20-btc-transaction-specifications
 *
 * The offical specification uses the following transaction as an example!
 * see tx_50aeb77245a9483a5b077e4e7506c331dc2f628c22046e7d2b4c6ad6c6236ae1.json
 *
 * Important Steps:
 * 1. The transaction ID is the ARC4 key. Warning: it must NOT be reversed!
 *    Hint: this code helped me to figure this out:
 *    https://github.com/okx/js-wallet-sdk/blob/f32a5d7675637a9e53a26ae844427ec654ffd4f8/packages/coin-bitcoin/src/src20.ts#L77
 * 2. Extract the relevant pubkeys:
 *    03c46b73fe2ff939bea5d0a577950dc8876e863bed11c887d681417dfd70533e51
 *    039036c8182c70770f8f6bd702a25c7179bfff1ccb3a844297a717226b88b976cc
 *    02dc054e58b755f233295d2a8759a3e4cbf678619d8e75379e7989046dbce16be3
 *    02932b35a45d21395ac8bb54b8f9dae3fd2dbc309c24e550cf2211fe6aa897e5ca
 * 3. We strip the sign and nonce bytes (first and last bytes from each string)
 * 4. Now we have as a concatenated string:
 *    c46b73fe2ff939bea5d0a577950dc8876e863bed11c887d681417dfd70533e
 *    9036c8182c70770f8f6bd702a25c7179bfff1ccb3a844297a717226b88b976
 *    dc054e58b755f233295d2a8759a3e4cbf678619d8e75379e7989046dbce16b
 *    932b35a45d21395ac8bb54b8f9dae3fd2dbc309c24e550cf2211fe6aa897e5
 * 4. Decrypt using RC4, Expected result:
 *    00457374616d703a7b2270223a227372632d3230222c226f70223a227472616e73666572222c227469636b223a225354455645222c22616d74223a22313030303030303030227d0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
 *    which is decoded: --> stamp:{"p":"src-20","op":"transfer","tick":"STEVE","amt":"100000000"}
 */
export class Src20ParserService {

  /**
   * Decodes an ARC4 multisig stamp whose content starts with `stamp:`, with the
   * same rules as StampParserService's multisig path (multisigText):
   * strict 1-of-3 multisig, a burnkey in the third slot, the declared length
   * within the payload, and block 793,068 or later. The content is returned
   * without checking the `p` field; StampParserService routes by protocol.
   */
  static parse(transaction: {
    txid: string;
    vin: { txid: string }[];
    vout: {
      scriptpubkey: string,
      scriptpubkey_type: string
    }[];
    status?: { block_height?: number };
  }, onError?: OnParseError): ParsedSrc20 | null {

    // Outside try/catch — see InscriptionParserService.parse for rationale.
    assertEsploraShape(transaction, 'Src20ParserService.parse');

    try {
      const blockHeight = transaction.status?.block_height;
      if (blockHeight !== undefined && blockHeight < FIRST_MULTISIG_TEXT_HEIGHT) {
        return null;
      }

      const outputs = stampOutputs(transaction.vout.map(output => output.scriptpubkey));
      const payload = outputs && multisigText(outputs, transaction.vin[0]?.txid);
      if (!payload) {
        return null;
      }
      const content = bytesToUnicodeString(payload);

      return {
        type: DigitalArtifactType.Src20,
        transactionId: transaction.txid,
        uniqueId: `${DigitalArtifactType.Src20}-${transaction.txid}`,
        getContent: () => content
      };
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * Returns true, if a SRC-20 stamp was found.
   * @param transaction any bitcoin transaction
   * @returns True if this is a SRC-20 transaction
   */
  static hasSrc20(transaction: {
    txid: string;
    vin: { txid: string }[];
    vout: {
      scriptpubkey: string,
      scriptpubkey_type: string
    }[];
    status?: { block_height?: number };
  }): boolean {
    return !!Src20ParserService.parse(transaction);
  }
}
