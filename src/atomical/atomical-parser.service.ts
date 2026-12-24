import { CBOR } from '../lib/cbor';
import { bytesToBase64, bytesToDataUri, bytesToUnicodeString } from '../lib/conversions';
import { hasReservedKeyInValue } from '../lib/reserved-keys';
import { assertEsploraShape, someVinWitness } from '../lib/transaction-shape';
import { DigitalArtifactType } from "../types/digital-artifact";
import { AtomicalFile, ParsedAtomical } from "../types/parsed-atomical";
import { OnParseError } from '../types/parser-options';
import { AtomicalEnvelope, extractAtomicalEnvelopeFromWitness, hasAtomical } from "./atomical-parser.service.helper";

/**
 * Guess content type from a filename. Used when the CBOR payload stores raw
 * binary data directly (no $ct wrapper).
 */
function guessContentType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'svg': return 'image/svg+xml';
    case 'webp': return 'image/webp';
    case 'json': return 'application/json';
    case 'txt': return 'text/plain';
    case 'html': return 'text/html';
    default: return 'application/octet-stream';
  }
}

/**
 * Builds an AtomicalFile with content access methods.
 */
function buildFile(name: string, contentType: string, data: Uint8Array): AtomicalFile {
  return {
    name,
    contentType,
    data,
    getContent: () => bytesToUnicodeString(data),
    getData: () => bytesToBase64(data),
    getDataUri: () => bytesToDataUri(data, contentType),
  };
}

/** `ATOMICALS_ACTIVATION_HEIGHT` mainnet (atomicals-electrumx coins.py:692). */
export const ATOMICALS_ACTIVATION_HEIGHT = 808_080;

/**
 * Decodes an atomical payload. The envelope MUST decode to a CBOR map;
 * anything else (array, primitive, raw bytes, invalid CBOR) yields null,
 * and so does a map with a reserved key.
 *
 * strictUtf8: atomicals-electrumx decodes with cbor2, which raises
 * CBORDecodeError on invalid UTF-8; its caller catches with a bare
 * `except` and SKIPS the tx input (util_atomicals.py:1308).
 */
function decodeAtomicalPayload(payload: Uint8Array, onError?: OnParseError): Record<string, unknown> | null {
  try {
    const raw: unknown = CBOR.decodeFirst(payload, undefined, undefined, true);
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && !ArrayBuffer.isView(raw) && !hasReservedKeyInValue(raw)) {
      return raw as Record<string, unknown>;
    }
    return null;
  } catch (e) {
    onError?.(e);
    return null;
  }
}

/**
 * Extracts Atomicals from a Bitcoin transaction.
 * Detects the atomical envelope marker, extracts the operation type,
 * and provides lazy access to the CBOR payload.
 */
export class AtomicalParserService {

