// =============================================
// PORTAL ATLAS — provas-coordenacao.js
// Card "Provas" da coordenação: criar, editar, publicar e ver resultados.
// Usa esc() e plural() de coordenador.js e as funções de provas de supabase.js.
// =============================================

const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F'];
const MIN_ALTERNATIVAS = 2;
const MAX_ALTERNATIVAS = 6;

// Prova em edição: { id, titulo, instrucoes, series, publicada, questoes, respostas }
let PROVA = null;
let PROVA_SALVA = '';          // cópia do que está salvo, para saber se há alterações
let SERIES_PROVA = [];         // séries cadastradas (para escolher quem vê a prova)
let PROVAS_LISTA = [];         // provas mostradas na lista

const novaQuestao = () => ({ enunciado: '', alternativas: ['', '', '', '', ''], correta: null });
const questoesBloqueadas = () => (PROVA?.respostas || 0) > 0;
const fotoProva = () => JSON.stringify(PROVA);

// Usada por fecharModal(): pergunta antes de descartar uma prova alterada
function provaTemAlteracoes() {
  return !!PROVA && fotoProva() !== PROVA_SALVA;
}

// ---------- Lista ----------

async function renderProvas() {
  PROVA = null;
  const body = document.getElementById('modal-body');
  body.innerHTML = '<div class="loading">Carregando...</div>';
  try {
    const provas = await getProvas();
    body.innerHTML = `
      <div class="provas">
        <div class="provas__topo">
          <p class="vagas-info">Crie provas de múltipla escolha e escolha para quais séries elas aparecem. Rascunhos não aparecem para os alunos.</p>
          <button class="btn btn-primary btn--sm" type="button" onclick="novaProva()">+ Nova prova</button>
        </div>
        ${!provas.length ? '<p class="vazio">Nenhuma prova criada ainda.</p>' : `
        <div class="lista-itens">
          ${provas.map(p => `
            <div class="item-card">
              <h3>${esc(p.titulo)}</h3>
              <p class="provas__meta">
                <span class="tag ${p.publicada ? '' : 'tag--off'}">${p.publicada ? 'Publicada' : 'Rascunho'}</span>
                ${p.questoes} ${plural(p.questoes, 'questão', 'questões')} · ${p.respostas} ${plural(p.respostas, 'resposta', 'respostas')}
              </p>
              <p class="provas__meta">Séries: ${p.series.length ? p.series.map(esc).join(', ') : '<span class="falta">nenhuma escolhida</span>'}</p>
              <div class="provas__acoes">
                <button class="btn btn-outline btn--sm" type="button" onclick="editarProva('${esc(p.id)}')">Editar</button>
                ${p.respostas ? `<button class="btn btn-outline btn--sm" type="button" onclick="verResultadosProva('${esc(p.id)}')">Resultados</button>` : ''}
                <button class="btn btn-outline btn--sm provas__excluir" type="button" onclick="confirmarExcluirProva('${esc(p.id)}')">Excluir</button>
              </div>
            </div>`).join('')}
        </div>`}
      </div>`;
    PROVAS_LISTA = provas;
  } catch (e) {
    console.error('Erro ao carregar provas:', e);
    body.innerHTML = '<div class="alert alert--erro">Não foi possível carregar as provas. Confira se o script dados/atualizacao_supabase.sql foi aplicado no Supabase.</div>';
  }
}


async function confirmarExcluirProva(id) {
  const p = PROVAS_LISTA.find(x => x.id === id);
  if (!p) return;
  const aviso = p.respostas
    ? `Excluir a prova "${p.titulo}"? As respostas de ${p.respostas} ${plural(p.respostas, 'aluno', 'alunos')} também serão apagadas.`
    : `Excluir a prova "${p.titulo}"?`;
  if (!confirm(aviso)) return;
  try {
    await excluirProva(id);
    mostrarToast('Prova excluída.');
    renderProvas();
  } catch (e) {
    console.error('Erro ao excluir prova:', e);
    mostrarToast('Erro ao excluir a prova.', 'erro');
  }
}

