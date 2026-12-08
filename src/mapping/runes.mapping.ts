import { MappingRow } from './mapping-row';

/** The rows of docs/runes-mapping.md, same order. */
export const RUNES_MAPPING: readonly MappingRow[] = [
  { id: 'ENV-12', value: 'empty payload = Runestone', status: 'match', ref: 'B-14', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'IDX-10', value: 'mintable(height) in the indexer', status: 'deliberate', ref: 'B-05, B-09, B-13', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'UG-01', value: 'mainnet only', status: 'deliberate', ref: 'D-04', test: 'src/mapping/runes.contract.spec.ts' },
  { id: 'NET-02', value: 'testnet4', status: 'n/a', ref: 'D-04', test: 'src/mapping/runes.contract.spec.ts' },
];
