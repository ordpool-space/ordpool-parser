import { MappingRow } from '../mapping-row';

/** Section "labitbu" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const LABITBU_MAPPING: readonly MappingRow[] = [
  { id: 'LAB-01', value: '4129 bytes, NUMS key', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/labitbu.contract.spec.ts' },
  { id: 'LAB-02', value: '908070, no upper bound', status: 'match', ref: 'B-57', test: 'src/mapping/parser-protocols/labitbu.contract.spec.ts' },
];
