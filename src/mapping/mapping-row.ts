/**
 * One row of a mapping between a foreign source of truth (ord, stampchain,
 * counterparty-core, OPI, ...) and this parser. The same rows live as a table
 * in `docs/<area>-mapping.md`; `mapping-doc-sync.spec.ts` fails when the two
 * disagree, and every row names the contract spec that pushes it through the
 * real parser.
 */
export type MappingStatus =
  /** Our code does what the source prescribes. */
  | 'match'
  /** A recorded, maintainer-approved deviation. The contract test pins today's behaviour. */
  | 'deliberate'
  /** The variant is not modelled (for example a test network; ordpool v2 is mainnet-only). */
  | 'n/a';

export interface MappingRow {
  /** Row id as in the doc, e.g. `ENV-12`. */
  id: string;
  /** The decisive value(s) of the row, compared verbatim with the doc's Value column. */
  value: string;
  status: MappingStatus;
  /** Deviation-list id(s) this row resolves or records (`B-14`), or `-`. */
  ref: string;
  /** Repo-relative path of the contract spec; a test title in it starts with the row id. */
  test: string;
}
