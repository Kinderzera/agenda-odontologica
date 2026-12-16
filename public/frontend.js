// ---------- API ----------

async function api(metodo, caminho, corpo) {
  const resp = await fetch(caminho, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (resp.status === 401 && caminho !== '/api/login' && caminho !== '/api/me') {
    mostrarLogin();
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (resp.status === 204) return null;
  const dados = await resp.json().catch(() => null);
  if (!resp.ok) {
    if (dados?.codigo === 'TROCA_SENHA_OBRIGATORIA') mostrarTrocaSenha();
    const erro = new Error(dados?.erro || 'Erro inesperado.');
    erro.status = resp.status;
    throw erro;
  }
  return dados;
}

// ---------- Estado ----------

const estado = {
  view: 'agenda',
  modoAgenda: window.matchMedia('(max-width: 700px)').matches ? 'dia' : 'semana',
  filtroStatus: '',
  filtrosAgendaAbertos: false,
  data: new Date(),
  profissionais: [],
  pacientes: [],
  filtroProfissionalId: null,
  buscaPaciente: '',
  usuario: null,
  fechamentoData: new Date(),
};

function formatarMoeda(valor) {
  return (Number(valor) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function paraISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatarDataLonga(date) {
  return date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

function formatarDataCurta(iso) {
  if (!iso) return '';
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

// ---------- Autenticação ----------

const telaLogin = document.getElementById('tela-login');
const appShell = document.getElementById('app-shell');
const formLogin = document.getElementById('form-login');
const formTrocaSenha = document.getElementById('form-troca-senha');
const nomeUsuarioEl = document.getElementById('nome-usuario');
const avatarUsuarioEl = document.getElementById('avatar-usuario');

function avatarDoUsuario(nome) {
  return (nome || '').toLowerCase().includes('mayra')
    ? 'assets/avatar-mayra.png'
    : 'assets/avatar-generico.svg';
}

function mostrarLogin() {
  estado.usuario = null;
  estado.pacientes = [];
  estado.profissionais = [];
  estado.buscaPaciente = '';
  estado.filtroProfissionalId = null;
  estado.filtroStatus = '';
  estado.filtrosAgendaAbertos = false;
  estado.view = 'agenda';
  atualizarNavegacao();
  fecharModal();
  app.replaceChildren();
  appShell.hidden = true;
  formTrocaSenha.reset();
  formTrocaSenha.hidden = true;
  formLogin.hidden = false;
  telaLogin.hidden = false;
}

function mostrarTrocaSenha() {
  if (!formTrocaSenha.hidden) return;
  fecharModal();
  app.replaceChildren();
  estado.pacientes = [];
  estado.profissionais = [];
  appShell.hidden = true;
  telaLogin.hidden = false;
  formLogin.hidden = true;
  formTrocaSenha.reset();
  formTrocaSenha.elements.usuario.value = estado.usuario?.usuario || '';
  formTrocaSenha.hidden = false;
  formTrocaSenha.elements.senha_atual.focus();
}

async function mostrarApp(usuario) {
  estado.usuario = usuario;
  if (usuario.precisa_trocar_senha) {
    mostrarTrocaSenha();
    return;
  }
  formTrocaSenha.reset();
  formTrocaSenha.hidden = true;
  formLogin.hidden = false;
  telaLogin.hidden = true;
  appShell.hidden = false;
  nomeUsuarioEl.textContent = usuario.nome;
  avatarUsuarioEl.src = avatarDoUsuario(usuario.nome);
  document.getElementById('tab-fechamento').hidden = !usuario.admin && !usuario.pode_ver_fechamento;
  document.getElementById('tab-usuarios').hidden = !usuario.admin;
  await carregarBase();
  await render();
  if (estado.usuario === usuario && usuario.tour_concluido === false) iniciarTour();
}

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const antigo = formLogin.querySelector('.mensagem-erro');
  if (antigo) antigo.remove();
  const botao = formLogin.querySelector('[type=submit]');
  if (botao.disabled) return;
  botao.disabled = true;
  const dados = Object.fromEntries(new FormData(formLogin).entries());
  try {
    const usuario = await api('POST', '/api/login', dados);
    formLogin.reset();
    await mostrarApp(usuario);
  } catch (err) {
    mostrarLogin();
    formLogin.querySelector('.login__intro').after(elMensagemErro(err.message));
  } finally {
    botao.disabled = false;
  }
});

formTrocaSenha.addEventListener('submit', async (e) => {
  e.preventDefault();
  formTrocaSenha.querySelector('.mensagem-erro')?.remove();
  const botao = formTrocaSenha.querySelector('[type=submit]');
  if (botao.disabled) return;
  const campos = formTrocaSenha.elements;
  if (campos.nova_senha.value !== campos.confirmar_senha.value) {
    formTrocaSenha.querySelector('.login__intro').after(elMensagemErro('As duas novas senhas precisam ser iguais.'));
    campos.confirmar_senha.focus();
    return;
  }

  botao.disabled = true;
  try {
    const usuario = await api('POST', '/api/trocar-senha', {
      senha_atual: campos.senha_atual.value,
      nova_senha: campos.nova_senha.value,
    });
    await mostrarApp(usuario);
  } catch (err) {
    const form = formTrocaSenha.hidden ? formLogin : formTrocaSenha;
    form.querySelector('.login__intro').after(elMensagemErro(err.message));
  } finally {
    botao.disabled = false;
  }
});

const ICONE_OLHO_ABERTO = `
  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
  <circle cx="12" cy="12" r="3" />
`;
const ICONE_OLHO_FECHADO = `
  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-3.16 4.19M6.61 6.61A18.5 18.5 0 0 0 1 12s4 8 11 8a9.26 9.26 0 0 0 5.39-1.61M9.88 9.88a3 3 0 1 0 4.24 4.24" />
  <path d="M1 1l22 22" />
`;

const btnMostrarSenha = document.getElementById('btn-mostrar-senha');
btnMostrarSenha.addEventListener('click', () => {
  const campo = document.getElementById('campo-senha');
  const visivel = campo.type === 'password';
  campo.type = visivel ? 'text' : 'password';
  btnMostrarSenha.setAttribute('aria-label', visivel ? 'Ocultar senha' : 'Mostrar senha');
  btnMostrarSenha.querySelector('svg').innerHTML = visivel ? ICONE_OLHO_FECHADO : ICONE_OLHO_ABERTO;
});

async function sair() {
  await api('POST', '/api/logout');
  mostrarLogin();
}

document.getElementById('btn-sair').addEventListener('click', sair);
document.getElementById('btn-sair-troca-senha').addEventListener('click', sair);
document.getElementById('btn-tour').addEventListener('click', iniciarTour);

// ---------- Bootstrap ----------

const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');

document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tabs__btn');
  if (!btn || btn.hidden) return;
  estado.view = btn.dataset.view;
  atualizarNavegacao();
  render();
  window.scrollTo(0, 0);
});

function atualizarNavegacao() {
  for (const botao of document.querySelectorAll('.tabs__btn')) {
    const ativa = botao.dataset.view === estado.view;
    botao.classList.toggle('is-active', ativa);
    if (ativa) botao.setAttribute('aria-current', 'page');
    else botao.removeAttribute('aria-current');
  }
}

async function carregarBase() {
  [estado.profissionais, estado.pacientes] = await Promise.all([
    api('GET', '/api/profissionais'), api('GET', '/api/pacientes'),
  ]);
}

const telas = {
  agenda: renderAgenda, pacientes: renderPacientes, profissionais: renderProfissionais,
  fechamento: renderFechamento, usuarios: renderUsuarios,
};

async function render() {
  const view = estado.view;
  try {
    await telas[view]();
  } catch (err) {
    if (view !== estado.view || !estado.usuario) return;
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn';
    botao.textContent = 'Tentar novamente';
    botao.onclick = render;
    app.replaceChildren(elMensagemErro(err.message), botao);
  }
}

// ---------- Modal genérico ----------

let focoAntesDoModal;

function fecharModal() {
  modalRoot.replaceChildren();
  appShell.inert = false;
  focoAntesDoModal?.focus();
  focoAntesDoModal = null;
}

function abrirModal(tituloHtml, conteudoEl, opts = {}) {
  if (!modalRoot.firstElementChild) focoAntesDoModal = document.activeElement;
  appShell.inert = true;
  modalRoot.replaceChildren();
  const solicitarFechamento = opts.aoFechar || fecharModal;
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.addEventListener('click', (e) => {
    if (e.target === fundo && opts.fecharAoClicarFora !== false) solicitarFechamento();
  });

  const modal = document.createElement('div');
  modal.className = 'modal' + (opts.classe ? ` ${opts.classe}` : '');

  const cabecalho = document.createElement('div');
  cabecalho.className = 'modal__cabecalho';

  const tituloWrap = document.createElement('div');
  tituloWrap.className = 'modal__titulo-wrap';
  const titulo = document.createElement('h2');
  titulo.className = 'modal__titulo';
  titulo.id = 'titulo-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', titulo.id);
  titulo.innerHTML = tituloHtml;
  tituloWrap.appendChild(titulo);
  if (opts.subtitulo) {
    const subtitulo = document.createElement('p');
    subtitulo.className = 'modal__subtitulo';
    subtitulo.innerHTML = opts.subtitulo;
    tituloWrap.appendChild(subtitulo);
  }
  cabecalho.appendChild(tituloWrap);

  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.className = 'modal__fechar';
  fechar.setAttribute('aria-label', 'Fechar');
  fechar.innerHTML = '&times;';
  fechar.onclick = solicitarFechamento;
  cabecalho.appendChild(fechar);

  modal.appendChild(cabecalho);
  modal.appendChild(conteudoEl);
  conteudoEl.querySelectorAll('.campo > label:not([for])').forEach((label, i) => {
    const campo = label.parentElement.querySelector('input:not([type=hidden]), select, textarea');
    if (!campo) return;
    campo.id ||= 'campo-modal-' + i;
    label.htmlFor = campo.id;
  });

  fundo.appendChild(modal);
  modalRoot.appendChild(fundo);
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') solicitarFechamento();
    if (e.key !== 'Tab') return;
    const elementos = [...modal.querySelectorAll('button, input, select, textarea, a[href]')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    const alvo = e.shiftKey ? elementos.at(-1) : elementos[0];
    const limite = e.shiftKey ? elementos[0] : elementos.at(-1);
    if (document.activeElement === limite && alvo) {
      e.preventDefault();
      alvo.focus();
    }
  });
  fechar.focus();
  return modal;
}

const ETAPAS_TOUR = [
  {
    tela: 'agenda',
    alvo: '[data-novo]',
    titulo: 'Marque uma consulta',
    texto: 'Em Novo agendamento, escolha o paciente, o profissional, o procedimento e a duração. Abra Ver agenda do dia para escolher um horário disponível.',
  },
  {
    tela: 'agenda',
    alvo: '.agenda-painel__topo',
    titulo: 'Consulte a agenda do dia',
    texto: 'Escolha um dia no calendário. Toque no telefone da consulta para ligar ou abra Gerenciar dia para remarcar o atendimento.',
  },
  {
    tela: 'pacientes',
    alvo: '.lista-topo--pacientes',
    titulo: 'Encontre a ficha de um paciente',
    texto: 'Busque pelo nome ou telefone. Em Ver ficha, você pode consultar os atendimentos anteriores, registrar um procedimento e anexar fotos.',
  },
  {
    tela: 'profissionais',
    alvo: '#btn-novo-profissional',
    titulo: 'Veja os profissionais',
    texto: 'Aqui ficam os profissionais cadastrados. Na agenda, use o filtro de profissional para ver somente os horários e as consultas daquela pessoa.',
  },
  {
    tela: 'fechamento',
    alvo: '.fechamento__periodo',
    titulo: 'Confira o fechamento',
    texto: 'Escolha o mês para acompanhar os valores dos atendimentos concluídos e os totais por profissional.',
  },
  {
    tela: 'usuarios',
    alvo: '#btn-novo-usuario',
    titulo: 'Gerencie os acessos',
    texto: 'Em Novo perfil, crie um login e escolha as permissões da pessoa. Perfis da equipe definem a própria senha no primeiro acesso.',
  },
];

