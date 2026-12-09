import { bytesToDataUri } from '../lib/conversions';
import { assertEsploraShape } from '../lib/transaction-shape';
import { DigitalArtifactType } from '../types/digital-artifact';
import { OnParseError } from '../types/parser-options';
import { ParsedSrc20 } from '../types/parsed-src20';
import { ParsedSrc721 } from '../types/parsed-src721';
import { ParsedSrc101 } from '../types/parsed-src101';
import { ParsedStamp } from '../types/parsed-stamp';
import { CounterpartyParserService } from '../counterparty/counterparty-parser.service';
import { decryptStampMultisig, detectMimeType, extractCpIssuanceOlgaData, extractSrcOlgaData, isActiveAt, STAMP_HEIGHTS } from './stamp-parser.service.helper';

/**
 * Unified parser for the Bitcoin Stamps ecosystem, following the reference
 * indexer stampchain-io/btc_stamps (see docs/parser-protocols-mapping.md).
 *
 * Two kinds of transactions:
 * 1. A Counterparty stamp issuance (a Counterparty issuance whose message holds
 *    `stamp:`). From block 833,000 its OLGA data is the stamp: every P2WSH
 *    output and every multisig data key, no `stamp:` prefix. Images, HTML and
 *    other files come only from this path. Issuances that carry the stamp as
 *    `stamp:<base64>` in the description (from block 779,652) are not
 *    decoded here.
 * 2. Any other transaction: SRC-20, SRC-721 and SRC-101 JSON, via OLGA
 *    (P2WSH after the first output, from block 865,000, `stamp:` required) or,
 *    when no such P2WSH output exists, via ARC4 multisig with a key burn.
 *    Anything else in these paths is not a stamp.
 *
 * The parser decodes what the transaction says. Whether the issuance itself
 * is valid in the Counterparty ledger, and cursed/POSH numbering, are index
 * state and not decided here.
 */
export class StampParserService {

  /** Both SRC paths (OLGA and ARC4 multisig) imply a key burn. */
  private static readonly SRC_PATH = { counterpartyIssuance: false, keyburn: true } as const;

