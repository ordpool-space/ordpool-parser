import { bytesToDataUri } from '../lib/conversions';
import { assertEsploraShape } from '../lib/transaction-shape';
import { DigitalArtifactType } from '../types/digital-artifact';
import { OnParseError } from '../types/parser-options';
import { ParsedSrc20 } from '../types/parsed-src20';
import { ParsedSrc721 } from '../types/parsed-src721';
import { ParsedSrc101 } from '../types/parsed-src101';
import { ParsedStamp } from '../types/parsed-stamp';
import { CounterpartyParserService } from '../counterparty/counterparty-parser.service';
import { decryptStampMultisig, extractSrcOlgaData, isActiveAt, readCpIssuanceOutputs, STAMP_HEIGHTS } from './stamp-parser.service.helper';
import { classifyStamp, counterpartyAssetName, StampClassification } from './stamp-classification';
import { CounterpartyIssuance, decodeCounterpartyIssuance } from './counterparty-issuance';
import { decodeStampBase64, parseBase64FromDescription } from './stamp-description';
import { detectStampFileType, pythonJsonLoads, pythonStrip, pythonUtf8Decode } from './stamp-mime';

/**
 * Unified parser for the Bitcoin Stamps ecosystem, following the reference
 * indexer stampchain-io/btc_stamps (see docs/parser-protocols-mapping.md).
 *
 * Two kinds of transactions:
 * 1. A Counterparty stamp issuance: an issuance whose description holds
 *    `stamp:`, from block 779,652. From block 833,000 an issuance with P2WSH
 *    outputs carries its file there (OLGA: every P2WSH output and every
 *    multisig data key, no `stamp:` prefix); otherwise the file is the base64
 *    after `stamp:` in the description (the classic stamp). Files, HTML and
 *    Counterparty SRC JSON come only from this path.
 * 2. Any other transaction: SRC-20, SRC-721 and SRC-101 JSON, via OLGA
 *    (P2WSH after the first output, from block 865,000, `stamp:` required) or,
 *    when no such P2WSH output exists, via ARC4 multisig with a key burn.
 *    Anything else in these paths is not a stamp.
 *
 * Stamps carry stampchain's MIME type, file suffix and cursed/POSH
 * classification, decided from the transaction (src/stamp/stamp-mime.ts,
 * src/stamp/stamp-classification.ts). Whether Counterparty accepted the
 * issuance, reissues and subasset names are index state and not decided here.
 */
/** `SUPPORTED_SUB_PROTOCOLS` (config.py:451). */
const SUPPORTED_SUB_PROTOCOLS = ['SRC-721', 'SRC-20', 'SRC-101'];

/** MIME types in the description that keep JSON from being processed as SRC-721 (models.py:559). */
const SRC721_EXCLUDED_DESCRIPTION_MIME_TYPES = ['text/html', 'image/svg+xml'];

/** What a Counterparty stamp issuance contributes besides its file. */
interface IssuanceContext {
  txid: string;
  blockHeight: number | undefined;
  /** The issuance's asset name (`cpid`). */
  cpid: string;
  /** The issued quantity (`supply`, models.py:505-512). */
  quantity: bigint;
  /** A burnkey multisig output (`keyburn`). */
  keyburn: boolean;
  /** An OP_RETURN output; false when the file comes from OLGA (models.py:598). */
  isOpReturn: boolean;
  /** The file comes from P2WSH outputs (`p2wsh_data` from block 833,000). */
  olga: boolean;
  /** The MIME type written before `;` in the description (`stamp_mimetype` from `get_src_or_img_from_data`). */
  descriptionMimeType: string | null;
}

export class StampParserService {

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

      const issuance = StampParserService.counterpartyStampIssuance(transaction, blockHeight);
      if (issuance) {
        return StampParserService.parseIssuance(transaction, issuance.decoded, issuance.description, blockHeight);
      }