function iniciarTour() {
  const usuario = estado.usuario;
  if (!usuario || usuario.precisa_trocar_senha || modalRoot.firstElementChild) return;
  const etapas = ETAPAS_TOUR.filter(({ tela }) => (
    !document.querySelector(`.tabs__btn[data-view="${tela}"]`).hidden
  ));
  const telaAnterior = estado.view;
  const rolagemAnterior = window.scrollY;
  let indice = 0;
  let alvo;
  let navegando = false;
  let encerrando = false;

  const painel = document.createElement('div');
  painel.className = 'tour';
  painel.innerHTML = `
    <p class="tour__instrucao" id="tour-instrucao" aria-live="polite"></p>
    <div class="tour__acoes">
      <button type="button" class="btn tour__pular" data-pular>Pular tour</button>
      <div class="tour__navegacao">
        <button type="button" class="btn" data-voltar>Voltar</button>
        <button type="button" class="btn btn--primary" data-avancar>Próximo</button>
      </div>
    </div>`;

  const tituloEtapa = (posicao) => `Etapa ${posicao + 1} de ${etapas.length}`;
  const modal = abrirModal(etapas[0].titulo, painel, {
    classe: 'modal--tour',
    subtitulo: tituloEtapa(0),
    aoFechar: encerrarTour,
    fecharAoClicarFora: false,
  });
  modal.parentElement.classList.add('modal-fundo--tour');
  modal.setAttribute('aria-describedby', 'tour-instrucao');
  const titulo = modal.querySelector('.modal__titulo');
  const progresso = modal.querySelector('.modal__subtitulo');
  const instrucao = painel.querySelector('.tour__instrucao');
  const voltar = painel.querySelector('[data-voltar]');
  const avancar = painel.querySelector('[data-avancar]');
  painel.querySelector('[data-pular]').onclick = encerrarTour;
  voltar.onclick = () => mostrarEtapa(indice - 1);
  avancar.onclick = () => indice === etapas.length - 1 ? encerrarTour() : mostrarEtapa(indice + 1);

  async function mostrarEtapa(posicao) {
    if (navegando || encerrando) return;
    navegando = true;
    const controleEmFoco = document.activeElement;
    voltar.disabled = true;
    avancar.disabled = true;
    indice = posicao;
    const etapa = etapas[indice];
    titulo.textContent = etapa.titulo;
    progresso.textContent = tituloEtapa(indice);
    instrucao.textContent = etapa.texto;
    voltar.hidden = indice === 0;
    avancar.textContent = indice === etapas.length - 1 ? 'Concluir' : 'Próximo';
    alvo?.classList.remove('tour-alvo');

    if (estado.view !== etapa.tela) {
      estado.view = etapa.tela;
      atualizarNavegacao();
      const renderizacao = render();
      window.scrollTo(0, 0);
      await renderizacao;
    } else {
      window.scrollTo(0, 0);
    }
    if (!modal.isConnected || encerrando) return;
    alvo = app.querySelector(etapa.alvo);
    alvo?.classList.add('tour-alvo');
    voltar.disabled = false;
    avancar.disabled = false;
    if (controleEmFoco === avancar || controleEmFoco === voltar) {
      (controleEmFoco.hidden ? avancar : controleEmFoco).focus({ preventScroll: true });
    }
    navegando = false;
  }

  async function encerrarTour() {
    if (encerrando) return;
    encerrando = true;
    alvo?.classList.remove('tour-alvo');
    fecharModal();

    if (!usuario.tour_concluido) {
      usuario.tour_concluido = true;
      api('POST', '/api/tour/concluir').catch((err) => {
        usuario.tour_concluido = false;
        if (estado.usuario === usuario) app.prepend(elMensagemErro(err.message));
      });
    }
    if (estado.view !== telaAnterior) {
      estado.view = telaAnterior;
      atualizarNavegacao();
      await render();
    }
    if (estado.usuario === usuario) window.scrollTo(0, rolagemAnterior);
  }

  mostrarEtapa(0);
}

function elMensagemErro(texto) {
  const div = document.createElement('div');
  div.className = 'mensagem-erro';
  div.setAttribute('role', 'alert');
  div.textContent = texto;
  return div;
}

// ================= AGENDA =================

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function nomeMesAno(date) {
  const texto = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function gerarCelulasMes(date) {
  const primeiro = new Date(date.getFullYear(), date.getMonth(), 1);
  const ultimo = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const inicioGrade = new Date(primeiro);
  inicioGrade.setDate(inicioGrade.getDate() - primeiro.getDay());
  const fimGrade = new Date(ultimo);
  fimGrade.setDate(fimGrade.getDate() + (6 - ultimo.getDay()));

  const celulas = [];
  const cursor = new Date(inicioGrade);
  while (cursor <= fimGrade) {
    celulas.push({ data: new Date(cursor), foraDoMes: cursor.getMonth() !== date.getMonth() });
    cursor.setDate(cursor.getDate() + 1);
  }
  return celulas;
}

const MODOS_AGENDA = { semana: 'Semana', mes: 'Mês', dia: 'Dia' };
const ROTULOS_METRICAS = [
  ['calendar', 'Consultas', null],
  ['check', 'Confirmadas', 'confirmado'],
  ['clock', 'A confirmar', 'agendado'],
  ['done', 'Concluídas', 'concluido'],
];
const ICONES = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4m-8 8h.01m4 0h.01m4 0h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  done: '<path d="m3 12 4 4L17 6m-6 10 2 2 8-8"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  filter: '<path d="M4 7h16M7 12h10m-7 5h4"/>',
  phone: '<path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a13.4 13.4 0 0 1-7-7l2-2-2-5Z"/>',
};

