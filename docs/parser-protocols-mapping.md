# Parser protocols mapping: stampchain, counterparty-core, atomicals-electrumx, alkanes-rs, labitbu, OPI, python-opentimestamps, bitfeed against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a contract test whose title starts with the row id and runs the real parser. Status is `match` (our code does what the source prescribes), `deliberate` (a recorded deviation, its test pins today's behaviour) or `n/a` (variant not modelled). Ref names the id in the deviation list this row resolves or records, `-` if none.

## Sources

TODO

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

