# Parser protocols mapping: stampchain, counterparty-core, atomicals-electrumx, alkanes-rs, labitbu, OPI, python-opentimestamps, bitfeed against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

| Source | Repo | SHA |
|---|---|---|
| Stamps, SRC-20, SRC-721, SRC-101 | stampchain-io/btc_stamps | `b6366fd2198667884d7b5946d6979b1132c79607` |
| Counterparty | CounterpartyXCP/counterparty-core | `1cad18a5843bdbb58070060deaf293ef8c7b92fe` |
| Atomicals | atomicals/atomicals-electrumx | `8df23747835c20230fc8b8097d469e7a1d97c3e0` |
| Alkanes, Protorunes | kungfuflex/alkanes-rs | `ea38c878931ff4b6dd64dd011962f2203d6e0a35` |
| Labitbu | labitbu/pathologies (ord fork) | `004e873b976d21829349299b4a67364c4a355f1a` |
| OpenTimestamps file format | opentimestamps/python-opentimestamps | `8c3dc6fbdf6fcba054e78643e9df5eccd8c9fce4` |
| Bitmap layout | bitfeed-project/bitfeed | `d2272e720c48fe098653c9e39b8204ff3e4000ce` |
| BRC-20 and Bitmap indexing rules | bestinslot-xyz/OPI | `b1eea5ca18979d7b566f3136020efde791ad2f72` |

Principle: the parser decodes what the transaction says and never rules on validity that depends on index state; it does apply the reference's own decode rules and activation heights. Heights come from the transaction's confirmation height; an unconfirmed transaction is above every activation height. ordpool v2 is mainnet-only, so test-network variants are `n/a`.

Rows whose code lives in the ordpool backend (OTS calendar API and poller, the Bitmap tip check, Alkanes metadata RPC) are in the ordpool repo's mapping.