function icone(nome) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome]}</svg>`;
}

function somarDias(data, quantidade) {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate() + quantidade);
}

function diasDaAgenda(data, modo) {
  if (modo === 'mes') return gerarCelulasMes(data);
  if (modo === 'dia') return [{ data }];
  const segunda = somarDias(data, -((data.getDay() + 6) % 7));
  return Array.from({ length: 5 }, (_, i) => ({ data: somarDias(segunda, i) }));
}

function tituloPeriodo(celulas) {
  if (estado.modoAgenda === 'mes') return nomeMesAno(estado.data);
  if (estado.modoAgenda === 'dia') return estado.data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const inicio = celulas[0].data;
  const fim = celulas.at(-1).data;
  const curta = (data) => data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  return `${inicio.getMonth() === fim.getMonth() ? inicio.getDate() : curta(inicio)} – ${curta(fim)} ${fim.getFullYear()}`;
}

function mudarPeriodo(direcao) {
  const data = estado.data;
  if (estado.modoAgenda === 'mes') {
    estado.data = new Date(data.getFullYear(), data.getMonth() + direcao, 1);
  } else {
    estado.data = somarDias(data, direcao * (estado.modoAgenda === 'semana' ? 7 : 1));
  }
  renderAgenda();
}

function novoAgendamento(data = estado.data) {
  while ([0, 6].includes(data.getDay())) data = somarDias(data, 1);
  abrirModalAgendamento(null, null, paraISO(data));
}

function criarFaixaDaSemana(data, hojeISO) {
  const segunda = somarDias(data, -((data.getDay() + 6) % 7));
  const selecionadoISO = paraISO(data);
  const dias = Array.from({ length: 7 }, (_, i) => {
    const dia = somarDias(segunda, i);
    const iso = paraISO(dia);
    const nome = dia.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    return `<button type="button" data-dia="${iso}" aria-label="${formatarDataLonga(dia)}"
      aria-pressed="${iso === selecionadoISO}" ${iso === hojeISO ? 'aria-current="date"' : ''}>
      <span>${nome}</span><strong>${dia.getDate()}</strong></button>`;
  });
  return `<div class="agenda-dias" role="group" aria-label="Dias da semana">${dias.join('')}</div>`;
}

async function renderAgenda() {
  const celulas = diasDaAgenda(estado.data, estado.modoAgenda);
  const periodo = tituloPeriodo(celulas);
  const hojeISO = paraISO(new Date());
  const dataISO = paraISO(estado.data);
  const intervalo = [paraISO(celulas[0].data), paraISO(celulas.at(-1).data)];
  const inicio = intervalo[0] < dataISO ? intervalo[0] : dataISO;
  const fim = intervalo[1] > dataISO ? intervalo[1] : dataISO;
  const painel = document.createElement('div');
  painel.className = 'painel-agenda';
  painel.dataset.modoAgenda = estado.modoAgenda;
  painel.innerHTML = `
    <header class="pagina-cabecalho">
      <div><p class="pagina-cabecalho__data">${formatarDataLonga(new Date())}</p>
      <h1>Agenda de consultas</h1></div>
      <button type="button" class="btn btn--primary" data-novo>${icone('plus')} Novo agendamento</button>
    </header>
    <section class="metricas" aria-label="Resumo do período">${ROTULOS_METRICAS.map(([simbolo, titulo]) => `
      <div class="metrica"><span class="metrica__icone metrica__icone--${simbolo}">${icone(simbolo)}</span>
        <div><span>${titulo}</span><strong>—</strong></div></div>`).join('')}</section>
    <div class="agenda-layout">
      <section class="agenda-painel" aria-label="Calendário">
        <div class="agenda-painel__topo">
          <div class="agenda-periodo">
            <div class="agenda-setas">
              <button type="button" class="btn" data-periodo="-1" aria-label="Período anterior">${icone('left')}</button>
              <button type="button" class="btn" data-periodo="1" aria-label="Próximo período">${icone('right')}</button>
            </div>
            <h2>${periodo}</h2><button type="button" class="btn" data-hoje>Hoje</button>
          </div>
          <div class="agenda-controles">
            <div class="agenda-modos" role="group" aria-label="Visualização">
              ${Object.entries(MODOS_AGENDA).map(([modo, titulo]) => `<button type="button" data-modo="${modo}" aria-pressed="${estado.modoAgenda === modo}">${titulo}</button>`).join('')}
            </div>
            <button type="button" class="btn agenda-filtros__alternar" aria-label="Filtros da agenda"
                    aria-controls="agenda-filtros" aria-expanded="${estado.filtrosAgendaAbertos}">${icone('filter')}</button>
          </div>
        </div>
        <div id="agenda-filtros" class="agenda-filtros">
          <label>${icone('filter')} <select aria-label="Profissional" data-profissional><option value="">Profissionais</option>
            ${estado.profissionais.map((p) => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join('')}</select></label>
          <select aria-label="Status" data-status><option value="">Status: todos</option>
            ${Object.entries(STATUS_LABEL).map(([id, titulo]) => `<option value="${id}">${titulo}</option>`).join('')}</select>
        </div>
        ${estado.modoAgenda === 'dia' ? criarFaixaDaSemana(estado.data, hojeISO) : ''}
        <div class="agenda-grade" aria-live="polite"><p class="agenda-mensagem">Carregando agenda…</p></div>
      </section>
      <section class="agenda-painel agenda-dia" aria-label="Consultas do dia">
        <header><div><h2>Consultas do dia</h2><p>${formatarDataLonga(estado.data)}</p></div><span class="metrica__icone">${icone('calendar')}</span></header>
        <div data-lista-dia><p class="agenda-mensagem">Carregando consultas…</p></div>
      </section>
    </div>`;
  app.replaceChildren(painel);
  const grade = painel.querySelector('.agenda-grade');
  const listaDia = painel.querySelector('[data-lista-dia]');
  const profissional = painel.querySelector('[data-profissional]');
  const status = painel.querySelector('[data-status]');
  profissional.value = estado.filtroProfissionalId ?? '';
  status.value = estado.filtroStatus;
  const alternarFiltros = painel.querySelector('.agenda-filtros__alternar');
  alternarFiltros.onclick = () => {
    estado.filtrosAgendaAbertos = !estado.filtrosAgendaAbertos;
    alternarFiltros.setAttribute('aria-expanded', String(estado.filtrosAgendaAbertos));
  };
  painel.querySelector('[data-novo]').disabled = !estado.profissionais.length;
  painel.querySelector('[data-novo]').onclick = () => novoAgendamento();
  painel.querySelector('[data-hoje]').onclick = () => { estado.data = new Date(); renderAgenda(); };
  painel.querySelectorAll('[data-periodo]').forEach((btn) => { btn.onclick = () => mudarPeriodo(Number(btn.dataset.periodo)); });
  painel.querySelectorAll('[data-modo]').forEach((btn) => {
    btn.onclick = () => {
      estado.modoAgenda = btn.dataset.modo;
      if (estado.modoAgenda === 'semana' && [0, 6].includes(estado.data.getDay())) {
        estado.data = somarDias(estado.data, -((estado.data.getDay() + 6) % 7) + 4);
      }
      renderAgenda();
      app.querySelector(`[data-modo="${btn.dataset.modo}"]`)?.focus();
    };
  });

  painel.querySelectorAll('[data-dia]').forEach((btn) => {
    btn.onclick = () => {
      estado.data = new Date(btn.dataset.dia + 'T12:00:00');
      renderAgenda();
      app.querySelector('.agenda-dias [aria-pressed=true]')?.focus();
    };
  });

  const chave = `inicio=${inicio}&fim=${fim}`;
  try {
    const [consultas, bloqueios] = await Promise.all([
      api('GET', `/api/agendamentos?${chave}`),
      api('GET', `/api/bloqueios?${chave}`),
    ]);
    if (!painel.isConnected || !estado.usuario) return;
    function atualizarCalendario() {
      estado.filtroProfissionalId = Number(profissional.value) || null;
      estado.filtroStatus = status.value;
      const visiveis = consultas.filter((ag) =>
        (!estado.filtroProfissionalId || ag.profissional_id === estado.filtroProfissionalId) &&
        (!estado.filtroStatus || ag.status === estado.filtroStatus)
      );
      const doPeriodo = visiveis.filter((ag) => ag.data >= intervalo[0] && ag.data <= intervalo[1] &&
        (estado.modoAgenda !== 'mes' || ag.data.slice(0, 7) === dataISO.slice(0, 7)));
      painel.querySelectorAll('.metrica strong').forEach((el, i) => {
        const filtro = ROTULOS_METRICAS[i][2];
        el.textContent = filtro ? doPeriodo.filter((ag) => ag.status === filtro).length : doPeriodo.length;
      });
      grade.replaceChildren();
      if (!estado.profissionais.length) {
        grade.appendChild(criarVazio('Cadastre um profissional para começar a agendar.'));
      } else if (estado.modoAgenda === 'dia') {
        const selecionadas = visiveis.filter((ag) => ag.data === dataISO);
        if ([0, 6].includes(estado.data.getDay()) && !selecionadas.length) {
          grade.appendChild(criarVazio('A clínica não atende aos sábados e domingos.'));
        } else {
          preencherListaAgenda(grade, selecionadas);
        }
      } else {
        const calendario = document.createElement('div');
        calendario.className = estado.modoAgenda === 'mes' ? 'agenda-mes' : 'agenda-semana';
        if (estado.modoAgenda === 'mes') {
          for (const dia of DIAS_SEMANA) {
            const rotulo = document.createElement('span');
            rotulo.className = 'agenda-mes__rotulo';
            rotulo.textContent = dia;
            calendario.appendChild(rotulo);
          }
        }
        for (const celula of celulas) {
          const iso = paraISO(celula.data);
          const doDia = visiveis.filter((ag) => ag.data === iso);
          const temBloqueio = bloqueios.some((b) => b.data === iso && (!profissional.value || b.profissional_id === Number(profissional.value)));
          const coluna = document.createElement('div');
          coluna.className = 'agenda-coluna';
          coluna.classList.toggle('is-fora', Boolean(celula.foraDoMes));
          coluna.classList.toggle('is-selecionado', iso === dataISO);
          const botao = document.createElement('button');
          botao.type = 'button';
          botao.className = 'agenda-coluna__dia';
          botao.setAttribute('aria-label', `${formatarDataLonga(celula.data)}, ${doDia.length} consultas`);
          botao.setAttribute('aria-pressed', String(iso === dataISO));
          if (iso === hojeISO) botao.setAttribute('aria-current', 'date');
          botao.innerHTML = `${estado.modoAgenda === 'semana' ? `<span>${celula.data.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</span>` : ''}<strong>${celula.data.getDate()}</strong>`;
          botao.onclick = async () => { estado.data = celula.data; await renderAgenda(); app.querySelector('.agenda-coluna.is-selecionado button')?.focus(); };
          coluna.appendChild(botao);
          if (estado.modoAgenda === 'mes') {
            if (doDia.length || temBloqueio) {
              const detalhe = document.createElement('small');
              detalhe.textContent = [doDia.length ? `${doDia.length} consulta${doDia.length === 1 ? '' : 's'}` : '', temBloqueio ? 'Bloqueio' : ''].filter(Boolean).join(' · ');
              coluna.appendChild(detalhe);
            }
          } else {
            if (temBloqueio) {
              const aviso = document.createElement('small');
              aviso.className = 'agenda-coluna__bloqueio';
              aviso.textContent = 'Dia bloqueado';
              coluna.appendChild(aviso);
            }
            for (const ag of doDia) coluna.appendChild(criarConsultaAgenda(ag, true));
            if (!doDia.length && !temBloqueio) {
              const vazio = document.createElement('small');
              vazio.className = 'agenda-coluna__vazio';
              vazio.textContent = 'Sem consultas';
              coluna.appendChild(vazio);
            }
          }
          calendario.appendChild(coluna);
        }
        grade.appendChild(calendario);
      }
      const consultasDia = visiveis.filter((ag) => ag.data === dataISO);
      const todosDoDia = consultas.filter((ag) => ag.data === dataISO);
      const bloqueiosDia = bloqueios.filter((b) => b.data === dataISO);
      listaDia.replaceChildren();
      if (estado.modoAgenda !== 'dia') preencherListaAgenda(listaDia, consultasDia);
      if (bloqueiosDia.length) {
        const aviso = document.createElement('p');
        aviso.className = 'agenda-mensagem';
        aviso.textContent = `${bloqueiosDia.length} profissional(is) com o dia bloqueado.`;
        listaDia.appendChild(aviso);
      }
      const acoes = document.createElement('div');
      acoes.className = 'agenda-dia__acoes';
      const detalhes = document.createElement('button');
      detalhes.type = 'button';
      detalhes.className = 'btn';
      detalhes.textContent = 'Gerenciar dia';
      detalhes.onclick = () => abrirModalDiaDetalhe(dataISO, todosDoDia, bloqueiosDia);
      acoes.appendChild(detalhes);
      if (![0, 6].includes(estado.data.getDay()) && estado.profissionais.length) {
        const adicionar = document.createElement('button');
        adicionar.type = 'button';
        adicionar.className = 'btn btn--primary';
        adicionar.innerHTML = `${icone('plus')} Agendar neste dia`;
        adicionar.onclick = () => novoAgendamento();
        acoes.appendChild(adicionar);
      }
      listaDia.appendChild(acoes);
    }
    profissional.onchange = status.onchange = atualizarCalendario;
    atualizarCalendario();
  } catch (err) {
    if (!painel.isConnected || !estado.usuario) return;
    grade.replaceChildren(elMensagemErro(err.message));
    listaDia.replaceChildren();
    const tentar = document.createElement('button');
    tentar.type = 'button';
    tentar.className = 'btn';
    tentar.textContent = 'Tentar novamente';
    tentar.onclick = renderAgenda;
    grade.appendChild(tentar);
  }
}

function telefoneDaConsulta(ag) {
  const telefone = (ag.paciente_telefone || '').trim();
  const digitos = telefone.replace(/\D/g, '');
  if (!digitos) return '<span class="consulta-telefone consulta-telefone--ausente">Sem telefone cadastrado</span>';
  const numero = telefone.startsWith('+') ? '+' + digitos : digitos;
  return `<a class="consulta-telefone" href="tel:${numero}" aria-label="Ligar para ${escapeHtml(ag.paciente_nome)} no número ${escapeHtml(telefone)}">
    ${icone('phone')}<span>${escapeHtml(telefone)}</span></a>`;
}

function criarConsultaAgenda(ag, compacta = false) {
  const cartao = document.createElement('div');
  cartao.className = `consulta-agenda${compacta ? ' consulta-agenda--compacta' : ''}`;
  cartao.style.setProperty('--cor-consulta', ag.profissional_cor || '#196a53');
  cartao.innerHTML = `
    <button type="button" class="consulta-agenda__abrir">
      <time>${ag.hora_inicio.slice(0, 5)}</time>
      <span class="consulta-agenda__info"><strong>${escapeHtml(ag.paciente_nome)}</strong>
        <small>${escapeHtml(ag.procedimento || ag.profissional_nome)}</small></span>
      <span class="badge badge-${ag.status}">${STATUS_LABEL[ag.status] || 'Consulta'}</span>
    </button>
    ${telefoneDaConsulta(ag)}`;
  cartao.querySelector('button').onclick = () => abrirModalAgendamento(ag);
  return cartao;
}

function preencherListaAgenda(container, consultas) {
  if (!consultas.length) {
    const vazio = document.createElement('div');
    vazio.className = 'agenda-vazia';
    vazio.innerHTML = `<span class="metrica__icone">${icone('calendar')}</span><p>Nenhuma consulta para exibir.</p>`;
    container.appendChild(vazio);
    return;
  }
  const lista = document.createElement('div');
  lista.className = 'agenda-lista';
  for (const ag of consultas) lista.appendChild(criarConsultaAgenda(ag));
  container.appendChild(lista);
}


function abrirModalDiaDetalhe(dataISO, agendamentosDoDia, bloqueiosDoDia = []) {
  const container = document.createElement('div');

  const fimDeSemana = [0, 6].includes(new Date(dataISO + 'T00:00:00').getDay());
  const profissionaisBloqueadosIds = new Set(bloqueiosDoDia.map((b) => b.profissional_id));
  const todosBloqueados =
    fimDeSemana ||
    (estado.profissionais.length > 0 && estado.profissionais.every((p) => profissionaisBloqueadosIds.has(p.id)));
  const profissionaisDisponiveis = estado.profissionais.filter((p) => !profissionaisBloqueadosIds.has(p.id));

  if (bloqueiosDoDia.length > 0) {
    const avisos = document.createElement('div');
    avisos.className = 'dia-detalhe__avisos';
    for (const b of bloqueiosDoDia) {
      const aviso = document.createElement('div');
      aviso.className = 'aviso-bloqueio';
      aviso.innerHTML = `
        <span class="aviso-bloqueio__texto">🚫 <strong>${escapeHtml(b.profissional_nome)}</strong> indisponível neste dia${b.motivo ? ' — ' + escapeHtml(b.motivo) : ''}</span>
        <button type="button" class="btn btn--sm" data-id="${b.id}">Desbloquear</button>
      `;
      aviso.querySelector('button').onclick = async () => {
        await api('DELETE', `/api/bloqueios/${b.id}`);
        fecharModal();
        renderAgenda();
      };
      avisos.appendChild(aviso);
    }
    container.appendChild(avisos);
  }

  const cabecalho = document.createElement('div');
  cabecalho.className = 'dia-detalhe__cabecalho';
  cabecalho.innerHTML = `
    ${profissionaisDisponiveis.length > 0 && !fimDeSemana ? `<button type="button" class="btn btn--perigo btn--sm" id="btn-bloquear-dia">🚫 Bloquear dia</button>` : ''}
    <button type="button" class="btn btn--primary" id="btn-agendar-neste-dia" ${todosBloqueados ? `disabled title="${fimDeSemana ? 'A clínica não atende aos sábados e domingos.' : 'Nenhum profissional disponível neste dia.'}"` : ''}><span aria-hidden="true">+</span> Agendar neste dia</button>
  `;
  container.appendChild(cabecalho);

  const lista = document.createElement('div');
  lista.className = 'dia-detalhe__lista';

  if (agendamentosDoDia.length === 0) {
    const vazio = document.createElement('div');
    vazio.className = 'dia-detalhe__vazio';
    vazio.innerHTML = `
      <div class="dia-detalhe__vazio-icone" aria-hidden="true">📅</div>
      <div class="dia-detalhe__vazio-texto">Nenhum agendamento neste dia.</div>
    `;
    lista.appendChild(vazio);
  } else {
    for (const ag of agendamentosDoDia) {
      const item = document.createElement('div');
      item.className = 'dia-detalhe__item';
      item.style.borderLeftColor = ag.profissional_cor || '#22aad4';
      const ehConvenio = ag.paciente_tipo_atendimento === 'convenio';
      item.innerHTML = `
        <div class="dia-detalhe__hora">
          <span>${ag.hora_inicio.slice(0, 5)}</span>
          <small>${ag.duracao_min}min</small>
        </div>
        <div class="dia-detalhe__info">
          <div class="dia-detalhe__paciente-linha">
            <span class="dia-detalhe__paciente">${escapeHtml(ag.paciente_nome)}</span>
            <span class="badge badge-${ag.status}">${STATUS_LABEL[ag.status]}</span>
          </div>
          <div class="dia-detalhe__meta">${escapeHtml(ag.procedimento || 'Sem procedimento definido')} · ${escapeHtml(ag.profissional_nome)}</div>
          ${telefoneDaConsulta(ag)}
          <div class="dia-detalhe__meta">
            ${ag.valor ? formatarMoeda(ag.valor) + ' · ' : ''}${ehConvenio ? 'Convênio' + (ag.paciente_convenio_nome ? ' (' + escapeHtml(ag.paciente_convenio_nome) + ')' : '') : 'Particular'}
          </div>
        </div>
        <button type="button" class="btn-remarcar" title="Remarcar para outro dia" aria-label="Remarcar para outro dia">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 0 1 15.36-6.36L21 8" />
            <polyline points="21 3 21 8 16 8" />
            <path d="M21 12a9 9 0 0 1-15.36 6.36L3 16" />
            <polyline points="3 21 3 16 8 16" />
          </svg>
        </button>
      `;
      item.onclick = (e) => {
        if (!e.target.closest('a')) abrirModalAgendamento(ag);
      };
      item.querySelector('.btn-remarcar').onclick = (e) => {
        e.stopPropagation();
        abrirModalRemarcar(ag);
      };
      lista.appendChild(item);
    }
  }
  container.appendChild(lista);

  const subtitulo =
    agendamentosDoDia.length === 0
      ? 'Nenhuma consulta agendada'
      : agendamentosDoDia.length === 1
        ? '1 consulta agendada'
        : `${agendamentosDoDia.length} consultas agendadas`;

  abrirModal(
    `<span class="modal__titulo-icone" aria-hidden="true">🗓️</span>${formatarDataLonga(new Date(dataISO + 'T00:00:00'))}`,
    container,
    { classe: 'modal--agenda-dia', subtitulo }
  );

  if (!todosBloqueados) {
    container.querySelector('#btn-agendar-neste-dia').onclick = () => {
      abrirModalAgendamento(null, null, dataISO, true);
    };
  }

  const btnBloquearDia = container.querySelector('#btn-bloquear-dia');
  if (btnBloquearDia) {
    btnBloquearDia.onclick = () => abrirModalBloqueio(dataISO, profissionaisDisponiveis, agendamentosDoDia);
  }
}

function abrirModalRemarcar(agendamento) {
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="campo">
      <label>Nova data</label>
      <div class="autocomplete" id="seletor-data-remarcar">
        <div class="agenda-horario__campo">
          <input type="text" id="texto-data-remarcar" value="${formatarDataCurta(agendamento.data)}" readonly required />
          <button type="button" class="btn" data-alterar-data aria-expanded="false"
                  aria-controls="calendario-data-remarcar">${icone('calendar')} Escolher data</button>
        </div>
        <input type="hidden" name="data" id="input-data-remarcar" value="${agendamento.data}" />
        <div class="date-picker date-picker--remarcar" id="calendario-data-remarcar" role="group"
             aria-label="Calendário da remarcação" hidden></div>
      </div>
    </div>
    ${campoHorario('input-hora-remarcar', 'Novo horário', agendamento.hora_inicio.slice(0, 5))}
    <div class="modal__acoes">
      <button type="button" class="btn" id="btn-cancelar-remarcar">Cancelar</button>
      <button type="submit" class="btn btn--primary">Confirmar remarcação</button>
    </div>
  `;

  abrirModal('🔁 Remarcar agendamento', form, {
    classe: 'modal--formulario',
    subtitulo: `${escapeHtml(agendamento.paciente_nome)} · atualmente em ${formatarDataLonga(new Date(agendamento.data + 'T00:00:00'))} às ${agendamento.hora_inicio.slice(0, 5)}`,
  });

  form.querySelector('#btn-cancelar-remarcar').onclick = fecharModal;
  const atualizarHorarios = configurarDisponibilidade(form, agendamento);
  configurarSeletorData(
    form.querySelector('#texto-data-remarcar'),
    form.querySelector('#input-data-remarcar'),
    form.querySelector('#calendario-data-remarcar'),
    { bloquearFimDeSemana: true }
  );

  form.onsubmit = async (e) => {
    e.preventDefault();
    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();

    const fd = new FormData(form);
    const dados = Object.fromEntries(fd.entries());

    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      await api('PUT', `/api/agendamentos/${agendamento.id}`, dados);
      if (dados.data) estado.data = new Date(dados.data + 'T12:00:00');
      fecharModal();
      renderAgenda();
    } catch (err) {
      mostrarErroAgendamento(form, err, atualizarHorarios);
    } finally {
      enviar.disabled = false;
    }
  };
}

