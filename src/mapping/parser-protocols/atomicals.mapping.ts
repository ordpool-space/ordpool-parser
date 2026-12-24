import { MappingRow } from '../mapping-row';

/** Section "atomicals" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const ATOMICALS_MAPPING: readonly MappingRow[] = [
  { id: 'ATOM-01', value: 'OP_IF 04 61746f6d', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-02', value: '0x20 pubkey push, >= 39 bytes', status: 'match', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-03', value: 'known ops only', status: 'match', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-04', value: 'pushes only, others skipped', status: 'match', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-05', value: 'next input', status: 'match', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-05b', value: 'whitelisted dicts', status: 'deliberate', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-06', value: '808080', status: 'match', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-09', value: 'OP_RETURN payment markers', status: 'deliberate', ref: 'D-28', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-10', value: 'input 0', status: 'deliberate', ref: 'D-28', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
  { id: 'ATOM-11', value: 'no reserved key', status: 'deliberate', ref: 'B-54', test: 'src/mapping/parser-protocols/atomicals.contract.spec.ts' },
];
