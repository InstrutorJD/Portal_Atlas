// =============================================
// PORTAL ATLAS — provas-aluno.js
// Card "Provas" do painel do aluno: as provas publicadas para a série dele.
// Cada prova é respondida uma vez; a correção é feita no banco.
// Usa PERFIL, abrirModal e fecharModal de app.js.
// =============================================

const LETRAS_ALT = ['A', 'B', 'C', 'D', 'E', 'F'];

// Prova sendo respondida: { prova, questoes, respostas: { [questao_id]: índice } }
let RESPONDENDO = null;
let PROVAS_ALUNO = [];

function escHtml(texto) {
  const mapa = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(texto ?? '').replace(/[&<>"']/g, c => mapa[c]);
}

const pluralAluno = (n, um, varios) => (n === 1 ? um : varios);
const porcentagem = r => Math.round((r.acertos / r.total) * 100);

// Usada por fecharModal(): pergunta antes de sair de uma prova com respostas marcadas
function provaEmAndamento() {
  return !!RESPONDENDO && Object.keys(RESPONDENDO.respostas).length > 0;
}

async function atualizarStatusProvas() {
  const el = document.getElementById('status-provas');
  if (!el || !PERFIL) return;
  try {
    PROVAS_ALUNO = await getProvasAluno(PERFIL.id);
    const pendentes = PROVAS_ALUNO.filter(p => !p.resultado).length;
    el.textContent = pendentes ? `${pendentes} ${pluralAluno(pendentes, 'prova para fazer', 'provas para fazer')}`
      : PROVAS_ALUNO.length ? '✓ Todas respondidas' : 'Nenhuma prova';
    el.className = `card-status ${pendentes ? 'card-status--aberto' : PROVAS_ALUNO.length ? 'card-status--ok' : 'card-status--fechado'}`;
  } catch (e) {
    console.warn('Provas indisponíveis:', e.message);
    el.textContent = '';
  }
}

async function renderProvasAluno() {
  RESPONDENDO = null;
  const body = document.getElementById('modal-body');
  body.innerHTML = '<div class="loading">Carregando...</div>';
  try {
    PROVAS_ALUNO = await getProvasAluno(PERFIL.id);
  } catch (e) {
    console.error('Erro ao carregar provas:', e);
    body.innerHTML = '<div class="alert alert--erro">Não foi possível carregar as provas. Tente de novo mais tarde.</div>';
    return;
  }
  if (!PROVAS_ALUNO.length) {
    body.innerHTML = '<p class="vazio">Nenhuma prova disponível para a sua série no momento.</p>';
    return;
  }
  const pendentes = PROVAS_ALUNO.filter(p => !p.resultado);
  const feitas = PROVAS_ALUNO.filter(p => p.resultado);
  const cartao = p => `
    <div class="item-card ${p.resultado ? 'item-card--selecionado' : ''}">
      <h3>${escHtml(p.titulo)}</h3>
      <p class="vagas-info">${p.questoes} ${pluralAluno(p.questoes, 'questão', 'questões')}</p>
      ${p.resultado
        ? `<p><strong>Você acertou ${p.resultado.acertos} de ${p.resultado.total}</strong> (${porcentagem(p.resultado)}%).</p>`
        : `<button class="btn btn-primary" type="button" onclick="iniciarProva('${escHtml(p.id)}')">Fazer prova</button>`}
    </div>`;
  body.innerHTML = `
    ${pendentes.length ? `<h3 class="secao-titulo">Para fazer</h3><div class="lista-itens">${pendentes.map(cartao).join('')}</div>` : ''}
    ${feitas.length ? `<h3 class="secao-titulo">Respondidas</h3><div class="lista-itens">${feitas.map(cartao).join('')}</div>` : ''}`;
}

async function iniciarProva(id) {
  const prova = PROVAS_ALUNO.find(p => p.id === id);
  if (!prova) return;
  const body = document.getElementById('modal-body');
  body.innerHTML = '<div class="loading">Carregando...</div>';
  try {
    const questoes = await getQuestoesProva(id);
    if (!questoes.length) throw new Error('Prova sem questões.');
    RESPONDENDO = { prova, questoes, respostas: {} };
  } catch (e) {
    console.error('Erro ao abrir prova:', e);
    body.innerHTML = '<div class="alert alert--erro">Não foi possível abrir a prova. Tente de novo.</div>';
    return;
  }
  const { questoes } = RESPONDENDO;
  body.innerHTML = `
    <form class="prova-aluno" onsubmit="event.preventDefault(); enviarProva()">
      <h3 class="secao-titulo">${escHtml(prova.titulo)}</h3>
      ${prova.instrucoes ? `<p class="prova-aluno__instrucoes">${escHtml(prova.instrucoes)}</p>` : ''}
      <p class="vagas-info">${questoes.length} ${pluralAluno(questoes.length, 'questão', 'questões')}. Você pode enviar uma única vez.</p>
      ${questoes.map((q, i) => `
        <fieldset class="prova-questao prova-aluno__questao">
          <legend><strong>Questão ${i + 1}</strong></legend>
          <p class="prova-aluno__enunciado">${escHtml(q.enunciado)}</p>
          ${q.alternativas.map((alt, j) => `
            <label class="prova-aluno__alt">
              <input type="radio" name="q-${escHtml(q.id)}" value="${j}" onchange="marcarResposta('${escHtml(q.id)}', ${j})">
              <span class="prova-aluno__letra">${LETRAS_ALT[j]}</span>
              <span>${escHtml(alt)}</span>
            </label>`).join('')}
        </fieldset>`).join('')}
      <p class="importacao__resumo" id="prova-progresso">0 de ${questoes.length} respondidas</p>
      <div class="provas__acoes">
        <button class="btn btn-primary" type="submit" id="prova-enviar">Enviar respostas</button>
        <button class="btn btn-outline" type="button" onclick="sairDaProva()">Voltar</button>
      </div>
    </form>`;
}

function marcarResposta(questaoId, indice) {
  if (!RESPONDENDO) return;
  RESPONDENDO.respostas[questaoId] = indice;
  const feitas = Object.keys(RESPONDENDO.respostas).length;
  document.getElementById('prova-progresso').textContent = `${feitas} de ${RESPONDENDO.questoes.length} respondidas`;
}

function sairDaProva() {
  if (provaEmAndamento() && !confirm('Sair da prova? As respostas marcadas serão perdidas.')) return;
  renderProvasAluno();
}

async function enviarProva() {
  if (!RESPONDENDO) return;
  const { prova, questoes, respostas } = RESPONDENDO;
  const emBranco = questoes.length - Object.keys(respostas).length;
  const aviso = emBranco
    ? `Você deixou ${emBranco} ${pluralAluno(emBranco, 'questão', 'questões')} em branco. Enviar mesmo assim? Depois de enviar não dá para mudar.`
    : 'Enviar as respostas? Depois de enviar não dá para mudar.';
  if (!confirm(aviso)) return;
  const botao = document.getElementById('prova-enviar');
  botao.disabled = true;
  botao.textContent = 'Enviando...';
  try {
    const resultado = await responderProva(prova.id, PERFIL.id, respostas);
    RESPONDENDO = null;
    document.getElementById('modal-body').innerHTML = `
      <div class="prova-aluno__fim">
        <p class="icon" aria-hidden="true">🎉</p>
        <h3>Prova enviada!</h3>
        <p>Você acertou <strong>${resultado.acertos} de ${resultado.total}</strong> (${porcentagem(resultado)}%).</p>
        <button class="btn btn-primary" type="button" onclick="renderProvasAluno()">Ver minhas provas</button>
      </div>`;
    atualizarStatusProvas();
  } catch (e) {
    console.error('Erro ao enviar prova:', e);
    mostrarToast(`Erro ao enviar: ${e.message || 'falha no servidor.'}`, 'erro');
    botao.disabled = false;
    botao.textContent = 'Enviar respostas';
  }
}

// Se o painel já carregou o perfil antes deste arquivo, atualiza o card agora
if (typeof PERFIL !== 'undefined' && PERFIL) atualizarStatusProvas();