function abrirModalBloqueio(dataISO, profissionaisDisponiveis, agendamentosDoDia) {
  const form = document.createElement('form');

  const opcoesProfissionais = profissionaisDisponiveis
    .map((p) => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`)
    .join('');

  form.innerHTML = `
    <div class="campo">
      <label>Profissional</label>
      <select name="profissional_id" required>${opcoesProfissionais}</select>
    </div>
    <div class="campo">
      <label>Motivo (opcional)</label>
      <textarea name="motivo" placeholder="Ex: Congresso, folga, compromisso pessoal..."></textarea>
    </div>
    <div class="modal__acoes">
      <button type="button" class="btn" id="btn-cancelar-bloqueio">Fechar</button>
      <button type="submit" class="btn btn--perigo">Bloquear dia</button>
    </div>
  `;

  abrirModal('Bloquear dia na agenda', form, {
    classe: 'modal--formulario',
    subtitulo: formatarDataLonga(new Date(dataISO + 'T00:00:00')),
  });

  form.querySelector('#btn-cancelar-bloqueio').onclick = fecharModal;

  form.onsubmit = async (e) => {
    e.preventDefault();
    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();

    const fd = new FormData(form);
    const dados = Object.fromEntries(fd.entries());
    dados.profissional_id = Number(dados.profissional_id);
    dados.data = dataISO;

    const profissional = estado.profissionais.find((p) => p.id === dados.profissional_id);
    const jaMarcados = agendamentosDoDia.filter((a) => a.profissional_id === dados.profissional_id);
    if (jaMarcados.length > 0) {
      const confirmado = confirm(
        `${profissional?.nome || 'Este profissional'} já tem ${jaMarcados.length} agendamento(s) neste dia. Bloquear mesmo assim?`
      );
      if (!confirmado) return;
    }

    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      await api('POST', '/api/bloqueios', dados);
      if (dados.data) estado.data = new Date(dados.data + 'T12:00:00');
      fecharModal();
      renderAgenda();
    } catch (err) {
      form.prepend(elMensagemErro(err.message));
    } finally {
      enviar.disabled = false;
    }
  };
}

function criarVazio(texto) {
  const div = document.createElement('div');
  div.className = 'vazio';
  div.textContent = texto;
  return div;
}

function normalizarBusca(str) {
  return (str || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function minutosDoHorario(horario) {
  const [hora, minuto] = horario.split(':').map(Number);
  return hora * 60 + minuto;
}

function horarioDosMinutos(minutos) {
  const hora = String(Math.floor(minutos / 60)).padStart(2, '0');
  return hora + ':' + String(minutos % 60).padStart(2, '0');
}

const INICIO_EXPEDIENTE = minutosDoHorario('09:00');
const FIM_EXPEDIENTE = minutosDoHorario('17:30');
const INICIO_ALMOCO = minutosDoHorario('12:00');
const FIM_ALMOCO = minutosDoHorario('13:30');
const MAIOR_TURNO = Math.max(INICIO_ALMOCO - INICIO_EXPEDIENTE, FIM_EXPEDIENTE - FIM_ALMOCO);
const DURACOES_AGENDAMENTO = Array.from({ length: MAIOR_TURNO / 30 },
  (_, i) => (i + 1) * 30);
const HORARIOS_EXPEDIENTE = Array.from({ length: (FIM_EXPEDIENTE - INICIO_EXPEDIENTE) / 15 },
  (_, i) => INICIO_EXPEDIENTE + i * 15);
const HORARIOS_AGENDA_DIA = HORARIOS_EXPEDIENTE.filter((minutos) => minutos % 30 === 0);

const DIAS_SEMANA_MINI = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

// Posiciona um painel flutuante (position: fixed) logo abaixo de um input,
// usando coordenadas de tela — assim ele nunca fica cortado pelo scroll
// interno do modal, diferente de position: absolute dentro de um container
// com overflow. Se larguraFixa não for informada, o painel acompanha a
// largura do próprio input.
function posicionarFlutuante(input, painel, larguraFixa) {
  const rect = input.getBoundingClientRect();
  const largura = larguraFixa || rect.width;
  const esquerda = Math.min(rect.left, window.innerWidth - largura - 8);
  painel.style.width = `${largura}px`;
  painel.style.top = `${rect.bottom + 6}px`;
  painel.style.left = `${Math.max(8, esquerda)}px`;
}

function configurarSeletorData(inputTexto, inputOculto, calendario, { bloquearFimDeSemana = false } = {}) {
  const seletor = calendario.parentElement;
  const alternar = seletor.querySelector('[data-alterar-data]');
  let mesAtual = new Date(inputOculto.value ? inputOculto.value + 'T00:00:00' : new Date());
  mesAtual = new Date(mesAtual.getFullYear(), mesAtual.getMonth(), 1);

  function renderizar() {
    const celulas = gerarCelulasMes(mesAtual);
    const hojeISO = paraISO(new Date());
    const selecionadoISO = inputOculto.value;

    calendario.innerHTML = `
      <div class="date-picker__cabecalho">
        <span class="date-picker__mes">${nomeMesAno(mesAtual)}</span>
        <div class="date-picker__nav-grupo">
          <button type="button" class="date-picker__nav" data-dir="-1" aria-label="Mês anterior">‹</button>
          <button type="button" class="date-picker__nav" data-dir="1" aria-label="Próximo mês">›</button>
        </div>
      </div>
      <div class="date-picker__grade">
        ${DIAS_SEMANA_MINI.map((d) => `<span class="date-picker__cab">${d}</span>`).join('')}
        ${celulas
          .map((c) => {
            const iso = paraISO(c.data);
            const desabilitado = bloquearFimDeSemana && [0, 6].includes(c.data.getDay());
            const classes = [
              'date-picker__dia',
              c.foraDoMes ? 'date-picker__dia--fora' : '',
              iso === hojeISO ? 'date-picker__dia--hoje' : '',
              iso === selecionadoISO ? 'date-picker__dia--selecionado' : '',
              desabilitado ? 'date-picker__dia--desabilitado' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return `<button type="button" class="${classes}" data-iso="${iso}" aria-label="${formatarDataLonga(c.data)}"
                aria-pressed="${iso === selecionadoISO}" ${desabilitado ? 'disabled' : ''}>${c.data.getDate()}</button>`;
          })
          .join('')}
      </div>
    `;

    for (const botao of calendario.querySelectorAll('[data-dir]')) {
      botao.onclick = () => {
        const direcao = botao.dataset.dir;
        mesAtual = new Date(mesAtual.getFullYear(), mesAtual.getMonth() + Number(direcao), 1);
        renderizar();
        calendario.querySelector(`[data-dir="${direcao}"]`).focus();
      };
    }
    for (const botao of calendario.querySelectorAll('.date-picker__dia:not([disabled])')) {
      botao.onclick = () => {
        inputOculto.value = botao.dataset.iso;
        inputTexto.value = formatarDataCurta(botao.dataset.iso);
        (alternar || inputTexto).focus();
        fecharCalendario();
        inputOculto.dispatchEvent(new Event('change', { bubbles: true }));
      };
    }
  }

  function mostrarCalendario() {
    renderizar();
    calendario.hidden = false;
    if (alternar) alternar.setAttribute('aria-expanded', 'true');
    else posicionarFlutuante(inputTexto, calendario, 268);
  }

  function fecharCalendario() {
    calendario.hidden = true;
    alternar?.setAttribute('aria-expanded', 'false');
  }

  if (alternar) {
    alternar.onclick = () => {
      if (calendario.hidden) mostrarCalendario();
      else fecharCalendario();
    };
    seletor.closest('form').addEventListener('click', (e) => {
      if (!e.composedPath().includes(seletor)) fecharCalendario();
    });
  }
  inputTexto.addEventListener('click', mostrarCalendario);
  inputTexto.addEventListener('keydown', (e) => {
    if (['Enter', ' ', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      mostrarCalendario();
      calendario.querySelector('.date-picker__dia--selecionado:not([disabled]), .date-picker__dia:not([disabled])')?.focus();
    }
  });
  calendario.addEventListener('mousedown', (e) => e.preventDefault());
  seletor.addEventListener('focusout', (e) => {
    if (!alternar && e.relatedTarget && !seletor.contains(e.relatedTarget)) fecharCalendario();
  });
  seletor.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !calendario.hidden) {
      e.stopPropagation();
      (alternar || inputTexto).focus();
      fecharCalendario();
    }
  });
}

function campoHorario(id, rotulo, valor) {
  return `
    <div class="campo agenda-horario">
      <label for="${id}">${rotulo}</label>
      <div class="agenda-horario__campo">
        <input type="text" name="hora_inicio" id="${id}" placeholder="Ex: 14:00"
          maxlength="5" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" title="Use o formato HH:MM"
          autocomplete="off" value="${escapeHtml(valor)}" aria-describedby="${id}-aviso" required />
        <button type="button" class="btn" aria-expanded="false" aria-controls="${id}-lista">Ver agenda do dia</button>
      </div>
      <p id="${id}-aviso" class="horarios-disponiveis" role="status"></p>
      <ul id="${id}-lista" class="agenda-horario__lista" aria-label="Horários da agenda do dia" hidden></ul>
    </div>
  `;
}

function configurarDisponibilidade(form, agendamento) {
  const hora = form.elements.hora_inicio;
  const campo = hora.closest('.agenda-horario');
  const lista = campo.querySelector('ul');
  const botao = campo.querySelector('[aria-expanded]');
  const aviso = campo.querySelector('[role="status"]');
  let versao = 0;
  let horarios = [];
  let mensagem = '';

  function renderizarLista() {
    if (horarios.length === 0) {
      lista.innerHTML = `<li class="agenda-horario__mensagem">${escapeHtml(mensagem)}</li>`;
      return;
    }

    lista.innerHTML = horarios.map(({ inicio, reserva, disponivel }) => {
      const horario = horarioDosMinutos(inicio);
      const selecionado = horario === hora.value;
      if (inicio >= INICIO_ALMOCO && inicio < FIM_ALMOCO) {
        return `
          <li class="agenda-horario__linha agenda-horario__linha--almoco">
            <time datetime="${horario}">${horario}</time>
            <span><strong>Horário de almoço</strong>
              ${reserva ? `<small>Consulta já registrada · ${escapeHtml(reserva.procedimento || 'Atendimento')}</small>` : ''}
            </span>
          </li>
        `;
      }
      if (reserva) {
        const periodo = horarioDosMinutos(reserva.inicio) + '–' + horarioDosMinutos(reserva.fim);
        return `
          <li class="agenda-horario__linha">
            <time datetime="${horario}">${horario}</time>
            <span><strong>Ocupado</strong> · ${escapeHtml(reserva.procedimento || 'Atendimento')}
              <small>${periodo}</small>
            </span>
          </li>
        `;
      }
      if (!disponivel) {
        return `
          <li class="agenda-horario__linha">
            <time datetime="${horario}">${horario}</time>
            <span>Sem encaixe para esta duração</span>
          </li>
        `;
      }
      return `
        <li><button type="button" class="agenda-horario__linha agenda-horario__opcao" data-hora="${horario}"${selecionado ? ' aria-current="true"' : ''}>
          <time datetime="${horario}">${horario}</time>
          <span>${selecionado ? 'Selecionado' : 'Disponível'}</span>
        </button></li>
      `;
    }).join('');
  }

  function alternarLista(abrir) {
    if (abrir && lista.hidden) renderizarLista();
    lista.hidden = !abrir;
    botao.setAttribute('aria-expanded', String(abrir));
  }

  hora.addEventListener('click', () => alternarLista(true));
  botao.addEventListener('click', () => alternarLista(lista.hidden));
  form.addEventListener('click', (e) => {
    if (!campo.contains(e.target)) alternarLista(false);
  });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lista.hidden) {
      e.stopPropagation();
      hora.focus();
      alternarLista(false);
    } else if (e.key === 'ArrowDown' && e.target === hora) {
      e.preventDefault();
      alternarLista(true);
      (lista.querySelector('[aria-current]') || lista.querySelector('button'))?.focus();
    }
  });
  lista.addEventListener('click', (e) => {
    const escolha = e.target.closest('[data-hora]');
    if (!escolha) return;
    hora.value = escolha.dataset.hora;
    hora.focus();
    alternarLista(false);
  });

  function atualizar(texto, linhas = []) {
    horarios = linhas;
    mensagem = texto;
    aviso.textContent = texto;
    if (!lista.hidden) renderizarLista();
  }

  async function consultar() {
    const pedido = ++versao;
    const data = form.elements.data.value;
    const profissional = Number(form.elements.profissional_id?.value ?? agendamento?.profissional_id);
    const duracao = Number(form.elements.duracao_min?.value ?? agendamento?.duracao_min);
    if (!data || !profissional || !Number.isInteger(duracao) || duracao < 10 || duracao > 510) {
      atualizar('Preencha a data, o profissional e a duração.');
      return;
    }
    if ([0, 6].includes(new Date(data + 'T12:00:00').getDay())) {
      atualizar('A clínica atende de segunda a sexta.');
      return;
    }
    atualizar('Consultando a agenda do dia…');
    try {
      const [consultas, bloqueios] = await Promise.all([
        api('GET', '/api/agendamentos?data=' + data),
        api('GET', '/api/bloqueios?inicio=' + data + '&fim=' + data),
      ]);
      if (pedido !== versao || !form.isConnected) return;
      if (bloqueios.some((b) => b.profissional_id === profissional)) {
        atualizar('Este profissional está indisponível neste dia.');
        return;
      }

      const reservas = consultas
        .filter((ag) => ag.profissional_id === profissional && ag.id !== agendamento?.id && ag.status !== 'cancelado')
        .map((ag) => {
          const inicio = minutosDoHorario(ag.hora_inicio);
          return { inicio, fim: inicio + Number(ag.duracao_min), procedimento: ag.procedimento };
        });
      const cabe = (inicio) => inicio >= INICIO_EXPEDIENTE && inicio + duracao <= FIM_EXPEDIENTE &&
        (inicio + duracao <= INICIO_ALMOCO || inicio >= FIM_ALMOCO) &&
        reservas.every((reserva) => inicio + duracao <= reserva.inicio || reserva.fim <= inicio);
      const primeiroLivre = HORARIOS_EXPEDIENTE.find(cabe);
      if (primeiroLivre !== undefined && !agendamento && (!hora.value || hora.value === '09:00')) {
        hora.value = horarioDosMinutos(primeiroLivre);
      }

      const inicios = new Set(HORARIOS_AGENDA_DIA);
      for (const reserva of reservas) inicios.add(reserva.inicio);
      if (primeiroLivre !== undefined) inicios.add(primeiroLivre);
      const linhas = [...inicios].sort((a, b) => a - b).map((inicio) => ({
        inicio,
        reserva: reservas.find((reserva) => reserva.inicio <= inicio && inicio < reserva.fim),
        disponivel: cabe(inicio),
      }));
      atualizar(primeiroLivre === undefined
        ? 'Nenhum horário livre para esta duração.'
        : 'Primeiro horário livre às ' + horarioDosMinutos(primeiroLivre) + '.', linhas);
    } catch {
      if (pedido === versao && form.isConnected) atualizar('Não foi possível consultar a agenda do dia.');
    }
  }

  form.addEventListener('change', (e) => {
    if (['data', 'profissional_id', 'duracao_min'].includes(e.target.name)) consultar();
  });
  consultar();
  return consultar;
}

function mostrarErroAgendamento(form, erro, atualizarHorarios) {
  if (!form.isConnected) return;
  const aviso = elMensagemErro(erro.message);
  form.prepend(aviso);
  aviso.scrollIntoView({ block: 'nearest' });
  if (erro.status === 409) atualizarHorarios();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// ---------- Modal de agendamento ----------

const STATUS_LABEL = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
  faltou: 'Faltou',
};

const PROCEDIMENTOS_PADRAO = [
  'Restauração',
  'Canal',
  'Raspagem',
  'Profilaxia com flúor',
  'Extração',
  'Prótese total',
  'Prótese parcial removível acrílica',
  'Prótese parcial removível com grampo',
  'Prótese parcial removível flexível',
  'Coroa cerâmica',
  'Coroa Artglass',
  'Restauração com pino',
];

function campoProcedimento(id, rotulo, { valor = '', obrigatorio = false } = {}) {
  return `
    <div class="campo">
      <label for="${id}">${rotulo}</label>
      <div class="seletor-procedimento">
        <div class="seletor-procedimento__campo">
          <input type="text" id="${id}" name="procedimento" autocomplete="off"
                 value="${escapeHtml(valor)}" placeholder="Digite para buscar" ${obrigatorio ? 'maxlength="200" required' : ''} />
          <button type="button" class="btn" aria-expanded="false" aria-controls="${id}-lista">Ver opções</button>
        </div>
        <div class="seletor-procedimento__lista" id="${id}-lista" role="group" aria-label="Procedimentos padrão" hidden>
          ${PROCEDIMENTOS_PADRAO.map((nome) => `<button type="button">${escapeHtml(nome)}</button>`).join('')}
          <p class="seletor-procedimento__vazio" role="status" hidden>Nenhuma opção encontrada. Você pode manter o texto digitado.</p>
        </div>
      </div>
    </div>
  `;
}

function configurarSeletorProcedimento(seletor) {
  const campo = seletor.querySelector('input');
  const alternar = seletor.querySelector('[aria-expanded]');
  const lista = seletor.querySelector('.seletor-procedimento__lista');
  const opcoes = [...lista.querySelectorAll('button')];
  const aviso = lista.querySelector('[role="status"]');

  function fecharLista() {
    lista.hidden = true;
    alternar.setAttribute('aria-expanded', 'false');
  }

  function abrirLista(busca = '') {
    const termos = normalizarBusca(busca.trim()).split(/\s+/);
    for (const opcao of opcoes) {
      const nome = normalizarBusca(opcao.textContent);
      opcao.hidden = !termos.every((termo) => nome.includes(termo));
      opcao.classList.toggle('is-selecionado', opcao.textContent === campo.value);
    }
    aviso.hidden = opcoes.some((opcao) => !opcao.hidden);
    lista.hidden = false;
    lista.scrollTop = 0;
    alternar.setAttribute('aria-expanded', 'true');
  }

  alternar.onclick = () => {
    if (lista.hidden) abrirLista();
    else fecharLista();
  };
  campo.oninput = () => abrirLista(campo.value);

  for (const opcao of opcoes) {
    opcao.onclick = () => {
      campo.value = opcao.textContent;
      campo.focus();
      fecharLista();
    };
  }

  seletor.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !seletor.contains(e.relatedTarget)) fecharLista();
  });

  seletor.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && (e.target === campo || e.target === alternar)) {
      e.preventDefault();
      if (lista.hidden) abrirLista();
      opcoes.find((opcao) => !opcao.hidden)?.focus();
    } else if (!lista.hidden && (e.key === 'Escape' || (e.key === 'Enter' && e.target === campo))) {
      e.preventDefault();
      e.stopPropagation();
      campo.focus();
      fecharLista();
    }
  });
}

function abrirModalAgendamento(agendamento = null, horaSugerida = null, dataSugerida = null, dataBloqueada = false) {
  const editando = !!agendamento;
  const form = document.createElement('form');
  const duracaoAtual = Number(agendamento?.duracao_min) || 30;
  const duracaoAnterior = DURACOES_AGENDAMENTO.includes(duracaoAtual)
    ? ''
    : `<option value="${duracaoAtual}" selected>${duracaoAtual} min (atual)</option>`;
  const opcoesDuracao = DURACOES_AGENDAMENTO.map((minutos) => {
    const rotulo = minutos < 60 ? minutos + ' min' : horarioDosMinutos(minutos).replace(/^0/, '');
    return `<option value="${minutos}" ${minutos === duracaoAtual ? 'selected' : ''}>${rotulo}</option>`;
  }).join('');

  const opcoesProfissionais = estado.profissionais
    .map(
      (p) =>
        `<option value="${p.id}" ${(agendamento?.profissional_id ?? estado.filtroProfissionalId) === p.id ? 'selected' : ''}>${escapeHtml(p.nome)}</option>`
    )
    .join('');

  const pacienteAtual = agendamento ? estado.pacientes.find((p) => p.id === agendamento.paciente_id) : null;

  const opcoesStatus = Object.entries(STATUS_LABEL)
    .map(([v, label]) => `<option value="${v}" ${agendamento?.status === v ? 'selected' : ''}>${label}</option>`)
    .join('');

  form.innerHTML = `
    <div class="linha-campos">
      <div class="campo">
        <label for="busca-paciente-agendamento">Paciente</label>
        <div class="autocomplete" id="autocomplete-paciente">
          <input
            type="text"
            id="busca-paciente-agendamento"
            placeholder="Digite o nome do paciente..."
            autocomplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="false"
            aria-controls="lista-autocomplete-paciente"
            value="${escapeHtml(pacienteAtual?.nome || agendamento?.paciente_nome || '')}"
          />
          <input type="hidden" name="paciente_id" id="input-paciente-id" value="${agendamento?.paciente_id || ''}" />
          <div class="autocomplete__lista autocomplete__lista--pacientes" id="lista-autocomplete-paciente"
               role="listbox" aria-label="Pacientes cadastrados" hidden></div>
          <div class="autocomplete__vazio" id="aviso-autocomplete-paciente" role="status" hidden></div>
        </div>
        <button type="button" class="btn btn--sm campo__acao-inline" id="btn-novo-paciente-inline">+ Novo paciente</button>
      </div>
      <div class="campo">
        <label>Profissional</label>
        <select name="profissional_id" required>${opcoesProfissionais}</select>
      </div>
    </div>
    ${campoProcedimento('procedimento-agendamento', 'Procedimento', { valor: agendamento?.procedimento || '' })}
    <div class="linha-campos">
      <div class="campo">
        <label>Data</label>
        <div class="autocomplete" id="seletor-data-agendamento">
          <input
            type="text"
            id="texto-data-agendamento"
            value="${formatarDataCurta(agendamento?.data || dataSugerida || paraISO(new Date()))}"
            readonly
            required
            ${dataBloqueada ? 'disabled' : ''}
          />
          <input type="hidden" name="data" id="input-data-agendamento" value="${agendamento?.data || dataSugerida || paraISO(new Date())}" />
          <div class="date-picker" id="calendario-data-agendamento" hidden></div>
        </div>
        ${dataBloqueada ? '<small class="campo__dica">Definida pelo dia selecionado na agenda.</small>' : ''}
      </div>
      <div class="campo">
        <label>Duração</label>
        <select name="duracao_min" required>${duracaoAnterior}${opcoesDuracao}</select>
      </div>
    </div>
    ${campoHorario('input-hora-agendamento', 'Horário', agendamento?.hora_inicio?.slice(0, 5) || horaSugerida || '09:00')}
    <div class="linha-campos">
      ${
        editando
          ? `<div class="campo"><label>Status</label><select name="status">${opcoesStatus}</select></div>`
          : ''
      }
      <div class="campo">
        <label>Valor (R$)</label>
        <input type="number" name="valor" min="0" step="0.01" value="${agendamento?.valor ?? 0}" />
      </div>
    </div>
    <div class="campo">
      <label>Observações</label>
      <textarea name="observacoes">${escapeHtml(agendamento?.observacoes || '')}</textarea>
    </div>
    <div class="modal__acoes">
      ${editando ? '<button type="button" class="btn btn--perigo" id="btn-excluir">Excluir</button>' : ''}
      <button type="button" class="btn" id="btn-cancelar-modal">Fechar</button>
      <button type="submit" class="btn btn--primary">${editando ? 'Salvar' : 'Agendar'}</button>
    </div>
  `;

  abrirModal(editando ? 'Editar agendamento' : 'Novo agendamento', form, { classe: 'modal--formulario' });

  form.querySelector('#btn-cancelar-modal').onclick = fecharModal;

  configurarSeletorProcedimento(form.querySelector('.seletor-procedimento'));

  const inputBuscaPaciente = form.querySelector('#busca-paciente-agendamento');
  const inputPacienteId = form.querySelector('#input-paciente-id');
  const listaAutocomplete = form.querySelector('#lista-autocomplete-paciente');
  const avisoAutocomplete = form.querySelector('#aviso-autocomplete-paciente');
  let indiceAtivoPaciente = -1;

  function fecharListaPacientes() {
    listaAutocomplete.hidden = true;
    avisoAutocomplete.hidden = true;
    inputBuscaPaciente.setAttribute('aria-expanded', 'false');
    inputBuscaPaciente.removeAttribute('aria-activedescendant');
  }

  function renderizarListaPacientes(filtro) {
    const termos = normalizarBusca(filtro.trim()).split(/\s+/);
    const correspondencias = estado.pacientes.filter((p) => {
      const nome = normalizarBusca(p.nome);
      return termos.every((termo) => nome.includes(termo));
    });
    const resultados = correspondencias.slice(0, 20);

    indiceAtivoPaciente = -1;
    inputBuscaPaciente.removeAttribute('aria-activedescendant');
    listaAutocomplete.replaceChildren(...resultados.map((paciente) => {
      const item = document.createElement('div');
      item.className = 'autocomplete__item';
      item.id = 'opcao-paciente-' + paciente.id;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      const nome = document.createElement('span');
      nome.textContent = paciente.nome;
      item.append(nome);
      if (paciente.telefone) {
        const telefone = document.createElement('small');
        telefone.textContent = paciente.telefone;
        item.append(telefone);
      }
      item.onclick = () => selecionarPaciente(paciente);
      return item;
    }));
    listaAutocomplete.hidden = resultados.length === 0;
    listaAutocomplete.scrollTop = 0;
    inputBuscaPaciente.setAttribute('aria-expanded', String(!listaAutocomplete.hidden));
    avisoAutocomplete.textContent = resultados.length === 0 ? 'Nenhum paciente encontrado.' : '';
    if (correspondencias.length > resultados.length) {
      avisoAutocomplete.textContent = 'Digite mais letras para refinar a busca.';
    }
    avisoAutocomplete.hidden = !avisoAutocomplete.textContent;
  }

  function selecionarPaciente(paciente) {
    inputPacienteId.value = paciente.id;
    inputBuscaPaciente.value = paciente.nome;
    fecharListaPacientes();
  }

  function destacarItemPaciente() {
    const itens = [...listaAutocomplete.querySelectorAll('.autocomplete__item')];
    itens.forEach((item, i) => {
      item.classList.toggle('is-ativo', i === indiceAtivoPaciente);
      item.setAttribute('aria-selected', String(i === indiceAtivoPaciente));
    });
    const ativo = itens[indiceAtivoPaciente];
    if (ativo) {
      inputBuscaPaciente.setAttribute('aria-activedescendant', ativo.id);
      ativo.scrollIntoView({ block: 'nearest' });
    }
  }

  inputBuscaPaciente.addEventListener('input', () => {
    inputPacienteId.value = '';
    renderizarListaPacientes(inputBuscaPaciente.value);
  });

  inputBuscaPaciente.addEventListener('focus', () => renderizarListaPacientes(inputBuscaPaciente.value));

  inputBuscaPaciente.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (!listaAutocomplete.hidden || !avisoAutocomplete.hidden)) {
      e.stopPropagation();
      fecharListaPacientes();
      return;
    }
    if (e.key === 'ArrowDown' && listaAutocomplete.hidden) renderizarListaPacientes(inputBuscaPaciente.value);
    const itens = listaAutocomplete.querySelectorAll('.autocomplete__item');
    if (listaAutocomplete.hidden || itens.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      indiceAtivoPaciente = Math.min(indiceAtivoPaciente + 1, itens.length - 1);
      destacarItemPaciente();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      indiceAtivoPaciente = Math.max(indiceAtivoPaciente - 1, 0);
      destacarItemPaciente();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      itens[indiceAtivoPaciente >= 0 ? indiceAtivoPaciente : itens.length === 1 ? 0 : -1]?.click();
    }
  });

  // impede que o clique num item feche a lista antes do onclick disparar
  listaAutocomplete.addEventListener('mousedown', (e) => e.preventDefault());
  inputBuscaPaciente.addEventListener('blur', fecharListaPacientes);

  const atualizarHorarios = configurarDisponibilidade(form, agendamento);
  if (!dataBloqueada) {
    configurarSeletorData(
      form.querySelector('#texto-data-agendamento'),
      form.querySelector('#input-data-agendamento'),
      form.querySelector('#calendario-data-agendamento'),
      { bloquearFimDeSemana: true }
    );
  }

  form.querySelector('#btn-novo-paciente-inline').onclick = () => {
    abrirModalPaciente(null, async (pacienteCriado) => {
      estado.pacientes = await api('GET', '/api/pacientes');
      abrirModalAgendamento(agendamento, horaSugerida, dataSugerida, dataBloqueada);
      requestAnimationFrame(() => {
        const buscaEl = modalRoot.querySelector('#busca-paciente-agendamento');
        const idEl = modalRoot.querySelector('#input-paciente-id');
        if (buscaEl && idEl) {
          idEl.value = pacienteCriado.id;
          buscaEl.value = pacienteCriado.nome;
        }
      });
    });
  };

  if (editando) {
    form.querySelector('#btn-excluir').onclick = async () => {
      if (!confirm('Excluir este agendamento?')) return;
      await api('DELETE', `/api/agendamentos/${agendamento.id}`);
      fecharModal();
      renderAgenda();
    };
  }

  form.onsubmit = async (e) => {
    e.preventDefault();

    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();

    if (!inputPacienteId.value) {
      form.prepend(elMensagemErro('Selecione um paciente da lista.'));
      inputBuscaPaciente.focus();
      return;
    }

    const fd = new FormData(form);
    const dados = Object.fromEntries(fd.entries());
    dados.paciente_id = Number(dados.paciente_id);
    dados.profissional_id = Number(dados.profissional_id);
    dados.duracao_min = Number(dados.duracao_min);
    dados.valor = Number(dados.valor) || 0;

    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      if (editando) {
        await api('PUT', `/api/agendamentos/${agendamento.id}`, dados);
      } else {
        await api('POST', '/api/agendamentos', dados);
      }
      if (dados.data) estado.data = new Date(dados.data + 'T12:00:00');
      fecharModal();
      renderAgenda();
    } catch (err) {
      mostrarErroAgendamento(form, err, atualizarHorarios);
    } finally {
      enviar.disabled = false;
    }
  };
}

// ================= PACIENTES =================

function abrirPagina(titulo, descricao) {
  const cabecalho = document.createElement('header');
  cabecalho.className = 'pagina-cabecalho';
  const texto = document.createElement('div');
  const h1 = document.createElement('h1');
  h1.textContent = titulo;
  const p = document.createElement('p');
  p.textContent = descricao;
  texto.append(h1, p);
  cabecalho.appendChild(texto);
  app.replaceChildren(cabecalho);
}

async function renderPacientes() {
  abrirPagina('Pacientes', 'Consulte e atualize os cadastros da clínica.');

  const topo = document.createElement('div');
  topo.className = 'lista-topo lista-topo--pacientes';
  topo.innerHTML = `
    <input type="search" id="busca-paciente" aria-label="Buscar pacientes por nome ou telefone"
           placeholder="Buscar por nome ou telefone" value="${escapeHtml(estado.buscaPaciente)}" />
    <button class="btn btn--primary" id="btn-novo-paciente">${icone('plus')} Novo paciente</button>
  `;
  app.appendChild(topo);

  topo.querySelector('#btn-novo-paciente').onclick = () => abrirModalPaciente();
  const inputBusca = topo.querySelector('#busca-paciente');
  inputBusca.oninput = debounce(() => {
    estado.buscaPaciente = inputBusca.value;
    listarEcarregarPacientes();
  }, 300);

  const lista = document.createElement('div');
  lista.id = 'lista-pacientes';
  app.appendChild(lista);

  await listarEcarregarPacientes();
}

async function listarEcarregarPacientes() {
  const lista = document.getElementById('lista-pacientes');
  if (!lista) return;
  const busca = estado.buscaPaciente;
  const query = busca ? `?busca=${encodeURIComponent(busca)}` : '';
  let pacientes;
  try {
    pacientes = await api('GET', `/api/pacientes${query}`);
  } catch (err) {
    if (lista.isConnected && busca === estado.buscaPaciente) lista.replaceChildren(elMensagemErro(err.message));
    return;
  }
  if (!lista.isConnected || busca !== estado.buscaPaciente) return;
  lista.innerHTML = '';

  if (pacientes.length === 0) {
    lista.appendChild(criarVazio('Nenhum paciente encontrado.'));
    return;
  }

  for (const p of pacientes) {
    const cartao = document.createElement('div');
    cartao.className = 'cartao cartao--paciente';
    const ehConvenio = p.tipo_atendimento === 'convenio';
    cartao.innerHTML = `
      <div class="cartao__info">
        <div class="cartao__titulo">
          ${escapeHtml(p.nome)}
          <span class="badge ${ehConvenio ? 'badge-confirmado' : 'badge-concluido'}">${ehConvenio ? 'Convênio' : 'Particular'}</span>
        </div>
        <div class="cartao__sub">
          ${escapeHtml(p.telefone || 'sem telefone')}${p.email ? ' · ' + escapeHtml(p.email) : ''}
          ${ehConvenio && p.convenio_nome ? ' · ' + escapeHtml(p.convenio_nome) : ''}
        </div>
      </div>
      <div class="cartao__acoes">
        <button class="btn btn--sm btn--primary" data-acao="ficha">Ver ficha</button>
        <button class="btn btn--sm" data-acao="editar">Editar</button>
        <button class="btn btn--sm btn--perigo" data-acao="excluir">Excluir</button>
      </div>
    `;
    cartao.querySelector('[data-acao="ficha"]').onclick = () => abrirFichaPaciente(p);
    cartao.querySelector('[data-acao="editar"]').onclick = async (e) => {
      const botao = e.currentTarget;
      botao.disabled = true;
      cartao.querySelector('.mensagem-erro')?.remove();
      try {
        const paciente = await api('GET', `/api/pacientes/${p.id}`);
        if (cartao.isConnected && !modalRoot.firstElementChild) {
          botao.disabled = false;
          abrirModalPaciente(paciente);
        }
      } catch (err) {
        if (cartao.isConnected) cartao.querySelector('.cartao__info').append(elMensagemErro(err.message));
      } finally {
        botao.disabled = false;
      }
    };
    cartao.querySelector('[data-acao="excluir"]').onclick = async () => {
      if (!confirm(`Excluir o paciente "${p.nome}"? Isso também remove os agendamentos dele.`)) return;
      try {
        await api('DELETE', `/api/pacientes/${p.id}`);
        estado.pacientes = estado.pacientes.filter((paciente) => paciente.id !== p.id);
        listarEcarregarPacientes();
      } catch (err) {
        cartao.querySelector('.mensagem-erro')?.remove();
        cartao.querySelector('.cartao__info').append(elMensagemErro(err.message));
      }
    };
    lista.appendChild(cartao);
  }
}

const LIMITE_FOTO_FICHA = 3 * 1024 * 1024;
const FORMATOS_FOTO_FICHA = ['image/jpeg', 'image/png', 'image/webp'];
const CAMPO_FOTO_FICHA = `
  <div class="campo ficha-foto">
    <label for="ficha-arquivo">Foto do procedimento <small data-foto-opcional>(opcional)</small></label>
    <div class="ficha-foto__seletor">
      <input id="ficha-arquivo" type="file" name="foto" accept="image/jpeg,image/png,image/webp"
             aria-describedby="ficha-formatos-foto" />
      <div class="ficha-foto__icone" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 6h4l2-2h4l2 2h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/>
          <circle cx="12" cy="13" r="3.5"/>
        </svg>
      </div>
      <div>
        <strong>Selecionar foto</strong>
        <small id="ficha-formatos-foto">JPG, PNG ou WebP · até 3 MB</small>
      </div>
    </div>
    <p class="ficha-foto__arquivo" role="status" hidden></p>
  </div>
`;

async function abrirFichaPaciente(paciente) {
  const caminho = `/api/pacientes/${paciente.id}/ficha`;
  const painel = document.createElement('div');
  const carregando = document.createElement('p');
  carregando.setAttribute('role', 'status');
  carregando.textContent = 'Carregando histórico…';
  painel.append(carregando);
  abrirModal('Ficha do paciente', painel, {
    classe: 'modal--ficha',
    subtitulo: escapeHtml(paciente.nome),
  });

  try {
    const ficha = await api('GET', caminho);
    if (!painel.isConnected) return;
    painel.innerHTML = `
      <div class="ficha__topo">
        <h3>Procedimentos realizados</h3>
        <button type="button" class="btn btn--primary">+ Registrar procedimento</button>
      </div>
      <ol class="ficha__historico"></ol>
    `;
    painel.querySelector('button').onclick = () => abrirFormFicha(ficha.paciente);
    const historico = painel.querySelector('ol');
    if (ficha.procedimentos.length === 0) {
      historico.replaceWith(criarVazio('Nenhum procedimento registrado neste histórico.'));
      return;
    }

    for (const registro of ficha.procedimentos) {
      const item = document.createElement('li');
      const fotos = registro.fotos.map((foto) => `
        <li><a href="${caminho}/${registro.id}/fotos/${foto.id}" target="_blank" rel="noopener noreferrer"
          aria-label="${escapeHtml(foto.nome)} (abre em nova aba)">${escapeHtml(foto.nome)}</a></li>
      `).join('');
      item.className = 'ficha__registro';
      item.innerHTML = `
        <h4>${escapeHtml(registro.procedimento)}</h4>
        <p class="ficha__data">
          <time datetime="${escapeHtml(registro.data)}">${escapeHtml(formatarDataCurta(registro.data))}</time>
          ${registro.profissional_nome ? ' · ' + escapeHtml(registro.profissional_nome) : ''}
        </p>
        ${registro.observacoes ? `<p class="ficha__observacoes">${escapeHtml(registro.observacoes)}</p>` : ''}
        ${fotos ? `<ul class="ficha__fotos" aria-label="Fotos do procedimento">${fotos}</ul>` : ''}
        <button type="button" class="btn btn--sm" aria-label="Anexar foto a ${escapeHtml(registro.procedimento)}">+ Anexar foto</button>
      `;
      item.querySelector('button').onclick = () => abrirFormFicha(ficha.paciente, registro);
      historico.append(item);
    }
  } catch (err) {
    if (painel.isConnected) painel.replaceChildren(elMensagemErro(err.message));
  }
}

async function lerFotoFicha(arquivo) {
  if (!FORMATOS_FOTO_FICHA.includes(arquivo.type)) throw new Error('Selecione uma foto JPG, PNG ou WebP.');
  if (arquivo.size > LIMITE_FOTO_FICHA) throw new Error('A foto pode ter até 3 MB.');
  if (!arquivo.size) throw new Error('O arquivo selecionado está vazio.');

  const leitor = new FileReader();
  const dados = await new Promise((resolve, reject) => {
    leitor.onload = () => resolve(leitor.result);
    leitor.onerror = () => reject(new Error('Não foi possível ler a foto selecionada.'));
    leitor.readAsDataURL(arquivo);
  });
  return { nome: arquivo.name, mime: arquivo.type, imagem: dados.split(',', 2)[1] };
}

function abrirFormFicha(paciente, registro = null) {
  const form = document.createElement('form');
  form.className = 'ficha-formulario';
  form.innerHTML = `
    ${registro ? '' : `
      ${campoProcedimento('procedimento-ficha', 'Procedimento realizado', { obrigatorio: true })}
      <div class="linha-campos">
        <div class="campo">
          <label>Data do procedimento</label>
          <input type="date" name="data" value="${paraISO(new Date())}" required />
        </div>
        <div class="campo">
          <label>Profissional (opcional)</label>
          <select name="profissional">
            <option value="">Selecione um profissional</option>
            ${estado.profissionais.map(({ nome }) => `
              <option value="${escapeHtml(nome)}">${escapeHtml(nome)}</option>
            `).join('')}
          </select>
        </div>
      </div>
      <div class="campo">
        <label>Observações (opcional)</label>
        <textarea name="observacoes" maxlength="5000"></textarea>
      </div>
    `}
    ${CAMPO_FOTO_FICHA}
    <div class="modal__acoes">
      <button type="button" class="btn" data-voltar>Voltar à ficha</button>
      <button type="submit" class="btn btn--primary">${registro ? 'Salvar foto' : 'Salvar procedimento'}</button>
    </div>
  `;
  const campoFoto = form.elements.foto;
  campoFoto.required = Boolean(registro);
  form.querySelector('[data-foto-opcional]').hidden = Boolean(registro);
  const nomeFoto = form.querySelector('.ficha-foto__arquivo');
  campoFoto.onchange = () => {
    const arquivo = campoFoto.files[0];
    nomeFoto.textContent = arquivo?.name || '';
    nomeFoto.hidden = !arquivo;
  };
  abrirModal(registro ? 'Anexar foto' : 'Registrar procedimento', form, {
    classe: 'modal--formulario',
    subtitulo: escapeHtml(registro ? `${paciente.nome} · ${registro.procedimento}` : paciente.nome),
  });
  if (!registro) configurarSeletorProcedimento(form.querySelector('.seletor-procedimento'));
  form.querySelector('[data-voltar]').onclick = () => abrirFichaPaciente(paciente);

  form.onsubmit = async (e) => {
    e.preventDefault();
    const enviar = form.querySelector('[type=submit]');
    const voltar = form.querySelector('[data-voltar]');
    if (enviar.disabled) return;
    form.querySelector('.mensagem-erro')?.remove();
    enviar.disabled = true;
    voltar.disabled = true;
    enviar.textContent = 'Salvando…';

    try {
      const campos = new FormData(form);
      const arquivo = campos.get('foto');
      campos.delete('foto');
      const foto = arquivo.name ? await lerFotoFicha(arquivo) : undefined;
      if (!form.isConnected) return;
      const caminho = `/api/pacientes/${paciente.id}/ficha`;
      if (registro) {
        await api('POST', `${caminho}/${registro.id}/fotos`, foto);
      } else {
        await api('POST', caminho, { ...Object.fromEntries(campos), foto });
      }
      if (form.isConnected) abrirFichaPaciente(paciente);
    } catch (err) {
      if (form.isConnected) form.prepend(elMensagemErro(err.message));
    } finally {
      enviar.disabled = false;
      voltar.disabled = false;
      enviar.textContent = registro ? 'Salvar foto' : 'Salvar procedimento';
    }
  };
}

function abrirModalPaciente(paciente = null, aoSalvar = null) {
  const editando = !!paciente;
  const tipoAtendimento = paciente?.tipo_atendimento || '';
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="campo">
      <label>Nome completo</label>
      <input type="text" name="nome" value="${escapeHtml(paciente?.nome || '')}" required autofocus />
    </div>
    <div class="linha-campos">
      <div class="campo">
        <label>Telefone</label>
        <input type="tel" name="telefone" value="${escapeHtml(paciente?.telefone || '')}" placeholder="(11) 99999-9999" required />
      </div>
      <div class="campo">
        <label>Data de nascimento</label>
        <input type="date" name="data_nascimento" value="${paciente?.data_nascimento || ''}" />
      </div>
    </div>
    <div class="linha-campos">
      <div class="campo">
        <label>E-mail</label>
        <input type="email" name="email" value="${escapeHtml(paciente?.email || '')}" />
      </div>
      <div class="campo">
        <label>CPF ou RG</label>
        <input type="text" name="cpf" maxlength="40"
          placeholder="Número do documento" value="${escapeHtml(paciente?.cpf || '')}" required />
      </div>
    </div>
    <div class="campo">
      <label>Endereço</label>
      <textarea name="endereco" maxlength="500" autocomplete="street-address" required
        placeholder="Rua, número, complemento, bairro, cidade, UF e CEP">${escapeHtml(paciente?.endereco || '')}</textarea>
    </div>
    <div class="linha-campos">
      <div class="campo">
        <label>Tipo de atendimento</label>
        <select name="tipo_atendimento" id="campo-tipo-atendimento" required>
          <option value="" ${!tipoAtendimento ? 'selected' : ''} disabled>Selecione</option>
          <option value="particular" ${tipoAtendimento === 'particular' ? 'selected' : ''}>Particular</option>
          <option value="convenio" ${tipoAtendimento === 'convenio' ? 'selected' : ''}>Convênio</option>
        </select>
      </div>
      <div class="campo" id="campo-convenio-wrap" ${paciente?.tipo_atendimento === 'convenio' ? '' : 'hidden'}>
        <label>Nome do convênio</label>
        <input type="text" name="convenio_nome" value="${escapeHtml(paciente?.convenio_nome || '')}" placeholder="Ex: Amil, Bradesco Dental..." />
      </div>
    </div>
    <div class="campo">
      <label>Observações</label>
      <textarea name="observacoes">${escapeHtml(paciente?.observacoes || '')}</textarea>
    </div>
    <div class="modal__acoes">
      <button type="button" class="btn" id="btn-cancelar-modal">Fechar</button>
      <button type="submit" class="btn btn--primary">Salvar</button>
    </div>
  `;

  abrirModal(editando ? 'Editar paciente' : 'Novo paciente', form, { classe: 'modal--formulario' });
  form.querySelector('#btn-cancelar-modal').onclick = fecharModal;

  form.querySelector('#campo-tipo-atendimento').onchange = (e) => {
    form.querySelector('#campo-convenio-wrap').hidden = e.target.value !== 'convenio';
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(form).entries());
    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();
    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      let resultado;
      if (editando) {
        resultado = await api('PUT', `/api/pacientes/${paciente.id}`, dados);
      } else {
        resultado = await api('POST', '/api/pacientes', dados);
      }
      estado.pacientes = await api('GET', '/api/pacientes');
      fecharModal();
      if (aoSalvar) aoSalvar(resultado);
      else if (estado.view === 'pacientes') listarEcarregarPacientes();
    } catch (err) {
      form.prepend(elMensagemErro(err.message));
    } finally {
      enviar.disabled = false;
    }
  };
}

