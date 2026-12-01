// =============================================
// PORTAL ATLAS — tema.js (claro / escuro)
// Carregar no <head>, antes dos estilos aparecerem, para a página não piscar no tema errado.
// Sem escolha salva, segue o tema do aparelho. O botão ☾/☀ grava a escolha neste navegador.
// =============================================
(function () {
  const CHAVE = 'portal_atlas_tema';
  const raiz = document.documentElement;
  const sistemaEscuro = window.matchMedia('(prefers-color-scheme: dark)');

  function lerEscolha() {
    try { return localStorage.getItem(CHAVE); } catch { return null; }
  }
  function gravarEscolha(valor) {
    try { localStorage.setItem(CHAVE, valor); } catch { /* navegação privada: vale só nesta página */ }
  }
  function temaAtual() {
    return raiz.dataset.theme || (sistemaEscuro.matches ? 'dark' : 'light');
  }

  const escolha = lerEscolha();
  if (escolha === 'dark' || escolha === 'light') raiz.dataset.theme = escolha;

  function atualizarBotoes() {
    const escuro = temaAtual() === 'dark';
    document.querySelectorAll('.theme-toggle').forEach((botao) => {
      botao.textContent = escuro ? '☀' : '☾';
      botao.setAttribute('aria-label', escuro ? 'Usar tema claro' : 'Usar tema escuro');
      botao.title = botao.getAttribute('aria-label');
    });
  }

  function alternarTema() {
    const novo = temaAtual() === 'dark' ? 'light' : 'dark';
    raiz.dataset.theme = novo;
    gravarEscolha(novo);
    atualizarBotoes();
  }

  function criarBotao(classeExtra) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'theme-toggle' + (classeExtra ? ' ' + classeExtra : '');
    botao.addEventListener('click', alternarTema);
    return botao;
  }

  function inserirBotao() {
    const acoes = document.querySelector('.topbar .header-actions');
    const navSimulador = document.querySelector('.dashboard-header .dashboard-nav');
    if (acoes) acoes.prepend(criarBotao());
    else if (navSimulador) navSimulador.append(criarBotao());
    else if (document.body.classList.contains('login-page')) document.body.append(criarBotao('theme-toggle--flutuante'));
    atualizarBotoes();
  }

  sistemaEscuro.addEventListener?.('change', atualizarBotoes);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inserirBotao);
  else inserirBotao();
  window.alternarTema = alternarTema;
})();
