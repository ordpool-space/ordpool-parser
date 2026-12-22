import { MappingRow } from './mapping-row';

/** The rows of docs/cat21-mapping.md, same order. */
export const CAT21_MAPPING: readonly MappingRow[] = [
  { id: 'RAR-01', value: 'trait_count included', status: 'match', ref: 'C-15', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-05', value: 'cat #0: 0 bits, rank 1', status: 'match', ref: 'C-16', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-08', value: 'same bit', status: 'match', ref: 'C-18', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'CAT-06', value: 'sub1k = 999 cats', status: 'match', ref: 'C-20', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'MISS-03', value: 'deriveCategory(-1) = sub1', status: 'deliberate', ref: 'D-13', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-02', value: 'genesis palette replaces catColors, byte 1 bit 7 picks it', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-04', value: 'designIndex = byte 1 % 128, inverted = byte 1 >= 128', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-07', value: 'Orange, Green, Red, Blue 51/256 each, None 52/256', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-09', value: 'dark palette of bytes 2-4, order by inverted', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-10', value: 'crown byte 7 = 120-145, Diamond iff Orange background', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-11', value: '3D 52-77, Nouns 78-153, both only without laser eyes', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-11b', value: 'Black 26/256, Cool 26/256, 3D 26 x 52/65536, Nouns 76 x 52/65536', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-12', value: 'Cool from bytes 2-4, Nouns color by byte 8 sub-range', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-14', value: 'saturation 42.0 at fee rate 420.x', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'TR-15', value: 'saturation 0.75 to 1.0', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'COL-03', value: 'genesis cat bucket = white or black', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-12', value: 'genesis = byte 0 is 79', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'RAR-04', value: 'ties keep input order', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'M-03', value: 'case-sensitive values', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'CAT-04', value: 'band starts 0, 1, 1000, 10000, 50000, 100000, 250000, 500000', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'M-11', value: 'canonical: src/cat21/cat21-category.ts', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'MISS-08', value: 'Orange, Green, Red, Blue', status: 'deliberate', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'MISS-09', value: 'c5 hue = (h + 320) % 360', status: 'match', ref: 'D-14', test: 'src/mapping/cat21.contract.spec.ts' },
  { id: 'PLH-01', value: 'testdata/cat21_placeholder.svg, traits null', status: 'match', ref: '-', test: 'src/mapping/cat21.contract.spec.ts' },
];