## Stamps and the SRC family

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| STAMP-01 | `PREFIX: bytes = b"stamp:"` (config.py:512) | `stamp:` | `STAMP_PREFIX`, removed from SRC OLGA and ARC4 content (src/stamp/stamp-parser.service.helper.ts) | all | match | - | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-02 | Heights `CP_P2WSH_FEAT_BLOCK_START 833000`, `BTC_SRC20_GENESIS_BLOCK 793068`, `BTC_SRC20_OLGA_BLOCK 865000`, `CP_SRC721_GENESIS_BLOCK 792370`, `BTC_SRC101_GENESIS_BLOCK 870652` (config.py:457-470; models.py:555-571); blocks below 793068 carry only Counterparty stamps (blocks.py:1813) | `833000 / 793068 / 865000 / 792370 / 870652` | `STAMP_HEIGHTS` and `isActiveAt` on `status.block_height`, unconfirmed passes every gate (stamp-parser.service.helper.ts, stamp-parser.service.ts, src20-parser.service.ts) | mainnet; `CP_STAMP_GENESIS_BLOCK 779652` and `CP_SRC20_*` belong to Counterparty description stamps (B-41, B-45); `BTC_SRC101_OLGA_BLOCK 940000` only moves the SRC-101 destination value | match | B-44 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-03 | Testnet first block `BLOCK_FIRST_TESTNET 2979826` (config.py:741) | `testnet` | not modelled, the heights are mainnet heights | testnet | n/a | - | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-04 | A Counterparty stamp issuance takes every P2WSH output, index 0 included (transaction_utils.py:426-429); an SRC transaction only `block_index >= BTC_SRC20_OLGA_BLOCK and idx > 0` (:430-438) | `all P2WSH for an issuance, index > 0 for SRC` | `extractCpIssuanceOlgaData`, `extractSrcOlgaData` (stamp-parser.service.helper.ts); the issuance is detected by `stamp:` in its Counterparty issuance message (fetch_utils.py `parse_issuance_from_transaction`) | CP issuance OLGA, SRC OLGA | match | B-43 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-05 | SRC OLGA: `rstrip(b"\x00")`, `len >= 2 + len(PREFIX)`, `len >= 2 + chunk_length`, data `startswith(PREFIX)` (transaction_utils.py:535-561); a non-issuance transaction is a stamp only as SRC-20, SRC-101 or SRC-721 (models.py:551-571, :688) | `stamp: required, trailing zeros stripped` | `extractSrcOlgaData`, then `routeByProtocol` only (stamp-parser.service.ts) | SRC OLGA | match | B-42, C-29 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-06 | Issuance OLGA: multisig data keys and P2WSH in output order, `chunk[2 : 2 + len]` without bound or prefix (transaction_utils.py:419-429, :512-519) | `slice at declared length, no prefix` | `extractCpIssuanceOlgaData` (stamp-parser.service.helper.ts) | CP issuance OLGA | match | X-10 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-07 | Multisig branch is `elif`, never tried when P2WSH chunks were collected (transaction_utils.py:567-573) | `no ARC4 after SRC OLGA` | `extractSrcOlgaData(...).present` ends the parse (stamp-parser.service.ts) | SRC OLGA, ARC4 | match | B-62 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-08 | `get_checkmultisig`: exactly `1 <k> <k> <k> 3 OP_CHECKMULTISIG`, otherwise the whole tx has no stamp; keyburn when `asm[3]` is a burnkey; data keys `asm[1:3]` of every multisig output (script.py:31-41; transaction_utils.py:418-423, :620-621); SRC needs keyburn (models.py:532-536) | `1-of-3, burnkey in slot 3` | `readStampMultisig`, `readStampOutputs`, `decryptStampMultisig` (stamp-parser.service.helper.ts) | ARC4 | match | B-51 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-09 | `BURNKEYS`, five keys (config.py:603-609) | `5 burnkeys` | `STAMP_BURNKEYS`; `knownKeyBurnAddresses` is the same list (src20-parser.service.helper.ts) | ARC4 | match | B-51 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-10 | ARC4 key `vin[0].prevout.hash[::-1]` (transaction_utils.py:640) | `vin[0].txid` | `new Arc4(hexToBytes(vin[0].txid))`, esplora txids are display order (stamp-parser.service.helper.ts) | ARC4 | match | - | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-11 | Data chunk `pubkey[1:-1]` per key (transaction_utils.py:574) | `pubkey[1:-1]` | `key.subarray(1, key.length - 1)` (stamp-parser.service.helper.ts) | ARC4, any key length | match | D-25 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-12 | `if len(chunk) < 2 + chunk_length_int: raise DecodeError("invalid data length")` (transaction_utils.py:644-645) | `reject overlong length` | `decryptStampMultisig` returns null (stamp-parser.service.helper.ts) | ARC4 | match | B-51 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| STAMP-13 | Prefix at `chunk[2:8]`, content `chunk[8 : 2 + len]` (transaction_utils.py:642-648) | `stamp: at bytes 2-8` | `startsWithStampPrefix(decrypted, 2)` (stamp-parser.service.helper.ts) | ARC4 | match | - | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC20-01 | `NUMERIC_REGEX = ^[0-9]*(\.[0-9]*)?$` (src20.py:30) | `^[0-9]+(\.[0-9]*)?$` | `SRC20_NUMERIC_REGEX`: a digit first, so an empty value or a leading dot is a flaw (src/types/parsed-src20.ts) | all | deliberate | C-32, C-30 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC20-02 | `not tick_value or not matches_any_pattern(tick_value, TICK_PATTERN_SET) or len(tick_value) > 5` (src20.py:667; config.py `SUPPORTED_CHARS`, `SUPPORTED_UNICODE`) | `tick <= 5 chars in TICK_PATTERN_SET` | `ticker_too_long` counts code points, `invalid_ticker` checks `SRC20_TICK_CHARSET` (parsed-src20.ts, src/types/src20-tick-charset.ts) | all | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC20-03 | `p` lowercased (src20.py:660), `op` uppercased (:105-106, :458-479) | `p, op ignoring case` | `parseProtocolJson(..., caseInsensitive = true)`, op returned lowercased (parsed-src20.ts, parsed-protocol.ts) | all | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC20-04 | `DECIMAL_REGEX = ^[0-9]+$`, `0 <= int(value) <= 18` (src20.py:31, :84-86) | `dec ^[0-9]+$ and <= 18` | `SRC20_DECIMAL_REGEX` (parsed-src20.ts) | deploy | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC20-05 | `validate_and_process_operation` dispatches DEPLOY, MINT, TRANSFER, everything else is "UO" (src20.py:458-479); `handle_bulk_transfer` has no caller | `deploy, mint, transfer` | `SRC20_OPS` (parsed-src20.ts) | all | match | X-11 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC101-01 | `check_src101_inputs`: `p.lower() == "src-101"`, `op.lower()` in deploy, transfer, mint, setrecord, renew, else None (src101.py:1052-1104) | `deploy, mint, transfer, renew, setrecord ignoring case` | `SRC101_OPS`, `parseSrc101Content` (src/types/parsed-src101.ts) | all | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC101-02 | Exact key sets per op; mint before `BTC_SRC101_IMG_OPTIONAL_BLOCK 872200` exact with `img`, from it a superset (src101.py:1053-1104; config.py:470) | `exact key sets, mint 872200` | `getSrc101Flaws(parsed, blockHeight)` flaw `invalid_keys`; `ParsedSrc101.blockHeight` (parsed-src101.ts) | all | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |
| SRC721-01 | `valid_src721`: `block_index >= CP_SRC721_GENESIS_BLOCK`, keyburn or OLGA (models.py:555-566); `op` uppercased (src721.py:23, :37) | `792370, op ignoring case` | `routeByProtocol` height gate, `parseSrc721Content` (stamp-parser.service.ts, src/types/parsed-src721.ts) | all | match | B-52 | `src/mapping/parser-protocols/stamps.contract.spec.ts` |

