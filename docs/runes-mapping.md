# runes mapping: ord against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

| What | Version |
|---|---|
| ord as built for our regtest and our ord instance | cat21-ord `f11b60730ce32461ac40ece116a29b84b618a10f` (0.27.0-27); the rune files carry no fork changes |
| Files | `crates/ordinals/src/runestone.rs` and siblings, `src/index/updater/rune_updater.rs`, `src/index/entry.rs`, `src/index.rs`, `src/chain.rs` |

Principle: the parser decodes what the runestone says. Whether ord credits a mint (cap, earlier mints, height window) or what a cenotaph burns depends on index state and is the indexer's call, so those rows are deliberate deviations.

Variants: ordpool v2 is mainnet-only; test-network rows are `n/a` or deliberate.

Not yet transcribed: the rows of the source mapping that report no deviation, and the recorded `validateRune` leniencies (IDX-04, IDX-05, IDX-06, IDX-08, IDX-09, SPC-02) and cosmetic rows (D-05, D-06). IDX-17 (cenotaph mint and etching) waits for a mainnet cenotaph that carries a mint; none is in testdata.

## Rows

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| ENV-12 | An empty payload is `Payload::Valid`, deciphered into a Runestone with no edicts, etching, mint or pointer (runestone.rs:121-126) | `empty payload = Runestone` | `RuneParserService.parse` returns `runestone: {}` (src/rune/rune-parser.service.ts) | all networks | match | B-14 | `src/mapping/runes.contract.spec.ts` |
| IDX-10 | A mint is credited only if `rune_entry.mintable(height)`: terms present, start/end window, `mints < cap` (rune_updater.rs:29-42, 382-400; entry.rs:59-83) | `mintable(height) in the indexer` | the parser reports `runestone.mint` as written; the analyser counts it as a mint attempt (src/digital-artifact-analyser.service.ts). Validity depends on index state, the indexer's call | all networks | deliberate | B-05, B-09, B-13 | `src/mapping/runes.contract.spec.ts` |
| UG-01 | UNCOMMON•GOODS (1:0) is inserted only on mainnet (index.rs:380) | `mainnet only` | `isUncommonGoodsMint` checks the id 1:0 with no network (src/rune/rune-parser.service.helper.ts) | mainnet; testnets n/a | deliberate | D-04 | `src/mapping/runes.contract.spec.ts` |
| NET-02 | Testnet4 is a chain with first rune height 0 (chain.rs:13, 118; rune.rs:57) | `testnet4` | the `Network` enum has MAINNET, SIGNET, TESTNET, REGTEST, FRACTAL (src/rune/src/network.ts) | testnet4 | n/a | D-04 | `src/mapping/runes.contract.spec.ts` |
