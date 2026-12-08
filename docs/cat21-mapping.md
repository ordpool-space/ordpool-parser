# cat21 mapping: cat21-ord against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

| What | Version |
|---|---|
| cat21-ord (the indexer that numbers cats) | `f11b60730ce32461ac40ece116a29b84b618a10f` (0.27.0-27, branch `index-cat21`) |
| OpenRarity (rarity reference) | as ported in `src/rarity/open-rarity.ts`, test vectors in `src/rarity/open-rarity.spec.ts` |
| Lore | [`CAT21-RARITY-SCORE.md`](../CAT21-RARITY-SCORE.md) is the public canonical spec of traits, categories and rarity; this mapping pins it against the code |

The cat21 parser (`src/cat21/mooncat-parser*.ts`) is frozen: where the parser and a doc disagree, the doc is corrected. Where the parser and cat21-ord disagree (a coinbase with `nLockTime = 21`, a zero-value first output, cursed cats), the lore doc's section "The parser and cat21-ord: what a consumer must know" tells consumers what to do.

Not yet transcribed: PROTO-02 (coinbase; needs a mainnet coinbase with `nLockTime = 21`, none known), PROTO-04 (zero-value first output, none in testdata), and the cosmetic rows of D-14. Their consumer notes are in the lore doc.

## Rows

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| RAR-01 | OpenRarity adds `meta_trait:trait_count` (collection.py:15, :216-240) and sums -log2(p) over all attributes | `trait_count included` | `withTraitCount`, `scoreAndRank` (src/rarity/open-rarity.ts); lore doc formula and dimension count follow the code | all categories | match | C-15 | `src/mapping/cat21.contract.spec.ts` |
| RAR-05 | A one-token collection: every p = 1, bits 0, rank 1 | `cat #0: 0 bits, rank 1` | `scoreAndRank` (src/rarity/open-rarity.ts) | sub1 | match | C-16 | `src/mapping/cat21.contract.spec.ts` |
| RAR-08 | Gender and facing are the same predicate `designIndex < 64` (mooncat-parser.ts:262, traits.ts:174) | `same bit` | frozen parser; both scored by the indexer, the lore doc says so | all | match | C-18 | `src/mapping/cat21.contract.spec.ts` |
| CAT-06 | Category bands, sub1k = cats 1 to 999 | `sub1k = 999 cats` | `CATEGORY_RANGES`, `deriveCategory` (src/cat21/cat21-category.ts) | sub1k | match | C-20 | `src/mapping/cat21.contract.spec.ts` |
| MISS-03 | cat21-ord numbers a cursed cat negatively (inscription_updater.rs:446-454) | `deriveCategory(-1) = sub1` | `deriveCategory` has no lower bound; consumers filter negatives (lore doc, consumer notes) | cursed cats (none on mainnet) | deliberate | D-13 | `src/mapping/cat21.contract.spec.ts` |