  /**
   * Parses stamp data from a transaction.
   *
   * Returns the most specific type: ParsedStamp, ParsedSrc20, ParsedSrc721, or ParsedSrc101.
   */
  static parse(transaction: {
    txid: string,
    vin: { txid: string }[],
    vout: { scriptpubkey: string, scriptpubkey_type: string }[],
    status?: { block_height?: number }
  }, onError?: OnParseError): ParsedStamp | ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | null {

    // Outside try/catch — see InscriptionParserService.parse for rationale.
    assertEsploraShape(transaction, 'StampParserService.parse');

    try {
      const blockHeight = transaction.status?.block_height;

      if (StampParserService.isCounterpartyStampIssuance(transaction)) {
        if (!isActiveAt(blockHeight, STAMP_HEIGHTS.CP_P2WSH_FEAT_BLOCK_START)) {
          return null;
        }
        const olgaFile = extractCpIssuanceOlgaData(transaction.vout);
        if (!olgaFile) {
          return null;
        }
        const mimeType = detectMimeType(olgaFile.data);
        if (mimeType === 'application/json') {
          return StampParserService.parseJsonStamp(transaction.txid, olgaFile.data, blockHeight, olgaFile.keyburn);
        }
        return StampParserService.createStamp(transaction.txid, olgaFile.data, mimeType ?? 'application/octet-stream');
      }

      // OLGA (P2WSH) SRC data. When such outputs exist the multisig path is
      // never tried, even if the OLGA data is invalid.
      const olga = extractSrcOlgaData(transaction.vout, blockHeight);
      if (olga.present) {
        return olga.data
          ? StampParserService.routeByProtocol(transaction.txid, new TextDecoder().decode(olga.data), blockHeight, StampParserService.SRC_PATH)
          : null;
      }

      // ARC4 multisig
      if (!isActiveAt(blockHeight, STAMP_HEIGHTS.BTC_SRC20_GENESIS_BLOCK)) {
        return null;
      }
      const content = decryptStampMultisig(transaction);
      if (content) {
        return StampParserService.routeByProtocol(transaction.txid, content, blockHeight, StampParserService.SRC_PATH);
      }

      return null;
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * A Counterparty issuance (asset or subasset) whose message holds `stamp:`,
   * case-insensitive: stampchain only treats issuances whose description
   * contains `stamp:` as stamp issuances (fetch_utils.py
   * `parse_issuance_from_transaction`). The description is the tail of the
   * issuance message, so the message bytes are searched.
   */
  private static isCounterpartyStampIssuance(transaction: Parameters<typeof CounterpartyParserService.parse>[0]): boolean {
    const counterparty = CounterpartyParserService.parse(transaction);
    if (!counterparty || (counterparty.messageType !== 'issuance' && counterparty.messageType !== 'issuance_subasset')) {
      return false;
    }
    const message = counterparty.getMessageData();
    let text = '';
    for (let i = 0; i < message.length; i++) {
      text += String.fromCharCode(message[i]);
    }
    return text.toLowerCase().includes('stamp:');
  }

  /**
   * Returns true if the transaction contains stamp data (OLGA or multisig).
   */
  static hasStamp(transaction: {
    txid: string,
    vin: { txid: string }[],
    vout: { scriptpubkey: string, scriptpubkey_type: string }[],
    status?: { block_height?: number }
  }): boolean {
    return StampParserService.parse(transaction) !== null;
  }

  /**
   * Routes a JSON content string to the correct protocol type, with the
   * per-protocol rules of models.py (b6366fd):
   * - SRC-20 only without a Counterparty issuance. A Counterparty SRC-20 is
   *   valid only below block 796,000 (`valid_cp_src20`), where the issuance
   *   carries no OLGA data, so an issuance's JSON is never SRC-20 here.
   * - SRC-721 from block 792,370 (`valid_src721`), on either path.
   * - SRC-101 from block 870,652 with a key burn (`valid_src101`, `is_src101`).
   *   Both SRC paths imply one (the OLGA path sets it, transaction_utils.py:552);
   *   a Counterparty issuance has one only via a burnkey multisig output.
   */
  private static routeByProtocol(
    txid: string,
    content: string,
    blockHeight: number | undefined,
    origin: { counterpartyIssuance: boolean, keyburn: boolean }
  ): ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | null {

    let json: unknown;
    try {
      json = JSON.parse(content);
    } catch {
      return null;
    }

    // Stamp protocols (SRC-20/721/101) require a JSON object with a 'p' field.
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return null;
    }
    const obj = json as Record<string, unknown>;
    const rawP = obj.p ?? obj.P;
    const protocol = typeof rawP === 'string' ? rawP.toLowerCase() : '';

    if (protocol === 'src-20' && !origin.counterpartyIssuance) {
      return StampParserService.createProtocolArtifact(DigitalArtifactType.Src20, txid, content);
    }

    if (protocol === 'src-721' && isActiveAt(blockHeight, STAMP_HEIGHTS.CP_SRC721_GENESIS_BLOCK)) {
      return StampParserService.createProtocolArtifact(DigitalArtifactType.Src721, txid, content);
    }

    if (protocol === 'src-101' && origin.keyburn && isActiveAt(blockHeight, STAMP_HEIGHTS.BTC_SRC101_GENESIS_BLOCK)) {
      const src101: ParsedSrc101 = {
        type: DigitalArtifactType.Src101,
        uniqueId: `${DigitalArtifactType.Src101}-${txid}`,
        transactionId: txid,
        getContent: () => content,
        blockHeight,
      };
      return src101;
    }

    return null;
  }

  /**
   * Parses the JSON file of a Counterparty stamp issuance. Tries protocol
   * routing first, falls back to a Stamp artifact if the JSON isn't a known
   * protocol.
   */
  private static parseJsonStamp(
    txid: string,
    fileData: Uint8Array,
    blockHeight: number | undefined,
    keyburn: boolean
  ): ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | ParsedStamp {

    const text = new TextDecoder().decode(fileData);

    // Try protocol routing (SRC-20, SRC-721, SRC-101)
    const routed = StampParserService.routeByProtocol(txid, text, blockHeight, { counterpartyIssuance: true, keyburn });
    if (routed) {
      return routed;
    }

    // JSON but not a known stamp protocol (or invalid JSON) -- treat as Stamp
    return StampParserService.createStamp(txid, fileData, 'application/json');
  }

  /**
   * Factory for SRC-20/SRC-721 artifacts (both share the same shape).
   */
  private static createProtocolArtifact(
    type: DigitalArtifactType,
    txid: string,
    content: string
  ): ParsedSrc20 | ParsedSrc721 {
    return {
      type,
      uniqueId: `${type}-${txid}`,
      transactionId: txid,
      getContent: () => content,
    };
  }

  private static createStamp(
    txid: string,
    fileData: Uint8Array,
    contentType: string
  ): ParsedStamp {
    return {
      type: DigitalArtifactType.Stamp,
      uniqueId: `${DigitalArtifactType.Stamp}-${txid}`,
      transactionId: txid,
      contentType,
      getDataRaw: () => fileData,
      getContent: () => new TextDecoder().decode(fileData),
      getDataUri: () => bytesToDataUri(fileData, contentType),
    };
  }
}
