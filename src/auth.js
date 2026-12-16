import crypto from 'node:crypto';
import { sql } from './db.js';
import { gerarSalt, hashSenha, senhaConfere } from './senha.js';

const DURACAO_SESSAO_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const MINIMO_NOVA_SENHA = 15;

export const NOME_COOKIE = 'sessao';

function dadosNovaSessao() {
  return {
    token: crypto.randomBytes(32).toString('hex'),
    expiraEm: new Date(Date.now() + DURACAO_SESSAO_MS).toISOString(),
  };
}

async function criarSessao(usuario) {
  const { token, expiraEm } = dadosNovaSessao();
  const [sessao] = await sql.query(
    `INSERT INTO sessoes (token, usuario_id, expira_em, somente_troca_senha)
     SELECT $1, id, $2, NOT admin AND precisa_trocar_senha
     FROM usuarios WHERE id = $3 AND senha_hash = $4
     FOR SHARE
     RETURNING somente_troca_senha`,
    [token, expiraEm, usuario.id, usuario.senha_hash]
  );
  if (!sessao) return null;
  // aproveita para limpar sessões vencidas, sem precisar de um job separado
  await sql.query('DELETE FROM sessoes WHERE expira_em < now()');
  return { token, precisaTrocarSenha: sessao.somente_troca_senha };
}

export async function usuarioDaSessao(token) {
  if (!token) return null;
  const linhas = await sql.query(
    `SELECT u.id, u.usuario, u.nome, u.admin, u.pode_ver_fechamento, u.tour_concluido,
            NOT u.admin AND u.precisa_trocar_senha AS precisa_trocar_senha
     FROM sessoes s
     JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = $1 AND s.expira_em > now()
       AND (NOT s.somente_troca_senha OR (NOT u.admin AND u.precisa_trocar_senha))`,
    [token]
  );
  return linhas[0] ?? null;
}

export async function destruirSessao(token) {
  if (!token) return;
  await sql.query('DELETE FROM sessoes WHERE token = $1', [token]);
}

export function obterCookie(req, nome) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const parte of header.split(';')) {
    const idx = parte.indexOf('=');
    if (idx === -1) continue;
    const chave = parte.slice(0, idx).trim();
    if (chave === nome) return decodeURIComponent(parte.slice(idx + 1).trim());
  }
  return null;
}

function atributosCookie(valor) {
  const seguro = process.env.VERCEL ? '; Secure' : '';
  return `${NOME_COOKIE}=${valor}; HttpOnly; Path=/; SameSite=Lax${seguro}`;
}

function cookieSessao(token) {
  return `${atributosCookie(token)}; Max-Age=${DURACAO_SESSAO_MS / 1000}`;
}

function erro(res, status, mensagem) {
  res.status = status;
  res.body = { erro: mensagem };
}

// ---------- Handlers ----------

export async function login(req, res) {
  const { usuario = '', senha = '' } = req.json ?? {};
  if (typeof usuario !== 'string' || typeof senha !== 'string') {
    return erro(res, 401, 'Usuário ou senha inválidos.');
  }
  const linhas = await sql.query('SELECT * FROM usuarios WHERE usuario = $1', [usuario.trim()]);
  const registro = linhas[0];
  if (!registro || !senhaConfere(senha, registro.salt, registro.senha_hash)) {
    return erro(res, 401, 'Usuário ou senha inválidos.');
  }
  const sessao = await criarSessao(registro);
  if (!sessao) return erro(res, 401, 'Usuário ou senha inválidos.');
  res.cookies = [cookieSessao(sessao.token)];
  res.body = {
    id: registro.id,
    usuario: registro.usuario,
    nome: registro.nome,
    admin: registro.admin,
    pode_ver_fechamento: registro.pode_ver_fechamento,
    precisa_trocar_senha: sessao.precisaTrocarSenha,
    tour_concluido: registro.tour_concluido,
  };
}

export async function trocarSenha(req, res) {
  if (!req.usuario.precisa_trocar_senha) return erro(res, 403, 'Esta conta já concluiu a troca de senha inicial.');
  const { senha_atual, nova_senha } = req.json ?? {};
  if (typeof senha_atual !== 'string' || !senha_atual) return erro(res, 400, 'Informe a senha atual.');
  if (typeof nova_senha !== 'string' || !nova_senha.trim() || [...nova_senha].length < MINIMO_NOVA_SENHA) {
    return erro(res, 400, `A nova senha precisa ter pelo menos ${MINIMO_NOVA_SENHA} caracteres.`);
  }
  if ([...nova_senha].length > 256) return erro(res, 400, 'A nova senha pode ter até 256 caracteres.');

  const [registro] = await sql.query('SELECT salt, senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
  if (!registro || !senhaConfere(senha_atual, registro.salt, registro.senha_hash)) {
    return erro(res, 400, 'A senha atual está incorreta.');
  }
  if (nova_senha === senha_atual) return erro(res, 400, 'Escolha uma senha diferente da senha atual.');

  const salt = gerarSalt();
  const { token, expiraEm } = dadosNovaSessao();
  const [usuario] = await sql.query(
    `WITH alterado AS (
       UPDATE usuarios SET salt = $2, senha_hash = $3, precisa_trocar_senha = false
       WHERE id = $1 AND NOT admin AND precisa_trocar_senha AND senha_hash = $4
         AND EXISTS (SELECT 1 FROM sessoes WHERE token = $5 AND usuario_id = $1 AND expira_em > now())
       RETURNING id, usuario, nome, admin, pode_ver_fechamento, precisa_trocar_senha, tour_concluido
     ), revogadas AS (
       DELETE FROM sessoes USING alterado WHERE sessoes.usuario_id = alterado.id
     ), nova_sessao AS (
       INSERT INTO sessoes (token, usuario_id, expira_em)
       SELECT $6, id, $7 FROM alterado RETURNING usuario_id
     )
     SELECT alterado.* FROM alterado JOIN nova_sessao ON nova_sessao.usuario_id = alterado.id`,
    [req.usuario.id, salt, hashSenha(nova_senha, salt), registro.senha_hash, req.token, token, expiraEm]
  );
  if (!usuario) return erro(res, 409, 'A conta foi atualizada. Saia e entre novamente.');

  res.cookies = [cookieSessao(token)];
  res.body = usuario;
}

export async function logout(req, res) {
  if (req.token) await destruirSessao(req.token);
  res.cookies = [`${atributosCookie('')}; Max-Age=0`];
  res.status = 204;
}

export function me(req, res) {
  res.body = req.usuario;
}

export async function concluirTour(req, res) {
  await sql.query('UPDATE usuarios SET tour_concluido = true WHERE id = $1 AND NOT tour_concluido', [req.usuario.id]);
  res.status = 204;
}
