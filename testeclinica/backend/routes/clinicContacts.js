const express = require('express');
const store = require('../services/store');
const { requireAuth, requireRole } = require('../middleware/auth');
const { requireApprovedClinic } = require('../middleware/clinicApproved');
const { isInDirectory, toDirectoryDto } = require('../services/donorDirectory');

const router = express.Router();

// Status originais (pendente, em_analise, atendida, recusada) + "aprovada".
const ALLOWED_STATUSES = new Set(['pendente', 'em_analise', 'aprovada', 'atendida', 'recusada']);

// Nomes alternativos aceitos na entrada (ex.: ?status=Concluída ou body { status: "Em Análise" }).
const STATUS_ALIASES = {
  pendente: 'pendente',
  em_analise: 'em_analise',
  'em análise': 'em_analise',
  'em analise': 'em_analise',
  aprovada: 'aprovada',
  atendida: 'atendida',
  concluída: 'atendida',
  concluida: 'atendida',
  recusada: 'recusada'
};

const STATUS_HELP = 'pendente, em_analise, aprovada, atendida ou recusada';

function clean(value) {
  return String(value || '').trim();
}

function parseStatus(value) {
  return STATUS_ALIASES[clean(value).toLowerCase()] || null;
}

// A clínica vê a requisição com o animal SEM dados do tutor.
// O admin vê também nome e e-mail do tutor (tutor só aparece quando admin=true).
function toContactDto(row, animalRow, { admin = false } = {}) {
  const dto = {
    id: row.id,
    clinicName: row.clinic_name,
    clinicId: row.clinic_id || null,
    animal: row.animal,
    animalId: row.animal_id || null,
    animalInfo: animalRow && isInDirectory(animalRow) ? toDirectoryDto(animalRow) : null,
    subject: row.subject,
    message: row.message,
    date: row.date,
    status: ALLOWED_STATUSES.has(row.status) ? row.status : 'pendente',
    response: row.response || '',
    handledAt: row.handled_at || null
  };
  if (admin) {
    dto.handledBy = row.handled_by || null;
    dto.tutor = animalRow
      ? { name: animalRow.owner || '', email: animalRow.owner_email || '' }
      : null;
  }
  return dto;
}

async function animalsById() {
  const rows = await store.list('animals');
  const map = new Map();
  rows.forEach((a) => map.set(Number(a.id), a));
  return map;
}

// Requisições antigas (sem clinic_id) são ligadas à clínica pelo nome.
function belongsToClinic(row, user, clinic) {
  if (row.clinic_id && clinic) return Number(row.clinic_id) === Number(clinic.id);
  const name = clean(row.clinic_name).toLowerCase();
  return name === clean(user.name).toLowerCase() ||
    Boolean(clinic && name === clean(clinic.name).toLowerCase());
}