// ================= PROFISSIONAIS =================

async function renderProfissionais() {
  abrirPagina('Profissionais', 'Gerencie os profissionais e identifique cada agenda pela cor.');

  const topo = document.createElement('div');
  topo.className = 'lista-topo';
  topo.innerHTML = `<div></div><button class="btn btn--primary" id="btn-novo-profissional">+ Novo profissional</button>`;
  app.appendChild(topo);
  topo.querySelector('#btn-novo-profissional').onclick = () => abrirModalProfissional();

  const lista = document.createElement('div');
  app.appendChild(lista);

  estado.profissionais = await api('GET', '/api/profissionais');

  if (estado.profissionais.length === 0) {
    lista.appendChild(criarVazio('Nenhum profissional cadastrado ainda.'));
    return;
  }

  for (const p of estado.profissionais) {
    const cartao = document.createElement('div');
    cartao.className = 'cartao';
    cartao.innerHTML = `
      <div class="cartao__info">
        <div class="cartao__titulo"><span class="chip-dot" style="background:${p.cor};display:inline-block;margin-right:6px;"></span>${escapeHtml(p.nome)}</div>
        <div class="cartao__sub">${escapeHtml(p.especialidade || '')}</div>
      </div>
      <div class="cartao__acoes">
        <button class="btn btn--sm" data-acao="editar">Editar</button>
        <button class="btn btn--sm btn--perigo" data-acao="excluir">Remover</button>
      </div>
    `;
    cartao.querySelector('[data-acao="editar"]').onclick = () => abrirModalProfissional(p);
    cartao.querySelector('[data-acao="excluir"]').onclick = async () => {
      if (!confirm(`Remover "${p.nome}" da lista de profissionais ativos?`)) return;
      await api('DELETE', `/api/profissionais/${p.id}`);
      renderProfissionais();
    };
    lista.appendChild(cartao);
  }
}

