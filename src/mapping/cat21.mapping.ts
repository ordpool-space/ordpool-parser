import { MappingRow } from './mapping-row';

/** The rows of docs/cat21-mapping.md, same order. */
export const CAT21_MAPPING: readonly MappingRow[] = [
  { id: 'RAR-01', value: 'trait_count included', status: 'match', ref: 'C-15', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-05', value: 'cat #0: 0 bits, rank 1', status: 'match', ref: 'C-16', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-08', value: 'same bit', status: 'match', ref: 'C-18', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'CAT-06', value: 'sub1k = 999 cats', status: 'match', ref: 'C-20', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'MISS-03', value: 'deriveCategory(-1) = sub1', status: 'deliberate', ref: 'D-13', test: 'src/mapping/cat21.contract.spec.ts' },
];
