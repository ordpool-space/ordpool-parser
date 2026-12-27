import { MappingRow } from './mapping-row';

/** The rows of docs/bitcoin-core-script-mapping.md, same order. */
export const BITCOIN_CORE_SCRIPT_MAPPING: readonly MappingRow[] = [
  { id: 'SCR-01', value: '11 output types, multisig 1 to 20 keys', status: 'match', ref: '-', test: 'src/lib/script-checks.spec.ts' },
  { id: 'SCR-02', value: 'opcodes up to OP_16, OP_RESERVED included', status: 'match', ref: '-', test: 'src/lib/script-checks.spec.ts' },
  { id: 'SCR-03', value: 'top element; script 10000 bytes, element 520 bytes, 1000 elements', status: 'match', ref: '-', test: 'src/lib/script-checks.spec.ts' },
  { id: 'SCR-04', value: 'first OP_SUCCESS before any broken push', status: 'match', ref: '-', test: 'src/lib/script-checks.spec.ts' },
  { id: 'SCR-05', value: 'P2WSH: script 3600 bytes, 100 elements of 80 bytes; tapscript: elements of 80 bytes, no annex', status: 'match', ref: '-', test: 'src/lib/script-checks.spec.ts' },
  { id: 'SCR-06', value: 'P2SH scriptSig not push only = false', status: 'deliberate', ref: '-', test: 'src/lib/script-checks.spec.ts' },
];