function abrirModalProfissional(profissional = null) {
  const editando = !!profissional;
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="campo">
      <label>Nome</label>
      <input type="text" name="nome" value="${escapeHtml(profissional?.nome || '')}" required autofocus />
    </div>
    <div class="campo">
      <label>Especialidade</label>
      <input type="text" name="especialidade" value="${escapeHtml(profissional?.especialidade || '')}" placeholder="Ex: Ortodontia, Clínico Geral..." />
    </div>
    <div class="campo">
      <label>Cor na agenda</label>
      <input type="color" name="cor" value="${profissional?.cor || '#22aad4'}" />
    </div>
    <div class="modal__acoes">
      <button type="button" class="btn" id="btn-cancelar-modal">Fechar</button>
      <button type="submit" class="btn btn--primary">Salvar</button>
    </div>
  `;

  abrirModal(editando ? 'Editar profissional' : 'Novo profissional', form, { classe: 'modal--formulario' });
  form.querySelector('#btn-cancelar-modal').onclick = fecharModal;

  form.onsubmit = async (e) => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(form).entries());
    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();
    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      if (editando) {
        await api('PUT', `/api/profissionais/${profissional.id}`, dados);
      } else {
        await api('POST', '/api/profissionais', dados);
      }
      fecharModal();
      renderProfissionais();
    } catch (err) {
      form.prepend(elMensagemErro(err.message));
    } finally {
      enviar.disabled = false;
    }
  };
}

// ================= USUÁRIOS (admin) =================

async function renderUsuarios() {
  if (!estado.usuario?.admin) return;
  abrirPagina('Perfis de acesso', 'Crie logins e defina as permissões da equipe.');

  const topo = document.createElement('div');
  topo.className = 'lista-topo';
  topo.innerHTML = `<button class="btn btn--primary" id="btn-novo-usuario">${icone('plus')} Novo perfil</button>`;
  app.appendChild(topo);
  topo.querySelector('#btn-novo-usuario').onclick = () => abrirModalUsuario();

  const lista = document.createElement('div');
  app.appendChild(lista);

  const usuarios = await api('GET', '/api/usuarios');

  if (usuarios.length === 0) {
    lista.appendChild(criarVazio('Nenhum usuário cadastrado.'));
    return;
  }

  for (const u of usuarios) {
    const ehVoceMesmo = u.id === estado.usuario.id;
    const cartao = document.createElement('div');
    cartao.className = 'cartao';
    cartao.innerHTML = `
      <div class="cartao__perfil">
        <img class="cartao__avatar" src="${avatarDoUsuario(u.nome)}" alt="" />
        <div class="cartao__info">
          <div class="cartao__titulo">
            ${escapeHtml(u.nome)}
            <span class="badge ${u.admin ? 'badge-confirmado' : 'badge-concluido'}">${rotuloPerfilConta(u)}</span>
          </div>
          <div class="cartao__sub">Login: ${escapeHtml(u.usuario)}${ehVoceMesmo ? ' · você' : ''}</div>
        </div>
      </div>
      <div class="cartao__acoes">
        <button class="btn btn--sm" data-acao="editar">Editar</button>
        <button class="btn btn--sm btn--perigo" data-acao="excluir" ${ehVoceMesmo ? 'disabled title="Você não pode excluir sua própria conta."' : ''}>Excluir</button>
      </div>
    `;
    cartao.querySelector('[data-acao="editar"]').onclick = () => abrirModalUsuario(u);
    const btnExcluir = cartao.querySelector('[data-acao="excluir"]');
    if (!ehVoceMesmo) {
      btnExcluir.onclick = async () => {
        if (!confirm(`Excluir o usuário "${u.nome}"?`)) return;
        try {
          await api('DELETE', `/api/usuarios/${u.id}`);
          renderUsuarios();
        } catch (err) {
          alert(err.message);
        }
      };
    }
    lista.appendChild(cartao);
  }
}

function perfilConta(usuario) {
  if (usuario?.admin) return 'admin';
  return usuario?.pode_ver_fechamento ? 'fechamento' : 'recepcao';
}

function rotuloPerfilConta(usuario) {
  return {
    admin: 'Administrador',
    fechamento: 'Com Fechamento',
    recepcao: 'Recepção',
  }[perfilConta(usuario)];
}

function abrirModalUsuario(usuario = null) {
  const editando = !!usuario;
  const ehVoceMesmo = editando && usuario.id === estado.usuario.id;
  const perfil = perfilConta(usuario);
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="campo">
      <label>Nome completo</label>
      <input type="text" name="nome" value="${escapeHtml(usuario?.nome || '')}" required autofocus />
    </div>
    <div class="campo">
      <label>Login (usuário)</label>
      <input type="text" name="usuario" value="${escapeHtml(usuario?.usuario || '')}" required />
    </div>
    <div class="campo">
      <label>${editando ? 'Nova senha (deixe em branco para manter a atual)' : 'Senha'}</label>
      <input type="password" name="senha" ${editando ? '' : 'required'} minlength="6" placeholder="Mínimo 6 caracteres" autocomplete="new-password" />
    </div>
    <div class="campo">
      <label for="perfil-conta">Perfil de acesso</label>
      <select id="perfil-conta" name="perfil" ${ehVoceMesmo ? 'disabled' : ''}>
        <option value="recepcao" ${perfil === 'recepcao' ? 'selected' : ''}>Recepção (sem Fechamento)</option>
        <option value="fechamento" ${perfil === 'fechamento' ? 'selected' : ''}>Equipe com acesso ao Fechamento</option>
        <option value="admin" ${perfil === 'admin' ? 'selected' : ''}>Administrador</option>
      </select>
    </div>
    <div class="modal__acoes">
      <button type="button" class="btn" id="btn-cancelar-modal">Fechar</button>
      <button type="submit" class="btn btn--primary">Salvar</button>
    </div>
  `;

  abrirModal(editando ? 'Editar perfil' : 'Novo perfil', form, { classe: 'modal--formulario' });
  form.querySelector('#btn-cancelar-modal').onclick = fecharModal;

  form.onsubmit = async (e) => {
    e.preventDefault();
    const antigo = form.querySelector('.mensagem-erro');
    if (antigo) antigo.remove();

    const fd = new FormData(form);
    const dados = {
      nome: fd.get('nome'),
      usuario: fd.get('usuario'),
      admin: ehVoceMesmo || fd.get('perfil') === 'admin',
      pode_ver_fechamento: ehVoceMesmo ? usuario.pode_ver_fechamento : fd.get('perfil') === 'fechamento',
    };
    const senha = fd.get('senha');
    if (senha) dados.senha = senha;

    const enviar = form.querySelector('[type=submit]');
    if (enviar.disabled) return;
    enviar.disabled = true;
    try {
      if (editando) {
        await api('PUT', `/api/usuarios/${usuario.id}`, dados);
      } else {
        await api('POST', '/api/usuarios', dados);
      }
      fecharModal();
      renderUsuarios();
    } catch (err) {
      form.prepend(elMensagemErro(err.message));
    } finally {
      enviar.disabled = false;
    }
  };
}

