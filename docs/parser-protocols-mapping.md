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