## Counterparty

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| CP-01 | Message data begins with `config.PREFIX = b"CNTRPRTY"` after ARC4 decryption (cli/initialise.py:527; bitcoin_client.rs:178-187) | `CNTRPRTY` | `CNTRPRTY_PREFIX`, `hasCntrprtyPrefix` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-02 | ARC4 key = `tx.input[0].previous_output.txid`, byte-reversed to display order (bitcoin_client.rs:786-789) | `key = vin[0].txid` | `parseCounterpartyOutputs` keys ARC4 with `vin[0].txid` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-03 | `TXTYPE_FORMAT ">I"`, `SHORT_TXTYPE_FORMAT "B"` (config.py:108-109); `short_tx_type_id` 489956 mainnet (protocol_changes.json); a 1-byte id 0 falls back to 4 bytes (messagetype.py:23-40) | `short_tx_type_id 489956` | `parseMessageTypeId`, `SHORT_TX_TYPE_ID_BLOCK` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet; testnet heights n/a | match | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-04 | Message type ids: send 0, enhanced send 2, mpma 3, sweep 4, order 10, btcpay 11, dispenser 12, dispense 13, issuance 20/22, broadcast 30, bet 40, dividend 50, cancel 70, rps 80, rpsresolve 81, fairminter 90, fairmint 91, attach 101, detach 102, destroy 110 (msg_*.py `ID`; messagetype.py:44-69) | `msg_*.py ID constants` | `mapMessageType` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-05 | Id 100 is "attach" or "detach" by the source format, subassets 21/23 are "issuance" (messagetype.py:55, 100-107) | `100 utxo, 21/23 issuance_subasset` | `mapMessageType` labels 100 `utxo` and 21/23 `issuance_subasset`; the message bytes are the same | mainnet | deliberate | D-25 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-06 | `p2sh_encoding` 585538, `p2sh_disabled` 902000: when enabled and `data == b"P2SH"` the message comes from the input scriptSigs, `decode_p2sh_input` / `decode_data_redeem_script` (gettxinfo.py:392-430, 526-537; p2sh.py:43-199) | `P2SH encoding 585538..901999` | `dataFromP2shInputs`, `CP_P2SH_ENCODING_BLOCK`, `CP_P2SH_DISABLED_BLOCK` (src/counterparty/counterparty-parser.service.helper.ts); from 902000 "P2SH" is message data, type 80 | mainnet | match | B-47, C-28 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-08 | Bare multisig: only the listed script patterns, every pubkey but the last carries data, sign and nonce byte stripped, one ARC4 chunk per output (bitcoin_client.rs:262-344) | `multisig pattern list` | `multisigDataPubkeys`, `parseVout` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-09 | A literal `CNTRPRTY` OP_RETURN is data only when `taproot_support` (902000) is enabled; any other OP_RETURN that does not decrypt to the prefix is an error for the whole transaction (bitcoin_client.rs:159-192, 833-837) | `literal CNTRPRTY from 902000` | `parseVout` OP_RETURN branch, `CP_TAPROOT_SUPPORT_BLOCK` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | D-27 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-10 | Taproot reveal: literal `CNTRPRTY` data, `taproot_support` 902000, `vtxinwit[0].len() == 3`, envelope in witness item 1 (bitcoin_client.rs:855-889) | `reveal from 902000, witness length 3` | `parseCounterpartyOutputs`, `extractDataFromWitness` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | D-27 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-12 | `mpma_taproot_support` 971700 is read on the compose path only (msg_mpma.py:150-153) | `compose only` | no special handling; a taproot mpma decodes like every message | mainnet | n/a | - | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-13 | A data-less transaction to `UNSPENDABLE` up to `BURN_END` 283810 is a burn (messagetype.py:71-73); on mainnet only the txids in `data/mainnet_burns.csv` (2576 rows, blocks 278319 to 283810) are credited, every other burn is invalid (burn.py:17-22, 141-152) | `mainnet_burns.csv, 2576 txids` | `tryDetectBurn`, `isListedMainnetBurn` (src/counterparty/counterparty-parser.service.helper.ts, src/counterparty/counterparty-mainnet-burns.ts) | mainnet | match | X-12 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-14 | `type_by_id` has no id 60, so message data with id 60 is "unknown"; "burn" comes from the destination, also for `CNTRPRTY\x00\x00\x00<ProofOfBurn` (messagetype.py:44-109) | `id 60 = unknown` | `mapMessageType(60)` returns `unknown`; burns come from `tryDetectBurn` (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | match | X-13 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |
| CP-16 | Below `multisig_addresses` 333500 the node parses with `get_tx_info_legacy`: plaintext OP_RETURN and multisig data, data in a pubkeyhash (gettxinfo.py:595-615; gettxinfolegacy.py:64; bitcoin_client.rs:812-817, 894-897) | `legacy parser below 333500` | not modelled: the output parser runs at every height (src/counterparty/counterparty-parser.service.helper.ts) | mainnet | deliberate | D-28 | `src/mapping/parser-protocols/counterparty.contract.spec.ts` |

## Atomicals

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## Alkanes

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| ALK-05 | `Protostone::decipher`: a `take_n` shortfall is "less values than expected", propagated with `?`, so the whole list errors; protocol tag 0 or a missing length ends the list (protostone.rs:301-330) | `malformed tail drops the whole list` | `walkProtostones` collects the list and yields nothing when a payload runs past the stream; tag 0 or a tag without length ends it (src/alkanes/alkanes-parser.service.helper.ts) | all | match | B-58 | `src/mapping/parser-protocols/alkanes.contract.spec.ts` |
| ALK-06 | refund, pointer and from read as `v[0] as u32`; burn as u128 (protostone.rs:271-274) | `as u32` | `takeU32` returns no value above u32, the field is `null` (src/alkanes/protostone.ts) | all | deliberate | D-25 | `src/mapping/parser-protocols/alkanes.contract.spec.ts` |
| ALK-07 | edicts from the body in chunks of 4, a remainder or id overflow errors and `.ok()` gives no edicts (protostone.rs:61-83, :276-281) | `chunks of 4, else none` | `decodeEdicts`: chunks of 4, otherwise `[]`; id overflow not checked (src/alkanes/protostone.ts) | all | deliberate | D-25 | `src/mapping/parser-protocols/alkanes.contract.spec.ts` |
| ALK-08 | `Cellpack`: target from the first two values, every further value is an input (cellpack.rs:66-86) | `inputs as written` | `decodeCellpack` strips trailing zero inputs, the zero padding of the 15-byte packing (src/alkanes/protostone.ts) | all | deliberate | D-25 | `src/mapping/parser-protocols/alkanes.contract.spec.ts` |
| ALK-10 | `GENESIS_BLOCK: u64 = 880_000`, `is_active(height) = height >= GENESIS_BLOCK` (src/network.rs:295, :386-387); README.md:11 | `880000` | `ALKANES_GENESIS_HEIGHT`, `isAlkanesActive` in `AlkanesParserService.hasAlkanes` and the analyser's `ordpool_alkanes` flag; unconfirmed counts as active (src/alkanes/alkanes-parser.service.helper.ts) | mainnet | match | B-58 | `src/mapping/parser-protocols/alkanes.contract.spec.ts` |

## Labitbu

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| LAB-01 | `input.witness.len() >= 3`, `witness[2].len() == 4129`, a 32-byte window equal to the NUMS key; the payload is the whole control block (src/inscriptions/envelope.rs:119-140) | `4129 bytes, NUMS key` | `hasLabitbu`: witness[2] of 8258 hex chars and `includes` of the key's hex, which can match at an odd nibble offset (src/labitbu/labitbu-parser.service.helper.ts) | all | deliberate | D-25 | `src/mapping/parser-protocols/labitbu.contract.spec.ts` |
| LAB-02 | `first_pathology_height` mainnet 908070 (src/chain.rs:70-76); lower bound only (src/index/updater/inscription_updater.rs:84-87) | `908070, no upper bound` | `LABITBU_FIRST_HEIGHT`, `isLabitbuRange`; `DigitalArtifactsParserService` passes the tx's confirmation height, unconfirmed counts as in range (src/labitbu/labitbu-parser.service.helper.ts) | mainnet; regtest 120, signet 270000, testnet 5000000, testnet4 100000 n/a | match | B-57 | `src/mapping/parser-protocols/labitbu.contract.spec.ts` |

## BRC-20

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## OpenTimestamps

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| OTS-01 | `HEADER_MAGIC`, 31 bytes, `\x00OpenTimestamps\x00\x00Proof\x00` + 8 magic bytes (core/timestamp.py:276) | `HEADER_MAGIC` | `OTS_HEADER_MAGIC`, checked by `parseOtsFile` and `looksLikeOts`, cited as timestamp.py:276 (src/ots/ots-parser.service.ts) | all | match | C-30 | `src/mapping/parser-protocols/ots.contract.spec.ts` |
| OTS-03 | `MAX_VARUINT_BYTES = 9`, `read_varuint` (core/serialize.py:192-206); `TimeAttestation.MAX_HEIGHT = 2**32 - 1`, "Block height too large" (core/notary.py:29, :72-73) | `9 bytes, MAX_HEIGHT 2**32 - 1` | `readVaruint` accumulates by multiplication over at most 9 bytes, no 32-bit wrap; `readAttestationHeight` rejects heights above 2^32 - 1 (src/ots/ots-parser.service.ts) | all | match | B-61 | `src/mapping/parser-protocols/ots.contract.spec.ts` |
| OTS-04 | `OpKECCAK256`, tag 0x67, `Cryptodome.Hash.keccak.new(digest_bits=256)` (core/op.py:353-361) | `keccak256 = 0x67` | `applyOp` hashes with `keccak256` (src/lib/keccak256.ts: Keccak-f[1600], rate 136, padding 0x01) | all | match | B-61 | `src/mapping/parser-protocols/ots.contract.spec.ts` |
| OTS-05 | `MAX_RESULT_LENGTH = 4096`, `MAX_MSG_LENGTH = 4096`, binary op argument `min_len=1`, hexlify `MAX_MSG_LENGTH = 2048` (core/op.py:41, :60, :219, :267) | `min_len 1, msg 4096, hexlify 2048` | append/prepend argument 0 to 4096 bytes (`readVarbytes`); no message-length or hexlify limit (src/ots/ots-parser.service.ts) | all | deliberate | D-26 | `src/mapping/parser-protocols/ots.contract.spec.ts` |
| OTS-06 | recursion limit 256, raised at depth 256; duplicate op under one node raises (core/timestamp.py:131-183) | `recursion 256, no duplicate ops` | `MAX_RECURSION = 256` checked as `depth > 256`, so 256 nested ops parse; duplicate ops accepted (src/ots/ots-parser.service.ts) | all | deliberate | D-26 | `src/mapping/parser-protocols/ots.contract.spec.ts` |
| OTS-08 | `MAX_PAYLOAD_SIZE = 8192`, attestation payload `assert_eof`, `MAX_URI_LENGTH = 1000`, `ALLOWED_URI_CHARS` (core/notary.py:26-29, :77-101, :175-196) | `assert_eof, URI 1000, URI charset` | attestation payload read up to 8192 bytes; no end-of-payload, URI length or URI charset check; heights bounded as OTS-03 (src/ots/ots-parser.service.ts) | all | deliberate | D-26 | `src/mapping/parser-protocols/ots.contract.spec.ts` |

## Bitmap

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

