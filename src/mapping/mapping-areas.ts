import { BITCOIN_CORE_SCRIPT_MAPPING } from './bitcoin-core-script.mapping';
import { CAT21_MAPPING } from './cat21.mapping';
import { MappingRow } from './mapping-row';
import { ORD_ENVELOPE_MAPPING } from './ord-envelope.mapping';
import { ALKANES_MAPPING } from './parser-protocols/alkanes.mapping';
import { ATOMICALS_MAPPING } from './parser-protocols/atomicals.mapping';
import { BITMAP_MAPPING } from './parser-protocols/bitmap.mapping';
import { BRC20_MAPPING } from './parser-protocols/brc20.mapping';
import { COUNTERPARTY_MAPPING } from './parser-protocols/counterparty.mapping';
import { LABITBU_MAPPING } from './parser-protocols/labitbu.mapping';
import { OTS_MAPPING } from './parser-protocols/ots.mapping';
import { STAMPS_MAPPING } from './parser-protocols/stamps.mapping';
import { RUNES_MAPPING } from './runes.mapping';

export interface MappingArea {
  name: string;
  /** Repo-relative path of the binding mapping doc. */
  doc: string;
  /** The doc's rows in doc order. */
  rows: readonly MappingRow[];
}

export const MAPPING_AREAS: readonly MappingArea[] = [
  {
    name: 'parser-protocols',
    doc: 'docs/parser-protocols-mapping.md',
    // Concatenated in the order of the doc's sections.
    rows: [
      ...STAMPS_MAPPING,
      ...COUNTERPARTY_MAPPING,
      ...ATOMICALS_MAPPING,
      ...ALKANES_MAPPING,
      ...LABITBU_MAPPING,
      ...BRC20_MAPPING,
      ...OTS_MAPPING,
      ...BITMAP_MAPPING,
    ],
  },
  { name: 'runes', doc: 'docs/runes-mapping.md', rows: RUNES_MAPPING },
  { name: 'ord-envelope', doc: 'docs/ord-envelope-mapping.md', rows: ORD_ENVELOPE_MAPPING },
  { name: 'cat21', doc: 'docs/cat21-mapping.md', rows: CAT21_MAPPING },
  { name: 'bitcoin-core-script', doc: 'docs/bitcoin-core-script-mapping.md', rows: BITCOIN_CORE_SCRIPT_MAPPING },
];
