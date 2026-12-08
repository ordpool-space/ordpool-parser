/**
 * @jest-environment node
 */
import fs from 'fs';
import { MappingRow } from './mapping-row';
import { MAPPING_AREAS } from './mapping-areas';

/**
 * Keeps each `docs/<area>-mapping.md` and its code table in step. A row in the
 * doc's table is a line whose first cell is a row id (`ENV-12`, `CP-13`). Its
 * columns are: ID | Source (citation) | Value | Our code | Variants | Status | Ref | Test.
 * ID, Value, Status, Ref and Test must equal the code row; every Test file must
 * exist and hold a test title that starts with the row id.
 */
const ROW_ID = /^[A-Z][A-Z0-9]*-\d+[a-z]?$/;

function splitRow(line: string): string[] {
  // Cells are separated by `|`; a literal pipe inside a cell is written `\|`.
  return line.trim().replace(/^\|/, '').replace(/\|$/, '')
    .split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
}

function stripTicks(cell: string): string {
  return cell.replace(/^`(.*)`$/, '$1');
}

function readDocRows(path: string): MappingRow[] {
  const rows: MappingRow[] = [];
  for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = splitRow(line);
    if (!ROW_ID.test(cells[0])) {
      continue;
    }
    if (cells.length !== 8) {
      throw new Error(`${path}: row ${cells[0]} has ${cells.length} cells, expected 8`);
    }
    rows.push({
      id: cells[0],
      value: stripTicks(cells[2]),
      status: cells[5] as MappingRow['status'],
      ref: cells[6],
      test: stripTicks(cells[7]),
    });
  }
  return rows;
}

describe('mapping docs and code tables are in sync', () => {

  for (const area of MAPPING_AREAS) {
    describe(area.name, () => {

      const docRows = readDocRows(area.doc);

      it('every doc row is in the code table and vice versa, with the same id, value, status, ref and test', () => {
        expect(docRows).toEqual([...area.rows]);
      });

      it('row ids are unique', () => {
        const ids = area.rows.map(r => r.id);
        expect(new Set(ids).size).toBe(ids.length);
      });

      it('every row names a contract spec that has a test titled with the row id', () => {
        const missing: string[] = [];
        for (const row of area.rows) {
          if (!fs.existsSync(row.test)) {
            missing.push(`${row.id}: ${row.test} does not exist`);
            continue;
          }
          const source = fs.readFileSync(row.test, 'utf8');
          const title = new RegExp(`\\b(?:it|test|describe)\\(\\s*['"\`]${row.id}[ :]`);
          if (!title.test(source)) {
            missing.push(`${row.id}: no test title starting with "${row.id}" in ${row.test}`);
          }
        }
        expect(missing).toEqual([]);
      });
    });
  }
});