async function verResultadosProva(id) {
  const body = document.getElementById('modal-body');
  const p = PROVAS_LISTA.find(x => x.id === id);
  body.innerHTML = '<div class="loading">Carregando...</div>';
  try {
    const resultados = (await getResultadosProva(id))
      .sort((a, b) => a.serie.localeCompare(b.serie) || a.nome.localeCompare(b.nome));
    const media = resultados.length
      ? Math.round(resultados.reduce((s, r) => s + r.acertos / r.total, 0) / resultados.length * 100) : 0;
    body.innerHTML = `
      <button class="btn btn-outline btn--sm" type="button" onclick="renderProvas()">← Voltar às provas</button>
      <h3 class="secao-titulo provas__titulo">${esc(p?.titulo || 'Resultados')}</h3>
      <p class="importacao__resumo">${resultados.length} ${plural(resultados.length, 'aluno respondeu', 'alunos responderam')} · média de acertos: <strong>${media}%</strong></p>
      <div class="relatorio__grupo importacao__tabela importacao__tabela--editavel">
        <table class="relatorio__tabela">
          <thead><tr><th>Aluno</th><th>Série</th><th>Acertos</th><th>%</th><th>Enviada em</th></tr></thead>
          <tbody>${resultados.map(r => `
            <tr><td>${esc(r.nome)}</td><td>${esc(r.serie)}</td><td>${r.acertos} de ${r.total}</td>
            <td>${Math.round(r.acertos / r.total * 100)}%</td><td>${r.enviado_em ? new Date(r.enviado_em).toLocaleString('pt-BR') : '—'}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  } catch (e) {
    console.error('Erro ao carregar resultados:', e);
    body.innerHTML = '<div class="alert alert--erro">Não foi possível carregar os resultados.</div>';
  }
}

// ---------- Editor ----------

async function novaProva() {
  await abrirEditorProva({ id: null, titulo: '', instrucoes: '', series: [], publicada: false, questoes: [novaQuestao()], respostas: 0 });
}

async function editarProva(id) {
  document.getElementById('modal-body').innerHTML = '<div class="loading">Carregando...</div>';
  try {
    await abrirEditorProva(await getProvaCompleta(id));
  } catch (e) {
    console.error('Erro ao abrir prova:', e);
    mostrarToast('Não foi possível abrir a prova.', 'erro');
    renderProvas();
  }
}

async function abrirEditorProva(prova) {
  try {
    SERIES_PROVA = (await getSeries()).map(s => s.nome);
  } catch (e) {
    console.error('Erro ao carregar séries:', e);
    SERIES_PROVA = [];
  }
  PROVA = prova;
  PROVA_SALVA = fotoProva();
  renderEditorProva();
}

function renderEditorProva() {
  const body = document.getElementById('modal-body');
  const bloqueada = questoesBloqueadas();
  // Série marcada que não existe mais continua aparecendo, para poder ser desmarcada
  const series = [...new Set([...SERIES_PROVA, ...PROVA.series])];
  body.innerHTML = `
    <div class="provas provas--editor">
      <button class="btn btn-outline btn--sm" type="button" onclick="voltarDoEditor()">← Voltar às provas</button>
      <h3 class="secao-titulo provas__titulo">${PROVA.id ? 'Editar prova' : 'Nova prova'}</h3>

      <div class="field">
        <label for="prova-titulo">Título</label>
        <input type="text" id="prova-titulo" maxlength="150" value="${esc(PROVA.titulo)}" placeholder="Ex.: Avaliação de Matemática — 1º bimestre"
          oninput="PROVA.titulo = this.value">
      </div>
      <div class="field">
        <label for="prova-instrucoes">Instruções para os alunos (opcional)</label>
        <textarea id="prova-instrucoes" rows="2" placeholder="Ex.: Leia com atenção. Cada questão tem uma única resposta correta."
          oninput="PROVA.instrucoes = this.value">${esc(PROVA.instrucoes)}</textarea>
      </div>

      <fieldset class="provas__series" id="prova-series">
        <legend>Para quais séries a prova aparece</legend>
        ${series.length ? series.map((s, i) => `
          <label class="provas__serie"><input type="checkbox" value="${esc(s)}" ${PROVA.series.includes(s) ? 'checked' : ''}
            onchange="marcarSerieProva(this.value, this.checked)" id="prova-serie-${i}"> ${esc(s)}</label>`).join('')
          : '<p class="vagas-info">Nenhuma série cadastrada. Cadastre as séries no card Alunos.</p>'}
      </fieldset>

      <h3 class="secao-titulo">Questões</h3>
      ${bloqueada ? `<div class="alert alert--info">${PROVA.respostas} ${plural(PROVA.respostas, 'aluno já respondeu', 'alunos já responderam')} esta prova:
        dá para mudar o título, as instruções, as séries e a publicação, mas não as questões.</div>` : ''}
      <div id="prova-questoes">${PROVA.questoes.map((q, i) => questaoHtml(q, i, bloqueada)).join('')}</div>
      ${bloqueada ? '' : '<button class="btn btn-outline btn--sm" type="button" onclick="adicionarQuestao()">+ Adicionar questão</button>'}

      <hr class="divider">
      <label class="provas__publicar"><input type="checkbox" id="prova-publicada" ${PROVA.publicada ? 'checked' : ''}
        onchange="PROVA.publicada = this.checked"> Publicada: os alunos das séries marcadas veem e respondem a prova</label>
      <div class="provas__acoes">
        <button class="btn btn-primary" type="button" id="prova-salvar" onclick="salvarProvaEditada()">Salvar prova</button>
      </div>
    </div>`;
}

