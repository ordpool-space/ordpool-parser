import { DigitalArtifact } from './digital-artifact';
import { StampClassification } from '../stamp/stamp-classification';

/**
 * A Stamp -- NFT image stored on Bitcoin L1.
 *
 * Stamps encode images (PNG, GIF, SVG, WebP, HTML) directly in Bitcoin
 * transaction outputs. Two encoding methods exist:
 *
 * 1. Pre-OLGA (block 779,652+): Counterparty issuance with STAMP:<base64> in the
 *    description field. Detected by the Counterparty parser as an issuance.
 *
 * 2. OLGA / P2WSH (block 833,000+): Raw file bytes split across P2WSH outputs.
 *    Each output's 32-byte "hash" is actually a data chunk. Concatenate all chunks,
 *    skip 2-byte big-endian length prefix, get the raw file.
 */
export interface ParsedStamp extends DigitalArtifact {

  /**
   * The MIME type stampchain records (`stamp_mimetype`, e.g. 'image/png',
   * 'image/svg+xml', 'text/html', 'text/plain'), detected as stampchain does
   * (src/stamp/stamp-mime.ts). 'application/octet-stream' for a BMN file,
   * where stampchain records none.
   */
  contentType: string;

  /**
   * The file suffix stampchain derives from the MIME type (`file_suffix`):
   * the MIME subtype, 'svg' for SVG, 'js' for JavaScript, 'bmn' for a BMN
   * file, 'json' for JSON. A suffix in INVALID_BTC_STAMP_SUFFIX makes the
   * stamp cursed. Null for a classic stamp whose description base64 does not
   * decode: stampchain records it without a file (`handle_unknown_type`).
   */
  fileSuffix: string | null;

  /**
   * The Counterparty asset of the issuance (`cpid`): `A<id>` for a numeric
   * asset, the base-26 name for a named one. An issuance whose asset id is
   * out of range is invalid and yields no stamp.
   */
  cpid: string;

  /**
   * How stampchain numbers this stamp, decided from the transaction alone:
   * 'stamp', 'cursed' or 'posh' (cursed on a named asset). Null for a zlib
   * payload, which the parser does not decode.
   *
   * Index state is not considered: whether Counterparty accepted the
   * issuance, a reissue of an asset that already carries a stamp (stampchain
   * drops it), and the subasset name of a numeric asset.
   */
  classification: StampClassification | null;

  /**
   * The raw file bytes.
   */
  getDataRaw: () => Uint8Array;

  /**
   * The file as a UTF-8 string (useful for SVG and HTML).
   */
  getContent: () => string;

  /**
   * Base64-encoded data URI for embedding in HTML (e.g., data:image/png;base64,...).
   */
  getDataUri: () => string;
}
