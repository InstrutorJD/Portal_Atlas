-- =============================================
-- PORTAL ATLAS — BANCO DE DADOS COMPLETO
-- =============================================

-- Extensão necessária para UUID
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================
-- TABELAS DE CONFIGURAÇÃO (por ano letivo)
-- =============================================

CREATE TABLE tutoria_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_letivo INT NOT NULL,
  vagas_por_tutor INT NOT NULL DEFAULT 5,
  data_criacao_inicio DATE NOT NULL,
  data_criacao_fim DATE NOT NULL,
  data_inscricao_inicio DATE NOT NULL,
  data_inscricao_fim DATE NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

CREATE TABLE eletiva_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_letivo INT NOT NULL,
  vagas_por_eletiva INT NOT NULL DEFAULT 10,
  data_criacao_inicio DATE NOT NULL,
  data_criacao_fim DATE NOT NULL,
  data_aprovacao_inicio DATE NOT NULL,
  data_aprovacao_fim DATE NOT NULL,
  data_inscricao_inicio DATE NOT NULL,
  data_inscricao_fim DATE NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

CREATE TABLE clubinho_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_letivo INT NOT NULL,
  vagas_por_clubinho INT NOT NULL DEFAULT 10,
  duracao_meses INT NOT NULL DEFAULT 6,
  data_criacao_inicio DATE NOT NULL,
  data_criacao_fim DATE NOT NULL,
  data_aprovacao_inicio DATE NOT NULL,
  data_aprovacao_fim DATE NOT NULL,
  data_inscricao_inicio DATE NOT NULL,
  data_inscricao_fim DATE NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

-- =============================================
-- ALUNOS
-- =============================================

CREATE TABLE alunos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  nome TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  serie TEXT NOT NULL,
  ano_nascimento INT NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

-- =============================================
-- COLABORADORES (tutores, professores, coordenadores)
-- =============================================

CREATE TABLE colaboradores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  nome TEXT NOT NULL,
  email TEXT UNIQUE,          -- NULL = sem acesso ao portal
  cargo TEXT NOT NULL,
  is_tutor BOOLEAN DEFAULT false,
  is_professor BOOLEAN DEFAULT false,
  is_coordenador BOOLEAN DEFAULT false,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

-- =============================================
-- TUTORIA
-- =============================================

CREATE TABLE tutoria_vinculos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  colaborador_id UUID NOT NULL REFERENCES colaboradores(id) ON DELETE CASCADE,
  ano_letivo INT NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  CONSTRAINT tutoria_vinculos_aluno_ano_key UNIQUE (aluno_id, ano_letivo)  -- 1 tutor por aluno por ano
);

-- =============================================
-- ELETIVAS
-- =============================================

CREATE TABLE eletivas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL,
  descricao TEXT,
  professor_id UUID REFERENCES colaboradores(id) ON DELETE SET NULL,
  vagas INT,                  -- NULL = usa vagas_por_eletiva do config
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'reprovada')),
  ano_letivo INT NOT NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

CREATE TABLE eletiva_matriculas (
  aluno_id UUID REFERENCES alunos(id) ON DELETE CASCADE,
  eletiva_id UUID REFERENCES eletivas(id) ON DELETE CASCADE,
  ano_letivo INT NOT NULL,
  matriculado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  PRIMARY KEY (aluno_id, ano_letivo)  -- 1 eletiva por aluno por ano
);

-- =============================================
-- CLUBINHOS
-- =============================================

CREATE TABLE clubinhos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  descricao TEXT,
  lider_id UUID REFERENCES alunos(id) ON DELETE SET NULL,
  vagas INT,                  -- NULL = usa vagas_por_clubinho do config
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'reprovado')),
  ano_letivo INT NOT NULL,
  validade_ate DATE,          -- data_criacao + duracao_meses
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

CREATE TABLE clubinho_membros (
  clubinho_id UUID REFERENCES clubinhos(id) ON DELETE CASCADE,
  aluno_id UUID REFERENCES alunos(id) ON DELETE CASCADE,
  ano_letivo INT NOT NULL,
  entrou_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  PRIMARY KEY (aluno_id, ano_letivo)  -- 1 clubinho por aluno por ano
);

-- =============================================
-- ROW LEVEL SECURITY (RLS)
-- =============================================

ALTER TABLE alunos ENABLE ROW LEVEL SECURITY;
ALTER TABLE colaboradores ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutoria_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE eletiva_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE clubinho_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutoria_vinculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE eletivas ENABLE ROW LEVEL SECURITY;
ALTER TABLE eletiva_matriculas ENABLE ROW LEVEL SECURITY;
ALTER TABLE clubinhos ENABLE ROW LEVEL SECURITY;
ALTER TABLE clubinho_membros ENABLE ROW LEVEL SECURITY;

-- Helper: retorna o colaborador logado
CREATE OR REPLACE FUNCTION get_colaborador_logado()
RETURNS colaboradores AS $$
  SELECT * FROM colaboradores WHERE auth_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER;

-- Helper: retorna o aluno logado
CREATE OR REPLACE FUNCTION get_aluno_logado()
RETURNS alunos AS $$
  SELECT * FROM alunos WHERE auth_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER;

-- ALUNOS: aluno vê só o próprio registro; coordenador vê todos
CREATE POLICY "aluno_select_proprio" ON alunos
  FOR SELECT USING (auth_id = auth.uid() OR (get_colaborador_logado()).is_coordenador = true);
-- Professor vê os alunos das próprias eletivas e os próprios tutorados (relatórios)
CREATE POLICY "aluno_select_professor" ON alunos
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM eletiva_matriculas m
            JOIN eletivas e ON e.id = m.eletiva_id
            WHERE m.aluno_id = alunos.id
              AND e.professor_id = (get_colaborador_logado()).id)
    OR EXISTS (SELECT 1 FROM tutoria_vinculos v
               WHERE v.aluno_id = alunos.id
                 AND v.colaborador_id = (get_colaborador_logado()).id)
  );