      // OLGA (P2WSH) SRC data. When such outputs exist the multisig path is
      // never tried, even if the OLGA data is invalid.
      const olga = extractSrcOlgaData(transaction.vout, blockHeight);
      if (olga.present) {
        return olga.data
          ? StampParserService.routeByProtocol(transaction.txid, new TextDecoder().decode(olga.data), blockHeight)
          : null;
      }

      // ARC4 multisig
      if (!isActiveAt(blockHeight, STAMP_HEIGHTS.BTC_SRC20_GENESIS_BLOCK)) {
        return null;
      }
      const content = decryptStampMultisig(transaction);
      if (content) {
        return StampParserService.routeByProtocol(transaction.txid, content, blockHeight);
      }

      return null;
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * The Counterparty stamp issuance of a transaction: an issuance (asset or
   * subasset) whose decoded description, stripped, holds `stamp:` in any case
   * (fetch_utils.py `parse_issuance_from_transaction`, :1658-1726). The
   * description is decoded as counterparty-core does (counterparty-issuance.ts).
   * An issuance whose asset id has no name is invalid in Counterparty ("bad
   * asset name", issuance.py:839-840) and is no stamp issuance.
   */
  private static counterpartyStampIssuance(
    transaction: Parameters<typeof CounterpartyParserService.parse>[0],
    blockHeight: number | undefined
  ): { decoded: CounterpartyIssuance & { cpid: string }, description: string } | null {
    const counterparty = CounterpartyParserService.parse(transaction);
    if (!counterparty || (counterparty.messageType !== 'issuance' && counterparty.messageType !== 'issuance_subasset')) {
      return null;
    }
    const decoded = decodeCounterpartyIssuance(counterparty.getMessageData(), counterparty.messageTypeId, blockHeight);
    if (!decoded) {
      return null;
    }
    const cpid = counterpartyAssetName(decoded.assetId);
    if (cpid === null) {
      return null;
    }
    const description = pythonStrip(decoded.description ?? '');
    return description.toLowerCase().includes('stamp:') ? { decoded: { ...decoded, cpid }, description } : null;
  }

  /**
   * A Counterparty stamp issuance, from block 779,652 (`CP_STAMP_GENESIS_BLOCK`):
   * `determine_stamp_data_type` (models.py:629-636) takes the OLGA file from
   * block 833,000 when the issuance has P2WSH outputs, otherwise the base64
   * after `stamp:` in the description (`get_src_or_img_from_data`,
   * stamp.py:233-268, `decode_base64`, :148-214). A description whose base64
   * does not decode is still a stamp, without a file (`handle_unknown_type`,
   * :469-472).
   */
  private static parseIssuance(
    transaction: { txid: string, vout: { scriptpubkey: string }[] },
    issuance: CounterpartyIssuance & { cpid: string },
    description: string,
    blockHeight: number | undefined
  ): ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | ParsedStamp | null {
    if (!isActiveAt(blockHeight, STAMP_HEIGHTS.CP_STAMP_GENESIS_BLOCK)) {
      return null;
    }
    const outputs = readCpIssuanceOutputs(transaction.vout);
    if (!outputs) {
      return null;
    }
    const { base64, mimeType } = parseBase64FromDescription(description);
    const olga = outputs.olga !== null && isActiveAt(blockHeight, STAMP_HEIGHTS.CP_P2WSH_FEAT_BLOCK_START);
    const context: IssuanceContext = {
      txid: transaction.txid,
      blockHeight,
      cpid: issuance.cpid,
      quantity: issuance.quantity,
      keyburn: outputs.keyburn,
      isOpReturn: olga ? false : outputs.isOpReturn,
      olga,
      descriptionMimeType: mimeType,
    };

    // An empty OLGA file re-encodes to '' and fails `check_valid_base64_string`
    const file = olga
      ? (outputs.olga && outputs.olga.length > 0 ? outputs.olga : null)
      : decodeStampBase64(base64, blockHeight);
    if (file === null) {
      return StampParserService.createStamp(new Uint8Array(0), { mimeType: null, fileSuffix: null }, context, false);
    }
    return StampParserService.parseIssuanceFile(file, context);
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
   * Routes the JSON of an SRC transaction (no Counterparty issuance) to its
   * protocol, with the per-protocol rules of models.py (b6366fd); both SRC
   * paths imply a key burn (the OLGA path sets it, transaction_utils.py:552):
   * - SRC-20 (`valid_src20`: `is_src20 and not cpid`);
   * - SRC-721 from block 792,370 (`valid_src721`);
   * - SRC-101 from block 870,652 (`valid_src101`, `is_src101`).
   */
  private static routeByProtocol(
    txid: string,
    content: string,
    blockHeight: number | undefined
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

    if (protocol === 'src-20') {
      return StampParserService.createProtocolArtifact(DigitalArtifactType.Src20, txid, content);
    }
    if (protocol === 'src-721' && isActiveAt(blockHeight, STAMP_HEIGHTS.CP_SRC721_GENESIS_BLOCK)) {
      return StampParserService.createProtocolArtifact(DigitalArtifactType.Src721, txid, content);
    }
    if (protocol === 'src-101' && isActiveAt(blockHeight, STAMP_HEIGHTS.BTC_SRC101_GENESIS_BLOCK)) {
      return StampParserService.createSrc101(txid, content, blockHeight);
    }
    return null;
  }

  /**
   * Reads the file of a Counterparty stamp issuance as
   * StampData.check_decoded_data_fetch_ident_mime does (models.py:441-499):
   * - valid UTF-8 that is a JSON object or array once stripped
   *   (`is_valid_json_object_or_array`) is read as JSON
   *   (`decode_and_reformat_src_string`, :330-349): an SRC protocol in `p`
   *   sets the ident (`routeIssuanceJson`), any other JSON object is a stamp
   *   with an unknown ident;
   * - everything else is a file stamp typed by `update_file_suffix_and_mime_type`.
   *
   * The JSON branch raises in stampchain for content `json.loads` rejects
   * unstripped (a ValueError, which stamp.py:48 turns into "no stamp"), for a
   * JSON array (`.items()` on a list) and for a `p` that is truthy but not a
   * string (`.upper()`); each of these is no stamp here.
   */
  private static parseIssuanceFile(file: Uint8Array, context: IssuanceContext): ParsedSrc20 | ParsedSrc721 | ParsedSrc101 | ParsedStamp | null {
    const text = pythonUtf8Decode(file);
    if (text !== null && StampParserService.isValidJsonObjectOrArray(text)) {
      const loaded = pythonJsonLoads(text);
      if (!loaded.ok || Array.isArray(loaded.value) || typeof loaded.value !== 'object' || loaded.value === null) {
        return null;
      }
      // Keys are lowercased, a later key wins (models.py:338).
      let protocol: unknown = undefined;
      for (const [key, value] of Object.entries(loaded.value as Record<string, unknown>)) {
        if (key.toLowerCase() === 'p') {
          protocol = value;
        }
      }
      if (protocol && typeof protocol !== 'string') {
        return null;
      }
      if (typeof protocol === 'string' && protocol && SUPPORTED_SUB_PROTOCOLS.includes(protocol.toUpperCase())) {
        return StampParserService.routeIssuanceJson(protocol.toUpperCase(), file, context);
      }
      return StampParserService.createStamp(file, { mimeType: 'application/json', fileSuffix: 'json' }, context, false);
    }

    return StampParserService.createStamp(file, detectStampFileType(file, context.blockHeight), context, true);
  }

  /**
   * SRC JSON inside a Counterparty stamp issuance, by the rules of
   * `validate_and_process_stamp_data` (models.py:638-659):
   * - SRC-20 (`valid_cp_src20`, :538-545): key burn, an `A` asset, below block
   *   796,000 and quantity 0; the SRC-20 operation counts.
   * - SRC-721 (`valid_src721`, :555-566; `process_src721`, :694-713): from
   *   block 792,370, the description's MIME type is not HTML or SVG, key burn
   *   or OLGA, quantity at most 1. The stamp then gets suffix `svg` and is
   *   classified; only a regular stamp is a valid SRC-721.
   *
   * Otherwise, SRC-101 included, the JSON is a stamp with a known ident and
   * suffix `json`, which is cursed. stampchain also runs an SRC-101 issuance
   * with a key burn from block 870,652 as an SRC-101 operation
   * (`valid_cp_src101`, :547-548, :568-572); no mainnet transaction of that
   * shape exists, so it is not reported as SRC-101 here.
   */
  private static routeIssuanceJson(
    ident: string,
    file: Uint8Array,
    context: IssuanceContext
  ): ParsedSrc20 | ParsedSrc721 | ParsedStamp {
    const content = new TextDecoder().decode(file);
    const { txid, blockHeight, cpid, quantity, keyburn } = context;

    if (ident === 'SRC-20' && keyburn && cpid.startsWith('A') && blockHeight !== undefined &&
        blockHeight < STAMP_HEIGHTS.CP_SRC20_END_BLOCK && quantity === 0n) {
      return StampParserService.createProtocolArtifact(DigitalArtifactType.Src20, txid, content);
    }

    if (ident === 'SRC-721' && isActiveAt(blockHeight, STAMP_HEIGHTS.CP_SRC721_GENESIS_BLOCK) &&
        !SRC721_EXCLUDED_DESCRIPTION_MIME_TYPES.includes(context.descriptionMimeType ?? '') &&
        (keyburn || context.olga) && quantity <= 1n) {
      const svgType = { mimeType: 'application/json', fileSuffix: 'svg' };
      const classification = classifyStamp(cpid, true, svgType.fileSuffix, context.isOpReturn);
      return classification === 'stamp'
        ? StampParserService.createProtocolArtifact(DigitalArtifactType.Src721, txid, content)
        : StampParserService.createStamp(file, svgType, context, true);
    }

    return StampParserService.createStamp(file, { mimeType: 'application/json', fileSuffix: 'json' }, context, true);
  }

  /**
   * `is_valid_json_object_or_array` (models.py:142-150): stripped of Python
   * whitespace, `{...}` or `[...]` that Python's `json.loads` accepts.
   */
  private static isValidJsonObjectOrArray(text: string): boolean {
    const stripped = pythonStrip(text);
    const object = stripped.startsWith('{') && stripped.endsWith('}');
    const array = stripped.startsWith('[') && stripped.endsWith(']');
    return (object || array) && pythonJsonLoads(stripped).ok;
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

  private static createSrc101(txid: string, content: string, blockHeight: number | undefined): ParsedSrc101 {
    return {
      type: DigitalArtifactType.Src101,
      uniqueId: `${DigitalArtifactType.Src101}-${txid}`,
      transactionId: txid,
      getContent: () => content,
      blockHeight,
    };
  }

  /**
   * A stamp artifact. `identKnown` is stampchain's `ident != "UNKNOWN"`: true
   * for a file and for SRC JSON, false for any other JSON object and for a
   * stamp without a file.
   */
  private static createStamp(
    fileData: Uint8Array,
    fileType: { mimeType: string | null, fileSuffix: string | null },
    context: IssuanceContext,
    identKnown: boolean
  ): ParsedStamp {
    const contentType = fileType.mimeType ?? 'application/octet-stream';
    const classification: StampClassification | null = classifyStamp(context.cpid, identKnown, fileType.fileSuffix, context.isOpReturn);
    return {
      type: DigitalArtifactType.Stamp,
      uniqueId: `${DigitalArtifactType.Stamp}-${context.txid}`,
      transactionId: context.txid,
      contentType,
      fileSuffix: fileType.fileSuffix,
      cpid: context.cpid,
      classification,
      getDataRaw: () => fileData,
      getContent: () => new TextDecoder().decode(fileData),
      getDataUri: () => bytesToDataUri(fileData, contentType),
    };
  }
}
