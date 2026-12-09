# CAT-21 Rarity Score

How rarity is calculated for every CAT-21 cat. Open, transparent, math
that holds up to inspection.

## TL;DR

- Every cat has 14 visual traits, **deterministically generated** from
  `SHA256(txid || blockHash)` and the fee rate. The bytes are immutable
  on Bitcoin. Nobody can change a cat's traits.
- We score rarity using **OpenRarity** (ProjectOpenSea's 2022 standard;
  reference port lives in `src/rarity/open-rarity.ts` in this repo).
  Formula: `Σ -log₂(p_i)` over every trait — higher = rarer.
- Every cat belongs to **exactly one category** (`sub1`, `sub1k`,
  `sub10k`, `sub50k`, `sub100k`, `sub250k`, `sub500k`, `sub1M`). The
  rarity score is **computed inside the category**. A `sub1k` cat is
  ranked against the other 998 `sub1k` cats, never against `sub10k`
  cats. Categories are distinct collections; they don't compete.
- **The Genesis Cat lives in its own collection — `sub1`.** Cat #0 is
  the first `nLockTime=21` transaction in Bitcoin history. There is
  exactly one cat in `sub1`, so the rank is `1 of 1` by definition —
  the smallest-first category model with a `< 1` row puts cat #0
  alone in its own band.

The community shorthand: **many genesis cats, only one Genesis Cat.**
The trait is plural. The Cat is singular.

## What the parser scores

A cat carries 14 trait dimensions. Every value below is computed
deterministically from the cat's hash + fee rate — the parser code
at `src/cat21/mooncat-parser.ts` is the source of truth and never
changes.

| Trait              | Type / values                                                | Source byte                |
|--------------------|--------------------------------------------------------------|----------------------------|
| `genesis`          | boolean                                                      | `catHash[0] === 79` (~0.4%) |
| `catColors`        | string[5], body palette; genesis cats get one of two fixed palettes, picked by `catHash[1] >= 128` | feeRate + `catHash[1]`; `catHash[0]` |
| `gender`           | `Female` \| `Male`                                           | `designIndex < 64` (50/50) |
| `designIndex`      | 0–127 — encodes the four design traits below                 | `catHash[1]`               |
| `designPose`       | `Standing` \| `Sleeping` \| `Pouncing` \| `Stalking`         | decoded (25% each)         |
| `designExpression` | `Smile` \| `Grumpy` \| `Pouting` \| `Shy`                    | decoded (25% each)         |
| `designPattern`    | `Solid` \| `Striped` \| `Eyepatch` \| `Half/Half`            | decoded (25% each)         |
| `designFacing`     | `Left` \| `Right`                                            | same bit as `gender`       |
| `laserEyes`        | `Orange` \| `Red` \| `Green` \| `Blue` \| `None`             | `catHash[5]` (20% each)    |
| `background`       | `Block9` \| `Cyberpunk` \| `Whitepaper` \| `Orange`          | `catHash[6]` (25% each)    |
| `backgroundColors` | string[], Orange is `#ff9900`; Block9, Cyberpunk and Whitepaper use the dark palette of `catHash[2..4]`, ordered by `catHash[1] >= 128` | `catHash[6]`, `catHash[2..4]`, `catHash[1]` |
| `crown`            | `Gold` \| `Diamond` \| `None`; Diamond on an Orange background, else Gold | `catHash[7]` in 120..145 (26 of 256 values); `catHash[6]` |
| `glasses`          | `Black` \| `Cool` \| `3D` \| `Nouns` \| `None`               | `catHash[8]` (conditional) |
| `glassesColors`    | string[], Black `#000000`; Cool: black frame and the dark palette of `catHash[2..4]`; 3D fixed; Nouns: first color by sub-range of `catHash[8]`, `#f3322c` for 131..153 | `catHash[8]`, `catHash[2..4]` |

These are the inputs to the rarity score, plus one OpenRarity adds on
its own: `meta_trait:trait_count` (see "What's included in scoring").
Color palettes
(`catColors`, `backgroundColors`, `glassesColors`) themselves aren't
scored individually — they're derivative of other values. Instead, we
score the **dominant color bucket** (see "Color buckets" below), which
is a coarse classification: red, orange, yellow, green, blue,
purple, pink, black, white, plus the two easter-egg buckets `fire` and
`saturated`.

