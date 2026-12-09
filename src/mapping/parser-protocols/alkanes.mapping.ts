import { MappingRow } from '../mapping-row';

/** Section "alkanes" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const ALKANES_MAPPING: readonly MappingRow[] = [
  { id: 'ALK-05', value: 'malformed tail drops the whole list', status: 'match', ref: 'B-58', test: 'src/mapping/parser-protocols/alkanes.contract.spec.ts' },
  { id: 'ALK-06', value: 'as u32', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/alkanes.contract.spec.ts' },
  { id: 'ALK-07', value: 'chunks of 4, else none', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/alkanes.contract.spec.ts' },
  { id: 'ALK-08', value: 'inputs as written', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/alkanes.contract.spec.ts' },
  { id: 'ALK-10', value: '880000', status: 'match', ref: 'B-58', test: 'src/mapping/parser-protocols/alkanes.contract.spec.ts' },
];
