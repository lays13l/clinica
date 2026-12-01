# Clínica Escola UNINASSAU — Hemo Vet

Aplicação web para apoiar a gestão da Clínica Escola Veterinária: tutores e animais, consultas, coletas hemoterápicas, clínicas parceiras e solicitações de doadores.

## Arquitetura

- **Servidor/API:** Node.js e Express, iniciado por `server.js`; a aplicação Express e o registro de rotas ficam em `backend/app.js` e `backend/routes/`.
- **Frontend:** HTML, CSS e JavaScript vanilla em `Clinica-main/Hemo_vet2.0/`. O Express serve essa pasta estaticamente; ela é também a interface principal do sistema.
- **Persistência:** Supabase/PostgreSQL via `backend/config/supabase.js` e `backend/services/store.js`. Se o Supabase não estiver configurado ou as tabelas ainda não existirem, o store usa `backend/data/db.json` como fallback local.
- **Perfis:** `tutor`, `clinic` e `admin`. A API valida o token Bearer e as permissões por perfil.
- **Clínicas parceiras:** aprovação, suspensão e respostas da Coordenação às solicitações de doadores (veja a seção "Clínicas parceiras: aprovação e respostas da Coordenação").

## Requisitos e execução

Requer Node.js 20 ou superior.

```powershell
npm install
npm run dev
```

O servidor usa a porta `3000` por padrão. Defina `PORT` para usar outra porta. `npm start` inicia o servidor sem modo de desenvolvimento.

## Variáveis de ambiente

Crie um `.env` na raiz de `testeclinica/`:

```dotenv
PORT=3000
SUPABASE_URL=https://<projeto>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<chave-publica>
JWT_SECRET=<segredo-forte-e-estavel>
ADMIN_INVITE_CODE=<codigo-de-convite-administrativo>
# Clínica nova nasce Pendente e só entra depois de aprovada pela Coordenação (padrão: true).
# Use false para a clínica entrar direto ao se cadastrar.
CLINIC_SIGNUP_REQUIRES_APPROVAL=true
# Opcional: exige CNPJ válido (dígitos verificadores) no cadastro de clínicas (padrão: false)
CLINIC_CNPJ_VALIDATION=false
```

O backend também aceita `SUPABASE_ANON_KEY` ou `SUPABASE_SERVICE_ROLE_KEY`. A chave service-role deve permanecer somente no servidor e nunca ser incluída no frontend. Configure `JWT_SECRET` como um segredo estável e forte para que os tokens continuem válidos após reinicializações. `SESSION_SECRET` é aceito como nome legado. O cadastro de perfil administrativo exige `ADMIN_INVITE_CODE` e um e-mail `@uninassau.edu.br`.

Sem as credenciais do Supabase, o sistema usa armazenamento local JSON. Esse modo é útil para desenvolvimento, mas não substitui um banco compartilhado em produção.

## Preparar o Supabase