### How the seed becomes a cat

```
catHash = SHA256(txid || blockHash)
  catHash[0]   → genesis flag (=== 79)
  catHash[1]   → designIndex (% 128), inverted flag (>= 128), saturation seed for catColors
  catHash[2-4] → dark palette for backgrounds and Cool glasses
  catHash[5]   → laserEyes
  catHash[6]   → background type
  catHash[7]   → crown
  catHash[8]   → glasses
feeRate        → body color (via feeRateToColor)
```

Both halves of the seed are immutable on the Bitcoin blockchain. Any
change to the parser's mapping changes every cat's appearance — which
is exactly why the parser is SHA-pinned in every consumer and never
bumped without a deliberate "reveal the cats differently" decision.

### Visual easter eggs (lore overlays on the 14 traits)

Two fee-rate-triggered visual overrides sit on top of the 14-trait
`CatTraits` shape — same trait dimensions, different render and a
dedicated color bucket so search surfaces the set spotters expect.

| Easter egg        | Trigger                       | Effect                             |
|-------------------|-------------------------------|------------------------------------|
| **Fire cat**      | `feeRate ∈ [69, 70)` sat/vB   | Palette forced to red/orange/yellow |
| **Saturated cat** | `feeRate ∈ [420, 421)` sat/vB | Saturation pinned to 42.0          |

Source: `src/cat21/mooncat-parser.ts` (~line 230) and
`src/cat21/mooncat-parser.colors.ts` (~line 66).

## Categories — distinct collections

Each cat belongs to exactly one category, derived from its `catNumber`:

| Threshold (cat_number) | Category | Drop size                  |
|------------------------|----------|----------------------------|
| `< 1`                  | `sub1`   | 1 cat (the Genesis Cat)    |
| `< 1 000`              | `sub1k`  | 999 cats                   |
| `< 10 000`             | `sub10k` | 9 000 cats                 |
| `< 50 000`             | `sub50k` | 40 000 cats                |
| `< 100 000`            | `sub100k`| 50 000 cats                |
| `< 250 000`            | `sub250k`| 150 000 cats               |
| `< 500 000`            | `sub500k`| 250 000 cats               |
| `< 1 000 000`          | `sub1M`  | 500 000 cats               |
| `≥ 1 000 000`          | (TBD)    | unbounded — opens at #1 000 000 |

Category derivation lives in this repo, in
`src/cat21/cat21-category.ts`: `CATEGORY_RANGES` maps each band to
`[minCatNumber, maxCatNumber inclusive, dropSize]`, and
`deriveCategory(catNumber)` assigns the band. Consumers import it
from here rather than re-declaring the mapping; the indexer does so
through `cat21-indexer/backend/src/modules/shared/categories.ts`.
The community first encountered these band names on the Dune
dashboard at `dune.com/ethspresso/cat21`, which counts cats
cumulatively: a `sub10k` query returns every cat with
`cat_number < 10000`. ordpool partitions the same supply so rarity
can be scored inside disjoint collections, each cat assigned to its
smallest applicable band and only that band. Two complementary views
of the same data.

`deriveCategory` walks the bands smallest-first and returns the first
one whose inclusive maximum covers the number, so cat #0 is `sub1`
(and only `sub1`), cat #500 is `sub1k` (and only `sub1k`), never also
`sub10k`. A cat above every defined range gets `''`. The `sub10k`
label reads cumulatively in English ("any cat under 10k") but the
storage model is mutually exclusive. The Cat detail page on
cat21.space spells out the ranges on hover.

**Categories partition the supply — each cat sits on exactly one
shelf.** Holding the Genesis Cat is membership in a 1-cat closed drop
(`sub1`). Holding a `sub1k` cat is membership in a 999-cat closed
drop. Holding a `sub10k` cat is membership in a 9 000-cat closed drop.
Different shelves, different markets, different price discovery.

That's why rarity is **scored per category**. A sub1k cat is ranked
against the other 998 sub1k cats; a sub10k cat against the other 8 999
sub10k cats. Cross-category comparisons are meaningless by design —
the price discovery for sub1, sub1k and sub10k are different markets.

## The math — OpenRarity, per category

Per cat, in its category:

```
rarityBits(cat) = Σ over the cat's traits, trait_count included, of  -log₂(p_i)

where p_i = (tokens_in_this_category_with_the_same_value_for_trait_i)
            / (total_tokens_in_this_category)
```

