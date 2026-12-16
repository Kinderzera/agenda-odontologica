const dialogAtalho = document.getElementById('dialog-atalho');

if (/iPhone/i.test(navigator.userAgent) || navigator.platform === 'iPhone') {
  document.documentElement.setAttribute('data-atalho-iphone', '');
  document.getElementById('instrucoes-atalho-pc').hidden = true;
  document.getElementById('instrucoes-atalho-iphone').hidden = false;
  document.querySelector('.login__atalho').textContent = 'Adicionar à Tela de Início';

  const atalhoMenu = document.querySelector('.sidebar__atalho');
  atalhoMenu.textContent = 'Atalho';
  atalhoMenu.setAttribute('aria-label', 'Adicionar atalho à Tela de Início');
}

document.querySelectorAll('[data-abrir-atalho]').forEach((botao) => {
  botao.addEventListener('click', () => dialogAtalho.showModal());
});