-- COLABORADORES: todos autenticados podem listar tutores; só coordenador gerencia
CREATE POLICY "colab_select_tutores" ON colaboradores
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "colab_insert_coordenador" ON colaboradores
  FOR INSERT WITH CHECK ((get_colaborador_logado()).is_coordenador = true);

CREATE POLICY "colab_update_coordenador" ON colaboradores
  FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true);

CREATE POLICY "colab_delete_coordenador" ON colaboradores
  FOR DELETE USING ((get_colaborador_logado()).is_coordenador = true);

-- CONFIG: leitura pública autenticada; escrita só coordenador
CREATE POLICY "config_select" ON tutoria_config FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "config_insert" ON tutoria_config FOR INSERT WITH CHECK ((get_colaborador_logado()).is_coordenador = true);
CREATE POLICY "config_update" ON tutoria_config FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true);

CREATE POLICY "econfig_select" ON eletiva_config FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "econfig_insert" ON eletiva_config FOR INSERT WITH CHECK ((get_colaborador_logado()).is_coordenador = true);
CREATE POLICY "econfig_update" ON eletiva_config FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true);

CREATE POLICY "cconfig_select" ON clubinho_config FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "cconfig_insert" ON clubinho_config FOR INSERT WITH CHECK ((get_colaborador_logado()).is_coordenador = true);
CREATE POLICY "cconfig_update" ON clubinho_config FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true);

-- TUTORIA VINCULOS
CREATE POLICY "tv_select" ON tutoria_vinculos FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "tv_insert_aluno" ON tutoria_vinculos
  FOR INSERT WITH CHECK ((get_aluno_logado()).id = aluno_id);
CREATE POLICY "tv_update_aluno" ON tutoria_vinculos
  FOR UPDATE USING ((get_aluno_logado()).id = aluno_id);


CREATE POLICY "eletiva_insert_professor" ON eletivas
  FOR INSERT WITH CHECK ((get_colaborador_logado()).is_professor = true AND professor_id = (get_colaborador_logado()).id);

CREATE POLICY "eletiva_update_coordenador" ON eletivas
  FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true OR professor_id = (get_colaborador_logado()).id);