function questaoHtml(q, i, bloqueada) {
  const total = PROVA.questoes.length;
  const off = bloqueada ? 'disabled' : '';
  return `
    <section class="prova-questao" id="questao-${i}" aria-label="Questão ${i + 1}">
      <div class="prova-questao__topo">
        <strong>Questão ${i + 1}</strong>
        ${bloqueada ? '' : `<span class="prova-questao__botoes">
          <button class="btn btn-outline btn--sm" type="button" onclick="moverQuestao(${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="Subir questão ${i + 1}" title="Subir">↑</button>
          <button class="btn btn-outline btn--sm" type="button" onclick="moverQuestao(${i}, 1)" ${i === total - 1 ? 'disabled' : ''} aria-label="Descer questão ${i + 1}" title="Descer">↓</button>
          <button class="btn btn-outline btn--sm" type="button" onclick="removerQuestao(${i})" ${total === 1 ? 'disabled' : ''} aria-label="Remover questão ${i + 1}" title="Remover">✕</button>
        </span>`}
      </div>
      <div class="field">
        <label for="questao-${i}-enunciado">Enunciado</label>
        <textarea id="questao-${i}-enunciado" rows="3" ${off} oninput="PROVA.questoes[${i}].enunciado = this.value">${esc(q.enunciado)}</textarea>
      </div>
      <fieldset class="prova-questao__alternativas">
        <legend>Alternativas <span class="vagas-info">(marque a correta)</span></legend>
        ${q.alternativas.map((alt, j) => `
          <div class="prova-alt">
            <label class="prova-alt__correta" title="Alternativa correta">
              <input type="radio" name="correta-${i}" ${q.correta === j ? 'checked' : ''} ${off}
                onchange="PROVA.questoes[${i}].correta = ${j}" aria-label="Questão ${i + 1}: ${LETRAS[j]} é a correta">
              <span>${LETRAS[j]}</span>
            </label>
            <input type="text" id="questao-${i}-alt-${j}" maxlength="1000" value="${esc(alt)}" ${off} aria-label="Questão ${i + 1}, alternativa ${LETRAS[j]}"
              oninput="PROVA.questoes[${i}].alternativas[${j}] = this.value">
            ${bloqueada ? '' : `<button class="btn btn-outline btn--sm" type="button" onclick="removerAlternativa(${i}, ${j})"
              ${q.alternativas.length <= MIN_ALTERNATIVAS ? 'disabled' : ''} aria-label="Remover alternativa ${LETRAS[j]}" title="Remover">✕</button>`}
          </div>`).join('')}
      </fieldset>
      ${bloqueada || q.alternativas.length >= MAX_ALTERNATIVAS ? ''
        : `<button class="btn btn-outline btn--sm" type="button" onclick="adicionarAlternativa(${i})">+ Alternativa</button>`}
    </section>`;
}

function marcarSerieProva(serie, marcada) {
  PROVA.series = marcada ? [...new Set([...PROVA.series, serie])] : PROVA.series.filter(s => s !== serie);
}

function redesenharQuestoes(foco) {
  document.getElementById('prova-questoes').innerHTML = PROVA.questoes.map((q, i) => questaoHtml(q, i, false)).join('');
  if (foco) document.getElementById(foco)?.focus();
}

