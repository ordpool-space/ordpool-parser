import { MappingRow } from '../mapping-row';

/** Section "brc20" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const BRC20_MAPPING: readonly MappingRow[] = [
  { id: 'BRC-01', value: 'exact content type, raw body, no \\u0000', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-03', value: '779832', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-04', value: '4 or 5 bytes, 6 from 912690', status: 'match', ref: 'B-53, D-28', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-05', value: 'self_mint "true" from 837090', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-06', value: 'digit string <= 18, else 18', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-07', value: 'decimal string, MAX_AMOUNT, max may be 0', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-09', value: 'not cursed_for_brc20', status: 'deliberate', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-10', value: 'location required', status: 'deliberate', ref: 'D-28', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-11', value: 'no half of a surrogate pair in any key or value', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-12', value: 'at most 127 levels of objects and arrays', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-13', value: 'finite f64 in every remaining value', status: 'match', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
  { id: 'BRC-14', value: 'no reserved key', status: 'deliberate', ref: 'B-53', test: 'src/mapping/parser-protocols/brc20.contract.spec.ts' },
];