-- ELETIVAS E CLUBINHOS: visibilidade por prazo de inscrição
-- Aluno só vê eletivas e clubinhos aprovados até a data limite de inscrição do ano
-- (inclusive o último dia). Depois disso, só coordenação e professores veem a lista.
-- Exceções: o aluno continua vendo a eletiva/clubinho em que está inscrito e o
-- clubinho de que é líder (o portal mostra isso no card de status).
CREATE OR REPLACE FUNCTION inscricao_no_prazo(p_tipo TEXT, p_ano INT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE p_tipo
    WHEN 'eletiva' THEN EXISTS (
      SELECT 1 FROM eletiva_config
      WHERE ano_letivo = p_ano
        AND data_inscricao_fim >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
    WHEN 'clubinho' THEN EXISTS (
      SELECT 1 FROM clubinho_config
      WHERE ano_letivo = p_ano
        AND data_inscricao_fim >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
    ELSE false
  END;
$$;

DROP POLICY IF EXISTS "eletiva_select_aprovadas" ON eletivas;
CREATE POLICY "eletiva_select_aprovadas" ON eletivas
  FOR SELECT USING (
    (get_colaborador_logado()).is_coordenador = true
    OR professor_id = (get_colaborador_logado()).id
    OR (status = 'aprovada' AND (
          (get_colaborador_logado()).is_professor = true
          OR inscricao_no_prazo('eletiva', ano_letivo)
          OR EXISTS (SELECT 1 FROM eletiva_matriculas m
                     WHERE m.eletiva_id = eletivas.id
                       AND m.aluno_id = (get_aluno_logado()).id)
    ))
  );

DROP POLICY IF EXISTS "clubinho_select" ON clubinhos;
CREATE POLICY "clubinho_select" ON clubinhos
  FOR SELECT USING (
    (get_colaborador_logado()).is_coordenador = true
    OR lider_id = (get_aluno_logado()).id
    OR (status = 'aprovado' AND (
          (get_colaborador_logado()).is_professor = true
          OR inscricao_no_prazo('clubinho', ano_letivo)
          OR EXISTS (SELECT 1 FROM clubinho_membros m
                     WHERE m.clubinho_id = clubinhos.id
                       AND m.aluno_id = (get_aluno_logado()).id)
    ))
  );

-- ELETIVA MATRICULAS
CREATE POLICY "em_select" ON eletiva_matriculas FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "em_insert_aluno" ON eletiva_matriculas
  FOR INSERT WITH CHECK ((get_aluno_logado()).id = aluno_id);
CREATE POLICY "em_update_aluno" ON eletiva_matriculas
  FOR UPDATE USING ((get_aluno_logado()).id = aluno_id) WITH CHECK ((get_aluno_logado()).id = aluno_id);
CREATE POLICY "em_delete_aluno" ON eletiva_matriculas
  FOR DELETE USING ((get_aluno_logado()).id = aluno_id);

-- CLUBINHOS

CREATE POLICY "clubinho_insert_aluno" ON clubinhos
  FOR INSERT WITH CHECK ((get_aluno_logado()).id IS NOT NULL);

CREATE POLICY "clubinho_update_coordenador" ON clubinhos
  FOR UPDATE USING (
    (get_colaborador_logado()).is_coordenador = true
    OR lider_id = (get_aluno_logado()).id
  );

-- CLUBINHO MEMBROS
CREATE POLICY "cm_select" ON clubinho_membros FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "cm_insert_aluno" ON clubinho_membros
  FOR INSERT WITH CHECK ((get_aluno_logado()).id = aluno_id);
CREATE POLICY "cm_delete_aluno" ON clubinho_membros
  FOR DELETE USING ((get_aluno_logado()).id = aluno_id);

-- =============================================
-- TRIGGERS DE VALIDAÇÃO
-- =============================================

-- Mesmo conteúdo de dados/atualizacao_supabase.sql (parte 2)

-- ---------- 2. Períodos coerentes ----------
-- NOT VALID: não rejeita linhas antigas, mas vale para todo INSERT/UPDATE daqui em diante.
ALTER TABLE tutoria_config DROP CONSTRAINT IF EXISTS tutoria_config_periodos_chk;
ALTER TABLE tutoria_config ADD CONSTRAINT tutoria_config_periodos_chk CHECK (
  data_criacao_fim >= data_criacao_inicio
  AND data_inscricao_fim >= data_inscricao_inicio
  AND vagas_por_tutor > 0
) NOT VALID;

ALTER TABLE eletiva_config DROP CONSTRAINT IF EXISTS eletiva_config_periodos_chk;
ALTER TABLE eletiva_config ADD CONSTRAINT eletiva_config_periodos_chk CHECK (
  data_criacao_fim >= data_criacao_inicio
  AND data_aprovacao_fim >= data_aprovacao_inicio
  AND data_inscricao_fim >= data_inscricao_inicio
  AND vagas_por_eletiva > 0
) NOT VALID;

ALTER TABLE clubinho_config DROP CONSTRAINT IF EXISTS clubinho_config_periodos_chk;
ALTER TABLE clubinho_config ADD CONSTRAINT clubinho_config_periodos_chk CHECK (
  data_criacao_fim >= data_criacao_inicio
  AND data_aprovacao_fim >= data_aprovacao_inicio
  AND data_inscricao_fim >= data_inscricao_inicio
  AND vagas_por_clubinho > 0
  AND duracao_meses > 0
) NOT VALID;

-- ---------- 3a. Vagas de eletiva ----------
CREATE OR REPLACE FUNCTION validar_vagas_eletiva()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  limite INT;
  ocupadas INT;
BEGIN
  -- Serializa inscrições na mesma eletiva (evita duas passarem ao mesmo tempo na última vaga)
  PERFORM pg_advisory_xact_lock(hashtext('eletiva:' || NEW.eletiva_id::text));

  SELECT COALESCE(e.vagas, ec.vagas_por_eletiva) INTO limite
  FROM eletivas e
  LEFT JOIN eletiva_config ec ON ec.ano_letivo = e.ano_letivo
  WHERE e.id = NEW.eletiva_id;

  SELECT COUNT(*) INTO ocupadas
  FROM eletiva_matriculas
  WHERE eletiva_id = NEW.eletiva_id;

  IF limite IS NOT NULL AND ocupadas >= limite THEN
    RAISE EXCEPTION 'Eletiva lotada: % de % vagas ocupadas', ocupadas, limite;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_validar_vagas_eletiva ON eletiva_matriculas;
CREATE TRIGGER tr_validar_vagas_eletiva
  BEFORE INSERT OR UPDATE OF eletiva_id ON eletiva_matriculas
  FOR EACH ROW EXECUTE FUNCTION validar_vagas_eletiva();

-- ---------- 3b. Vagas de tutoria ----------
CREATE OR REPLACE FUNCTION validar_vagas_tutoria()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  limite INT;
  ocupadas INT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.colaborador_id = OLD.colaborador_id THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('tutor:' || NEW.colaborador_id::text || ':' || NEW.ano_letivo));

  SELECT vagas_por_tutor INTO limite
  FROM tutoria_config WHERE ano_letivo = NEW.ano_letivo
  LIMIT 1;

  SELECT COUNT(*) INTO ocupadas
  FROM tutoria_vinculos
  WHERE colaborador_id = NEW.colaborador_id
    AND ano_letivo = NEW.ano_letivo
    AND id <> NEW.id;

  IF limite IS NOT NULL AND ocupadas >= limite THEN
    RAISE EXCEPTION 'Tutor sem vagas: % de % vagas ocupadas', ocupadas, limite;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_validar_vagas_tutoria ON tutoria_vinculos;
CREATE TRIGGER tr_validar_vagas_tutoria
  BEFORE INSERT OR UPDATE OF colaborador_id ON tutoria_vinculos
  FOR EACH ROW EXECUTE FUNCTION validar_vagas_tutoria();

-- ---------- 4a. validade_ate automática ----------
CREATE OR REPLACE FUNCTION preencher_validade_clubinho()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  meses INT;
BEGIN
  IF NEW.validade_ate IS NULL THEN
    SELECT duracao_meses INTO meses
    FROM clubinho_config WHERE ano_letivo = NEW.ano_letivo
    LIMIT 1;

    NEW.validade_ate := ((now() AT TIME ZONE 'America/Sao_Paulo')::date
                         + make_interval(months => COALESCE(meses, 6)))::date;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_preencher_validade_clubinho ON clubinhos;
CREATE TRIGGER tr_preencher_validade_clubinho
  BEFORE INSERT ON clubinhos
  FOR EACH ROW EXECUTE FUNCTION preencher_validade_clubinho();

-- Clubinhos antigos sem validade: calcula a partir da data de criação
UPDATE clubinhos c
SET validade_ate = ((c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date
                    + make_interval(months => COALESCE(
                        (SELECT cc.duracao_meses FROM clubinho_config cc
                         WHERE cc.ano_letivo = c.ano_letivo LIMIT 1), 6)))::date
WHERE c.validade_ate IS NULL;

-- ---------- 4b. Entrada em clubinho: vagas e validade ----------
CREATE OR REPLACE FUNCTION validar_entrada_clubinho()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  limite INT;
  ocupadas INT;
  validade DATE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('clubinho:' || NEW.clubinho_id::text));

  SELECT COALESCE(c.vagas, cc.vagas_por_clubinho), c.validade_ate INTO limite, validade
  FROM clubinhos c
  LEFT JOIN clubinho_config cc ON cc.ano_letivo = c.ano_letivo
  WHERE c.id = NEW.clubinho_id;

  IF validade IS NOT NULL AND validade < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Clubinho expirado em %', to_char(validade, 'DD/MM/YYYY');
  END IF;

  SELECT COUNT(*) INTO ocupadas
  FROM clubinho_membros
  WHERE clubinho_id = NEW.clubinho_id;

  IF limite IS NOT NULL AND ocupadas >= limite THEN
    RAISE EXCEPTION 'Clubinho lotado: % de % vagas ocupadas', ocupadas, limite;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_validar_entrada_clubinho ON clubinho_membros;
CREATE TRIGGER tr_validar_entrada_clubinho
  BEFORE INSERT OR UPDATE OF clubinho_id ON clubinho_membros
  FOR EACH ROW EXECUTE FUNCTION validar_entrada_clubinho();

-- ---------- Líder entra no próprio clubinho quando ele é aprovado ----------
-- Quem criou o clubinho vira membro automaticamente na aprovação da coordenação.
-- Se o líder já estava em outro clubinho no mesmo ano, passa para o dele
-- (cada aluno participa de um clubinho por ano).
CREATE OR REPLACE FUNCTION inscrever_lider_clubinho()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF NEW.status = 'aprovado'
     AND NEW.lider_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'aprovado') THEN
    INSERT INTO clubinho_membros (clubinho_id, aluno_id, ano_letivo)
    VALUES (NEW.id, NEW.lider_id, NEW.ano_letivo)
    ON CONFLICT (aluno_id, ano_letivo)
    DO UPDATE SET clubinho_id = EXCLUDED.clubinho_id, entrou_em = timezone('utc', now());
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS tr_inscrever_lider_clubinho ON clubinhos;
CREATE TRIGGER tr_inscrever_lider_clubinho
  AFTER INSERT OR UPDATE OF status ON clubinhos
  FOR EACH ROW EXECUTE FUNCTION inscrever_lider_clubinho();


-- =============================================
-- RESULTADOS DO SIMULADO ENEM (também em dados/atualizacao_supabase.sql, parte 1)
-- =============================================

CREATE TABLE IF NOT EXISTS simulado_resultados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  modalidade TEXT NOT NULL,                 -- Treino Rápido | Treino | Prática Real
  escopo TEXT NOT NULL,                     -- "Todas as matérias" ou o nome da matéria
  duracao_min INT NOT NULL CHECK (duracao_min > 0),
  tempo_gasto_seg INT NOT NULL CHECK (tempo_gasto_seg >= 0),
  total INT NOT NULL CHECK (total > 0),
  acertos INT NOT NULL CHECK (acertos >= 0),
  erros INT NOT NULL CHECK (erros >= 0),
  em_branco INT NOT NULL CHECK (em_branco >= 0),
  advertencias INT NOT NULL DEFAULT 0 CHECK (advertencias >= 0),
  motivo_encerramento TEXT NOT NULL CHECK (motivo_encerramento IN ('manual', 'tempo', 'penalidade')),
  por_area JSONB NOT NULL,                  -- [{ "area": "...", "total": n, "acertos": n }]
  respostas JSONB NOT NULL,                 -- [{ "questao": "2022-74", "resposta": "B", "correta": "D" }]
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  CHECK (acertos + erros + em_branco = total)
);