This is **Shannon surprisal**, summed over the cat's traits. The
rarer a value is in the category, the more bits it contributes. A
binary trait at 50/50 contributes at most 1 bit; a 4-way trait at
25/25/25/25 contributes at most 2 bits; the rare `genesis` trait at
~0.4% contributes ~8 bits.

`rarityRank` is the 1-based position when the category's cats are
sorted by `(uniqueAttrCount DESC, rarityBits DESC, catNumber ASC)` —
the `uniqueAttrCount` primary key matches OpenRarity's reference
implementation; it surfaces cats that have a one-of-a-kind value in
some trait even when their raw bit total isn't the highest.

### Tiebreaker: lower catNumber wins

The 12-dimension scored trait surface (11 traits plus `trait_count`) is finite. With enough cats in
a category, two different cats can roll the same combination of
scored values (different `feeRate` or `catHash` bytes, same enum
values for every searchable trait). cat21 breaks those ties with a
strict total order so every cat gets a unique rank.

**When two cats tie on `(uniqueAttrCount, rarityBits)`, the lower
`catNumber` wins.** Older cat is rarer.

`rarityBits` carries the same float for both tied cats; the
tiebreaker only assigns the rank label. Anyone running the
algorithm with the `(a, b) => a - b` comparator on a cat's id
gets the same answer.

Implementation lives in `src/rarity/open-rarity.ts` (this repo). Test
coverage is in `src/rarity/open-rarity.spec.ts` — including the
exact-float regression cases ported from the upstream Python and the
cat21-specific tiebreaker tests.

### What's included in scoring

The 11 traits handed to OpenRarity:

```
genesis, gender, pose, expression, pattern, facing,
eyes, background, crown, glasses, color
```