  /**
   * Parses a transaction and returns a ParsedAtomical if an atomical envelope is found.
   * Extracts the operation type and decodes the CBOR payload up front, because
   * the payload decides which input carries the atomical.
   *
   * Input selection follows the reference indexer
   * (`parse_protocols_operations_from_witness_array`, util_atomicals.py:1295-1352):
   * inputs are tried in order, and an input whose non-empty payload does not
   * CBOR-decode to a map is skipped in favour of the next one. Reporting an
   * atomical for such an input would count an artifact the reference does
   * not, and those counts reach ordpool_stats. An EMPTY payload is not an
   * error there: the decode is skipped and the operation stands.
   *
   * Not replicated: the reference also skips an input whose `meta`, `args`,
   * `ctx` or `init` is not a whitelisted dict (`is_sanitized_dict_whitelist_only`).
   * That rule needs its own on-chain evidence, and the helper has a quirk
   * worth matching deliberately rather than by accident (it returns on the
   * FIRST nested dict instead of checking every key).
   *
   * Height: the reference parses witnesses only from `ATOMICALS_ACTIVATION_HEIGHT`
   * 808080 (coins.py:692, block_processor.py:3646). A tx confirmed below it
   * has no atomical; an unconfirmed tx confirms above it.
   */
  static parse(transaction: {
    txid: string,
    vin: { witness?: string[] }[],
    status?: { block_height?: number },
  }, onError?: OnParseError): ParsedAtomical | null {

    // Outside try/catch — see InscriptionParserService.parse for rationale.
    assertEsploraShape(transaction, 'AtomicalParserService.parse');

    const blockHeight = transaction.status?.block_height;
    if (blockHeight !== undefined && blockHeight < ATOMICALS_ACTIVATION_HEIGHT) {
      return null;
    }

    try {
      let envelope: AtomicalEnvelope | null = null;
      let decodedPayload: Record<string, unknown> | null = null;
      for (const vin of transaction.vin) {
        if (!vin.witness) {
          continue;
        }
        const candidate = extractAtomicalEnvelopeFromWitness(vin.witness);
        if (candidate === null) {
          continue;
        }
        if (candidate.payload.length === 0) {
          envelope = candidate;
          break;
        }
        const decoded = decodeAtomicalPayload(candidate.payload, onError);
        if (decoded !== null) {
          envelope = candidate;
          decodedPayload = decoded;
          break;
        }
      }

      if (!envelope) {
        return null;
      }

      const payloadRaw = envelope.payload;
      let cachedFiles: AtomicalFile[] | null = null;
      const decodePayload = (): Record<string, unknown> | null => decodedPayload;

      return {
        type: DigitalArtifactType.Atomical,
        uniqueId: `${DigitalArtifactType.Atomical}-${transaction.txid}`,
        transactionId: transaction.txid,
        operation: envelope.operation,

        getPayloadRaw: (): Uint8Array => {
          return payloadRaw;
        },

        getArgs: (): Record<string, unknown> | null => {
          const payload = decodePayload();
          if (!payload) return null;
          const args = payload['args'];
          // 'args' must itself be a CBOR map -- reject arrays/primitives/binary
          if (args && typeof args === 'object' && !Array.isArray(args) && !ArrayBuffer.isView(args)) {
            return args as Record<string, unknown>;
          }
          return null;
        },

        getFiles: (): AtomicalFile[] => {
          if (cachedFiles) {
            return cachedFiles;
          }

          const payload = decodePayload();
          if (!payload) {
            cachedFiles = [];
            return cachedFiles;
          }

          const files: AtomicalFile[] = [];
          for (const key of Object.keys(payload)) {
            if (key === 'args') {
              continue;
            }
            const entry: unknown = payload[key];

            // Format 1: {$ct: "image/png", $b: <binary>} — used by prepareFilesData (old path)
            if (entry && typeof entry === 'object' && !ArrayBuffer.isView(entry) && !Array.isArray(entry)) {
              const wrapper = entry as Record<string, unknown>;
              const ct = wrapper.$ct;
              const b = wrapper.$b;
              if (typeof ct === 'string' && ArrayBuffer.isView(b)) {
                files.push(buildFile(
                  key,
                  ct,
                  new Uint8Array(b.buffer, b.byteOffset, b.byteLength),
                ));
                continue;
              }
            }

            // Format 2: raw binary directly — used by prepareFilesDataAsObject (newer path)
            if (ArrayBuffer.isView(entry)) {
              files.push(buildFile(
                key,
                guessContentType(key),
                new Uint8Array(entry.buffer, entry.byteOffset, entry.byteLength),
              ));
            }
          }
          cachedFiles = files;
          return files;
        },
      };
    } catch (ex) {
      onError?.(ex);
      return null;
    }
  }

  /**
   * Super quick check, that returns true if an atomicalMark is found.
   * @param transaction any bitcoin transaction
   * @returns True if an atomicalMark is found.
   */
  static hasAtomical(transaction: {
    vin: { witness?: string[] }[]
  }): boolean {
    return someVinWitness(transaction, hasAtomical);
  }
}
