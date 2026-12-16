const dialogAtalho = document.getElementById('dialog-atalho');

document.querySelectorAll('[data-abrir-atalho]').forEach((botao) => {
  botao.addEventListener('click', () => dialogAtalho.showModal());
});
