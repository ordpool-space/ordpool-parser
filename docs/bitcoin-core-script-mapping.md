# script checks mapping: Bitcoin Core against ordpool-parser

This mapping is binding (see `.claude/CLAUDE.md`, section "Mappings of foreign sources of truth"). Code follows it. Deviations and changes only with the maintainer's explicit yes.

Each table row is mirrored in the code table `src/mapping/` and checked by `src/mapping/mapping-doc-sync.spec.ts`: ID, Value, Status, Ref and Test must match, and the Test file holds a test whose title starts with the row id. Status is `match` (our code does what the source prescribes) or `deliberate` (a recorded deviation, its test pins today's behaviour). Ref is `-`, no deviation list exists for this area.

## Source

Bitcoin Core v30.2 (`bitcoin/bitcoin`, tag `v30.2`, MIT). Line numbers refer to that tag.

The functions answer what one script or one input is. The rule built on them (which transaction counts as non-standard, from which block height a limit applies, at most 3 keys in a bare multisig, the size of an OP_RETURN) lives in ordpool.

## Rows

| ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test |
|---|---|---|---|---|---|---|---|
| SCR-01 | `Solver`, `MatchPayToPubkey`, `MatchMultisig`, `GetScriptNumber` (src/script/solver.cpp:36-211), `CPubKey::ValidSize` (src/pubkey.h:60-79) | `11 output types, multisig 1 to 20 keys` | `solveScript` (src/lib/script-checks.ts) | scriptPubKey, redeem script, witness script | match | - | `src/lib/script-checks.spec.ts` |
| SCR-02 | `CScript::IsPushOnly` (src/script/script.cpp:266-286) | `opcodes up to OP_16, OP_RESERVED included` | `isPushOnly` (src/lib/script-checks.ts) | any script | match | - | `src/lib/script-checks.spec.ts` |
| SCR-03 | `EvalScript` (src/script/interpreter.cpp:406), the path a push only script takes | `top element; script 10000 bytes, element 520 bytes, 1000 elements` | `getRedeemScript` (src/lib/script-checks.ts) | push only scriptSig | match | - | `src/lib/script-checks.spec.ts` |
| SCR-04 | `IsOpSuccess` (src/script/script.cpp:365-371), loop in `ExecuteWitnessScript` (src/script/interpreter.cpp:1827) | `first OP_SUCCESS before any broken push` | `hasOpSuccess` (src/lib/script-checks.ts) | tapscript, leaf version 0xc0 | match | - | `src/lib/script-checks.spec.ts` |
| SCR-05 | `IsWitnessStandard` (src/policy/policy.cpp:251-338) | `P2WSH: script 3600 bytes, 100 elements of 80 bytes; tapscript: elements of 80 bytes, no annex` | `isWitnessStandard` (src/lib/script-checks.ts) | one input; the caller skips a coinbase | match | - | `src/lib/script-checks.spec.ts` |
| SCR-06 | `IsWitnessStandard` runs any scriptSig of a P2SH input through `EvalScript`; `VerifyScript` rejects one that is not push only (src/script/interpreter.cpp:2050) | `P2SH scriptSig not push only = false` | `isWitnessStandard` (src/lib/script-checks.ts) executes no other opcodes; no valid P2SH spend has any | P2SH input with a witness | deliberate | - | `src/lib/script-checks.spec.ts` |
