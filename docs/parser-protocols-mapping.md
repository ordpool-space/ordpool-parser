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

## Atomicals

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## Alkanes

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## Labitbu

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## BRC-20

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## OpenTimestamps

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

## Bitmap

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|

