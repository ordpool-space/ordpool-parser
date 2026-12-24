import { MappingRow } from './mapping-row';

/** The rows of docs/ord-envelope-mapping.md, same order. */
export const ORD_ENVELOPE_MAPPING: readonly MappingRow[] = [
  { id: 'FLD-02', value: 'None / Some(empty) / Some(bytes)', status: 'match', ref: 'B-02', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'FLD-08', value: 'first field', status: 'match', ref: 'B-03', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'FLD-10', value: 'invalid UTF-8 -> ""', status: 'match', ref: 'C-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'FLD-10b', value: 'Iframe -> content_response before decode', status: 'match', ref: 'B-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'FLD-25', value: 'Media::TABLE + no body = Unknown', status: 'match', ref: 'B-04', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'CMP-04', value: 'br only', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'PRP-03', value: 'i64 keys', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'PRP-06', value: 'u32 or null', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'PRP-08', value: 'definite map', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'PRP-09', value: 'bool, i64, null, string', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'PRP-12', value: 'last wins', status: 'deliberate', ref: 'D-01', test: 'src/mapping/ord-envelope.contract.spec.ts' },
  { id: 'KEY-01', value: 'no reserved key', status: 'deliberate', ref: '-', test: 'src/mapping/ord-envelope.contract.spec.ts' },
];