// ================= FECHAMENTO (admin) =================

async function renderFechamento() {
  abrirPagina('Fechamento', 'Valores lançados nos atendimentos concluídos.');

  const tela = document.createElement('div');
  tela.className = 'fechamento';
  tela.innerHTML = `
    <nav class="fechamento__periodo" aria-label="Mês do fechamento">
      <div>
        <span class="fechamento__rotulo">Período</span>
        <h2 data-fechamento-mes aria-live="polite"></h2>
      </div>
      <div class="fechamento__navegacao">
        <button type="button" class="btn" data-mes="-1" aria-label="Mês anterior"><span aria-hidden="true">‹</span></button>
        <button type="button" class="btn" data-mes="atual">Este mês</button>
        <button type="button" class="btn" data-mes="1" aria-label="Próximo mês"><span aria-hidden="true">›</span></button>
      </div>
    </nav>
    <div class="fechamento__painel"></div>
  `;
  app.appendChild(tela);
  const mes = tela.querySelector('[data-fechamento-mes]');
  const painel = tela.querySelector('.fechamento__painel');

  for (const botao of tela.querySelectorAll('[data-mes]')) {
    botao.onclick = () => {
      const atual = estado.fechamentoData;
      estado.fechamentoData = botao.dataset.mes === 'atual'
        ? new Date()
        : new Date(atual.getFullYear(), atual.getMonth() + Number(botao.dataset.mes), 1);
      carregarMes();
    };
  }

  async function carregarMes() {
    const data = estado.fechamentoData;
    const primeiro = new Date(data.getFullYear(), data.getMonth(), 1);
    const ultimo = new Date(data.getFullYear(), data.getMonth() + 1, 0);
    mes.textContent = nomeMesAno(data);

    const carregando = document.createElement('p');
    carregando.className = 'vazio';
    carregando.setAttribute('role', 'status');
    carregando.textContent = 'Carregando fechamento…';
    painel.replaceChildren(carregando);

    let dados;
    try {
      dados = await api('GET', `/api/fechamento?inicio=${paraISO(primeiro)}&fim=${paraISO(ultimo)}`);
    } catch (err) {
      if (carregando.isConnected) painel.replaceChildren(elMensagemErro(err.message));
      return;
    }
    if (carregando.isConnected) painel.innerHTML = conteudoFechamento(dados);
  }

  await carregarMes();
}

