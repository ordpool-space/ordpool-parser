import { MappingRow } from '../mapping-row';

/** Section "stamps" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const STAMPS_MAPPING: readonly MappingRow[] = [
  { id: 'STAMP-01', value: 'stamp:', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-02', value: '833000 / 793068 / 865000 / 792370 / 870652', status: 'match', ref: 'B-44', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-03', value: 'testnet', status: 'n/a', ref: '-', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-04', value: 'all P2WSH for an issuance, index > 0 for SRC', status: 'match', ref: 'B-43', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-05', value: 'stamp: required, trailing zeros stripped', status: 'match', ref: 'B-42, C-29', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-06', value: 'slice at declared length, no prefix', status: 'match', ref: 'X-10', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-07', value: 'no ARC4 after SRC OLGA', status: 'match', ref: 'B-62', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-08', value: '1-of-3, burnkey in slot 3', status: 'match', ref: 'B-51', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-09', value: '5 burnkeys', status: 'match', ref: 'B-51', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-10', value: 'vin[0].txid', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-11', value: 'pubkey[1:-1]', status: 'match', ref: 'D-25', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-12', value: 'reject overlong length', status: 'match', ref: 'B-51', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'STAMP-13', value: 'stamp: at bytes 2-8', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC20-01', value: '^[0-9]+(\\.[0-9]*)?$', status: 'deliberate', ref: 'C-32, C-30', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC20-02', value: 'tick <= 5 chars in TICK_PATTERN_SET', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC20-03', value: 'p, op ignoring case', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC20-04', value: 'dec ^[0-9]+$ and <= 18', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC20-05', value: 'deploy, mint, transfer', status: 'match', ref: 'X-11', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC101-01', value: 'deploy, mint, transfer, renew, setrecord ignoring case', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC101-02', value: 'exact key sets, mint 872200', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
  { id: 'SRC721-01', value: '792370, op ignoring case', status: 'match', ref: 'B-52', test: 'src/mapping/parser-protocols/stamps.contract.spec.ts' },
];
