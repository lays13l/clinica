const fs = require('fs');
const path = require('path');
const { supabase, isSupabaseConfigured } = require('../config/supabase');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
// LOCAL_DB_FILE permite apontar o fallback local para outro arquivo (usado pelos testes).
const DB_FILE = process.env.LOCAL_DB_FILE || path.join(DATA_DIR, 'db.json');

const DEFAULT_TABLES = [
  'users',
  'clinics',
  'animals',
  'collections',
  'appointments',
  'clinic_contacts'
];

const DEFAULT_ROW_VALUES = {
  clinic_contacts: { status: 'pendente' }
};

const VALID_CLINIC_CONTACT_STATUSES = new Set([
  'pendente',
  'em_analise',
  'aprovada',
  'atendida',
  'recusada'
]);

function createEmptyState() {
  const tables = {};
  const sequences = {};
  for (const t of DEFAULT_TABLES) {
    tables[t] = [];
    sequences[t] = 1;
  }
  return { tables, sequences };
}

function loadDiskState() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.tables && parsed.sequences) {
        for (const t of DEFAULT_TABLES) {
          if (!Array.isArray(parsed.tables[t])) parsed.tables[t] = [];
          if (!Number.isFinite(parsed.sequences[t])) parsed.sequences[t] = 1;
        }
        parsed.tables.clinic_contacts = parsed.tables.clinic_contacts.map((contact) => ({
          ...contact,
          status: VALID_CLINIC_CONTACT_STATUSES.has(contact.status) ? contact.status : 'pendente'
        }));
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[Store] Aviso ao ler arquivo local de dados:', err.message);
  }
  return createEmptyState();
}

const localState = loadDiskState();

function saveDiskState() {
  try {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(localState, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Store] Aviso ao salvar arquivo local de dados:', err.message);
  }
}

function ensureLocalTable(table) {
  if (!Array.isArray(localState.tables[table])) {
    localState.tables[table] = [];
  }
  if (!Number.isFinite(localState.sequences[table])) {
    const maxId = localState.tables[table].reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    localState.sequences[table] = maxId + 1;
  }
}

let lastStorageMode = isSupabaseConfigured() ? 'supabase' : 'local-json';

function isMissingTableError(error) {
  if (!error) return false;
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    (typeof error.message === 'string' && error.message.includes('Could not find the table'))
  );
}

function getStorageMode() {
  return lastStorageMode;
}

function normalizeRow(table, row, { includeDefaults = false } = {}) {
  const normalized = { ...row };

  if (table === 'clinic_contacts') {
    if (includeDefaults && normalized.status === undefined) {
      normalized.status = 'pendente';
    }
    if (normalized.status !== undefined && !VALID_CLINIC_CONTACT_STATUSES.has(normalized.status)) {
      throw new Error('Status inválido para solicitação de doador.');
    }
  }

  if (table !== 'animals' || normalized.weight === undefined || normalized.weight === null) {
    return normalized;
  }

  if (String(normalized.weight).trim() === '') {
    normalized.weight = null;
    return normalized;
  }

  const weight = Number(String(normalized.weight).trim().replace(',', '.'));
  if (!Number.isFinite(weight) || weight <= 0 || weight > 9999.99) {
    throw new Error('Peso do animal deve estar entre 0,01 kg e 9999,99 kg.');
  }
  normalized.weight = weight;
  return normalized;
}

async function list(table, { orderBy = 'id', ascending = true } = {}) {
  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(orderBy, { ascending });

    if (!error) {
      lastStorageMode = 'supabase';
      return data || [];
    }
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao consultar ${table}: ${error.message}`);
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  const rows = [...localState.tables[table]];
  rows.sort((a, b) => {
    const av = a[orderBy] ?? 0;
    const bv = b[orderBy] ?? 0;
    if (av < bv) return ascending ? -1 : 1;
    if (av > bv) return ascending ? 1 : -1;
    return 0;
  });
  return rows;
}

async function getById(table, id) {
  const numId = Number(id);
  if (!Number.isFinite(numId)) return null;

  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('id', numId)
      .maybeSingle();

    if (!error) {
      lastStorageMode = 'supabase';
      return data || null;
    }
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao buscar ${table}#${numId}: ${error.message}`);
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  return localState.tables[table].find((item) => item.id === numId) || null;
}

async function findByField(table, field, value) {
  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq(field, value)
      .maybeSingle();

    if (!error) {
      lastStorageMode = 'supabase';
      return data || null;
    }
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao consultar ${table}.${field}: ${error.message}`);
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  return (
    localState.tables[table].find(
      (item) => String(item[field] || '').toLowerCase() === String(value || '').toLowerCase()
    ) || null
  );
}

async function insert(table, payload) {
  const rowData = normalizeRow(table, {
    ...(DEFAULT_ROW_VALUES[table] || {}),
    ...payload
  }, { includeDefaults: true });

  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .insert(rowData)
      .select()
      .single();

    if (!error) {
      lastStorageMode = 'supabase';
      return data;
    }
    if (!isMissingTableError(error)) {
      const err = new Error(error.message);
      err.code = error.code;
      throw err;
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  const row = {
    id: localState.sequences[table]++,
    ...rowData,
    created_at: new Date().toISOString()
  };
  localState.tables[table].push(row);
  saveDiskState();
  return row;
}

async function update(table, id, payload) {
  const numId = Number(id);
  if (!Number.isFinite(numId)) return null;
  const updateData = normalizeRow(table, payload);

  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .update(updateData)
      .eq('id', numId)
      .select()
      .maybeSingle();

    if (!error) {
      lastStorageMode = 'supabase';
      return data || null;
    }
    if (!isMissingTableError(error)) {
      const err = new Error(error.message);
      err.code = error.code;
      throw err;
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  const rows = localState.tables[table];
  const idx = rows.findIndex((item) => item.id === numId);
  if (idx === -1) return null;
  rows[idx] = { ...rows[idx], ...updateData, updated_at: new Date().toISOString() };
  saveDiskState();
  return rows[idx];
}

async function remove(table, id) {
  const numId = Number(id);
  if (!Number.isFinite(numId)) return false;

  if (supabase) {
    const { data, error } = await supabase
      .from(table)
      .delete()
      .eq('id', numId)
      .select('id');

    if (!error) {
      lastStorageMode = 'supabase';
      return Array.isArray(data) && data.length > 0;
    }
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao remover ${table}#${numId}: ${error.message}`);
    }
  }

  lastStorageMode = 'local-json';
  ensureLocalTable(table);
  const rows = localState.tables[table];
  const before = rows.length;
  localState.tables[table] = rows.filter((item) => item.id !== numId);
  const deleted = localState.tables[table].length < before;
  if (deleted) saveDiskState();
  return deleted;
}

module.exports = {
  list,
  getById,
  findByField,
  insert,
  update,
  remove,
  getStorageMode
};