function conteudoFechamento({ itens, resumo }) {
  const profissionais = resumo.porProfissional.map((p) => `
    <li>
      <div>
        <strong>${escapeHtml(p.profissional_nome)}</strong>
        <small>${p.quantidade} ${p.quantidade === 1 ? 'atendimento' : 'atendimentos'}</small>
      </div>
      <strong class="fechamento__valor">${formatarMoeda(p.total)}</strong>
    </li>
  `).join('');
  const atendimentos = [...itens].reverse().map((item) => {
    const hora = item.hora_inicio.slice(0, 5);
    const tipo = item.paciente_tipo_atendimento === 'convenio' ? 'Convênio' : 'Particular';
    return `
      <li class="fechamento__atendimento">
        <div>
          <strong>${escapeHtml(item.paciente_nome)}</strong>
          <small>${escapeHtml(item.procedimento || 'Sem procedimento informado')}</small>
          <small>${escapeHtml(item.profissional_nome)}</small>
        </div>
        <div class="fechamento__atendimento-data">
          <time datetime="${item.data}T${hora}">${formatarDataCurta(item.data)} · ${hora}</time>
          <small>${tipo}</small>
        </div>
        <strong class="fechamento__valor">${formatarMoeda(item.valor)}</strong>
      </li>
    `;
  }).join('');

  return `
    <div class="fechamento__resumo">
      <div class="fechamento__total">
        <h2>Total registrado no mês</h2>
        <strong class="fechamento__total-valor">${formatarMoeda(resumo.totalGeral)}</strong>
        <p>${resumo.quantidade} ${resumo.quantidade === 1 ? 'atendimento concluído' : 'atendimentos concluídos'}</p>
      </div>
      <dl class="fechamento__tipos">
        <div><dt>Particular</dt><dd>${formatarMoeda(resumo.totalParticular)}</dd></div>
        <div><dt>Convênio</dt><dd>${formatarMoeda(resumo.totalConvenio)}</dd></div>
      </dl>
    </div>
    ${atendimentos ? `
      <div class="fechamento__detalhes">
        <section class="fechamento__secao" aria-labelledby="fechamento-atendimentos">
          <h2 id="fechamento-atendimentos">Atendimentos concluídos</h2>
          <ul class="fechamento__lista" role="list">${atendimentos}</ul>
        </section>
        <section class="fechamento__secao" aria-labelledby="fechamento-profissionais">
          <h2 id="fechamento-profissionais">Por profissional</h2>
          <ul class="fechamento__lista" role="list">${profissionais}</ul>
        </section>
      </div>
    ` : '<p class="vazio">Nenhum atendimento concluído neste mês.</p>'}
  `;
}

// ---------- Utils ----------

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------- Início ----------

(async function iniciar() {
  try {
    const usuario = await api('GET', '/api/me');
    await mostrarApp(usuario);
  } catch {
    mostrarLogin();
  }
})();