function adicionarQuestao() {
  PROVA.questoes.push(novaQuestao());
  redesenharQuestoes(`questao-${PROVA.questoes.length - 1}-enunciado`);
}

function removerQuestao(i) {
  const q = PROVA.questoes[i];
  const preenchida = q.enunciado.trim() || q.alternativas.some(a => a.trim());
  if (preenchida && !confirm(`Remover a questão ${i + 1}?`)) return;
  PROVA.questoes.splice(i, 1);
  redesenharQuestoes();
}

function moverQuestao(i, direcao) {
  const j = i + direcao;
  if (j < 0 || j >= PROVA.questoes.length) return;
  [PROVA.questoes[i], PROVA.questoes[j]] = [PROVA.questoes[j], PROVA.questoes[i]];
  redesenharQuestoes();
  document.getElementById(`questao-${j}`)?.scrollIntoView({ block: 'nearest' });
}

function adicionarAlternativa(i) {
  const q = PROVA.questoes[i];
  if (q.alternativas.length >= MAX_ALTERNATIVAS) return;
  q.alternativas.push('');
  redesenharQuestoes(`questao-${i}-alt-${q.alternativas.length - 1}`);
}

function removerAlternativa(i, j) {
  const q = PROVA.questoes[i];
  if (q.alternativas.length <= MIN_ALTERNATIVAS) return;
  q.alternativas.splice(j, 1);
  if (q.correta === j) q.correta = null;
  else if (q.correta > j) q.correta -= 1;
  redesenharQuestoes();
}

// Primeiro problema da prova: { mensagem, foco } ou null
function validarProva() {
  if (!PROVA.titulo.trim()) return { mensagem: 'Dê um título à prova.', foco: 'prova-titulo' };
  if (PROVA.publicada && !PROVA.series.length) return { mensagem: 'Escolha ao menos uma série para publicar a prova.', foco: 'prova-serie-0' };
  if (!PROVA.questoes.length) return { mensagem: 'A prova precisa de ao menos uma questão.' };
  for (const [i, q] of PROVA.questoes.entries()) {
    if (!q.enunciado.trim()) return { mensagem: `A questão ${i + 1} está sem enunciado.`, foco: `questao-${i}-enunciado` };
    const vazia = q.alternativas.findIndex(a => !a.trim());
    if (vazia >= 0) return { mensagem: `Preencha a alternativa ${LETRAS[vazia]} da questão ${i + 1} (ou remova-a).`, foco: `questao-${i}-alt-${vazia}` };
    if (q.correta === null || q.correta === undefined) return { mensagem: `Marque a alternativa correta da questão ${i + 1}.`, foco: `questao-${i}` };
  }
  return null;
}

async function salvarProvaEditada() {
  const problema = validarProva();
  if (problema) {
    mostrarToast(problema.mensagem, 'erro');
    const alvo = document.getElementById(problema.foco);
    alvo?.scrollIntoView({ block: 'center' });
    alvo?.focus?.();
    return;
  }
  const botao = document.getElementById('prova-salvar');
  botao.disabled = true;
  botao.textContent = 'Salvando...';
  try {
    await salvarProva({
      id: PROVA.id,
      titulo: PROVA.titulo.trim(),
      instrucoes: PROVA.instrucoes.trim(),
      series: PROVA.series,
      publicada: PROVA.publicada,
      // Com respostas de alunos, as questões não vão (o banco recusaria a troca)
      questoes: questoesBloqueadas() ? null : PROVA.questoes.map(q => ({
        enunciado: q.enunciado.trim(), alternativas: q.alternativas.map(a => a.trim()), correta: q.correta,
      })),
    });
    mostrarToast(PROVA.publicada ? 'Prova salva e publicada.' : 'Prova salva como rascunho.');
    PROVA = null;
    renderProvas();
  } catch (e) {
    console.error('Erro ao salvar prova:', e);
    mostrarToast(`Erro ao salvar: ${e.message || 'falha no servidor.'}`, 'erro');
    botao.disabled = false;
    botao.textContent = 'Salvar prova';
  }
}

function voltarDoEditor() {
  if (provaTemAlteracoes() && !confirm('Sair sem salvar? As alterações nesta prova serão perdidas.')) return;
  renderProvas();
}