CREATE INDEX IF NOT EXISTS simulado_resultados_aluno_data
  ON simulado_resultados (aluno_id, criado_em DESC);

ALTER TABLE simulado_resultados ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sr_select" ON simulado_resultados;
CREATE POLICY "sr_select" ON simulado_resultados
  FOR SELECT USING (
    aluno_id = (get_aluno_logado()).id
    OR (get_colaborador_logado()).is_coordenador = true
  );

DROP POLICY IF EXISTS "sr_insert_proprio" ON simulado_resultados;
CREATE POLICY "sr_insert_proprio" ON simulado_resultados
  FOR INSERT WITH CHECK (aluno_id = (get_aluno_logado()).id);

-- Sem políticas de UPDATE/DELETE: o resultado de um simulado não pode ser alterado pelo aluno.

-- #############################################
-- PARTE 4 — SÉRIES E CADASTRO DE ALUNOS PELA COORDENAÇÃO
-- #############################################
-- A coordenação cadastra as séries e importa listas de alunos pelo portal.
-- Depois que uma série tem alunos, o nome dela não pode mais ser alterado
-- (a chave estrangeira com ON UPDATE RESTRICT recusa a troca).

-- A lista de alunos não traz ano de nascimento.
ALTER TABLE alunos ALTER COLUMN ano_nascimento DROP NOT NULL;

