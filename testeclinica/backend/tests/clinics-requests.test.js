// Testes de Clínicas e Requisições. Rodam no modo local-json (sem Supabase):
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const fs = require('fs');

// Isola o teste: nunca fala com o Supabase real e usa um JSON temporário.
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_ANON_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hemovet-')), 'db.json');
process.env.LOCAL_DB_FILE = tmpDb;
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ADMIN_INVITE_CODE = 'convite-de-teste';
// Os primeiros testes cobrem o fluxo padrão: clínica nova nasce Pendente e só entra
// depois de aprovada. Os últimos desligam isso (CLINIC_SIGNUP_REQUIRES_APPROVAL=false)
// para garantir que o comportamento antigo continua disponível.
delete process.env.CLINIC_SIGNUP_REQUIRES_APPROVAL;
process.env.CLINIC_CNPJ_VALIDATION = 'true';

const app = require('../app');
const store = require('../services/store');
const { hashPassword } = require('../middleware/auth');
const { isValidCnpj } = require('../services/clinicRules');

const CNPJ_OK = '11.222.333/0001-81';
let server;
let base;

async function call(method, url, { token, body } = {}) {
  const res = await fetch(`${base}/api${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  fs.rmSync(path.dirname(tmpDb), { recursive: true, force: true });
});

const ctx = {};

test('validação de CNPJ', () => {
  assert.equal(isValidCnpj(CNPJ_OK), true);
  assert.equal(isValidCnpj('11222333000181'), true);
  assert.equal(isValidCnpj('11.222.333/0001-82'), false);
  assert.equal(isValidCnpj('00000000000000'), false);
  assert.equal(isValidCnpj(''), false);
});

test('prepara admin, tutor, animais e clínica', async () => {
  let r = await call('POST', '/auth/signup', {
    body: { name: 'Coord', email: 'coord@uninassau.edu.br', password: '1234', role: 'admin', inviteCode: 'convite-de-teste' }
  });
  assert.equal(r.status, 201);
  ctx.admin = r.data.token;
  ctx.adminId = r.data.user.id;

  r = await call('POST', '/auth/signup', {
    body: { name: 'Maria Tutora', email: 'maria@x.com', password: '1234', role: 'tutor' }
  });
  ctx.tutor = r.data.token;

  r = await call('POST', '/animals', {
    token: ctx.tutor,
    body: { name: 'Thor', species: 'Canino', breed: 'Labrador', age: '4 anos', blood: 'DEA 1.1', anamnesisPdf: 'data:application/pdf;base64,AAAA' }
  });
  assert.equal(r.status, 201);
  ctx.animalId = r.data.animal.id;
});

test('cadastro de clínica nasce Pendente e não recebe sessão', async () => {
  const bad = await call('POST', '/auth/signup', {
    body: { name: 'PetLife', email: 'pet@life.com', password: '1234', role: 'clinic', cnpj: '123' }
  });
  assert.equal(bad.status, 400);

  const r = await call('POST', '/auth/signup', {
    body: { name: 'PetLife', email: 'pet@life.com', password: '1234', role: 'clinic', cnpj: CNPJ_OK, crmv: 'CRMV-PB 1', phone: '83', address: 'Rua 1' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.token, null);
  assert.equal(r.data.pendingApproval, true);
  assert.equal(r.data.clinic.status, 'Pendente');
  ctx.clinicId = r.data.clinic.id;
});

test('login de clínica pendente é recusado', async () => {
  const r = await call('POST', '/auth/login', {
    body: { email: 'pet@life.com', password: '1234', role: 'clinic' }
  });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /análise/);
});

test('GET /clinics: público vê só aprovadas; admin vê todas', async () => {
  let r = await call('GET', '/clinics');
  assert.equal(r.status, 200);
  assert.equal(r.data.clinics.length, 0);

  r = await call('GET', '/clinics', { token: ctx.admin });
  assert.equal(r.data.clinics.length, 1);
  assert.equal(r.data.clinics[0].status, 'Pendente');

  r = await call('GET', '/clinics?status=Aprovada', { token: ctx.admin });
  assert.equal(r.data.clinics.length, 0);
  r = await call('GET', '/clinics?status=Xis', { token: ctx.admin });
  assert.equal(r.status, 400);
});

test('PATCH /clinics/:id só para admin, com status válido', async () => {
  let r = await call('PATCH', `/clinics/${ctx.clinicId}`, { token: ctx.tutor, body: { status: 'Aprovada' } });
  assert.equal(r.status, 403);
  r = await call('PATCH', `/clinics/${ctx.clinicId}`, { body: { status: 'Aprovada' } });
  assert.equal(r.status, 401);
  r = await call('PATCH', `/clinics/${ctx.clinicId}`, { token: ctx.admin, body: { status: 'Qualquer' } });
  assert.equal(r.status, 400);
  r = await call('PATCH', '/clinics/9999', { token: ctx.admin, body: { status: 'Aprovada' } });
  assert.equal(r.status, 404);

  r = await call('PATCH', `/clinics/${ctx.clinicId}`, { token: ctx.admin, body: { status: 'Aprovada' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.clinic.status, 'Aprovada');
  assert.equal(r.data.clinic.approvedBy, ctx.adminId);
  assert.ok(r.data.clinic.approvedAt);
});

test('clínica aprovada entra; público passa a ver a clínica', async () => {
  const r = await call('POST', '/auth/login', {
    body: { email: 'pet@life.com', password: '1234', role: 'clinic' }
  });
  assert.equal(r.status, 200);
  ctx.clinic = r.data.token;

  const pub = await call('GET', '/clinics');
  assert.equal(pub.data.clinics.length, 1);

  const stats = await call('GET', '/stats');
  assert.equal(stats.data.clinics, 1);
});

test('requisição: validações e permissões', async () => {
  const body = { animalId: ctx.animalId, subject: 'Preciso de doador', message: 'Cirurgia urgente' };

  let r = await call('POST', '/clinic-contacts', { token: ctx.tutor, body });
  assert.equal(r.status, 403);
  r = await call('POST', '/clinic-contacts', { token: ctx.admin, body });
  assert.equal(r.status, 403);
  r = await call('POST', '/clinic-contacts', { token: ctx.clinic, body: { animalId: ctx.animalId, subject: '', message: 'x' } });
  assert.equal(r.status, 400);
  r = await call('POST', '/clinic-contacts', { token: ctx.clinic, body: { animalId: 9999, subject: 'a', message: 'b' } });
  assert.equal(r.status, 404);
  r = await call('POST', '/clinic-contacts', { token: ctx.clinic, body: { subject: 'a', message: 'b' } });
  assert.equal(r.status, 400);
});

test('requisição criada por clínica aprovada, sem dados do tutor para a clínica', async () => {
  const r = await call('POST', '/clinic-contacts', {
    token: ctx.clinic,
    body: { animalId: ctx.animalId, subject: 'Preciso de doador', message: 'Cirurgia urgente' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.contact.status, 'pendente');
  assert.equal(r.data.contact.clinicId, ctx.clinicId);
  assert.equal(r.data.contact.animal, 'Thor');
  ctx.contactId = r.data.contact.id;

  const list = await call('GET', '/clinic-contacts', { token: ctx.clinic });
  assert.equal(list.data.contacts.length, 1);
  const txt = JSON.stringify(list.data);
  assert.ok(!txt.includes('maria@x.com'));
  assert.ok(!txt.includes('Maria Tutora'));
  assert.equal(list.data.contacts[0].tutor, undefined);
});

test('requisição também aceita o nome do animal (compatibilidade)', async () => {
  const r = await call('POST', '/clinic-contacts', {
    token: ctx.clinic,
    body: { animal: 'thor', subject: 'Outro', message: 'Outra' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.contact.animalId, ctx.animalId);
});

test('admin vê todas, com dados do tutor, e responde via PATCH', async () => {
  let r = await call('GET', '/clinic-contacts', { token: ctx.admin });
  assert.equal(r.status, 200);
  assert.equal(r.data.contacts.length, 2);
  assert.equal(r.data.contacts[0].tutor.email, 'maria@x.com');

  r = await call('GET', '/clinic-contacts?status=Pendente', { token: ctx.admin });
  assert.equal(r.data.contacts.length, 2);

  r = await call('PATCH', `/clinic-contacts/${ctx.contactId}`, { token: ctx.clinic, body: { status: 'Aprovada' } });
  assert.equal(r.status, 403);
  r = await call('PATCH', `/clinic-contacts/${ctx.contactId}`, { token: ctx.admin, body: {} });
  assert.equal(r.status, 400);
  r = await call('PATCH', `/clinic-contacts/${ctx.contactId}`, { token: ctx.admin, body: { status: 'Foo' } });
  assert.equal(r.status, 400);
  r = await call('PATCH', '/clinic-contacts/9999', { token: ctx.admin, body: { status: 'Aprovada' } });
  assert.equal(r.status, 404);

  // handledBy enviado no corpo é ignorado: vale sempre o admin logado.
  r = await call('PATCH', `/clinic-contacts/${ctx.contactId}`, {
    token: ctx.admin,
    body: { status: 'Aprovada', response: 'Doador disponível terça.', handled_by: 999 }
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.contact.status, 'aprovada');
  assert.equal(r.data.contact.response, 'Doador disponível terça.');
  assert.equal(r.data.contact.handledBy, ctx.adminId);

  const mine = await call('GET', '/clinic-contacts', { token: ctx.clinic });
  const updated = mine.data.contacts.find((c) => c.id === ctx.contactId);
  assert.equal(updated.status, 'aprovada');
  assert.equal(updated.response, 'Doador disponível terça.');
});

test('outra clínica não vê requisições da primeira', async () => {
  let r = await call('POST', '/clinics', {
    token: ctx.admin,
    body: { name: 'Vet Dois', email: 'dois@vet.com', cnpj: CNPJ_OK, crmv: 'X' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.clinic.status, 'Parceiro Credenciado');

  r = await call('POST', '/auth/signup', {
    body: { name: 'Vet Dois', email: 'dois@vet.com', password: '1234', role: 'clinic', cnpj: CNPJ_OK }
  });
  assert.equal(r.status, 201);
  assert.ok(r.data.token, 'clínica pré-cadastrada e aprovada pela Coordenação já entra');

  const list = await call('GET', '/clinic-contacts', { token: r.data.token });
  assert.equal(list.data.contacts.length, 0);
});

test('suspender clínica bloqueia na hora, mesmo com token antigo', async () => {
  let r = await call('PATCH', `/clinics/${ctx.clinicId}`, { token: ctx.admin, body: { status: 'Suspensa' } });
  assert.equal(r.status, 200);

  r = await call('GET', '/clinic-contacts', { token: ctx.clinic });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /suspenso/);
  r = await call('POST', '/clinic-contacts', {
    token: ctx.clinic,
    body: { animalId: ctx.animalId, subject: 'a', message: 'b' }
  });
  assert.equal(r.status, 403);
  r = await call('POST', '/auth/login', { body: { email: 'pet@life.com', password: '1234', role: 'clinic' } });
  assert.equal(r.status, 403);

  const pub = await call('GET', '/clinics');
  assert.ok(!pub.data.clinics.some((c) => c.id === ctx.clinicId));
});

test('tutor pede clínica (Pendente) e vira clínica ao ser aprovado', async () => {
  let r = await call('POST', '/clinics', {
    token: ctx.tutor,
    body: { name: 'Clínica da Maria', email: 'cm@vet.com', cnpj: CNPJ_OK }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.clinic.status, 'Pendente');
  const id = r.data.clinic.id;

  r = await call('POST', '/clinics', {
    token: ctx.tutor,
    body: { name: 'Outra', email: 'outra@vet.com', cnpj: CNPJ_OK }
  });
  assert.equal(r.status, 409);

  r = await call('PATCH', `/clinics/${id}`, { token: ctx.admin, body: { status: 'Aprovada' } });
  assert.equal(r.data.promotedRequester, true);

  r = await call('POST', '/auth/login', { body: { email: 'maria@x.com', password: '1234', role: 'clinic' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'clinic');
});

test('DELETE /clinics/:id só admin e apaga as requisições da clínica', async () => {
  let r = await call('DELETE', `/clinics/${ctx.clinicId}`, { token: ctx.tutor });
  assert.equal(r.status, 403);
  r = await call('DELETE', `/clinics/${ctx.clinicId}`, { token: ctx.admin });
  assert.equal(r.status, 200);
  r = await call('DELETE', `/clinics/${ctx.clinicId}`, { token: ctx.admin });
  assert.equal(r.status, 404);

  r = await call('GET', '/clinic-contacts', { token: ctx.admin });
  assert.equal(r.data.contacts.length, 0);
});

// ---------------------------------------------------------------------------
// O comportamento original do sistema continua funcionando (nada foi retirado).
// ---------------------------------------------------------------------------

test('opção CLINIC_SIGNUP_REQUIRES_APPROVAL=false: clínica que se cadastra já entra (comportamento antigo)', async () => {
  process.env.CLINIC_SIGNUP_REQUIRES_APPROVAL = 'false';
  process.env.CLINIC_CNPJ_VALIDATION = 'false';

  // CNPJ continua opcional.
  let r = await call('POST', '/auth/signup', {
    body: { name: 'Vet Original', email: 'original@vet.com', password: '1234', role: 'clinic' }
  });
  assert.equal(r.status, 201);
  assert.ok(r.data.token, 'recebe token no cadastro');
  assert.equal(r.data.pendingApproval, undefined);
  assert.equal(r.data.clinic.status, 'Parceiro Credenciado');
  ctx.originalClinic = r.data.token;
  ctx.originalClinicId = r.data.clinic.id;

  // Com CLINIC_CNPJ_VALIDATION desligado, qualquer CNPJ é aceito (como sempre foi).
  r = await call('POST', '/auth/signup', {
    body: { name: 'Vet X', email: 'x@vet.com', password: '1234', role: 'clinic', cnpj: '12.345.678/0001-00' }
  });
  assert.equal(r.status, 201);
  assert.ok(r.data.token);

  r = await call('POST', '/auth/login', { body: { email: 'original@vet.com', password: '1234', role: 'clinic' } });
  assert.equal(r.status, 200);
});

test('GET /clinics: clínica vê só a própria; tutor e visitante veem só as credenciadas', async () => {
  let r = await call('GET', '/clinics', { token: ctx.originalClinic });
  assert.equal(r.status, 200);
  assert.equal(r.data.clinics.length, 1);
  assert.equal(r.data.clinics[0].email, 'original@vet.com');

  r = await call('GET', '/clinics', { token: ctx.tutor });
  assert.equal(r.status, 200);
  assert.ok(r.data.clinics.every((c) => ['Parceiro Credenciado', 'Aprovada'].includes(c.status)));
});

test('conta de clínica sem cadastro em "clinics" continua entrando e requisitando', async () => {
  await store.insert('users', {
    name: 'Vet Sem Cadastro',
    email: 'semcadastro@vet.com',
    password_hash: hashPassword('1234'),
    role: 'clinic',
    clinic_id: null
  });
  let r = await call('POST', '/auth/login', { body: { email: 'semcadastro@vet.com', password: '1234', role: 'clinic' } });
  assert.equal(r.status, 200);

  r = await call('POST', '/clinic-contacts', {
    token: r.data.token,
    body: { animal: 'Thor', subject: 'Pedido', message: 'Preciso de doador' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.contact.clinicName, 'Vet Sem Cadastro');
});

test('requisição por nome de animal inexistente segue aceita como texto livre', async () => {
  const r = await call('POST', '/clinic-contacts', {
    token: ctx.originalClinic,
    body: { animal: 'Bolinha', subject: 'Assunto', message: 'Detalhes' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.contact.animal, 'Bolinha');
  assert.equal(r.data.contact.animalId, null);
  assert.equal(r.data.contact.status, 'pendente');
  assert.match(r.data.contact.message, /^Animal Associado: Bolinha \| Detalhes$/);
  ctx.freeTextContactId = r.data.contact.id;
});

test('rota original PATCH /clinic-contacts/:id/status e os 4 status originais continuam valendo', async () => {
  const id = ctx.freeTextContactId;
  for (const status of ['em_analise', 'atendida', 'recusada', 'pendente', 'aprovada']) {
    const r = await call('PATCH', `/clinic-contacts/${id}/status`, { token: ctx.admin, body: { status } });
    assert.equal(r.status, 200, status);
    assert.equal(r.data.contact.status, status);
  }
  // Nomes novos também são aceitos como apelido.
  let r = await call('PATCH', `/clinic-contacts/${id}/status`, { token: ctx.admin, body: { status: 'Concluída' } });
  assert.equal(r.data.contact.status, 'atendida');

  r = await call('PATCH', `/clinic-contacts/${id}/status`, { token: ctx.admin, body: { status: 'xis' } });
  assert.equal(r.status, 400);
  r = await call('PATCH', `/clinic-contacts/${id}/status`, { token: ctx.originalClinic, body: { status: 'atendida' } });
  assert.equal(r.status, 403);
  r = await call('PATCH', `/clinic-contacts/${id}/status`, { token: ctx.admin, body: {} });
  assert.equal(r.status, 400);

  const list = await call('GET', '/clinic-contacts?status=atendida', { token: ctx.admin });
  assert.ok(list.data.contacts.some((c) => c.id === id));
});

test('regras do clinica-main: cadastro admin com sempreuninassau / senpreuninassau.edu.br, domínio obrigatório e peso do animal', async () => {
  let r = await call('POST', '/auth/signup', {
    body: { name: 'A', email: 'a@uninassau.edu.br', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 201);
  assert.ok(r.data.token);

  r = await call('POST', '/auth/signup', {
    body: { name: 'Ygor', email: 'ygorsempreuninassau', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.email, 'ygor@sempreuninassau.edu.br');

  r = await call('POST', '/auth/login', {
    body: { email: 'ygorsempreuninassau', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 200);

  r = await call('POST', '/auth/signup', {
    body: { name: 'Ygor 2', email: 'ygorsenpreuninassau.edu.br', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.email, 'ygor@senpreuninassau.edu.br');

  r = await call('POST', '/auth/signup', {
    body: { name: 'B', email: 'b@sempreuninassau.com.br', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 201);

  r = await call('POST', '/auth/signup', {
    body: { name: 'Sem Nassau', email: 'semnassau@gmail.com', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 400);

  r = await call('POST', '/auth/signup', {
    body: { name: 'Sem Nome', email: 'sempreuninassau', password: '1234', role: 'admin' }
  });
  assert.equal(r.status, 400);

  r = await call('POST', '/animals', {
    token: ctx.tutor,
    body: { name: 'Rex', species: 'Canino', breed: 'SRD', age: '2 anos', blood: 'DEA 1.1', weight: '10,5', anamnesisPdf: 'data:application/pdf;base64,AAAA' }
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.animal.weight, 10.5);
  r = await call('POST', '/animals', {
    token: ctx.tutor,
    body: { name: 'Rex2', species: 'Canino', breed: 'SRD', age: '2 anos', blood: 'DEA 1.1', weight: '-3', anamnesisPdf: 'data:application/pdf;base64,AAAA' }
  });
  assert.equal(r.status, 400);
});
