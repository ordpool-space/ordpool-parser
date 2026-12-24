# ord-envelope mapping: ord against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

| What | Version |
|---|---|
| ord as built for our regtest and our ord instance | cat21-ord `e8e1fa71ea6ba793bef92dc2f16fb12af095afe0` (0.29.2-48, branch `index-cat21`) |
| ord upstream 0.29.2 | `5df8612aaa25223a1cca9254a2d03ef99e9b9c2b`; `git diff 0.29.2 e8e1fa71 -- src/inscriptions src/properties.rs` is empty, so these rows hold for upstream ord too |
| minicbor / minicbor-derive (properties) | 2.3.1 / 0.19.5 |

Rows cover the decode side in this repo. The encode side lives in ordpool-sdk, the `/content` and `/preview` routes in the ordpool backend.

Variants: `decode` is `InscriptionParserService`; `preview` is `InscriptionPreviewService`. The parser has no network branch for these rows.

Deliberate deviations: the properties edge cases (CMP-04, PRP-03, PRP-06, PRP-08, PRP-09, PRP-12). No mainnet inscription is known to hit any of them; each is pinned at the properties helper. A census over mainnet properties would decide whether one needs a fix.

Not yet transcribed: the rows of the source mapping (ENV-*, FLD-*, CMP-*, PRP-*) that report no deviation. They join this table with their contract tests.

## Rows

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| FLD-02 | Body = concatenation of every push after the separator; `None` when there is no separator (envelope.rs:67-73); JSON `content_length` null, `/content` 404 for None | `None / Some(empty) / Some(bytes)` | `hasBody`, `contentSize` (src/inscription/inscription-parser.service.ts extractFields, extractInscriptionData) | decode | match | B-02 | `src/mapping/ord-envelope.contract.spec.ts` |
| FLD-08 | Delegate: FIRST delegate field only, malformed first value means no delegate (tag.rs:77-90, inscription.rs:267-269) | `first field` | `getDelegate()`; `getDelegates()` lists every decodable value (src/inscription/inscription-parser.service.ts) | decode | match | B-03 | `src/mapping/ord-envelope.contract.spec.ts` |
| FLD-10 | Content encoding `HeaderValue::from_str(str::from_utf8(..).unwrap_or_default()).ok()` (inscription.rs:263-265): invalid UTF-8 gives Some(""), `/content` 406 (r.rs:330-351); a control character other than the tab is no header value (http 1.4.0 `is_valid`) and gives None, the body is served raw | `invalid UTF-8 -> ""` | `getContentEncoding()`, `readContentEncoding` (src/inscription/inscription-parser.service.ts, inscription-parser.service.helper.ts); `getDecodedContent` treats "" as uncompressed | decode | match | C-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| FLD-10b | /preview hands `Media::Iframe` (image/svg+xml, text/html, text/html;charset=utf-8, with a body) to `content_response` (server.rs:2259-2265), which checks the encoding (406) before the body and never decodes for the preview (r.rs:283-358); /content serves every inscription that way (r.rs:232-281) | `Iframe -> content_response before decode` | `rendersDirectly` and `getPreview` (src/inscription/inscription-preview.service.ts) | preview | match | B-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| FLD-25 | Preview by EXACT content type from `Media::TABLE` (media.rs:71-112); no body -> `Media::Unknown` (inscription.rs:235-238) | `Media::TABLE + no body = Unknown` | `getPreviewKind`, `PREVIEW_TABLE` (src/inscription/inscription-preview.service.ts); extra `application/javascript` -> text | decode, preview | match | B-04 | `src/mapping/ord-envelope.contract.spec.ts` |
| CMP-04 | Properties: `property_encoding` must equal `br` bytes, else no properties; brotli cap min(len*30, 4000000) (inscription.rs:346-383) | `br only` | `parseProperties` decodes any encoding through `getDecodedContent` (gzip, empty = raw), 1 MiB cap, no 30:1 ratio (src/inscription/inscription-parser.service.properties.helper.ts) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| PRP-03 | Map keys read with `i64()`, a non-i64 key is an error (minicbor-derive 0.19.5 decode.rs:425-441) | `i64 keys` | `assertIntegerKeys` accepts any number or bigint (properties.helper.ts) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| PRP-06 | `Item.index: Option<u32>`, CBOR null is None (properties.rs:34-36; minicbor decode.rs:130-135) | `u32 or null` | index must be a non-negative integer; null drops the properties, > u32 accepted (properties.helper.ts) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| PRP-08 | `Traits`: definite map only, duplicate name is an error (properties.rs:220-243) | `definite map` | indefinite map accepted, duplicate name rejected (properties.helper.ts decodeTraits) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| PRP-09 | `Trait`: Bool, Int (i64), Null, definite String; floats and tags error (properties.rs:159-198) | `bool, i64, null, string` | whole-numbered float accepted as integer, tagged values unwrapped (properties.helper.ts decodeTraits) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| PRP-12 | Repeated struct key: the later value wins (minicbor-derive 0.19.5 decode.rs:353-386) | `last wins` | the CBOR reader throws on a repeated map key, the properties are dropped (src/lib/cbor.ts) | decode | deliberate | D-01 | `src/mapping/ord-envelope.contract.spec.ts` |
| KEY-01 | ord has no reserved keys, a map key of metadata (ciborium) or a trait name of properties (minicbor, properties.rs) is plain data | `no reserved key` | metadata or properties that hold `__proto__`, a `prototype` inside `constructor` or a key beginning with `$serde_json::private::` are not read (`hasReservedKeyInValue`, src/lib/reserved-keys.ts); the inscription and its body stay | decode | deliberate | - | `src/mapping/ord-envelope.contract.spec.ts` |
