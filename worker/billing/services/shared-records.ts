/**
 * What two businesses have in common. Customers (and vendors) keep the same id in both sets of books, so an edit in
 * one can be carried to the other. Balances, opening balances and numbering stay where they are. Products are copied
 * once, when a new business is set up.
 */
import { normalizeBillingSettings } from '@billing/shared';

type Row = Record<string, unknown>;

/** Who the party is. Everything else (opening balance, bill-number prefix, credit terms) belongs to one business. */
const SHARED_PARTY_COLUMNS = ['type', 'name', 'company', 'phone', 'email', 'gstin', 'pan', 'billing_address', 'shipping_address', 'state_code', 'tags_json', 'notes'];

export interface SharedExport {
  parties: Row[];
  units: Row[];
  taxRates: Row[];
  items: Row[];
  settings: unknown;
  branch: Row | null;
}

export function exportShared(sql: any): SharedExport {
  const all = (q: string) => sql.exec(q).toArray() as Row[];
  const settings = all("SELECT value_json FROM settings WHERE key = 'billing_settings' LIMIT 1")[0];
  return {
    parties: all('SELECT * FROM parties WHERE deleted_at IS NULL'),
    units: all('SELECT * FROM units'),
    taxRates: all('SELECT * FROM tax_rates'),
    items: all('SELECT * FROM items WHERE deleted_at IS NULL'),
    settings: settings ? JSON.parse(String(settings.value_json)) : null,
    branch: all('SELECT state_code, address, phone FROM branches WHERE is_default = 1 LIMIT 1')[0] ?? null,
  };
}

function insert(sql: any, table: string, row: Row) {
  // Column names come from our own tables, never from a request.
  const cols = Object.keys(row);
  sql.exec(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => row[c]));
}

const freshParty = (p: Row): Row => ({ ...p, opening_balance_paise: 0, opening_balance_type: 'RECEIVE', loyalty_points: 0, doc_prefix: null, doc_suffix: null });

/** Fills a brand-new set of books. Stock, balances, bank accounts, GSTIN and signatures are deliberately left out. */
export function importShared(sql: any, data: SharedExport, legalName: string): void {
  const empty = Number(sql.exec('SELECT COUNT(*) AS n FROM items').toArray()[0]?.n ?? 0) === 0;
  if (empty) {
    // Products point at units and tax rates by id, so take the original ones.
    sql.exec('DELETE FROM units');
    sql.exec('DELETE FROM tax_rates');
    for (const u of data.units) insert(sql, 'units', u);
    for (const t of data.taxRates) insert(sql, 'tax_rates', t);
  }
  for (const p of data.parties) insert(sql, 'parties', freshParty(p));
  for (const i of data.items) insert(sql, 'items', { ...i, opening_stock_thousandths: 0 });

  const s = normalizeBillingSettings(data.settings);
  const settings = {
    ...s,
    preferences: { ...s.preferences, defaultBankAccountId: '' },
    company: { ...s.company, legalName },
    branding: { ...s.branding, signature: '', signatoryName: '', signatures: [] },
  };
  const now = new Date().toISOString();
  sql.exec("INSERT OR IGNORE INTO settings (id, key, value_json, updated_at) VALUES ('set_billing_settings', 'billing_settings', ?, ?)", JSON.stringify(settings), now);
  sql.exec(
    'UPDATE branches SET name = ?, state_code = ?, address = ?, phone = ?, gstin = NULL, updated_at = ? WHERE is_default = 1',
    legalName, data.branch?.state_code ?? '19', data.branch?.address ?? '', data.branch?.phone ?? '', now,
  );
}

export function getPartyRow(sql: any, id: string): Row | null {
  return (sql.exec('SELECT * FROM parties WHERE id = ? AND deleted_at IS NULL', String(id)).toArray()[0] as Row) ?? null;
}

export function getItemRow(sql: any, id: string): Row | null {
  return (sql.exec('SELECT * FROM items WHERE id = ?', String(id)).toArray()[0] as Row) ?? null;
}

/** Adds a product these books do not have yet (used when a request is moved between businesses). */
export function addItem(sql: any, row: Row): void {
  insert(sql, 'items', { ...row, opening_stock_thousandths: 0 });
}

/** Adds the customer to these books, or brings the shared details up to date. `revive` brings back one deleted here. */
export function putParty(sql: any, row: Row, revive: boolean): void {
  const found = sql.exec('SELECT deleted_at FROM parties WHERE id = ?', String(row.id)).toArray()[0] as { deleted_at: string | null } | undefined;
  if (!found) {
    if (revive) insert(sql, 'parties', freshParty({ ...row, deleted_at: null }));
    return;
  }
  if (found.deleted_at && !revive) return;
  sql.exec(
    `UPDATE parties SET ${SHARED_PARTY_COLUMNS.map((c) => `${c} = ?`).join(', ')}, deleted_at = NULL, updated_at = ? WHERE id = ?`,
    ...SHARED_PARTY_COLUMNS.map((c) => row[c]), new Date().toISOString(), String(row.id),
  );
}
