import { bytesToDataUri } from '../lib/conversions';
import { assertEsploraShape } from '../lib/transaction-shape';
import { counterpartyAssetName } from '../counterparty/counterparty-asset-name';
import { CounterpartyParserService } from '../counterparty/counterparty-parser.service';
import { DigitalArtifactType } from '../types/digital-artifact';
import { OnParseError } from '../types/parser-options';
import { ParsedSrc101 } from '../types/parsed-src101';
import { ParsedSrc20 } from '../types/parsed-src20';
import { ParsedSrc721 } from '../types/parsed-src721';
import { ParsedStamp } from '../types/parsed-stamp';
import { decodeCounterpartyIssuance } from './counterparty-issuance';
import { readStamp, StampIssuance, StampReading } from './stamp-reader';

/** The parts of an esplora transaction that the stamp parser reads. */
interface StampTransaction {
  txid: string;
  vin: { txid: string }[];
  vout: { scriptpubkey: string, scriptpubkey_type: string }[];
  status?: { block_height?: number };
}

/**
 * Parser for Bitcoin Stamps and the token protocols SRC-20, SRC-721 and
 * SRC-101 (rules and sources in docs/parser-protocols-mapping.md).
 *
 * The rules are in `readStamp`. This service brings the transaction into its
 * input form and turns the reading into an artifact. Only the transaction
 * decides: whether Counterparty accepted the issuance, reissues and subasset
 * names are index state and not considered.
 */
export class StampParserService {

  /**
   * Parses stamp data from a transaction.
   *
   * Returns the most specific type: ParsedStamp, ParsedSrc20, ParsedSrc721, or ParsedSrc101.
   */
  static parse(transaction: StampTransaction, onError?: OnParseError): ParsedStamp | ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | null {

    // Outside try/catch, see InscriptionParserService.parse for rationale.
    assertEsploraShape(transaction, 'StampParserService.parse');

    try {
      const height = transaction.status?.block_height;
      const issuance = StampParserService.counterpartyIssuance(transaction, height);
      const reading = readStamp({
        height,
        scripts: transaction.vout.map(output => output.scriptpubkey),
        firstInputTxid: transaction.vin[0]?.txid,
        issuance,
      });
      return reading && StampParserService.toArtifact(reading, transaction.txid, height, issuance);
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * Returns true if the transaction contains stamp data.
   */
  static hasStamp(transaction: StampTransaction): boolean {
    return StampParserService.parse(transaction) !== null;
  }

  /**
   * The Counterparty issuance (asset or subasset) of a transaction. An
   * issuance whose asset id has no name is invalid in Counterparty ("bad asset
   * name", counterparty-core issuance.py:839-840) and counts as none.
   */
  private static counterpartyIssuance(transaction: StampTransaction, height: number | undefined): StampIssuance | undefined {
    const message = CounterpartyParserService.parse(transaction);
    if (message?.messageType !== 'issuance' && message?.messageType !== 'issuance_subasset') {
      return undefined;
    }
    const issuance = decodeCounterpartyIssuance(message.getMessageData(), message.messageTypeId, height);
    const assetName = issuance && counterpartyAssetName(issuance.assetId);
    return issuance && assetName
      ? { assetName, quantity: issuance.quantity, description: issuance.description }
      : undefined;
  }

  private static toArtifact(
    reading: StampReading,
    txid: string,
    height: number | undefined,
    issuance: StampIssuance | undefined
  ): ParsedStamp | ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | null {
    switch (reading.kind) {
      case 'src-20':
        return { ...StampParserService.artifactBase(DigitalArtifactType.Src20, txid), getContent: () => reading.text };
      case 'src-721':
        return { ...StampParserService.artifactBase(DigitalArtifactType.Src721, txid), getContent: () => reading.text };
      case 'src-101':
        return { ...StampParserService.artifactBase(DigitalArtifactType.Src101, txid), getContent: () => reading.text, blockHeight: height };
      case 'stamp':
        return issuance ? StampParserService.stampArtifact(reading, txid, issuance.assetName) : null;
    }
  }

  private static artifactBase(type: DigitalArtifactType, txid: string) {
    return { type, uniqueId: `${type}-${txid}`, transactionId: txid };
  }

  private static stampArtifact(stamp: Extract<StampReading, { kind: 'stamp' }>, txid: string, cpid: string): ParsedStamp {
    const { file } = stamp;
    const contentType = stamp.mimeType ?? 'application/octet-stream';
    return {
      ...StampParserService.artifactBase(DigitalArtifactType.Stamp, txid),
      contentType,
      fileSuffix: stamp.suffix,
      cpid,
      classification: stamp.class,
      getDataRaw: () => file,
      getContent: () => new TextDecoder().decode(file),
      getDataUri: () => bytesToDataUri(file, contentType),
    };
  }
}
