const express = require('express');
const store = require('../services/store');
const {
  hashPassword,
  verifyPassword,
  signToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth
} = require('../middleware/auth');
const { findClinicOfUser, requireApprovedClinic } = require('../middleware/clinicApproved');
const {
  isApproved,
  clinicAccessMessage,
  isCnpjAcceptable,
  statusForNewSignup
} = require('../services/clinicRules');

const router = express.Router();
const INSTITUTIONAL_DOMAINS = [
  '@uninassau.edu.br',
  '@sempreuninassau.edu.br',
  '@sempreuninassau.com.br',
  '@senpreuninassau.edu.br',
  '@senpreuninassau.com.br'
];
const INSTITUTIONAL_EMAIL_ERROR =
  'Cadastro institucional exige nome seguido de @uninassau.edu.br, sempreuninassau ou senpreuninassau.edu.br.';

function normalizeInstitutionalEmail(rawEmail) {
  const clean = String(rawEmail || '').trim().toLowerCase();
  if (!clean) return '';

  if (clean.includes('@')) {
    const atIdx = clean.indexOf('@');
    const local = clean.slice(0, atIdx).trim();
    const domain = clean.slice(atIdx + 1).trim();
    if (!local || !domain) return clean;
    if (domain === 'sempreuninassau' || domain === 'senpreuninassau' || domain === 'uninassau') {
      return `${local}@${domain}.edu.br`;
    }
    return `${local}@${domain}`;
  }

  if (/^(sempreuninassau|senpreuninassau|uninassau)((?:\.(?:edu|com)\.br))?$/.test(clean)) {
    return clean;
  }

  const m = /^([a-z0-9._+-]+?)(sempreuninassau|senpreuninassau|uninassau)((?:\.(?:edu|com)\.br))?$/.exec(clean);
  if (m && m[1]) {
    const tld = m[3] || '.edu.br';
    return `${m[1]}@${m[2]}${tld}`;
  }

  return clean;
}

function isInstitutionalEmail(rawEmail) {
  const normalized = normalizeInstitutionalEmail(rawEmail);
  const atIdx = normalized.indexOf('@');
  if (atIdx <= 0) return false;
  const domainPart = normalized.slice(atIdx);
  return INSTITUTIONAL_DOMAINS.includes(domainPart);
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    clinicId: user.clinic_id || null
  };
}

// POST /api/auth/signup
router.post('/signup', async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      role,
      cnpj,
      crmv,
      phone,
      address
    } = req.body || {};

    const cleanRole = String(role || '').trim();
    if (!['tutor', 'admin', 'clinic'].includes(cleanRole)) {
      return res.status(400).json({ error: 'Perfil inválido. Escolha tutor, clinic ou admin.' });
    }

    const cleanName = String(name || '').trim();
    const rawEmail = String(email || '').trim().toLowerCase();
    const cleanEmail = cleanRole === 'admin' ? normalizeInstitutionalEmail(rawEmail) : rawEmail;
    const cleanPassword = String(password || '');

    if (!cleanName || !cleanEmail || cleanPassword.length < 4) {
      return res.status(400).json({
        error: 'Nome, e-mail e senha (mínimo 4 caracteres) são obrigatórios.'
      });
    }

    if (cleanRole === 'admin' && !isInstitutionalEmail(cleanEmail)) {
      return res.status(400).json({ error: INSTITUTIONAL_EMAIL_ERROR });
    }

    const existingUser = await store.findByField('users', 'email', cleanEmail);
    if (existingUser) {
      return res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
    }

    let createdClinic = null;
    if (cleanRole === 'clinic') {
      if (!isCnpjAcceptable(cnpj)) {
        return res.status(400).json({ error: 'CNPJ inválido. Confira os 14 dígitos.' });
      }

      const existingClinic = await store.findByField('clinics', 'email', cleanEmail);
      if (existingClinic) {
        createdClinic = existingClinic;
      } else {
        createdClinic = await store.insert('clinics', {
          name: cleanName,
          cnpj: String(cnpj || '').trim() || null,
          crmv: String(crmv || '').trim() || null,
          email: cleanEmail,
          phone: String(phone || '').trim() || null,
          address: String(address || '').trim() || null,
          status: statusForNewSignup()
        });
      }
    }

    const createdUser = await store.insert('users', {
      name: cleanName,
      email: cleanEmail,
      password_hash: hashPassword(cleanPassword),
      role: cleanRole,
      clinic_id: createdClinic ? createdClinic.id : null
    });

    const userDto = sanitizeUser(createdUser);

    if (createdClinic && !isApproved(createdClinic)) {
      return res.status(201).json({
        user: userDto,
        clinic: createdClinic,
        token: null,
        pendingApproval: true,
        message: 'Cadastro enviado! A Coordenação vai analisar sua clínica. Você poderá entrar assim que for aprovada.'
      });
    }

    const token = signToken(userDto);
    setSessionCookie(req, res, token);

    return res.status(201).json({
      user: userDto,
      clinic: createdClinic,
      token
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password, role } = req.body || {};
    const rawEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanRole = String(role || '').trim();
    const cleanEmail =
      cleanRole === 'admin' || (!rawEmail.includes('@') && isInstitutionalEmail(rawEmail))
        ? normalizeInstitutionalEmail(rawEmail)
        : rawEmail;

    if (!cleanEmail || !cleanPassword) {
      return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
    }

    const user = await store.findByField('users', 'email', cleanEmail);
    if (!user || !verifyPassword(cleanPassword, user.password_hash)) {
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }

    if (cleanRole && user.role !== cleanRole) {
      return res.status(403).json({
        error: `Esta conta pertence ao perfil "${user.role}", não "${cleanRole}".`
      });
    }

    if (user.role === 'admin' && !isInstitutionalEmail(cleanEmail)) {
      return res.status(403).json({
        error: INSTITUTIONAL_EMAIL_ERROR
      });
    }

    const userDto = sanitizeUser(user);

    if (user.role === 'clinic') {
      const clinic = await findClinicOfUser(userDto);
      if (clinic && !isApproved(clinic)) {
        return res.status(403).json({ error: clinicAccessMessage(clinic) });
      }
    }

    const token = signToken(userDto);
    setSessionCookie(req, res, token);

    return res.json({
      user: userDto,
      token
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  return res.json({ ok: true, message: 'Sessão encerrada.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, requireApprovedClinic, async (req, res) => {
  return res.json({ user: req.user });
});

module.exports = router;
