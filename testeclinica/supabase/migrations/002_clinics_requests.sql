-- ============================================================================
-- Clínica Escola UNINASSAU — Migration 002: Clínicas (aprovação) e Requisições
-- Rode no SQL Editor do Supabase DEPOIS da 001_initial_schema.sql.
-- É aditiva e segura para rodar mais de uma vez: não converte nem apaga dados.
-- ============================================================================

-- ---------- CLÍNICAS: aprovação (Pendente / Aprovada / Suspensa) -------------
-- "Parceiro Credenciado" (status original) continua válido e vale como aprovada.
ALTER TABLE public.clinics
    ADD COLUMN IF NOT EXISTS approved_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_by  BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS requested_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.clinics DROP CONSTRAINT IF EXISTS clinics_status_check;
ALTER TABLE public.clinics
    ADD CONSTRAINT clinics_status_check
    CHECK (status IN ('Parceiro Credenciado', 'Pendente', 'Aprovada', 'Suspensa'));

-- ---------- REQUISIÇÕES DE DOADOR (tabela clinic_contacts) -------------------
ALTER TABLE public.clinic_contacts
    ADD COLUMN IF NOT EXISTS clinic_id  BIGINT REFERENCES public.clinics(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS animal_id  BIGINT REFERENCES public.animals(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS response   TEXT,
    ADD COLUMN IF NOT EXISTS handled_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Liga requisições antigas à clínica pelo nome (quando o nome é único).
UPDATE public.clinic_contacts cc
   SET clinic_id = c.id
  FROM public.clinics c
 WHERE cc.clinic_id IS NULL
   AND lower(c.name) = lower(cc.clinic_name)
   AND (SELECT count(*) FROM public.clinics x WHERE lower(x.name) = lower(cc.clinic_name)) = 1;

-- Status da requisição: os originais (pendente, em_analise, atendida, recusada)
-- continuam iguais; "aprovada" é o status novo.
ALTER TABLE public.clinic_contacts DROP CONSTRAINT IF EXISTS clinic_contacts_status_check;
ALTER TABLE public.clinic_contacts
    ADD CONSTRAINT clinic_contacts_status_check
    CHECK (status IN ('pendente', 'em_analise', 'aprovada', 'atendida', 'recusada'));

CREATE INDEX IF NOT EXISTS idx_clinic_contacts_clinic_id ON public.clinic_contacts (clinic_id);

DROP TRIGGER IF EXISTS trg_clinic_contacts_updated_at ON public.clinic_contacts;
CREATE TRIGGER trg_clinic_contacts_updated_at
    BEFORE UPDATE ON public.clinic_contacts
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
