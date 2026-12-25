import { DigitalArtifact } from "./digital-artifact";

/**
 * A single item in a gallery. References another inscription by ID,
 * with optional title and traits.
 */
export interface GalleryItem {
  inscriptionId: string;
  title?: string;
  /**
   * Ordered [name, value] pairs, in the creator's byte order (as ord renders
   * them). NOT a keyed object -- a plain object would reorder integer-like
   * names ("10" ahead of "zeta") and lose that order.
   */
  traits?: Array<[string, boolean | number | bigint | string | null]>;
}

/**
 * Structured properties from an inscription's tag 17 field.
 * Contains gallery items (a curated list of inscription IDs) and
 * inscription-level attributes (title, traits).
 *
 * Galleries are permissionless — anyone can create a gallery referencing
 * any inscriptions. Inclusion in a gallery does not imply provenance.
 *
 * see https://docs.ordinals.com/inscriptions/properties.html
 */
export interface InscriptionProperties {
  gallery: GalleryItem[];
  title?: string;
  /** Ordered [name, value] pairs, in the creator's byte order (see GalleryItem). */
  traits?: Array<[string, boolean | number | bigint | string | null]>;
}

export interface ParsedInscription extends DigitalArtifact {

  inscriptionId: string;

  /**
   * Delegates do not need a contentType, the parser will return undefined
   */
  contentType: string | undefined;

  /**
   * The envelope's fields, in the order they appear.
   *
   * `tag` is the field key when the key is a SINGLE byte, which is how every
   * tag the protocol defines is written, and -1 for any other key. ord stores
   * fields under their raw key bytes (`BTreeMap<&[u8], ..>` in envelope.rs), so
   * a key of `[1, 0]` is not the content type and a key of `[2, 0]` is not the
   * pointer. `tagBytes` carries the key as it was pushed.
   */
  fields: { tag: number; tagBytes: Uint8Array; value: Uint8Array }[];

  /**
   * Data as UTF-8 encoded string (not intended for binary content like images or videos)
   * If the data was compressed (brotli or gzip), it is already decompressed here.
   */
  getContent: () => Promise<string>; // returns an empty string if no data is available

  /**
   * The data, base64 encoded
   * If the data was compressed (brotli or gzip), it is already decompressed here.
   */
  getData: () => Promise<string>;

  /**
   * The raw Base64 encoded data as an URI that can be displayed in an iframe
   * If the data was compressed (brotli or gzip), it is already decompressed here.
   */
  getDataUri: () => Promise<string>;

  /**
   * The raw data, no changes made
   * If the data was compressed (brotli or gzip), it is NOT decompressed here.
   */
  getDataRaw: () => Uint8Array;

  /**
   * Get Pointer, from tag 2
   * see pointer docs: https://docs.ordinals.com/inscriptions/pointer.html
   */
  getPointer: () => number | undefined;

  /**
   * Get Parent inscription(s), from tag 3, as the inscription claims them
   * (malformed ids are left out). The claim is not verified: anyone can write
   * any inscription id into this field. ord accepts a parent only if that
   * inscription is spent or created in the same reveal transaction, which
   * needs an inscription index and cannot be decided here. Show a parent as
   * confirmed only when ord lists it.
   * see provenance docs: https://docs.ordinals.com/inscriptions/provenance.html
   */
  getParents: () => string[];

  /**
   * Get Metadata, from tag 5. CBOR-decoded; returns whatever shape the
   * inscriber encoded -- could be a string, number, array, object, or
   * undefined if no metadata field exists. Callers must narrow before use.
   * see metadata docs: https://docs.ordinals.com/inscriptions/metadata.html
   */
  getMetadata: () => unknown;

  /**
   * Get Metaprotocol, from tag 7
   */
  getMetaprotocol: () => string | undefined;

  /**
   * Get Note, from tag 15 (`Tag::Note` in ord). Free-form string attached
   * to the inscription. The reference indexer stores it but does not
   * display it; we expose it so explorers can surface it on inscription
   * detail pages.
   */
  getNote: () => string | undefined;

  /**
   * Get Content encoding, from tag 9
   */
  getContentEncoding: () => string | undefined;

  /**
   * The delegate as ord resolves it: the FIRST delegate field (tag 11) decoded
   * as an inscription id, or undefined when there is no delegate field or the
   * first one is malformed. A later delegate field is never read, matching ord
   * (tag.rs:77-90, inscription.rs:267-269).
   * see delegate docs: https://docs.ordinals.com/inscriptions/delegate.html
   */
  getDelegate: () => string | undefined;

  /**
   * Every delegate field (tag 11) that decodes to an inscription id, in field
   * order. ord itself uses only the first field; see getDelegate().
   * see delegate docs: https://docs.ordinals.com/inscriptions/delegate.html
   * see delegate docs: https://docs.ordinals.com/inscriptions/delegate.html
   */
  getDelegates: () => string[];

  /**
   * Get Rune commitment, from tag 13.
   * Returns the raw commitment bytes (the rune's u128 value as little-endian
   * bytes with trailing zeros stripped). This links the inscription to a rune
   * etching — the etching transaction must spend this inscription's UTXO.
   *
   * Note: tag 13 is only one way to commit to a rune. The rune protocol also
   * accepts bare tapscript pushes (no inscription needed). For the full
   * commitment search, see findCommitment() in the rune parser.
   */
  getRune: () => Uint8Array | undefined;

  /**
   * Get Properties, from tag 17 (with optional decompression via tag 19)
   * Supports brotli ("br") and gzip ("gzip") compression.
   * Contains gallery items and structured attributes.
   * see https://docs.ordinals.com/inscriptions/properties.html
   */
  getProperties: () => Promise<InscriptionProperties | undefined>;

  /**
   * Whether the envelope has a body. ord's body is `Option<Vec<u8>>`: `None`
   * when the envelope has no field/body separator (an empty push in a tag
   * position), `Some(bytes)` otherwise, and `Some(empty)` when the separator is
   * followed by no data (envelope.rs, `ParsedEnvelope::from`). `contentSize` is
   * 0 in both of the latter two cases, so this flag tells them apart: ord's
   * JSON `content_length` is null and `/content` answers 404 exactly when
   * `hasBody` is false.
   */
  hasBody: boolean;

  /**
   * The size in bytes of the envelope including the entire script
   */
  envelopeSize: number;

  /**
   * The size in bytes of the content (the body of the inscription).
   * For compressed content, the unpacked size is not taken into account,
   * only the size that was actually saved is considered.
   */
  contentSize: number;
}
