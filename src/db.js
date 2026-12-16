import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { gerarSalt, hashSenha, senhaConfere } from './senha.js';

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;

if (!connectionString) {
  throw new Error(
    'Defina a variável de ambiente DATABASE_URL (ou POSTGRES_URL) com a string de conexão do Postgres.'
  );
}

// sql.query(texto, parametros) executa uma query parametrizada e devolve as linhas
// diretamente (array de objetos) — sem wrapper .rows como no driver `pg`.
export const sql = neon(connectionString);

await sql.query(`
  CREATE TABLE IF NOT EXISTS profissionais (
    id SERIAL PRIMARY KEY,
    nome TEXT NOT NULL,
    especialidade TEXT,
    cor TEXT NOT NULL DEFAULT '#4f46e5',
    ativo BOOLEAN NOT NULL DEFAULT true
  )
`);

await sql.query(`
  CREATE TABLE IF NOT EXISTS pacientes (
    id SERIAL PRIMARY KEY,
    nome TEXT NOT NULL,
    telefone TEXT,
    email TEXT,
    data_nascimento TEXT,
    observacoes TEXT,
    tipo_atendimento TEXT NOT NULL DEFAULT 'particular',
    convenio_nome TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

await sql.query(`
  ALTER TABLE pacientes
    ADD COLUMN IF NOT EXISTS cpf TEXT,
    ADD COLUMN IF NOT EXISTS endereco TEXT
`);

await sql.query(`
  CREATE TABLE IF NOT EXISTS agendamentos (
    id SERIAL PRIMARY KEY,
    paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
    profissional_id INTEGER NOT NULL REFERENCES profissionais(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    hora_inicio TEXT NOT NULL,
    duracao_min INTEGER NOT NULL DEFAULT 30,
    procedimento TEXT,
    valor NUMERIC(10,2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'agendado',
    observacoes TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

await sql.query('CREATE INDEX IF NOT EXISTS idx_agendamentos_data ON agendamentos(data)');

await sql.query(`
  DO $agenda$
  BEGIN
    PERFORM pg_advisory_xact_lock(381476210);
    IF EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = 'agendamentos'::regclass AND tgname = 'evitar_conflito_de_agendamentos'
    ) THEN
      RETURN;
    END IF;

    CREATE FUNCTION evitar_conflito_de_agendamentos() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $trigger$
    DECLARE
      inicio NUMERIC;
      fim NUMERIC;
      conflito TEXT;
    BEGIN
      IF NEW.status = 'cancelado' THEN
        RETURN NEW;
      END IF;

      IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelado'
        AND (OLD.paciente_id, OLD.profissional_id, OLD.data, OLD.hora_inicio, OLD.duracao_min)
          IS NOT DISTINCT FROM (NEW.paciente_id, NEW.profissional_id, NEW.data, NEW.hora_inicio, NEW.duracao_min) THEN
        RETURN NEW;
      END IF;

      -- A consulta de uma função VOLATILE vê a reserva que acabou de liberar este lock.
      PERFORM pg_advisory_xact_lock(NEW.profissional_id, hashtext(NEW.data));
      inicio := EXTRACT(EPOCH FROM NEW.hora_inicio::time);
      fim := inicio + NEW.duracao_min * 60;

      SELECT a.hora_inicio INTO conflito
      FROM agendamentos a
      WHERE a.profissional_id = NEW.profissional_id AND a.data = NEW.data
        AND a.status <> 'cancelado' AND a.id <> NEW.id
        AND EXTRACT(EPOCH FROM a.hora_inicio::time) < fim
        AND inicio < EXTRACT(EPOCH FROM a.hora_inicio::time) + a.duracao_min * 60
      ORDER BY a.hora_inicio
      LIMIT 1;

      IF FOUND THEN
        RAISE EXCEPTION 'Horário ocupado: já existe um agendamento às % para este profissional.', left(conflito, 5)
          USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'agendamentos_sem_conflito';
      END IF;
      RETURN NEW;
    END;
    $trigger$;

    CREATE TRIGGER evitar_conflito_de_agendamentos
      BEFORE INSERT OR UPDATE ON agendamentos
      FOR EACH ROW EXECUTE FUNCTION evitar_conflito_de_agendamentos();
  END;
  $agenda$;
`);

await sql.query(`
  DO $ficha$
  BEGIN
    IF to_regclass('ficha_procedimentos') IS NOT NULL THEN
      RETURN;
    END IF;

    PERFORM pg_advisory_xact_lock(381476209);
    IF to_regclass('ficha_procedimentos') IS NOT NULL THEN
      RETURN;
    END IF;

    LOCK TABLE agendamentos IN SHARE ROW EXCLUSIVE MODE;
    CREATE TABLE ficha_procedimentos (
      id SERIAL PRIMARY KEY,
      paciente_id INTEGER NOT NULL CONSTRAINT ficha_paciente_fk REFERENCES pacientes(id) ON DELETE RESTRICT,
      agendamento_id INTEGER REFERENCES agendamentos(id) ON DELETE SET NULL,
      data TEXT NOT NULL,
      procedimento TEXT NOT NULL,
      profissional_nome TEXT,
      observacoes TEXT,
      UNIQUE (agendamento_id, paciente_id)
    );

    CREATE INDEX idx_ficha_procedimentos_paciente ON ficha_procedimentos (paciente_id, data DESC, id DESC);

    CREATE TABLE ficha_fotos (
      id SERIAL PRIMARY KEY,
      procedimento_id INTEGER NOT NULL REFERENCES ficha_procedimentos(id) ON DELETE CASCADE,
      nome TEXT NOT NULL,
      mime TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
      imagem BYTEA NOT NULL CHECK (octet_length(imagem) BETWEEN 1 AND 3145728)
    );

    CREATE INDEX idx_ficha_fotos_procedimento ON ficha_fotos (procedimento_id, id);

    CREATE FUNCTION registrar_agendamento_na_ficha() RETURNS trigger LANGUAGE plpgsql AS $trigger$
    BEGIN
      IF NEW.status = 'concluido' THEN
        INSERT INTO ficha_procedimentos (paciente_id, agendamento_id, data, procedimento, profissional_nome, observacoes)
        SELECT NEW.paciente_id, NEW.id, NEW.data, COALESCE(NULLIF(btrim(NEW.procedimento), ''), 'Atendimento concluído'),
               p.nome, NEW.observacoes
        FROM profissionais p WHERE p.id = NEW.profissional_id
        ON CONFLICT (agendamento_id, paciente_id) DO UPDATE SET
          data = EXCLUDED.data, procedimento = EXCLUDED.procedimento,
          profissional_nome = EXCLUDED.profissional_nome, observacoes = EXCLUDED.observacoes;
      END IF;
      RETURN NEW;
    END;
    $trigger$;

    CREATE TRIGGER registrar_agendamento_na_ficha
      AFTER INSERT OR UPDATE ON agendamentos
      FOR EACH ROW EXECUTE FUNCTION registrar_agendamento_na_ficha();

    INSERT INTO ficha_procedimentos (paciente_id, agendamento_id, data, procedimento, profissional_nome, observacoes)
    SELECT a.paciente_id, a.id, a.data, COALESCE(NULLIF(btrim(a.procedimento), ''), 'Atendimento concluído'),
           p.nome, a.observacoes
    FROM agendamentos a JOIN profissionais p ON p.id = a.profissional_id
    WHERE a.status = 'concluido';
  END;
  $ficha$;
`);

await sql.query(`
  CREATE TABLE IF NOT EXISTS bloqueios (
    id SERIAL PRIMARY KEY,
    profissional_id INTEGER NOT NULL REFERENCES profissionais(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    motivo TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (profissional_id, data)
  )
`);

await sql.query('CREATE INDEX IF NOT EXISTS idx_bloqueios_data ON bloqueios(data)');

await sql.query(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id SERIAL PRIMARY KEY,
    usuario TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL,
    salt TEXT NOT NULL,
    senha_hash TEXT NOT NULL,
    admin BOOLEAN NOT NULL DEFAULT false,
    pode_ver_fechamento BOOLEAN NOT NULL DEFAULT false,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

await sql.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS pode_ver_fechamento BOOLEAN NOT NULL DEFAULT false');
await sql.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS precisa_trocar_senha BOOLEAN NOT NULL DEFAULT true');
await sql.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS tour_concluido BOOLEAN NOT NULL DEFAULT false');

await sql.query(`
  CREATE TABLE IF NOT EXISTS sessoes (
    token TEXT PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira_em TIMESTAMPTZ NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`);

await sql.query('ALTER TABLE sessoes ADD COLUMN IF NOT EXISTS somente_troca_senha BOOLEAN NOT NULL DEFAULT false');

// ---------- Seed inicial (banco novo) ----------

const [{ n: temProfissional }] = await sql.query('SELECT COUNT(*)::int AS n FROM profissionais');
if (temProfissional === 0) {
  await sql.query('INSERT INTO profissionais (nome, especialidade, cor) VALUES ($1, $2, $3)', [
    'Dra. Mayra Silva',
    'Cirurgiã-Dentista',
    '#38bdf8',
  ]);
}

const [{ n: temUsuario }] = await sql.query('SELECT COUNT(*)::int AS n FROM usuarios');
if (temUsuario === 0) {
  const salt = gerarSalt();
  const senhaInicial = process.env.ADMIN_SENHA_INICIAL || crypto.randomBytes(9).toString('base64url');

  await sql.query('INSERT INTO usuarios (usuario, nome, salt, senha_hash, admin) VALUES ($1, $2, $3, $4, true)', [
    'admin',
    'Administrador',
    salt,
    hashSenha(senhaInicial, salt),
  ]);

  console.log('');
  console.log('  Usuário administrador criado -> login: admin');
  if (process.env.ADMIN_SENHA_INICIAL) {
    console.log('  Senha: a definida em ADMIN_SENHA_INICIAL.');
  } else {
    console.log(`  Senha gerada automaticamente: ${senhaInicial}`);
    console.log('  Guarde essa senha agora — ela só aparece aqui, nos logs, uma vez.');
  }
  console.log('');
} else if (process.env.ADMIN_SENHA_INICIAL) {
  // Usuário admin já existe: se ADMIN_SENHA_INICIAL foi definida/alterada,
  // sincroniza a senha dele com o valor da variável (permite redefinir a
  // senha só trocando essa env var e fazendo redeploy).
  const [admin] = await sql.query("SELECT * FROM usuarios WHERE usuario = 'admin'");
  if (admin && !senhaConfere(process.env.ADMIN_SENHA_INICIAL, admin.salt, admin.senha_hash)) {
    const novoSalt = gerarSalt();
    await sql.query('UPDATE usuarios SET salt = $1, senha_hash = $2 WHERE id = $3', [
      novoSalt,
      hashSenha(process.env.ADMIN_SENHA_INICIAL, novoSalt),
      admin.id,
    ]);
    console.log('');
    console.log('  Senha do usuário admin atualizada a partir de ADMIN_SENHA_INICIAL.');
    console.log('');
  }
}