// GET /api/clinic-contacts — clínica: as suas; admin: todas (?status= filtra)
router.get(
  '/',
  requireAuth,
  requireRole('clinic', 'admin'),
  requireApprovedClinic,
  async (req, res, next) => {
    try {
      const isAdmin = req.user.role === 'admin';
      const rows = await store.list('clinic_contacts', { orderBy: 'id', ascending: true });
      const animals = await animalsById();

      let items = rows;
      if (!isAdmin) {
        items = items.filter((r) => belongsToClinic(r, req.user, req.clinic));
      }

      if (clean(req.query.status)) {
        const wanted = parseStatus(req.query.status);
        if (!wanted) {
          return res.status(400).json({ error: `Status inválido. Use ${STATUS_HELP}.` });
        }
        items = items.filter(
          (r) => (ALLOWED_STATUSES.has(r.status) ? r.status : 'pendente') === wanted
        );
      }

      return res.json({
        contacts: items.map((r) =>
          toContactDto(r, animals.get(Number(r.animal_id)), { admin: isAdmin })
        )
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/clinic-contacts — clínica pede doador para um animal.
// Body: { animalId?, animal?, subject, message }. "animal" (nome) continua valendo.
router.post(
  '/',
  requireAuth,
  requireRole('clinic'),
  requireApprovedClinic,
  async (req, res, next) => {
    try {
      const body = req.body || {};
      const cleanSubject = clean(body.subject);
      const cleanMessage = clean(body.message);
      const hasAnimalId =
        body.animalId !== undefined && body.animalId !== null && body.animalId !== '';
      const typedName = clean(body.animal);

      if ((!hasAnimalId && !typedName) || !cleanSubject || !cleanMessage) {
        return res.status(400).json({ error: 'Animal, assunto e mensagem são obrigatórios.' });
      }
      if (cleanSubject.length > 120) {
        return res.status(400).json({ error: 'O assunto pode ter no máximo 120 caracteres.' });
      }
      if (cleanMessage.length > 2000) {
        return res.status(400).json({ error: 'A mensagem pode ter no máximo 2000 caracteres.' });
      }

      let animal = null;
      let animalName = typedName;

      if (hasAnimalId) {
        animal = await store.getById('animals', body.animalId);
        if (!animal || !isInDirectory(animal)) {
          return res.status(404).json({
            error: 'Animal não encontrado no diretório de doadores.'
          });
        }
        animalName = animal.name;
      } else {
        // Pelo nome: liga ao animal quando houver um único no diretório; senão
        // segue como texto livre, exatamente como antes.
        const matches = (await store.list('animals')).filter(
          (a) => clean(a.name).toLowerCase() === typedName.toLowerCase() && isInDirectory(a)
        );
        if (matches.length === 1) {
          animal = matches[0];
          animalName = animal.name;
        }
      }

      const clinic = req.clinic || null;
      const payload = {
        clinic_name: clinic ? clinic.name : req.user.name,
        animal: animalName,
        subject: cleanSubject,
        message: `Animal Associado: ${animalName} | ${cleanMessage}`,
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        status: 'pendente'
      };
      if (clinic) payload.clinic_id = clinic.id;
      if (animal) payload.animal_id = animal.id;

      const created = await store.insert('clinic_contacts', payload);

      return res.status(201).json({
        contact: toContactDto(created, animal),
        message: 'Requisição de doador associada ao animal enviada com sucesso!'
      });
    } catch (err) {
      next(err);
    }
  }
);

// Atualiza status e/ou resposta (somente administração).
async function applyContactUpdate(req, res, next, { statusRequired, okMessage }) {
  try {
    const body = req.body || {};
    const hasStatus = body.status !== undefined;
    const hasResponse = body.response !== undefined;

    if (statusRequired && !hasStatus) {
      return res.status(400).json({ error: `Status inválido. Use ${STATUS_HELP}.` });
    }
    if (!hasStatus && !hasResponse) {
      return res.status(400).json({ error: 'Informe o status e/ou a resposta.' });
    }

    const changes = {};
    if (hasStatus) {
      const status = parseStatus(body.status);
      if (!status) {
        return res.status(400).json({ error: `Status inválido. Use ${STATUS_HELP}.` });
      }
      changes.status = status;
    }
    if (hasResponse) {
      const response = clean(body.response);
      if (response.length > 2000) {
        return res.status(400).json({ error: 'A resposta pode ter no máximo 2000 caracteres.' });
      }
      changes.response = response || null;
    }

    const existing = await store.getById('clinic_contacts', req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Solicitação de doador não encontrada.' });
    }

    // Quem respondeu é sempre o admin logado (nunca vem do corpo da requisição).
    changes.handled_by = req.user.id;
    changes.handled_at = new Date().toISOString();

    const updated = await store.update('clinic_contacts', existing.id, changes);
    if (!updated) {
      return res.status(404).json({ error: 'Solicitação de doador não encontrada.' });
    }
    const animal = updated.animal_id ? await store.getById('animals', updated.animal_id) : null;

    return res.json({
      contact: toContactDto(updated, animal, { admin: true }),
      message: okMessage
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/clinic-contacts/:id/status — atualizar atendimento (somente administração)
router.patch('/:id/status', requireAuth, requireRole('admin'), (req, res, next) =>
  applyContactUpdate(req, res, next, {
    statusRequired: true,
    okMessage: 'Status da solicitação atualizado com sucesso.'
  })
);

// PATCH /api/clinic-contacts/:id — responde e/ou muda o status (somente administração)
// Body: { "status": "aprovada", "response": "Texto da resposta" } (ao menos um)
router.patch('/:id', requireAuth, requireRole('admin'), (req, res, next) =>
  applyContactUpdate(req, res, next, {
    statusRequired: false,
    okMessage: 'Requisição atualizada com sucesso.'
  })
);

module.exports = router;
