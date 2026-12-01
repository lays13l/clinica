const store = require('../services/store');
const { isApproved, clinicAccessMessage } = require('../services/clinicRules');

// Acha a clínica do usuário (por clinic_id e, se faltar, pelo e-mail).
async function findClinicOfUser(user) {
  if (!user) return null;
  if (user.clinicId) {
    const byId = await store.getById('clinics', user.clinicId);
    if (byId) return byId;
  }
  if (user.email) {
    return store.findByField('clinics', 'email', String(user.email).toLowerCase());
  }
  return null;
}

// Usar DEPOIS de requireAuth. Admin e tutor passam direto. Clínica é barrada
// quando o cadastro dela existe e está "Pendente" ou "Suspensa" NO BANCO (então
// suspender vale na hora, mesmo com token antigo ainda dentro da validade).
// Conta de clínica sem cadastro em "clinics" continua passando, como antes.
// Deixa a clínica em req.clinic (pode ser null).
async function requireApprovedClinic(req, res, next) {
  try {
    if (!req.user || req.user.role !== 'clinic') return next();
    const clinic = await findClinicOfUser(req.user);
    if (clinic && !isApproved(clinic)) {
      return res.status(403).json({ error: clinicAccessMessage(clinic) });
    }
    req.clinic = clinic;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { findClinicOfUser, requireApprovedClinic };
