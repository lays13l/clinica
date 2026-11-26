# Backend — Clínica Escola UNINASSAU

Backend REST em Node.js e Express, com Supabase/PostgreSQL e fallback local JSON.

## Componentes

- `server.js` carrega as variáveis de ambiente e inicia o servidor.
- `backend/app.js` configura o Express, monta `/api` e serve `Clinica-main/Hemo_vet2.0/`.
- `backend/routes/` contém os módulos de autenticação, saúde, animais, consultas, coletas, clínicas e solicitações de doadores. `routes/index.js` agrega as rotas.
- `backend/middleware/auth.js` valida tokens Bearer e controla acesso por perfil (`tutor`, `clinic`, `admin`). As senhas são protegidas com `scrypt`.
- `backend/services/store.js` oferece `list`, `getById`, `findByField`, `insert`, `update` e `remove`, usando Supabase quando disponível e `backend/data/db.json` como fallback local quando não configurado ou quando a tabela ainda não existe.
- `backend/config/supabase.js` cria o cliente do Supabase com as variáveis de ambiente do servidor.

## Configuração

Configure `.env` na raiz do projeto:

```dotenv
PORT=3000
SUPABASE_URL=https://<projeto>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<chave-publica>
JWT_SECRET=<segredo-forte-e-estavel>
ADMIN_INVITE_CODE=<codigo-de-convite-administrativo>
```

São aceitas também as chaves `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`. Mantenha qualquer chave service-role e o código de convite exclusivamente no servidor. `JWT_SECRET` deve ser estável entre reinicializações; `SESSION_SECRET` permanece como alias legado. Sem `PORT`, o servidor usa a porta `3000`.

Para criar ou atualizar as tabelas, execute `supabase/migrations/001_initial_schema.sql` no Supabase. Execute também `supabase/policies.sql` conforme a configuração de segurança adotada. A rota `GET /api/health` informa o modo de armazenamento e o estado da conexão.

## Rotas

Todas as rotas são montadas sob `/api`. Rotas protegidas exigem o cabeçalho `Authorization: Bearer <token>`.

| Método | Rota | Observação |
|---|---|---|
| `GET` | `/api/health` | Diagnóstico |
| `GET` | `/api/stats` | Contagens públicas |
| `POST` | `/api/auth/signup` | Cadastro; admin exige domínio institucional e código |
| `POST` | `/api/auth/login` | Login |
| `GET` | `/api/auth/me` | Usuário do token |
| `GET`, `POST` | `/api/animals` | Listar e cadastrar |
| `PUT`, `DELETE` | `/api/animals/:id` | Atualizar e remover |
| `GET` | `/api/collections` | Listar com filtros opcionais |
| `GET` | `/api/collections/:id` | Consultar uma coleta |
| `POST` | `/api/collections` | Registrar coleta |
| `PUT`, `DELETE` | `/api/collections/:id` | Atualizar/remover; remoção restrita ao admin |
| `GET` | `/api/appointments` | Listar consultas |
| `GET` | `/api/appointments/availability` | Verificar horário |
| `POST`, `PUT` | `/api/appointments` e `/api/appointments/:id` | Agendar e reagendar |
| `PATCH` | `/api/appointments/:id/status` | Alterar status (admin) |
| `DELETE` | `/api/appointments/:id` | Cancelar |
| `GET`, `POST` | `/api/clinics` | Listar e cadastrar (cadastro admin) |
| `DELETE` | `/api/clinics/:id` | Remover (admin) |
| `GET`, `POST` | `/api/clinic-contacts` | Consultar e criar solicitação |
| `PATCH` | `/api/clinic-contacts/:id/status` | Atualizar atendimento (admin) |

## Scripts

Na raiz do projeto:

```powershell
npm run dev
npm start
npm run lint
npm run build
```
