import { MappingRow } from '../mapping-row';

/** Section "bitmap" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const BITMAP_MAPPING: readonly MappingRow[] = [
  { id: 'BMP-01', value: 'max(1, ceil(log10(value)) - 5)', status: 'match', ref: 'C-30', test: 'src/mapping/parser-protocols/bitmap.contract.spec.ts' },
  { id: 'BMP-03', value: 'orange, getBBox viewBox', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/bitmap.contract.spec.ts' },
];
