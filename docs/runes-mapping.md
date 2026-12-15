# runes mapping: ord against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

| What | Version |
|---|---|
| ord as built for our regtest and our ord instance | cat21-ord `e8e1fa71ea6ba793bef92dc2f16fb12af095afe0` (0.29.2-48); `crates/ordinals/` and `rune_updater.rs` carry no fork changes, and the CAT-21 additions in `index.rs`, `entry.rs` and `chain.rs` sit outside the rune code |
| Files | `crates/ordinals/src/runestone.rs` and siblings, `src/index/updater/rune_updater.rs`, `src/index/entry.rs`, `src/index.rs`, `src/chain.rs` |

Principle: the parser decodes what the runestone says. Whether ord credits a mint (cap, earlier mints, height window) or what a cenotaph burns depends on index state and is the indexer's call, so those rows are deliberate deviations.

Variants: ordpool v2 is mainnet-only; test-network rows are `n/a` or deliberate.

`validateRune` has no production caller; its leniencies (D-05) are recorded below, each pinned. The cosmetic rows of D-06 are recorded where the parser has a part. FE-01, FE-03 and PIL-07, and the display halves of IDX-11 and IDX-18, live in the ordpool frontend and the SDK, not in this parser.

Not yet transcribed: the rows of the source mapping that report no deviation. IDX-17 (cenotaph mint and etching) waits for a mainnet cenotaph that carries a mint; none is in testdata.

## Rows

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| ENV-12 | An empty payload is `Payload::Valid`, deciphered into a Runestone with no edicts, etching, mint or pointer (runestone.rs:121-126) | `empty payload = Runestone` | `RuneParserService.parse` returns `runestone: {}` (src/rune/rune-parser.service.ts) | all networks | match | B-14 | `src/mapping/runes.contract.spec.ts` |
| IDX-10 | A mint is credited only if `rune_entry.mintable(height)`: terms present, start/end window, `mints < cap` (rune_updater.rs:29-42, 382-400; entry.rs:59-83) | `mintable(height) in the indexer` | the parser reports `runestone.mint` as written; the analyser counts it as a mint attempt (src/digital-artifact-analyser.service.ts). Validity depends on index state, the indexer's call | all networks | deliberate | B-05, B-09, B-13 | `src/mapping/runes.contract.spec.ts` |
| UG-01 | UNCOMMON•GOODS (1:0) is inserted only on mainnet (index.rs:377) | `mainnet only` | `isUncommonGoodsMint` checks the id 1:0 with no network (src/rune/rune-parser.service.helper.ts) | mainnet; testnets n/a | deliberate | D-04 | `src/mapping/runes.contract.spec.ts` |
| NET-02 | Testnet4 is a chain with first rune height 0 (chain.rs:13, 118; rune.rs:57) | `testnet4` | the `Network` enum has MAINNET, SIGNET, TESTNET, REGTEST, FRACTAL (src/rune/src/network.ts) | testnet4 | n/a | D-04 | `src/mapping/runes.contract.spec.ts` |
| IDX-04 | An etching is ignored if its rune is already etched: `self.rune_to_id.get(rune.0)?.is_some()` (rune_updater.rs:353) | `name already etched: not checked` | `validateRune` has no rune table and does not look the name up (src/rune/rune-parser.service.ts); the block-840000 spec checks it locally. No production caller | all networks | deliberate | D-05 | `src/mapping/runes.contract.spec.ts` |
| IDX-05 | The commitment is a push-bytes instruction of the tapscript, equal to `rune.commitment()` (lib.rs:259-262, rune_updater.rs:405-425) | `substring of any witness element` | `findCommitment` matches the commitment hex as a substring of every witness element (src/rune/rune-parser.service.helper.findCommitment.ts, `isStringInArrayOfStrings` in src/lib/conversions.ts) | all networks | deliberate | D-05 | `src/mapping/runes.contract.spec.ts` |
| IDX-06 | The output spent by the commitment input must be P2TR: `tx_info.hex.output[vout].script_pubkey.is_p2tr()` (rune_updater.rs:437-443) | `v1_p2tr or unknown` | `isTaprootPrevoutType` accepts esplora's `v1_p2tr` and `unknown` (src/rune/rune-parser.service.helper.ts) | all networks | deliberate | D-05 | `src/mapping/runes.contract.spec.ts` |
| IDX-08 | The commit transaction must be found, else ord panics (rune_updater.rs:427-435) | `unknown commitment height = valid` | `commitmentHasAtLeast6Confirmations` returns true when either height is unknown (src/rune/rune-parser.service.helper.ts), so a missing parent passes | all networks | deliberate | D-05 | `src/mapping/runes.contract.spec.ts` |
| IDX-09 | An etching without a rune name is valid and gets a reserved name `Rune::reserved(height, tx_index)`; the minimum, reserved, taken and commitment checks apply only to a named etching (rune_updater.rs:350-371) | `unnamed etching = valid, no checks` | `validateRune` returns null for an etching without a rune name, before any name, unlock, commitment or taproot check (src/rune/rune-parser.service.ts). No production caller | all networks | match | D-05 | `src/mapping/runes.contract.spec.ts` |
| SPC-02 | `SpacedRune::from_str` accepts `.` and `•` and rejects a leading, double or trailing spacer (spaced_rune.rs:17-47) | `strips only •` | `removeSpacers` removes `•` only and checks nothing (src/rune/rune-parser.service.helper.ts); it is fed only our own `toString` output | all networks | deliberate | D-05 | `src/mapping/runes.contract.spec.ts` |
| CEN-01 | A cenotaph carries one flaw, the first: every site uses `flaw.get_or_insert(...)` (runestone.rs:102-118, cenotaph.rs:3-8) | `all flaws, flaws[0] = ord's flaw` | `Cenotaph.flaws` keeps every flaw in ord's order (src/rune/src/cenotaph.ts, src/rune/src/runestone.ts) | all networks | deliberate | D-06 | `src/mapping/runes.contract.spec.ts` |
| CEN-03 | Flaw names are kebab-case (serde), Display strings such as `field with missing value` (flaw.rs:4, :18-33) | `snake_case flaw names` | `flaws` holds snake_case strings such as `truncated_field` (src/rune/index.ts) | all networks | deliberate | D-06 | `src/mapping/runes.contract.spec.ts` |
| IDX-18 | The rune entry stores `divisibility.unwrap_or_default()`, `premine.unwrap_or_default()`, `spacers.unwrap_or_default()` (rune_updater.rs:289-305) | `absent fields stay undefined` | the parser reports the etching as written; an absent divisibility or premine is `undefined`, not 0 (src/rune/rune-parser.service.ts) | all networks | deliberate | D-06 | `src/mapping/runes.contract.spec.ts` |
| IDX-11 | The mint window combines `height` and `offset`: start = max, end = min, end exclusive (entry.rs:111-143) | `terms.height and terms.offset as written` | the parser reports both pairs unchanged and computes no window (src/rune/src/terms.ts) | all networks | deliberate | D-06 | `src/mapping/runes.contract.spec.ts` |
