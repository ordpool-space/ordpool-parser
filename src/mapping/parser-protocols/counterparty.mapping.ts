import { MappingRow } from '../mapping-row';

/** Section "counterparty" of docs/parser-protocols-mapping.md, same rows in the same order. */
export const COUNTERPARTY_MAPPING: readonly MappingRow[] = [
  { id: 'CP-01', value: 'CNTRPRTY', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-02', value: 'key = vin[0].txid', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-03', value: 'short_tx_type_id 489956', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-04', value: 'msg_*.py ID constants', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-05', value: '100 utxo, 21/23 issuance_subasset', status: 'deliberate', ref: 'D-25', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-06', value: 'P2SH encoding 585538..901999', status: 'match', ref: 'B-47, C-28', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-08', value: 'multisig pattern list', status: 'match', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-09', value: 'literal CNTRPRTY from 902000', status: 'match', ref: 'D-27', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-10', value: 'reveal from 902000, witness length 3', status: 'match', ref: 'D-27', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-12', value: 'compose only', status: 'n/a', ref: '-', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-13', value: 'mainnet_burns.csv, 2576 txids', status: 'match', ref: 'X-12', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-14', value: 'id 60 = unknown', status: 'match', ref: 'X-13', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-15', value: 'no data -> not Counterparty', status: 'deliberate', ref: 'index state', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
  { id: 'CP-16', value: 'legacy parser below 333500', status: 'deliberate', ref: 'D-28', test: 'src/mapping/parser-protocols/counterparty.contract.spec.ts' },
];