CREATE TABLE IF NOT EXISTS series (
  nome TEXT PRIMARY KEY CHECK (nome = btrim(nome) AND char_length(nome) BETWEEN 1 AND 30),
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

-- "2ºB" e "2ºb" seriam a mesma série
CREATE UNIQUE INDEX IF NOT EXISTS series_nome_unico ON series (lower(nome));

-- Séries que já existem nos alunos cadastrados
INSERT INTO series (nome)
SELECT DISTINCT a.serie FROM alunos a
WHERE NOT EXISTS (SELECT 1 FROM series s WHERE lower(s.nome) = lower(a.serie))
ON CONFLICT DO NOTHING;

ALTER TABLE alunos DROP CONSTRAINT IF EXISTS alunos_serie_fkey;
ALTER TABLE alunos ADD CONSTRAINT alunos_serie_fkey
  FOREIGN KEY (serie) REFERENCES series(nome) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE series ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "series_select" ON series;
CREATE POLICY "series_select" ON series FOR SELECT USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "series_insert_coordenador" ON series;
CREATE POLICY "series_insert_coordenador" ON series
  FOR INSERT WITH CHECK ((get_colaborador_logado()).is_coordenador = true);
DROP POLICY IF EXISTS "series_update_coordenador" ON series;
CREATE POLICY "series_update_coordenador" ON series
  FOR UPDATE USING ((get_colaborador_logado()).is_coordenador = true);
DROP POLICY IF EXISTS "series_delete_coordenador" ON series;
CREATE POLICY "series_delete_coordenador" ON series
  FOR DELETE USING ((get_colaborador_logado()).is_coordenador = true);

-- Login pelo início do e-mail (antes do @): o portal converte o login no e-mail.
CREATE OR REPLACE FUNCTION email_por_login(p_login TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email FROM (
    SELECT email FROM alunos
    UNION ALL
    SELECT email FROM colaboradores WHERE email IS NOT NULL
  ) t
  WHERE lower(split_part(email, '@', 1)) = lower(trim(p_login))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION email_por_login(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION email_por_login(TEXT) TO anon, authenticated;

-- Cadastra uma lista de alunos numa série: cria a conta de acesso e o perfil.
-- p_alunos: [{"nome": "...", "email": "..."}, ...]
-- Senha inicial: último nome, minúsculo e sem acento, + ano atual. Ex.: silva2026
-- Quem já está cadastrado é ignorado; a senha de contas existentes não muda.
CREATE OR REPLACE FUNCTION cadastrar_alunos(p_serie TEXT, p_alunos JSONB)
RETURNS TABLE (aluno_nome TEXT, aluno_email TEXT, login TEXT, senha_inicial TEXT, situacao TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  item    JSONB;
  v_uid   UUID;
  v_senha TEXT;
BEGIN
  IF NOT COALESCE((get_colaborador_logado()).is_coordenador, false) THEN
    RAISE EXCEPTION 'Apenas a coordenação pode cadastrar alunos.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM series s WHERE s.nome = p_serie) THEN
    RAISE EXCEPTION 'Série não cadastrada: %', p_serie;
  END IF;
  IF jsonb_typeof(p_alunos) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A lista de alunos deve ser um array JSON.';
  END IF;
  IF jsonb_array_length(p_alunos) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Envie de 1 a 500 alunos por vez.';
  END IF;

  FOR item IN SELECT * FROM jsonb_array_elements(p_alunos) LOOP
    aluno_nome    := regexp_replace(btrim(COALESCE(item->>'nome', '')), '\s+', ' ', 'g');
    aluno_email   := lower(btrim(COALESCE(item->>'email', '')));
    login         := split_part(aluno_email, '@', 1);
    senha_inicial := NULL;

    IF aluno_nome = '' OR aluno_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      situacao := 'dados inválidos';
      RETURN NEXT; CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM alunos a WHERE lower(a.email) = aluno_email)
       OR EXISTS (SELECT 1 FROM colaboradores c WHERE lower(c.email) = aluno_email) THEN
      situacao := 'já cadastrado';
      RETURN NEXT; CONTINUE;
    END IF;
    -- O login é o início do e-mail: dois e-mails com o mesmo início não podem coexistir.
    IF EXISTS (
      SELECT 1 FROM (SELECT email FROM alunos UNION ALL SELECT email FROM colaboradores WHERE email IS NOT NULL) t
      WHERE lower(split_part(t.email, '@', 1)) = login
    ) THEN
      situacao := 'login já usado por outra pessoa';
      RETURN NEXT; CONTINUE;
    END IF;

    SELECT u.id INTO v_uid FROM auth.users u WHERE lower(u.email) = aluno_email;
    IF v_uid IS NULL THEN
      v_uid := gen_random_uuid();
      v_senha := lower(translate(regexp_replace(aluno_nome, '^.*\s', ''),
                   'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
                   'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'))
                 || extract(year FROM now())::int;
      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at,
        confirmation_token, email_change, email_change_token_new, recovery_token
      ) VALUES (
        '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
        aluno_email, extensions.crypt(v_senha, extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', aluno_nome),
        now(), now(), '', '', '', ''
      );
      INSERT INTO auth.identities (
        id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), v_uid, v_uid::text,
        jsonb_build_object('sub', v_uid::text, 'email', aluno_email, 'email_verified', true),
        'email', now(), now(), now()
      );
      senha_inicial := v_senha;
      situacao := 'cadastrado';
    ELSE
      situacao := 'cadastrado (conta de acesso já existia)';
    END IF;

    INSERT INTO alunos (nome, email, serie, auth_id) VALUES (aluno_nome, aluno_email, p_serie, v_uid);
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION cadastrar_alunos(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION cadastrar_alunos(TEXT, JSONB) TO authenticated;

-- #############################################
-- PARTE 5 — CADASTRO AUTOMÁTICO DE ALUNOS (NOME + SÉRIE)
-- A coordenação envia só o nome e a série. O e-mail que vier na lista
-- (normalmente o institucional) é ignorado: o banco gera um e-mail padrão
--   aluno.<primeiro nome>@<domínio>                  ex.: aluno.lais@example.com
-- Se esse já existir:  aluno.<primeiro>.<último>      ex.: aluno.lais.souza@...
-- e depois:            aluno.<primeiro>.<último>2, 3, ...
-- O login é o início do e-mail (aluno.lais). Senha inicial: último nome,
-- minúsculo e sem acento, + ano atual. Ex.: souza2026
-- A série é criada se ainda não existir. Aluno com o mesmo nome na mesma
-- série é considerado já cadastrado (a lista pode ser enviada de novo).
-- #############################################

-- "Laís  Souza" -> "lais souza" (minúsculo, sem acento, espaços simples)
CREATE OR REPLACE FUNCTION nome_normalizado(p_texto TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(translate(regexp_replace(btrim(COALESCE(p_texto, '')), '\s+', ' ', 'g'),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'));
$$;

-- Uma palavra do nome em formato de e-mail: "D'Ávila" -> "davila"
CREATE OR REPLACE FUNCTION slug_nome(p_texto TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(nome_normalizado(p_texto), '[^a-z0-9]', '', 'g');
$$;

-- p_alunos: [{"nome": "...", "serie": "..."}, ...]   p_dominio: "example.com"
CREATE OR REPLACE FUNCTION cadastrar_alunos_auto(p_alunos JSONB, p_dominio TEXT)
RETURNS TABLE (aluno_nome TEXT, aluno_serie TEXT, aluno_email TEXT, login TEXT, senha_inicial TEXT, situacao TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  item       JSONB;
  v_dominio  TEXT := lower(btrim(COALESCE(p_dominio, '')));
  v_serie    TEXT;
  v_primeiro TEXT;
  v_ultimo   TEXT;
  v_n        INT;
  v_uid      UUID;
BEGIN
  IF NOT COALESCE((get_colaborador_logado()).is_coordenador, false) THEN
    RAISE EXCEPTION 'Apenas a coordenação pode cadastrar alunos.' USING ERRCODE = '42501';
  END IF;
  IF v_dominio !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' THEN
    RAISE EXCEPTION 'Domínio de e-mail inválido: %', p_dominio;
  END IF;
  IF jsonb_typeof(p_alunos) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A lista de alunos deve ser um array JSON.';
  END IF;
  IF jsonb_array_length(p_alunos) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Envie de 1 a 500 alunos por vez.';
  END IF;

  -- Dois cadastros ao mesmo tempo não podem gerar o mesmo e-mail
  PERFORM pg_advisory_xact_lock(hashtext('cadastrar_alunos_auto'));

  FOR item IN SELECT * FROM jsonb_array_elements(p_alunos) LOOP
    aluno_nome    := regexp_replace(btrim(COALESCE(item->>'nome', '')), '\s+', ' ', 'g');
    aluno_serie   := regexp_replace(btrim(COALESCE(item->>'serie', '')), '\s+', ' ', 'g');
    aluno_email   := NULL;
    login         := NULL;
    senha_inicial := NULL;
    v_primeiro    := slug_nome(split_part(aluno_nome, ' ', 1));
    v_ultimo      := slug_nome(regexp_replace(aluno_nome, '^.*\s', ''));

    IF v_primeiro = '' OR v_ultimo = '' THEN
      situacao := 'nome inválido';
      RETURN NEXT; CONTINUE;
    END IF;
    IF aluno_serie !~ '^\d' OR char_length(aluno_serie) > 30 THEN
      situacao := 'série inválida';
      RETURN NEXT; CONTINUE;
    END IF;

    -- Usa a grafia da série já cadastrada ("2ºb" -> "2ºB") ou cria a série
    SELECT s.nome INTO v_serie FROM series s WHERE lower(s.nome) = lower(aluno_serie);
    IF v_serie IS NULL THEN
      INSERT INTO series (nome) VALUES (aluno_serie);
      v_serie := aluno_serie;
    END IF;
    aluno_serie := v_serie;

    IF EXISTS (SELECT 1 FROM alunos a
               WHERE a.serie = v_serie AND nome_normalizado(a.nome) = nome_normalizado(aluno_nome)) THEN
      situacao := 'já cadastrado nesta série';
      RETURN NEXT; CONTINUE;
    END IF;

    -- Primeiro login livre (entre alunos, colaboradores e contas de acesso)
    v_n := 1;
    LOOP
      login := CASE
        WHEN v_n = 1 THEN 'aluno.' || v_primeiro
        WHEN v_ultimo = v_primeiro THEN 'aluno.' || v_primeiro || v_n
        WHEN v_n = 2 THEN 'aluno.' || v_primeiro || '.' || v_ultimo
        ELSE 'aluno.' || v_primeiro || '.' || v_ultimo || (v_n - 1)
      END;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM (
          SELECT email FROM alunos
          UNION ALL SELECT email FROM colaboradores WHERE email IS NOT NULL
          UNION ALL SELECT email FROM auth.users WHERE email IS NOT NULL
        ) t
        WHERE lower(split_part(t.email, '@', 1)) = login
      );
      v_n := v_n + 1;
    END LOOP;

    aluno_email   := login || '@' || v_dominio;
    senha_inicial := v_ultimo || extract(year FROM now())::int;
    v_uid         := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      aluno_email, extensions.crypt(senha_inicial, extensions.gen_salt('bf')),
      now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', aluno_nome),
      now(), now(), '', '', '', ''
    );
    INSERT INTO auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(), v_uid, v_uid::text,
      jsonb_build_object('sub', v_uid::text, 'email', aluno_email, 'email_verified', true),
      'email', now(), now(), now()
    );
    INSERT INTO alunos (nome, email, serie, auth_id) VALUES (aluno_nome, aluno_email, v_serie, v_uid);

    situacao := 'cadastrado';
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION cadastrar_alunos_auto(JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION cadastrar_alunos_auto(JSONB, TEXT) TO authenticated;

-- #############################################
-- PARTE 6 — PROVAS CRIADAS PELA COORDENAÇÃO
-- A coordenação cria provas (questões de múltipla escolha) e escolhe para
-- quais séries elas aparecem. O aluno vê só as provas publicadas para a
-- própria série e responde uma vez. O gabarito fica numa tabela que o aluno
-- não lê: a correção é feita no banco (função responder_prova).
-- #############################################

CREATE TABLE IF NOT EXISTS provas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 1 AND 150),
  instrucoes TEXT,
  series TEXT[] NOT NULL DEFAULT '{}',      -- nomes das séries que veem a prova
  publicada BOOLEAN NOT NULL DEFAULT false,  -- rascunho não aparece para os alunos
  criado_por UUID REFERENCES colaboradores(id) ON DELETE SET NULL,
  criado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  atualizado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS prova_questoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prova_id UUID NOT NULL REFERENCES provas(id) ON DELETE CASCADE,
  ordem INT NOT NULL CHECK (ordem > 0),
  enunciado TEXT NOT NULL CHECK (char_length(btrim(enunciado)) > 0),
  alternativas JSONB NOT NULL CHECK (jsonb_typeof(alternativas) = 'array'
    AND jsonb_array_length(alternativas) BETWEEN 2 AND 6),   -- ["texto A", "texto B", ...]
  UNIQUE (prova_id, ordem)
);

-- Índice (0 = A, 1 = B, ...) da alternativa correta. Só a coordenação lê.
CREATE TABLE IF NOT EXISTS prova_gabarito (
  questao_id UUID PRIMARY KEY REFERENCES prova_questoes(id) ON DELETE CASCADE,
  correta INT NOT NULL CHECK (correta >= 0)
);

CREATE TABLE IF NOT EXISTS prova_respostas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prova_id UUID NOT NULL REFERENCES provas(id) ON DELETE CASCADE,
  aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  respostas JSONB NOT NULL,                 -- {"<questao_id>": 2, ...} (índice marcado)
  acertos INT NOT NULL CHECK (acertos >= 0),
  total INT NOT NULL CHECK (total > 0),
  enviado_em TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc', now()),
  UNIQUE (prova_id, aluno_id)
);

CREATE INDEX IF NOT EXISTS prova_questoes_prova ON prova_questoes (prova_id, ordem);

ALTER TABLE provas ENABLE ROW LEVEL SECURITY;
ALTER TABLE prova_questoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE prova_gabarito ENABLE ROW LEVEL SECURITY;
ALTER TABLE prova_respostas ENABLE ROW LEVEL SECURITY;

-- Coordenação vê todas; aluno vê as publicadas para a própria série.
-- Gravação só pelas funções abaixo (sem políticas de INSERT/UPDATE).
DROP POLICY IF EXISTS "provas_select" ON provas;
CREATE POLICY "provas_select" ON provas FOR SELECT USING (
  (get_colaborador_logado()).is_coordenador = true
  OR (publicada AND (get_aluno_logado()).serie = ANY (series))
);
DROP POLICY IF EXISTS "provas_delete_coordenador" ON provas;
CREATE POLICY "provas_delete_coordenador" ON provas
  FOR DELETE USING ((get_colaborador_logado()).is_coordenador = true);

-- Questões: quem vê a prova vê as questões (a política de provas vale dentro do EXISTS)
DROP POLICY IF EXISTS "prova_questoes_select" ON prova_questoes;
CREATE POLICY "prova_questoes_select" ON prova_questoes FOR SELECT USING (
  EXISTS (SELECT 1 FROM provas p WHERE p.id = prova_questoes.prova_id)
);

DROP POLICY IF EXISTS "prova_gabarito_select" ON prova_gabarito;
CREATE POLICY "prova_gabarito_select" ON prova_gabarito
  FOR SELECT USING ((get_colaborador_logado()).is_coordenador = true);

DROP POLICY IF EXISTS "prova_respostas_select" ON prova_respostas;
CREATE POLICY "prova_respostas_select" ON prova_respostas FOR SELECT USING (
  aluno_id = (get_aluno_logado()).id
  OR (get_colaborador_logado()).is_coordenador = true
);

-- Cria (p_id nulo) ou altera uma prova. p_questoes:
--   [{"enunciado": "...", "alternativas": ["...", "..."], "correta": 0}, ...]
-- Com p_questoes nulo, só título, instruções, séries e publicação mudam.
-- Depois que algum aluno respondeu, as questões não podem mais mudar.
CREATE OR REPLACE FUNCTION salvar_prova(
  p_id UUID, p_titulo TEXT, p_instrucoes TEXT, p_series TEXT[], p_publicada BOOLEAN, p_questoes JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id      UUID := p_id;
  v_series  TEXT[];
  q         JSONB;
  v_ordem   INT := 0;
  v_questao UUID;
  v_n_alt   INT;
  v_correta INT;
BEGIN
  IF NOT COALESCE((get_colaborador_logado()).is_coordenador, false) THEN
    RAISE EXCEPTION 'Apenas a coordenação pode criar provas.' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(COALESCE(p_titulo, ''))) NOT BETWEEN 1 AND 150 THEN
    RAISE EXCEPTION 'Dê um título de até 150 caracteres à prova.';
  END IF;

  -- Séries: só as cadastradas, na grafia cadastrada, sem repetição
  SELECT COALESCE(array_agg(DISTINCT s.nome ORDER BY s.nome), '{}') INTO v_series
  FROM series s WHERE lower(s.nome) IN (SELECT lower(x) FROM unnest(COALESCE(p_series, '{}')) x);
  IF cardinality(v_series) <> (SELECT count(DISTINCT lower(x)) FROM unnest(COALESCE(p_series, '{}')) x) THEN
    RAISE EXCEPTION 'Alguma série escolhida não está cadastrada.';
  END IF;
  IF p_publicada AND cardinality(v_series) = 0 THEN
    RAISE EXCEPTION 'Escolha ao menos uma série para publicar a prova.';
  END IF;

  IF v_id IS NULL THEN
    IF p_questoes IS NULL THEN
      RAISE EXCEPTION 'A prova precisa de questões.';
    END IF;
    INSERT INTO provas (titulo, instrucoes, series, publicada, criado_por)
    VALUES (btrim(p_titulo), NULLIF(btrim(COALESCE(p_instrucoes, '')), ''), v_series, p_publicada, (get_colaborador_logado()).id)
    RETURNING id INTO v_id;
  ELSE
    UPDATE provas SET
      titulo = btrim(p_titulo),
      instrucoes = NULLIF(btrim(COALESCE(p_instrucoes, '')), ''),
      series = v_series,
      publicada = p_publicada,
      atualizado_em = timezone('utc', now())
    WHERE id = v_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prova não encontrada.';
    END IF;
  END IF;

  IF p_questoes IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM prova_respostas r WHERE r.prova_id = v_id) THEN
      RAISE EXCEPTION 'Esta prova já tem respostas de alunos: as questões não podem mais ser alteradas.';
    END IF;
    IF jsonb_typeof(p_questoes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_questoes) NOT BETWEEN 1 AND 200 THEN
      RAISE EXCEPTION 'A prova deve ter de 1 a 200 questões.';
    END IF;

    DELETE FROM prova_questoes WHERE prova_id = v_id;
    FOR q IN SELECT * FROM jsonb_array_elements(p_questoes) LOOP
      v_ordem := v_ordem + 1;
      v_n_alt := CASE WHEN jsonb_typeof(q->'alternativas') = 'array' THEN jsonb_array_length(q->'alternativas') ELSE 0 END;
      v_correta := CASE WHEN jsonb_typeof(q->'correta') = 'number' THEN (q->>'correta')::INT ELSE -1 END;
      IF char_length(btrim(COALESCE(q->>'enunciado', ''))) = 0 THEN
        RAISE EXCEPTION 'A questão % está sem enunciado.', v_ordem;
      END IF;
      IF v_n_alt NOT BETWEEN 2 AND 6
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(q->'alternativas') a
                    WHERE jsonb_typeof(a) <> 'string' OR btrim(a #>> '{}') = '') THEN
        RAISE EXCEPTION 'A questão % precisa de 2 a 6 alternativas preenchidas.', v_ordem;
      END IF;
      IF v_correta NOT BETWEEN 0 AND v_n_alt - 1 THEN
        RAISE EXCEPTION 'Marque a alternativa correta da questão %.', v_ordem;
      END IF;

      INSERT INTO prova_questoes (prova_id, ordem, enunciado, alternativas)
      VALUES (v_id, v_ordem, btrim(q->>'enunciado'),
              (SELECT jsonb_agg(btrim(a #>> '{}') ORDER BY i) FROM jsonb_array_elements(q->'alternativas') WITH ORDINALITY t(a, i)))
      RETURNING id INTO v_questao;
      INSERT INTO prova_gabarito (questao_id, correta) VALUES (v_questao, v_correta);
    END LOOP;
  ELSIF NOT EXISTS (SELECT 1 FROM prova_questoes WHERE prova_id = v_id) THEN
    RAISE EXCEPTION 'A prova precisa de questões.';
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION salvar_prova(UUID, TEXT, TEXT, TEXT[], BOOLEAN, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION salvar_prova(UUID, TEXT, TEXT, TEXT[], BOOLEAN, JSONB) TO authenticated;

-- O aluno envia as respostas ({"<questao_id>": índice}) e recebe a nota.
-- Uma vez por prova; só provas publicadas para a série dele.
CREATE OR REPLACE FUNCTION responder_prova(p_prova_id UUID, p_respostas JSONB)
RETURNS TABLE (acertos INT, total INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_aluno alunos;
BEGIN
  v_aluno := get_aluno_logado();
  IF v_aluno.id IS NULL THEN
    RAISE EXCEPTION 'Apenas alunos respondem provas.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM provas p WHERE p.id = p_prova_id AND p.publicada AND v_aluno.serie = ANY (p.series)) THEN
    RAISE EXCEPTION 'Esta prova não está disponível para a sua série.';
  END IF;
  IF jsonb_typeof(p_respostas) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Respostas em formato inválido.';
  END IF;
  IF EXISTS (SELECT 1 FROM prova_respostas r WHERE r.prova_id = p_prova_id AND r.aluno_id = v_aluno.id) THEN
    RAISE EXCEPTION 'Você já respondeu esta prova.';
  END IF;

  SELECT count(*)::INT,
         count(*) FILTER (WHERE jsonb_typeof(p_respostas -> q.id::text) = 'number'
                            AND (p_respostas ->> q.id::text)::INT = g.correta)::INT
    INTO total, acertos
  FROM prova_questoes q JOIN prova_gabarito g ON g.questao_id = q.id
  WHERE q.prova_id = p_prova_id;

  -- Guarda só as respostas das questões desta prova
  INSERT INTO prova_respostas (prova_id, aluno_id, respostas, acertos, total)
  VALUES (p_prova_id, v_aluno.id,
          COALESCE((SELECT jsonb_object_agg(k, v) FROM jsonb_each(p_respostas) e(k, v)
                    WHERE k IN (SELECT id::text FROM prova_questoes WHERE prova_id = p_prova_id)), '{}'),
          acertos, total);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION responder_prova(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION responder_prova(UUID, JSONB) TO authenticated;

-- =============================================
-- END OF SCHEMA
-- =========================================== 