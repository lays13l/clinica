// Regras compartilhadas do módulo Clínicas (usadas por clinics.js, auth.js,
// health.js e pelo middleware clinicApproved.js).

// Status que a Coordenação pode definir em PATCH /api/clinics/:id.
const CLINIC_STATUSES = ['Pendente', 'Aprovada', 'Suspensa'];

// Status original do sistema: continua válido e equivale a "Aprovada".
const LEGACY_APPROVED_STATUS = 'Parceiro Credenciado';

function normalizeClinicStatus(status) {
  if (!status || status === LEGACY_APPROVED_STATUS) return 'Aprovada';
  return status;
}

function isApproved(clinic) {
  return Boolean(clinic) && normalizeClinicStatus(clinic.status) === 'Aprovada';
}

// Padrão: uma clínica que se cadastra nasce "Pendente" e só entra depois que a
// Coordenação aprovar. Para voltar ao comportamento antigo (a clínica entra logo
// ao se cadastrar), defina CLINIC_SIGNUP_REQUIRES_APPROVAL=false no .env.
function clinicSignupRequiresApproval() {
  return String(process.env.CLINIC_SIGNUP_REQUIRES_APPROVAL || 'true').trim().toLowerCase() !== 'false';
}

function statusForNewSignup() {
  return clinicSignupRequiresApproval() ? 'Pendente' : LEGACY_APPROVED_STATUS;
}

// Mensagem mostrada na tela quando a clínica não pode entrar/usar o sistema.
function clinicAccessMessage(clinic) {
  if (!clinic) {
    return 'Cadastro de clínica não encontrado. Entre em contato com a Coordenação.';
  }
  const status = normalizeClinicStatus(clinic.status);
  if (status === 'Pendente') {
    return 'O cadastro da sua clínica ainda está em análise pela Coordenação. Você poderá entrar assim que for aprovado.';
  }
  if (status === 'Suspensa') {
    return 'O acesso desta clínica está suspenso. Entre em contato com a Coordenação.';
  }
  return null;
}

// Valida CNPJ com dígitos verificadores (aceita com ou sem máscara).
// Para aceitar qualquer formato, faça esta função retornar true.
function isValidCnpj(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits)) return false;

  const calc = (base) => {
    let weight = base.length - 7;
    let sum = 0;
    for (const ch of base) {
      sum += Number(ch) * weight--;
      if (weight < 2) weight = 9;
    }
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };

  const d1 = calc(digits.slice(0, 12));
  const d2 = calc(digits.slice(0, 12) + d1);
  return digits.endsWith(`${d1}${d2}`);
}

// Validação de CNPJ no cadastro de clínicas (signup e cadastro pela Coordenação).
// Padrão (como sempre foi): qualquer valor é aceito. Com CLINIC_CNPJ_VALIDATION=true,
// o CNPJ passa a ser obrigatório e precisa ter os dígitos verificadores corretos.
function isCnpjAcceptable(value) {
  const strict = String(process.env.CLINIC_CNPJ_VALIDATION || '').trim().toLowerCase() === 'true';
  return !strict || isValidCnpj(value);
}

module.exports = {
  CLINIC_STATUSES,
  LEGACY_APPROVED_STATUS,
  normalizeClinicStatus,
  isApproved,
  clinicSignupRequiresApproval,
  statusForNewSignup,
  clinicAccessMessage,
  isValidCnpj,
  isCnpjAcceptable
};
