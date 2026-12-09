import { MappingRow } from '../mapping-row';

/** Section "ots" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const OTS_MAPPING: readonly MappingRow[] = [
  { id: 'OTS-01', value: 'HEADER_MAGIC', status: 'match', ref: 'C-30', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
  { id: 'OTS-03', value: '9 bytes, MAX_HEIGHT 2**32 - 1', status: 'match', ref: 'B-61', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
  { id: 'OTS-04', value: 'keccak256 = 0x67', status: 'match', ref: 'B-61', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
  { id: 'OTS-05', value: 'min_len 1, msg 4096, hexlify 2048', status: 'deliberate', ref: 'D-26', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
  { id: 'OTS-06', value: 'recursion 256, no duplicate ops', status: 'deliberate', ref: 'D-26', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
  { id: 'OTS-08', value: 'assert_eof, URI 1000, URI charset', status: 'deliberate', ref: 'D-26', test: 'src/mapping/parser-protocols/ots.contract.spec.ts' },
];
