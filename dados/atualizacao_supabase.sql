-- =============================================
-- PORTAL ATLAS — Atualização do Supabase (arquivo único)
-- Cole tudo no SQL Editor do Supabase e clique em Run.
-- Pré-requisito: o banco já criado com dados/banco.sql.
-- Pode ser executado mais de uma vez. Roda numa transação: se der erro, nada é aplicado.
--
-- PARTE 1 — Tabela simulado_resultados (resultados do Simulado ENEM)
-- PARTE 2 — Validações: 1 tutor por aluno por ano, limite de vagas no banco
--           (tutoria/eletiva/clubinho), validade do clubinho, datas dos períodos,
--           troca de eletiva e visibilidade de eletivas/clubinhos pelo prazo de inscrição,
--           leitura dos alunos pelo professor (relatórios),
--           líder inscrito no próprio clubinho ao ser aprovado
-- PARTE 3 — Perfis das contas de teste e ligação auth_id pelo e-mail
-- PARTE 4 — Séries (nome travado depois que tem alunos) e cadastro de
--           listas de alunos pela coordenação (função cadastrar_alunos)
-- No fim aparece uma tabela de conferência com o perfil de cada usuário.
-- =============================================

BEGIN;

-- #############################################
-- PARTE 1 — RESULTADOS DO SIMULADO ENEM
-- Cada aluno grava e lê apenas os próprios resultados; a coordenação lê todos.
-- #############################################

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
-- PARTE 2 — VALIDAÇÕES DE VAGAS, PERÍODOS E TUTORIA
-- #############################################

-- ---------- 1. Tutoria: único por (aluno, ano) ----------
ALTER TABLE tutoria_vinculos DROP CONSTRAINT IF EXISTS tutoria_vinculos_aluno_id_key;
ALTER TABLE tutoria_vinculos DROP CONSTRAINT IF EXISTS tutoria_vinculos_aluno_ano_key;
ALTER TABLE tutoria_vinculos
  ADD CONSTRAINT tutoria_vinculos_aluno_ano_key UNIQUE (aluno_id, ano_letivo);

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

-- ---------- 5. Troca de eletiva ----------
-- O aluno pode trocar a própria inscrição (antes só podia criar e apagar).
DROP POLICY IF EXISTS "em_update_aluno" ON eletiva_matriculas;
CREATE POLICY "em_update_aluno" ON eletiva_matriculas
  FOR UPDATE
  USING ((get_aluno_logado()).id = aluno_id)
  WITH CHECK ((get_aluno_logado()).id = aluno_id);

-- ---------- 6. Visibilidade por prazo de inscrição ----------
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

-- ---------- 7. Relatórios do professor ----------
-- O professor vê os alunos inscritos nas eletivas dele e os próprios tutorados
-- (antes só o próprio aluno e a coordenação liam a tabela alunos).
DROP POLICY IF EXISTS "aluno_select_professor" ON alunos;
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

-- ---------- 8. Líder entra no próprio clubinho quando ele é aprovado ----------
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

-- Clubinhos já aprovados: inscreve o líder que ainda não está em nenhum clubinho no ano
-- (quem já está em outro clubinho continua onde está). Clubinho vencido ou lotado é pulado.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT cl.id, cl.lider_id, cl.ano_letivo
    FROM clubinhos cl
    WHERE cl.status = 'aprovado' AND cl.lider_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM clubinho_membros m
                      WHERE m.aluno_id = cl.lider_id AND m.ano_letivo = cl.ano_letivo)
  LOOP
    BEGIN
      INSERT INTO clubinho_membros (clubinho_id, aluno_id, ano_letivo)
      VALUES (c.id, c.lider_id, c.ano_letivo);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Líder do clubinho % não inscrito: %', c.id, SQLERRM;
    END;
  END LOOP;
END;
$$;

-- #############################################
-- PARTE 3 — PERFIS DOS USUÁRIOS DE TESTE
-- Contas usadas pelos botões "Entrar direto": aluno@atlas.com, professor@atlas.com,
-- coordenador@atlas.com. O login exige perfil com auth_id = id do usuário (RLS).
-- #############################################

-- Aluno de teste
INSERT INTO alunos (nome, email, serie, ano_nascimento)
VALUES ('Aluno Teste', 'aluno@atlas.com', '3ª série', 2008)
ON CONFLICT (email) DO NOTHING;

-- Professor e coordenador de teste
INSERT INTO colaboradores (nome, email, cargo, is_professor, is_tutor, is_coordenador)
VALUES
  ('Professor Teste',   'professor@atlas.com',   'Professor',   true,  true,  false),
  ('Coordenador Teste', 'coordenador@atlas.com', 'Coordenador', false, false, true)
ON CONFLICT (email) DO NOTHING;

-- Liga auth_id de TODOS os perfis cujo e-mail existe no Authentication e ainda não está ligado
UPDATE alunos a
SET auth_id = u.id
FROM auth.users u
WHERE lower(u.email) = lower(a.email)
  AND a.auth_id IS DISTINCT FROM u.id
  AND NOT EXISTS (SELECT 1 FROM alunos x WHERE x.auth_id = u.id);

UPDATE colaboradores c
SET auth_id = u.id
FROM auth.users u
WHERE lower(u.email) = lower(c.email)
  AND c.auth_id IS DISTINCT FROM u.id
  AND NOT EXISTS (SELECT 1 FROM colaboradores x WHERE x.auth_id = u.id);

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

COMMIT;

-- Conferência: cada usuário do Authentication e o perfil ligado a ele
SELECT
  u.email,
  CASE
    WHEN a.id IS NOT NULL THEN 'aluno'
    WHEN c.is_coordenador THEN 'coordenador'
    WHEN c.is_professor THEN 'professor'
    WHEN c.id IS NOT NULL THEN 'colaborador'
    ELSE '⚠️ SEM PERFIL — não consegue entrar no portal'
  END AS perfil,
  COALESCE(a.nome, c.nome) AS nome
FROM auth.users u
LEFT JOIN alunos a ON a.auth_id = u.id
LEFT JOIN colaboradores c ON c.auth_id = u.id
ORDER BY u.email;