OpenRarity adds a 12th dimension itself, `meta_trait:trait_count`: the
number of the cat's trait values that are neither empty nor `none`
(case-insensitive), so `None` for crown, glasses or eyes does not count
and `genesis: false` does (`withTraitCount` in `src/rarity/open-rarity.ts`,
`TRAIT_COUNT_ATTRIBUTE_NAME` in OpenRarity's `collection.py`). Its
surprisal is part of `rarityBits`; a recomputation that leaves it out
gets lower bits than the published ones.

`color` here is the **dominant color bucket**, not the raw hex
palette. The bucket has 11 possible values: 7 hue bands
(red/orange/yellow/green/blue/purple/pink), 2 genesis palettes
(black/white — the parser's hardcoded looks when `catHash[0] === 79`),
and 2 easter-egg buckets (fire/saturated). There's no `cyan` band:
`feeRateToColor` sweeps green → yellow → orange → red → blue and
never produces a hue in the [165°, 195°) teal range, so that range
folds into blue. See `src/cat21/cat-color-category.ts` for the
assignment logic.

Why a bucket and not the raw palette: the 5-hex palette is largely
deterministic from a single hue + saturation; the meaningful "what
color is this cat" question collapses to one of those 11 buckets.

### What's not in scoring

- `catNumber` itself isn't a trait. Lower numbers are scarcer by mint
  order, and that's already captured by the category model — `sub1k`
  holders rank against 999 cats; `sub1M` holders against 500 000.
- Fee rate isn't a trait either. It already feeds the body color
  derivation (and the fire/saturated overrides), so scoring it
  separately would double-count.
- `designIndex` is the compressed form of pose+expression+pattern+
  facing; it is not scored itself. Its gender/facing bit is, twice:
  `gender` and `facing` are the same predicate (`designIndex < 64`),
  and both are scoring dimensions, so that one bit counts double.
- `catColors`, `backgroundColors`, `glassesColors` (the raw hex
  arrays) are derivative outputs of the other traits; the bucketed
  `color` is what survives the cut.

### Why OpenRarity

Four algorithms shipped during the 2020-2022 NFT boom:

1. **Trait Rarity** (single rarest trait) — too coarse, mass ties.
2. **Statistical Rarity** (`1/Π p_i`) — wild outliers, severe
   trait-count bias.
3. **Rarity Score** (rarity.tools, `Σ 1/p_i`) — the 2021 standard;
   intuitive but unbounded.
4. **OpenRarity** (`Σ -log₂(p_i)`) — the 2022 industry standard;
   information-theoretically grounded; superseded rarity.tools.

OpenRarity wins for CAT-21 because:

- **It handles "None" values gracefully.** `Crown=None` (~90% of
  cats) contributes `-log₂(0.9) ≈ 0.15` bits — basically nothing.
  `Crown=Gold` (byte 7 in 120..145 and a background other than
  Orange: 26/256 × 192/256, about 7.6% of cats) contributes about 3.7
  bits; in the closed `sub1k` band 67 of 999 cats wear Gold, 3.9 bits. The math fits both rare
  and common values without per-trait tuning.
- **The rare `genesis` trait automatically dominates.** ~8 bits from
  that one boolean. The math itself recognises it.
- **Mixed-cardinality traits just work.** Binary, 4-way, 5-way —
  information content doesn't care how many values a trait has.
- **Bands are stable as more cats mint.** Adding a cat to a 9 000-cat
  `sub10k` shifts each `log₂(p)` by ~0.0001 bits per trait — ranks
  barely move. Closed bands (`sub1` is already frozen; `sub1k` freezes
  the instant cat #999 mints) never change again.

## The Genesis Cat — sub1, the one-cat collection

**Cat #0 lives alone in `sub1`.** Rank 1 of 1, by definition.

There are many `genesis: true` cats. There is only one Genesis Cat.
Cat #0 is the first `nLockTime=21` transaction in Bitcoin history,
revealed at block 824 205, carrying sat `596964966600565` and the
protocol's governance per the CAT-21 spec.

The `< 1` threshold matches cat #0 and only cat #0, so `sub1` is a
one-cat closed drop. Inside a collection of size 1, the rank is
trivially 1 of 1. The Genesis Cat's specialness is baked into the
category structure itself: cat #0 is the only inhabitant of its
collection, by the same smallest-first math that puts cat 500 in
`sub1k` and cat 5000 in `sub10k`.

The `rarityBits` field of cat #0 is 0: in a comparison set of size 1
every value has probability 1, so every term is `-log₂(1) = 0`.

## The parser and cat21-ord: what a consumer must know

The parser is frozen, so where it and cat21-ord (the indexer that numbers
cats) differ, the difference is documented here and handled by the
consumer.

- **Coinbase.** `Cat21ParserService` reports any transaction with
  `nLockTime = 21` as a mint, a coinbase included. cat21-ord never makes
  a coinbase a cat: it processes the coinbase with no input entries and
  skips its null prevout before the envelope loop
  (`inscription_updater.rs:107-110`). A consumer that counts or shows cats
  skips coinbase transactions. No mainnet coinbase with `nLockTime = 21`
  is known.
- **A zero-value first output.** cat21-ord puts the cat on the first sat
  of the first output with a non-zero value
  (`inscription_updater.rs:300-322`), while `minted_by` and the
  parser's mint record read `vout[0]`. If `vout[0]` holds 0 sats (an
  OP_RETURN, say), the cat sits on a later output.
- **Cursed cats.** cat21-ord numbers a cat that lands on a sat already
  carrying one as cursed, with a negative number
  (`inscription_updater.rs:446-454`). `deriveCategory` puts any number
  below 1 in `sub1`, so a negative number would land in the Genesis Cat's
  band; a consumer filters negatives first. Mainnet has no cursed cats
  (`cursed_cats: 0` on our cat21-ord instance's `/status`).

## Trust — the math is mathing

- The cat's traits are **immutable on Bitcoin**. SHA-256 of the txid
  plus the block hash. Both halves can be verified by anyone with the
  blockchain.
- The parser is **open source** (this repo, MIT-licensed). Anyone
  can run `Cat21ParserService.parse(tx)` and reproduce the trait
  values byte-for-byte.
- The rarity algorithm is **open source** (`src/rarity/open-rarity.ts`)
  and a faithful port of OpenRarity's Python reference. Tests pin the
  exact-float behaviour against the upstream test vectors.
- The category derivation is **a table of eight bands**, the
  thresholds listed in the "Categories" section above, walked
  smallest-first. The Genesis Cat's `1 of 1` rank falls out of the
  `sub1` band directly.
- Bits and ranks are computed the same way for every cat in every
  category, including cat #0.

Anyone can fork this repo, compute every cat's `rarityBits` from
on-chain data alone, and verify the leaderboard. That's the point.