Execute no SQL Editor do projeto:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/policies.sql`
3. `supabase/migrations/002_clinics_requests.sql`

A migration cria as tabelas `users`, `clinics`, `animals`, `collections`, `appointments` e `clinic_contacts`, incluindo o peso do animal e os status das solicitações de doadores.

A `002` é aditiva: não converte nem apaga dados. Ela acrescenta as colunas de aprovação de clínicas e de resposta às solicitações (`clinic_id`, `animal_id`, `response`, `handled_by`, `handled_at`) e o status `aprovada`. É preciso executá-la antes de usar as funcionalidades novas. As duas migrations podem ser executadas mais de uma vez; use sempre a `001` desta versão, pois a `001` antiga, se rodada depois da `002`, volta requisições `aprovada` para `pendente`. No modo local JSON não é preciso executar nada.

## Clínicas parceiras: aprovação e respostas da Coordenação

Funcionalidades adicionadas:

- **Aprovação de clínicas.** Status `Pendente`, `Aprovada` e `Suspensa`; o status original `Parceiro Credenciado` continua valendo e equivale a `Aprovada`. Na aba de clínicas, a Coordenação vê os botões **Aprovar**, **Recusar**, **Suspender**, **Reativar** (além do **Excluir Clínica Parceira** de sempre). Uma clínica suspensa perde o acesso na hora, mesmo com o login ainda válido.
- **Cadastro com aprovação prévia.** A clínica que se cadastra nasce `Pendente`: a conta é criada, mas ela não recebe login nem consegue entrar até a Coordenação aprovar; ao tentar, vê a mensagem de que o cadastro está em análise. Clínicas já cadastradas (`Parceiro Credenciado`) continuam com acesso. Para voltar ao comportamento antigo, em que a clínica entra logo ao se cadastrar, defina `CLINIC_SIGNUP_REQUIRES_APPROVAL=false` no `.env`.
- **Validação de CNPJ (opcional).** Qualquer CNPJ continua aceito, como antes. Com `CLINIC_CNPJ_VALIDATION=true`, o CNPJ passa a ser obrigatório e validado pelos dígitos verificadores.
- **Lista pública.** Visitantes e tutores passam a ver as clínicas aprovadas. A clínica logada continua vendo só a própria, e a Coordenação vê todas (`GET /api/clinics?status=Pendente|Aprovada|Suspensa`).
- **Pedido de cadastro por tutor.** Um tutor logado pode pedir o cadastro de uma clínica (`POST /api/clinics`); ela nasce `Pendente` e, ao ser aprovada, a conta dele vira conta de clínica.
- **Diretório de doadores.** A clínica escolhe o animal pelo `id` (o nome continua aceito) e só enxerga o animal, sem dados do tutor. A Coordenação vê o tutor.
- **Resposta da Coordenação.** Além dos status `pendente`, `em_analise`, `atendida` e `recusada`, existe o status `aprovada` e um campo de resposta que a clínica lê na própria lista. Os nomes `Pendente`, `Em Análise`, `Aprovada`, `Recusada` e `Concluída` (= `atendida`) também são aceitos como entrada na API.
- **Testes.** `npm test` roda os testes de clínicas e solicitações, em modo local JSON, sem tocar no Supabase.

## Endpoints da API

Todas as rotas da API usam o prefixo `/api`. Rotas protegidas exigem `Authorization: Bearer <token>`.

| Método | Endpoint | Acesso / finalidade |
|---|---|---|
| `GET` | `/api/health` | Diagnóstico da API e do armazenamento |
| `GET` | `/api/stats` | Contagens públicas da página inicial |
| `POST` | `/api/auth/signup` | Cadastro de tutor, clínica ou administração; admin exige convite |
| `POST` | `/api/auth/login` | Login |
| `GET` | `/api/auth/me` | Dados do usuário autenticado |
| `GET` | `/api/animals` | Lista animais conforme o perfil |
| `POST` | `/api/animals` | Cadastra animal |
| `PUT` | `/api/animals/:id` | Atualiza animal |
| `DELETE` | `/api/animals/:id` | Remove animal |
| `GET` | `/api/collections` | Lista coletas; aceita filtros por animal, sangue, status e busca |
| `GET` | `/api/collections/:id` | Consulta uma coleta |
| `POST` | `/api/collections` | Registra coleta |
| `PUT` | `/api/collections/:id` | Atualiza coleta |
| `DELETE` | `/api/collections/:id` | Remove coleta (admin) |
| `GET` | `/api/appointments` | Lista consultas; aceita filtro por status |
| `GET` | `/api/appointments/availability` | Verifica disponibilidade de data e horário |
| `POST` | `/api/appointments` | Agenda consulta |
| `PUT` | `/api/appointments/:id` | Reagenda/atualiza consulta |
| `PATCH` | `/api/appointments/:id/status` | Atualiza status (admin) |
| `DELETE` | `/api/appointments/:id` | Cancela consulta |
| `GET` | `/api/clinics` | Lista clínicas |
| `POST` | `/api/clinics` | Cadastra clínica (admin) |
| `DELETE` | `/api/clinics/:id` | Remove clínica (admin) |
| `PATCH` | `/api/clinics/:id` | Aprova, suspende ou volta para pendente: `{ status }` (admin) |
| `GET` | `/api/clinic-contacts` | Lista solicitações para clínica ou administração |
| `POST` | `/api/clinic-contacts` | Envia solicitação (clínica) |
| `PATCH` | `/api/clinic-contacts/:id/status` | Atualiza atendimento (admin) |
| `PATCH` | `/api/clinic-contacts/:id` | Responde e/ou muda o status: `{ status?, response? }` (admin) |

## Scripts disponíveis

```powershell
npm run dev
npm start
npm test
npm run lint
npm run build
```

`lint` e `build` executam verificações de sintaxe JavaScript configuradas no `package.json`.
