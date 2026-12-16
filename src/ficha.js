import { sql } from './db.js';

const LIMITE_FOTO = 3 * 1024 * 1024;
const TIPOS_FOTO = {
  'image/jpeg': (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  'image/webp': (bytes) => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
};

function erro(res, status, mensagem) {
  res.status = status;
  res.body = { erro: mensagem };
}

function dataValida(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data) || data.startsWith('0000')) return false;
  const valor = new Date(data + 'T00:00:00Z');
  return Number.isFinite(valor.getTime()) && valor.toISOString().slice(0, 10) === data;
}

function validarFoto(foto) {
  const { nome, mime, imagem } = foto ?? {};
  if (typeof nome !== 'string' || !nome.trim() || nome.length > 255 || /[\u0000-\u001f\u007f]/.test(nome)) {
    return 'O nome da foto é inválido.';
  }
  if (!Object.hasOwn(TIPOS_FOTO, mime) || typeof imagem !== 'string' || !imagem) {
    return 'Selecione uma foto JPG, PNG ou WebP.';
  }
  if (imagem.length > 4 * Math.ceil(LIMITE_FOTO / 3)) return 'A foto pode ter até 3 MB.';
  const bytes = Buffer.from(imagem, 'base64');
  if (bytes.toString('base64') !== imagem || !TIPOS_FOTO[mime](bytes)) {
    return 'O conteúdo da foto não corresponde a um JPG, PNG ou WebP válido.';
  }
}

export async function obterFicha(req, res, params) {
  const { id } = params;
  const [paciente] = await sql.query('SELECT id, nome, telefone FROM pacientes WHERE id = $1', [id]);
  if (!paciente) return erro(res, 404, 'Paciente não encontrado.');

  const procedimentos = await sql.query(
    `SELECT p.id, p.data, p.procedimento, p.profissional_nome, p.observacoes,
            COALESCE((SELECT json_agg(json_build_object('id', f.id, 'nome', f.nome) ORDER BY f.id)
                      FROM ficha_fotos f WHERE f.procedimento_id = p.id), '[]'::json) AS fotos
     FROM ficha_procedimentos p WHERE p.paciente_id = $1
     ORDER BY p.data DESC, p.id DESC`,
    [id]
  );
  res.body = { paciente, procedimentos };
}

export async function registrarProcedimento(req, res, params) {
  const { data, procedimento, profissional = '', observacoes = '', foto } = req.json ?? {};
  if (!dataValida(data)) return erro(res, 400, 'Informe uma data válida para o procedimento.');
  if (typeof procedimento !== 'string' || !procedimento.trim() || procedimento.length > 200) {
    return erro(res, 400, 'Informe um procedimento de até 200 caracteres.');
  }
  if (typeof profissional !== 'string' || profissional.length > 200 ||
      typeof observacoes !== 'string' || observacoes.length > 5000) {
    return erro(res, 400, 'Confira o tamanho do nome do profissional e das observações.');
  }
  if (foto !== undefined) {
    const mensagem = validarFoto(foto);
    if (mensagem) return erro(res, 400, mensagem);
  }

  const [registro] = await sql.query(
    `WITH procedimento_novo AS (
       INSERT INTO ficha_procedimentos (paciente_id, data, procedimento, profissional_nome, observacoes)
       SELECT id, $2, $3, $4, $5 FROM pacientes WHERE id = $1 FOR KEY SHARE
       RETURNING id
     ), foto_nova AS (
       INSERT INTO ficha_fotos (procedimento_id, nome, mime, imagem)
       SELECT id, $6, $7, decode($8, 'base64') FROM procedimento_novo WHERE $8 IS NOT NULL
     )
     SELECT id FROM procedimento_novo`,
    [params.id, data, procedimento.trim(), profissional.trim(), observacoes.trim(),
      foto?.nome ?? null, foto?.mime ?? null, foto?.imagem ?? null]
  );
  if (!registro) return erro(res, 404, 'Paciente não encontrado.');
  res.status = 201;
  res.body = registro;
}

export async function anexarFoto(req, res, params) {
  const mensagem = validarFoto(req.json);
  if (mensagem) return erro(res, 400, mensagem);
  const { nome, mime, imagem } = req.json;
  const [foto] = await sql.query(
    `INSERT INTO ficha_fotos (procedimento_id, nome, mime, imagem)
     SELECT id, $3, $4, decode($5, 'base64') FROM ficha_procedimentos
     WHERE paciente_id = $1 AND id = $2
     RETURNING id, nome`,
    [params.id, params.procedimento, nome, mime, imagem]
  );
  if (!foto) return erro(res, 404, 'Procedimento não encontrado.');
  res.status = 201;
  res.body = foto;
}

export async function obterFoto(req, res, params) {
  const [foto] = await sql.query(
    `SELECT f.mime, encode(f.imagem, 'base64') AS imagem
     FROM ficha_fotos f JOIN ficha_procedimentos p ON p.id = f.procedimento_id
     WHERE p.paciente_id = $1 AND p.id = $2 AND f.id = $3`,
    [params.id, params.procedimento, params.foto]
  );
  if (!foto) return erro(res, 404, 'Foto não encontrada.');

  res.headers = {
    'Content-Type': foto.mime,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Disposition': 'inline',
  };
  res.body = Buffer.from(foto.imagem, 'base64');
}
