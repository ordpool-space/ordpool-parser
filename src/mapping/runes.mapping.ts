import { MappingRow } from './mapping-row';

/** The rows of docs/runes-mapping.md, same order. */
export const RUNES_MAPPING: readonly MappingRow[] = [
  { id: 'ENV-12', value: 'empty payload = Runestone', status: 'match', ref: 'B-14', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-10', value: 'mintable(height) in the indexer', status: 'deliberate', ref: 'B-05, B-09, B-13', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'UG-01', value: 'mainnet only', status: 'deliberate', ref: 'D-04', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'NET-02', value: 'testnet4', status: 'n/a', ref: 'D-04', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-04', value: 'name already etched: not checked', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-05', value: 'substring of any witness element', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-06', value: 'v1_p2tr or unknown', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-08', value: 'unknown commitment height = valid', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-09', value: 'unnamed etching validated as name A', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'SPC-02', value: 'strips only •', status: 'deliberate', ref: 'D-05', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'CEN-01', value: 'all flaws, flaws[0] = ord\'s flaw', status: 'deliberate', ref: 'D-06', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'CEN-03', value: 'snake_case flaw names', status: 'deliberate', ref: 'D-06', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-18', value: 'absent fields stay undefined', status: 'deliberate', ref: 'D-06', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-11', value: 'terms.height and terms.offset as written', status: 'deliberate', ref: 'D-06', test: 'src/mapping/runes.contract.spec.ts' },
];
