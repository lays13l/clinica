const express = require('express');
const { isSupabaseConfigured, supabase } = require('../config/supabase');
const store = require('../services/store');
const { isApproved } = require('../services/clinicRules');

const router = express.Router();
const CORE_TABLES = ['users', 'clinics', 'animals', 'collections', 'appointments', 'clinic_contacts'];

// GET /api e GET /api/health — status da API e conexão com o Supabase
async function handleHealth(_req, res) {
  let dbConnected = false;
  let tablesReady = false;
  let detail = 'Variáveis de ambiente do Supabase não configuradas (modo local JSON ativo).';
  const missingTables = [];

  if (isSupabaseConfigured() && supabase) {
    try {
      const checks = await Promise.all(
        CORE_TABLES.map(async (table) => {
          const { error } = await supabase.from(table).select('id').limit(1);
          return { table, error };
        })
      );

      const firstNonMissingErr = checks.find(
        (c) => c.error && c.error.code !== 'PGRST205' && c.error.code !== '42P01'
      );

      for (const c of checks) {
        if (c.error && (c.error.code === 'PGRST205' || c.error.code === '42P01')) {
          missingTables.push(c.table);
        }
      }

      if (firstNonMissingErr) {
        detail = firstNonMissingErr.error.message;
      } else if (missingTables.length === 0) {
        dbConnected = true;
        tablesReady = true;
        detail = 'Conectado ao PostgreSQL Supabase com todas as tabelas ativas.';
      } else {
        dbConnected = true;
        tablesReady = false;
        detail = `Conectado ao Supabase, faltam tabelas (${missingTables.join(', ')}). Execute supabase/migrations/001_initial_schema.sql.`;
      }
    } catch (err) {
      detail = err.message;
    }
  }

  return res.json({
    ok: true,
    service: 'hemo-vet-api',
    supabaseConfigured: isSupabaseConfigured(),
    dbConnected,
    tablesReady,
    missingTables,
    storageMode: store.getStorageMode(),
    detail
  });
}

router.get('/', handleHealth);
router.get('/health', handleHealth);

// GET /api/stats — contagens públicas da página inicial (sem expor dados pessoais)
router.get('/stats', async (_req, res, next) => {
  try {
    const [animals, clinics, appointments, collections] = await Promise.all([
      store.list('animals'),
      store.list('clinics'),
      store.list('appointments'),
      store.list('collections')
    ]);

    // Só clínicas aprovadas aparecem nos números e nomes públicos da home.
    const approvedClinics = clinics.filter(isApproved);

    return res.json({
      animals: animals.length,
      clinics: approvedClinics.length,
      appointments: appointments.length,
      collections: collections.length,
      partnerNames: approvedClinics.map((c) => c.name)
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
