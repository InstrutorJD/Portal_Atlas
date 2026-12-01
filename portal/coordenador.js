// =============================================
// PORTAL ATLAS — coordenador.js
// =============================================
// Funções utilitárias carregadas de utils.js
// Não há fallbacks duplicados aqui

let PERFIL = null;
let CONFIGS = null;
let ANO = anoLetivo();

async function init() {
  try {
    const sessao = await getSessao();
    if (!sessao) { window.location.href = 'index.html'; return; }

    PERFIL = await getPerfil();
    if (!PERFIL || PERFIL.tipo !== 'coordenador') { window.location.href = 'index.html'; return; }

    CONFIGS = await getConfigs(ANO);
    document.getElementById('user-welcome').textContent = `Olá, ${PERFIL.nome.split(' ')[0]}`;
  } catch (erro) {
    console.error('❌ Erro ao inicializar coordenador:', erro);
    mostrarToast('Erro ao carregar. Recarregando...', 'erro');
    setTimeout(() => { window.location.href = 'index.html'; }, 2000);
  }
}

function abrirModal(tipo) {
  document.getElementById('modal-container').style.display = 'flex';
  document.getElementById('modal-body').innerHTML = '<div class="loading">Carregando...</div>';

  const titulos = {
    alunos: 'Cadastrar alunos',
    tutores: 'Gerenciar Tutores',
    eletivas: 'Aprovar Eletivas',
    clubinhos: 'Aprovar Clubinhos',
    periodos: 'Períodos e Vagas',
    relatorios: 'Relatórios',
  };
  document.getElementById('modal-title').textContent = titulos[tipo];

  if (tipo === 'alunos') renderAlunos();
  else if (tipo === 'tutores') renderTutores();
  else if (tipo === 'eletivas') renderEletivas();
  else if (tipo === 'clubinhos') renderClubbinhos();
  else if (tipo === 'periodos') renderPeriodos();
  else if (tipo === 'relatorios') renderRelatorio(['geral', 'eletivas', 'clubinhos', 'tutoria'], 'geral', ANO);
}

function fecharModal() {
  document.getElementById('modal-container').style.display = 'none';
}

document.getElementById('modal-container').addEventListener('click', e => {
  if (e.target.id === 'modal-container') fecharModal();
});

// =============================================
// TUTORES
// =============================================

async function renderTutores() {
  const body = document.getElementById('modal-body');
  try {
    const todos = await getTodosColaboradores();
    IMPORT_COLAB.existentes = todos;
    const colaboradores = todos
      .filter(c => !c.is_coordenador)
      .sort((a, b) => (b.is_tutor - a.is_tutor) || a.nome.localeCompare(b.nome));

    body.innerHTML = `
      <div class="secao-criar">
        <h3>Adicionar colaborador</h3>
        <div class="field"><label>Nome</label><input type="text" id="colab-nome" placeholder="Nome completo"></div>
        <div class="field"><label>Cargo</label><input type="text" id="colab-cargo" placeholder="Ex: Professor de Matemática"></div>
        <div class="field"><label>E-mail (opcional — deixe vazio se não terá acesso)</label><input type="email" id="colab-email" placeholder="email@escola.edu.br"></div>
        <div class="field field--check">
          <label><input type="checkbox" id="colab-tutor"> É tutor</label>
          <label><input type="checkbox" id="colab-professor"> É professor (acesso ao portal)</label>
        </div>
        <button class="btn btn-primary" onclick="salvarColaborador()">Adicionar</button>
      </div>
      ${htmlImportarColaboradores()}
      <hr class="divider">
      <h3 style="margin-bottom:16px">Colaboradores cadastrados</h3>
      <div class="lista-itens">
        ${colaboradores.length === 0 ? '<p class="vazio">Nenhum colaborador cadastrado.</p>' :
          colaboradores.map(c => `
            <div class="item-card">
              <h3>${c.nome}</h3>
              <p>
                <span class="tag ${c.is_tutor ? '' : 'tag--off'}">${c.is_tutor ? 'Tutor' : 'Não é tutor'}</span>
                ${c.is_professor ? '<span class="tag">Professor</span>' : ''}
              </p>
              <p class="vagas-info">${c.cargo} ${c.email ? `· ${c.email}` : '· sem acesso ao portal'}</p>
              <div class="item-card__acoes">
                <button class="btn btn-outline btn--sm" onclick="alternarTutor('${c.id}', ${!c.is_tutor})">
                  ${c.is_tutor ? 'Remover de tutor' : 'Tornar tutor'}
                </button>
              </div>
            </div>`).join('')}
      </div>`;
  } catch {
    body.innerHTML = '<div class="alert alert--erro">Erro ao carregar colaboradores.</div>';
  }
}

async function salvarColaborador() {
  const nome = document.getElementById('colab-nome').value.trim();
  const cargo = document.getElementById('colab-cargo').value.trim();
  const email = document.getElementById('colab-email').value.trim();
  const isTutor = document.getElementById('colab-tutor').checked;
  const isProfessor = document.getElementById('colab-professor').checked;

  if (!nome || !cargo) { mostrarToast('Preencha nome e cargo.', 'erro'); return; }

  try {
    await criarColaborador(nome, cargo, email || null, isTutor, isProfessor, false);
    mostrarToast(isTutor ? 'Tutor adicionado!' : 'Colaborador adicionado (não marcado como tutor).');
    renderTutores();
  } catch (e) {
    console.error('Erro ao salvar colaborador:', e);
    mostrarToast(/unique|duplicate/i.test(e.message || '') ? 'E-mail já cadastrado.' : 'Erro ao salvar.', 'erro');
  }
}

async function alternarTutor(id, tornarTutor) {
  try {
    await atualizarColaborador(id, { is_tutor: tornarTutor });
    mostrarToast(tornarTutor ? 'Agora é tutor.' : 'Removido dos tutores.');
    renderTutores();
  } catch (e) {
    console.error('Erro ao atualizar colaborador:', e);
    mostrarToast('Erro ao atualizar.', 'erro');
  }
}

// =============================================
// ELETIVAS — APROVAÇÃO
// =============================================

async function renderEletivas() {
  const body = document.getElementById('modal-body');
  try {
    const { data, error } = await db
      .from('eletivas')
      .select('*, colaboradores(nome)')
      .eq('ano_letivo', ANO)
      .order('status')
      .order('titulo');

    if (error) throw error;

    if (!data.length) {
      body.innerHTML = '<p class="vazio">Nenhuma eletiva cadastrada para este ano.</p>';
      return;
    }

    const statusLabel = { pendente: '⏳ Pendente', aprovada: '✅ Aprovada', reprovada: '❌ Reprovada' };

    body.innerHTML = `
      <div class="lista-itens">
        ${data.map(e => `
          <div class="item-card">
            <h3>${e.titulo} <span class="tag">${statusLabel[e.status]}</span></h3>
            ${e.descricao ? `<p>${e.descricao}</p>` : ''}
            <p class="vagas-info">Prof. ${e.colaboradores?.nome || '—'}</p>
            ${e.status === 'pendente' ? `
              <div class="btn-group">
                <button class="btn btn-success" onclick="statusEletiva('${e.id}', 'aprovada')">Aprovar</button>
                <button class="btn btn-outline" onclick="statusEletiva('${e.id}', 'reprovada')">Reprovar</button>
              </div>` : ''}
          </div>`).join('')}
      </div>`;
  } catch {
    body.innerHTML = '<div class="alert alert--erro">Erro ao carregar eletivas.</div>';
  }
}

async function statusEletiva(id, status) {
  try {
    await atualizarStatusEletiva(id, status);
    mostrarToast(`Eletiva ${status === 'aprovada' ? 'aprovada' : 'reprovada'}!`);
    renderEletivas();
  } catch {
    mostrarToast('Erro ao atualizar status.', 'erro');
  }
}

// =============================================
// CLUBINHOS — APROVAÇÃO
// =============================================

async function renderClubbinhos() {
  const body = document.getElementById('modal-body');
  try {
    const { data, error } = await db
      .from('clubinhos')
      .select('*, alunos(nome)')
      .eq('ano_letivo', ANO)
      .order('status')
      .order('nome');

    if (error) throw error;

    if (!data.length) {
      body.innerHTML = '<p class="vazio">Nenhum clubinho cadastrado para este ano.</p>';
      return;
    }

    const statusLabel = { pendente: '⏳ Pendente', aprovado: '✅ Aprovado', reprovado: '❌ Reprovado' };

    body.innerHTML = `
      <div class="lista-itens">
        ${data.map(c => `
          <div class="item-card">
            <h3>${c.nome} <span class="tag">${statusLabel[c.status]}</span></h3>
            ${c.descricao ? `<p>${c.descricao}</p>` : ''}
            <p class="vagas-info">Líder: ${c.alunos?.nome || '—'} · Válido até ${formatarData(c.validade_ate)}</p>
            ${c.status === 'pendente' ? `
              <div class="btn-group">
                <button class="btn btn-success" onclick="statusClubinho('${c.id}', 'aprovado')">Aprovar</button>
                <button class="btn btn-outline" onclick="statusClubinho('${c.id}', 'reprovado')">Reprovar</button>
              </div>` : ''}
          </div>`).join('')}
      </div>`;
  } catch {
    body.innerHTML = '<div class="alert alert--erro">Erro ao carregar clubinhos.</div>';
  }
}

async function statusClubinho(id, status) {
  try {
    await atualizarStatusClubinho(id, status);
    mostrarToast(`Clubinho ${status === 'aprovado' ? 'aprovado' : 'reprovado'}!`);
    renderClubbinhos();
  } catch {
    mostrarToast('Erro ao atualizar status.', 'erro');
  }
}

// =============================================
// PERÍODOS E VAGAS
// =============================================

function renderPeriodos() {
  const body = document.getElementById('modal-body');
  const t = CONFIGS.tutoria || {};
  const e = CONFIGS.eletiva || {};
  const c = CONFIGS.clubinho || {};

  const hoje = new Date();
  const ano  = hoje.getFullYear();
  const mes  = String(hoje.getMonth() + 1).padStart(2, '0');
  const INI  = `${ano}-${mes}-01`;
  const FIM  = `${ano}-${mes}-${new Date(ano, hoje.getMonth() + 1, 0).getDate()}`;

  const range = (iniId, fimId, iniVal, fimVal) => `
    <div class="cfg-periodo__range">
      <div class="cfg-periodo__field">
        <label>Início</label>
        <input type="date" id="${iniId}" value="${iniVal || INI}">
      </div>
      <div class="cfg-periodo__sep">→</div>
      <div class="cfg-periodo__field">
        <label>Fim</label>
        <input type="date" id="${fimId}" value="${fimVal || FIM}">
      </div>
    </div>`;

  body.innerHTML = `
    <div class="cfg-form">

      <!-- TUTORIA -->
      <div class="cfg-card cfg-card--blue">
        <div class="cfg-card__header"><span>📖</span> Tutoria</div>
        <div class="cfg-card__body">
          <div class="cfg-vagas">
            <div class="cfg-vagas__item">
              <label>Vagas por tutor</label>
              <input type="number" id="t-vagas" value="${t.vagas_por_tutor || 5}" min="1">
            </div>
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">📅 Inscrições</div>
            ${range('t-ins-ini', 't-ins-fim', t.data_inscricao_inicio, t.data_inscricao_fim)}
          </div>
        </div>
      </div>

      <!-- ELETIVAS -->
      <div class="cfg-card cfg-card--purple">
        <div class="cfg-card__header"><span>💡</span> Eletivas</div>
        <div class="cfg-card__body">
          <div class="cfg-vagas">
            <div class="cfg-vagas__item">
              <label>Vagas por eletiva</label>
              <input type="number" id="e-vagas" value="${e.vagas_por_eletiva || 10}" min="1">
            </div>
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">✏️ Criação de propostas</div>
            ${range('e-cri-ini', 'e-cri-fim', e.data_criacao_inicio, e.data_criacao_fim)}
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">✅ Aprovação</div>
            ${range('e-apr-ini', 'e-apr-fim', e.data_aprovacao_inicio, e.data_aprovacao_fim)}
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">📅 Inscrições</div>
            ${range('e-ins-ini', 'e-ins-fim', e.data_inscricao_inicio, e.data_inscricao_fim)}
          </div>
        </div>
      </div>

      <!-- CLUBINHOS -->
      <div class="cfg-card cfg-card--green">
        <div class="cfg-card__header"><span>🤝</span> Clubinhos</div>
        <div class="cfg-card__body">
          <div class="cfg-vagas">
            <div class="cfg-vagas__item">
              <label>Vagas por clubinho</label>
              <input type="number" id="c-vagas" value="${c.vagas_por_clubinho || 10}" min="1">
            </div>
            <div class="cfg-vagas__item">
              <label>Duração</label>
              <input type="number" id="c-dur" value="${c.duracao_meses || 6}" min="1">
              <span class="cfg-unit">meses</span>
            </div>
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">✏️ Criação de clubinhos</div>
            ${range('c-cri-ini', 'c-cri-fim', c.data_criacao_inicio, c.data_criacao_fim)}
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">✅ Aprovação</div>
            ${range('c-apr-ini', 'c-apr-fim', c.data_aprovacao_inicio, c.data_aprovacao_fim)}
          </div>
          <div class="cfg-periodo">
            <div class="cfg-periodo__tag">📅 Inscrições</div>
            ${range('c-ins-ini', 'c-ins-fim', c.data_inscricao_inicio, c.data_inscricao_fim)}
          </div>
        </div>
      </div>

      <div class="cfg-save">
        <button class="btn btn-primary" onclick="salvarPeriodos()">💾 Salvar configurações</button>
      </div>

    </div>`;
}

// Retorna a primeira mensagem de erro encontrada, ou null se tudo estiver válido
function validarPeriodos(v) {
  const periodos = [
    ['t-ins-ini', 't-ins-fim', 'Tutoria · Inscrições'],
    ['e-cri-ini', 'e-cri-fim', 'Eletivas · Criação'],
    ['e-apr-ini', 'e-apr-fim', 'Eletivas · Aprovação'],
    ['e-ins-ini', 'e-ins-fim', 'Eletivas · Inscrições'],
    ['c-cri-ini', 'c-cri-fim', 'Clubinhos · Criação'],
    ['c-apr-ini', 'c-apr-fim', 'Clubinhos · Aprovação'],
    ['c-ins-ini', 'c-ins-fim', 'Clubinhos · Inscrições'],
  ];
  for (const [ini, fim, nome] of periodos) {
    if (!v(ini) || !v(fim)) return `${nome}: preencha as datas de início e fim.`;
    if (v(fim) < v(ini)) return `${nome}: a data de fim é anterior à de início.`;
  }

  const numeros = [
    ['t-vagas', 'Vagas por tutor'],
    ['e-vagas', 'Vagas por eletiva'],
    ['c-vagas', 'Vagas por clubinho'],
    ['c-dur', 'Duração do clubinho'],
  ];
  for (const [id, nome] of numeros) {
    const n = Number(v(id));
    if (!Number.isInteger(n) || n < 1) return `${nome}: informe um número inteiro maior que zero.`;
  }
  return null;
}

async function salvarPeriodos() {
  const v = id => document.getElementById(id).value;

  const erro = validarPeriodos(v);
  if (erro) { mostrarToast(erro, 'erro'); return; }

  try {
    console.log('💾 Iniciando salvamento de configurações...');
    
    await Promise.all([
      salvarConfig('tutoria_config', {
        ano_letivo: ANO,
        vagas_por_tutor: parseInt(v('t-vagas')),
        data_criacao_inicio: v('t-ins-ini'),   // tutoria não tem criação separada — usa mesmo período
        data_criacao_fim: v('t-ins-fim'),
        data_inscricao_inicio: v('t-ins-ini'),
        data_inscricao_fim: v('t-ins-fim'),
      }),
      salvarConfig('eletiva_config', {
        ano_letivo: ANO,
        vagas_por_eletiva: parseInt(v('e-vagas')),
        data_criacao_inicio: v('e-cri-ini'),
        data_criacao_fim: v('e-cri-fim'),
        data_aprovacao_inicio: v('e-apr-ini'),
        data_aprovacao_fim: v('e-apr-fim'),
        data_inscricao_inicio: v('e-ins-ini'),
        data_inscricao_fim: v('e-ins-fim'),
      }),
      salvarConfig('clubinho_config', {
        ano_letivo: ANO,
        vagas_por_clubinho: parseInt(v('c-vagas')),
        duracao_meses: parseInt(v('c-dur')),
        data_criacao_inicio: v('c-cri-ini'),
        data_criacao_fim: v('c-cri-fim'),
        data_aprovacao_inicio: v('c-apr-ini'),
        data_aprovacao_fim: v('c-apr-fim'),
        data_inscricao_inicio: v('c-ins-ini'),
        data_inscricao_fim: v('c-ins-fim'),
      }),
    ]);

    CONFIGS = await getConfigs(ANO);
    console.log('✅ Configurações salvas com sucesso!');
    mostrarToast('Configurações salvas!');
  } catch (erro) {
    console.error('❌ Erro ao salvar:', erro);
    mostrarToast(`Erro: ${erro.message || 'Falha ao salvar configurações.'}`, 'erro');
  }
}

// =============================================
// ALUNOS — SÉRIES E IMPORTAÇÃO DE LISTAS
// =============================================
// A coordenação escolhe (ou cadastra) a série, carrega a lista e salva.
// O banco cria a conta de cada aluno; depois disso o nome da série fica travado.

const IMPORTACAO = { series: [], linhas: [], resultado: null };
const EXEMPLO_SERIE = 'Ex.: 2°Série JD, 2ºAno JD ou 2°B';

function esc(texto) {
  const mapa = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(texto ?? '').replace(/[&<>"']/g, c => mapa[c]);
}

const plural = (n, um, varios) => (n === 1 ? um : varios);

function validarNomeSerie(nome, ignorar = null) {
  if (!nome) return 'Digite o nome da série.';
  if (nome.length > 30) return 'Use no máximo 30 caracteres.';
  if (!/^\d/.test(nome)) return 'Comece pelo número do ano, como 2°Série JD, 2ºAno JD ou 2°B.';
  if (IMPORTACAO.series.some(s => s !== ignorar && s.nome.toLowerCase() === nome.toLowerCase())) return 'Já existe uma série com esse nome.';
  return null;
}

async function renderAlunos() {
  const body = document.getElementById('modal-body');
  IMPORTACAO.linhas = [];
  IMPORTACAO.resultado = null;
  body.innerHTML = `
    <div class="importacao">
      <section>
        <h3 class="secao-titulo">1. Série</h3>
        <div class="field">
          <label for="imp-serie">Série da lista</label>
          <select id="imp-serie" onchange="mostrarInfoSerie()"></select>
        </div>
        <div id="imp-serie-info"></div>
        <details class="importacao__nova" id="imp-nova">
          <summary>Cadastrar nova série</summary>
          <div class="importacao__linha">
            <div class="field">
              <label for="imp-serie-nova">Nome da série</label>
              <input type="text" id="imp-serie-nova" maxlength="30" placeholder="${EXEMPLO_SERIE}">
            </div>
            <button class="btn btn-outline btn--sm" type="button" onclick="salvarNovaSerie()">Cadastrar série</button>
          </div>
        </details>
      </section>
      <hr class="divider">
      <section>
        <h3 class="secao-titulo">2. Lista de alunos</h3>
        <p class="vagas-info">Uma linha por aluno, com o nome completo e o e-mail separados por ponto e vírgula, vírgula ou tabulação. Um arquivo .csv salvo no Excel funciona.</p>
        <div class="field">
          <label for="imp-arquivo">Arquivo (.csv ou .txt)</label>
          <input type="file" id="imp-arquivo" accept=".csv,.txt,text/csv,text/plain" onchange="lerArquivoAlunos(this)">
        </div>
        <div class="field">
          <label for="imp-texto">Ou cole a lista aqui</label>
          <textarea id="imp-texto" rows="6" placeholder="Ana Souza; ana.souza@escola.com&#10;Bruno Lima; bruno.lima@escola.com" oninput="analisarListaAlunos()"></textarea>
        </div>
        <div id="imp-previa"></div>
      </section>
      <div id="imp-acao"></div>
      <div id="imp-resultado"></div>
    </div>`;
  await carregarSeries();
}

async function carregarSeries(selecionar) {
  const select = document.getElementById('imp-serie');
  if (!select) return;
  const atual = selecionar ?? select.value;
  try {
    IMPORTACAO.series = await getSeries();
  } catch (e) {
    console.error('Erro ao carregar séries:', e);
    document.getElementById('imp-serie-info').innerHTML =
      '<div class="alert alert--erro">Não foi possível carregar as séries. Confira se o script dados/atualizacao_supabase.sql foi aplicado no Supabase.</div>';
    atualizarBotaoImportar();
    return;
  }
  select.innerHTML = `<option value="">${IMPORTACAO.series.length ? 'Selecione a série' : 'Nenhuma série cadastrada'}</option>` +
    IMPORTACAO.series.map(s => `<option value="${esc(s.nome)}">${esc(s.nome)} — ${s.alunos} ${plural(s.alunos, 'aluno', 'alunos')}</option>`).join('');
  if (IMPORTACAO.series.some(s => s.nome === atual)) select.value = atual;
  if (!IMPORTACAO.series.length) document.getElementById('imp-nova').open = true;
  mostrarInfoSerie();
}

function serieSelecionada() {
  const nome = document.getElementById('imp-serie')?.value;
  return IMPORTACAO.series.find(s => s.nome === nome) || null;
}

function mostrarInfoSerie() {
  const info = document.getElementById('imp-serie-info');
  const serie = serieSelecionada();
  if (!serie) {
    info.innerHTML = IMPORTACAO.series.length ? '' : '<p class="vagas-info">Cadastre a série antes de carregar a lista.</p>';
  } else if (serie.alunos > 0) {
    info.innerHTML = `<p class="importacao__aviso">🔒 Esta série já tem ${serie.alunos} ${plural(serie.alunos, 'aluno', 'alunos')}. O nome não pode mais ser alterado.</p>`;
  } else {
    info.innerHTML = `
      <p class="importacao__aviso importacao__aviso--aberto">Ainda sem alunos: o nome pode ser corrigido. Depois de salvar a lista, ele fica travado.</p>
      <div class="importacao__linha">
        <div class="field">
          <label for="imp-serie-renomear">Corrigir nome</label>
          <input type="text" id="imp-serie-renomear" maxlength="30" value="${esc(serie.nome)}" placeholder="${EXEMPLO_SERIE}">
        </div>
        <button class="btn btn-outline btn--sm" type="button" onclick="salvarNomeSerie()">Salvar nome</button>
      </div>`;
  }
  atualizarBotaoImportar();
}

async function salvarNovaSerie() {
  const campo = document.getElementById('imp-serie-nova');
  const nome = campo.value.trim().replace(/\s+/g, ' ');
  const erro = validarNomeSerie(nome);
  if (erro) { mostrarToast(erro, 'erro'); campo.focus(); return; }
  try {
    await criarSerie(nome);
    campo.value = '';
    document.getElementById('imp-nova').open = false;
    mostrarToast(`Série ${nome} cadastrada.`);
    await carregarSeries(nome);
  } catch (e) {
    console.error('Erro ao cadastrar série:', e);
    mostrarToast(/duplicate|unique/i.test(e.message || '') ? 'Já existe uma série com esse nome.' : 'Erro ao cadastrar a série.', 'erro');
  }
}

async function salvarNomeSerie() {
  const serie = serieSelecionada();
  if (!serie) return;
  const nome = document.getElementById('imp-serie-renomear').value.trim().replace(/\s+/g, ' ');
  if (nome === serie.nome) return;
  const erro = validarNomeSerie(nome, serie);
  if (erro) { mostrarToast(erro, 'erro'); return; }
  try {
    await renomearSerie(serie.nome, nome);
    mostrarToast('Nome da série atualizado.');
    await carregarSeries(nome);
  } catch (e) {
    console.error('Erro ao renomear série:', e);
    const msg = /foreign key|violates/i.test(e.message || '') ? 'Esta série já tem alunos: o nome não pode mais ser alterado.'
      : /duplicate|unique/i.test(e.message || '') ? 'Já existe uma série com esse nome.' : 'Erro ao alterar o nome.';
    mostrarToast(msg, 'erro');
    await carregarSeries();
  }
}

// Lê o arquivo como UTF-8; se vier com caracteres quebrados (CSV do Excel), relê como Windows-1252.
async function lerArquivoAlunos(input) {
  const arquivo = input.files[0];
  if (!arquivo) return;
  if (arquivo.size > 1024 * 1024) { mostrarToast('Arquivo grande demais (máximo 1 MB).', 'erro'); input.value = ''; return; }
  const bytes = await arquivo.arrayBuffer();
  let texto = new TextDecoder('utf-8').decode(bytes);
  if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(bytes);
  document.getElementById('imp-texto').value = texto.replace(/^﻿/, '');
  analisarListaAlunos();
}

function analisarListaAlunos() {
  const texto = document.getElementById('imp-texto').value;
  const vistos = new Set();
  IMPORTACAO.linhas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((linha, i) => {
    const campos = linha.split(/[;\t,]/).map(c => c.trim().replace(/^"|"$/g, '').trim()).filter(Boolean);
    const email = (campos.find(c => c.includes('@')) || '').toLowerCase();
    const nome = (campos.find(c => !c.includes('@')) || '').replace(/\s+/g, ' ');
    if (!email && i === 0 && /nome|e-?mail/i.test(linha)) return null; // cabeçalho
    let problema = null;
    if (!nome) problema = 'sem nome';
    else if (!email) problema = 'sem e-mail';
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problema = 'e-mail inválido';
    else if (vistos.has(email)) problema = 'repetido na lista';
    vistos.add(email);
    return { nome, email, problema };
  }).filter(Boolean);

  const validas = IMPORTACAO.linhas.filter(l => !l.problema);
  const comProblema = IMPORTACAO.linhas.filter(l => l.problema);
  const avisoProblema = comProblema.length
    ? ` · <span class="falta">${comProblema.length} ${plural(comProblema.length, 'linha com problema não será enviada', 'linhas com problema não serão enviadas')}</span>`
    : '';
  document.getElementById('imp-previa').innerHTML = !IMPORTACAO.linhas.length ? '' : `
    <p class="importacao__resumo"><strong>${validas.length}</strong> ${plural(validas.length, 'aluno pronto', 'alunos prontos')} para cadastrar${avisoProblema}</p>
    <div class="relatorio__grupo importacao__tabela">
      <table class="relatorio__tabela">
        <thead><tr><th>Nome</th><th>E-mail</th><th></th></tr></thead>
        <tbody>${[...comProblema, ...validas].map(l => `
          <tr><td>${esc(l.nome) || '—'}</td><td>${esc(l.email) || '—'}</td><td>${l.problema ? `<span class="falta">${l.problema}</span>` : 'ok'}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  atualizarBotaoImportar();
}

function atualizarBotaoImportar() {
  const acao = document.getElementById('imp-acao');
  if (!acao) return;
  const serie = serieSelecionada();
  const total = IMPORTACAO.linhas.filter(l => !l.problema).length;
  const falta = !serie ? 'Selecione a série' : !total ? 'Carregue a lista de alunos'
    : total > 500 ? 'Envie no máximo 500 alunos por vez' : null;
  acao.innerHTML = `
    <hr class="divider">
    ${!falta && serie.alunos === 0 ? '<p class="importacao__aviso">Ao salvar, o nome da série fica travado e cada aluno recebe uma conta de acesso.</p>' : ''}
    <button class="btn btn-primary" type="button" id="imp-salvar" onclick="salvarListaAlunos()" ${falta ? 'disabled' : ''}>
      ${falta || `Salvar ${total} ${plural(total, 'aluno', 'alunos')} em ${esc(serie.nome)}`}
    </button>`;
}

async function salvarListaAlunos() {
  const serie = serieSelecionada();
  const alunos = IMPORTACAO.linhas.filter(l => !l.problema).map(({ nome, email }) => ({ nome, email }));
  if (!serie || !alunos.length) return;
  const botao = document.getElementById('imp-salvar');
  botao.disabled = true;
  botao.textContent = 'Salvando...';
  try {
    const resultado = await cadastrarAlunos(serie.nome, alunos);
    document.getElementById('imp-texto').value = '';
    document.getElementById('imp-arquivo').value = '';
    analisarListaAlunos();
    await carregarSeries(serie.nome);
    mostrarResultadoImportacao(serie.nome, resultado);
  } catch (e) {
    console.error('Erro ao cadastrar alunos:', e);
    mostrarToast(`Erro ao cadastrar: ${e.message || 'falha no servidor.'}`, 'erro');
    atualizarBotaoImportar();
  }
}

function mostrarResultadoImportacao(serie, resultado) {
  IMPORTACAO.resultado = { serie, linhas: resultado };
  const novos = resultado.filter(r => r.situacao.startsWith('cadastrado')).length;
  const ignorados = resultado.length - novos;
  const avisoIgnorados = ignorados
    ? ` ${ignorados} ${plural(ignorados, 'não foi cadastrado', 'não foram cadastrados')} (veja a situação abaixo).`
    : '';
  const area = document.getElementById('imp-resultado');
  area.innerHTML = `
    <div class="alert alert--info importacao__fim">
      <strong>${novos} ${plural(novos, 'aluno cadastrado', 'alunos cadastrados')} em ${esc(serie)}.</strong>${avisoIgnorados}
      <br>Baixe os logins e senhas agora: as senhas iniciais não aparecem de novo.
    </div>
    <button class="btn btn-outline btn--sm" type="button" onclick="baixarLoginsImportados()">Baixar logins e senhas (.csv)</button>
    <div class="relatorio__grupo importacao__tabela">
      <table class="relatorio__tabela">
        <thead><tr><th>Nome</th><th>Login</th><th>Senha inicial</th><th>Situação</th></tr></thead>
        <tbody>${resultado.map(r => `
          <tr><td>${esc(r.aluno_nome)}</td><td>${esc(r.login)}</td><td>${esc(r.senha_inicial) || '—'}</td>
          <td>${r.situacao.startsWith('cadastrado') ? esc(r.situacao) : `<span class="falta">${esc(r.situacao)}</span>`}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  area.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function baixarLoginsImportados() {
  const { serie, linhas } = IMPORTACAO.resultado || {};
  if (!linhas) return;
  const campo = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [['Nome', 'Login', 'Senha inicial', 'Situação'], ...linhas.map(r => [r.aluno_nome, r.login, r.senha_inicial || '', r.situacao])]
    .map(l => l.map(campo).join(';')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `logins-${serie.replace(/[^\w-]+/g, '_')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// =============================================
// TUTORES — IMPORTAÇÃO DE LISTA
// =============================================
// Uma linha por pessoa: nome; cargo; e-mail (cargo e e-mail são opcionais).
// Quem já está cadastrado (mesmo e-mail ou, sem e-mail, mesmo nome) é ignorado.

const IMPORT_COLAB = { existentes: [], linhas: [] };

function htmlImportarColaboradores() {
  return `
    <details class="importacao importacao__nova" id="colab-import">
      <summary>Importar lista de colaboradores</summary>
      <p class="vagas-info">Uma linha por pessoa: nome, cargo e e-mail, separados por ponto e vírgula, vírgula ou tabulação. Cargo e e-mail são opcionais. Um relatório salvo como .csv no Excel funciona.</p>
      <div class="field">
        <label for="colab-arquivo">Arquivo (.csv ou .txt)</label>
        <input type="file" id="colab-arquivo" accept=".csv,.txt,text/csv,text/plain" onchange="lerArquivoColaboradores(this)">
      </div>
      <div class="field">
        <label for="colab-texto">Ou cole a lista aqui</label>
        <textarea id="colab-texto" rows="5" placeholder="Maria Souza; Professora de Matemática; maria.souza@escola.edu.br&#10;João Lima; Professor de História" oninput="analisarListaColaboradores()"></textarea>
      </div>
      <div class="field">
        <label for="colab-cargo-padrao">Cargo para quem estiver sem cargo na lista</label>
        <input type="text" id="colab-cargo-padrao" value="Professor(a)" oninput="analisarListaColaboradores()">
      </div>
      <div class="field field--check">
        <label><input type="checkbox" id="colab-import-tutor" checked onchange="analisarListaColaboradores()"> Todos são tutores</label>
        <label><input type="checkbox" id="colab-import-professor" onchange="analisarListaColaboradores()"> Todos são professores (acesso ao portal)</label>
      </div>
      <div id="colab-previa"></div>
      <div id="colab-acao"></div>
    </details>`;
}

async function lerArquivoColaboradores(input) {
  const arquivo = input.files[0];
  if (!arquivo) return;
  if (arquivo.size > 1024 * 1024) { mostrarToast('Arquivo grande demais (máximo 1 MB).', 'erro'); input.value = ''; return; }
  const bytes = await arquivo.arrayBuffer();
  let texto = new TextDecoder('utf-8').decode(bytes);
  if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(bytes);
  document.getElementById('colab-texto').value = texto.replace(/^﻿/, '');
  analisarListaColaboradores();
}

function analisarListaColaboradores() {
  const texto = document.getElementById('colab-texto').value;
  const cargoPadrao = document.getElementById('colab-cargo-padrao').value.trim();
  const normalizar = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const emailsCadastrados = new Set(IMPORT_COLAB.existentes.filter(c => c.email).map(c => c.email.toLowerCase()));
  const nomesCadastrados = new Set(IMPORT_COLAB.existentes.map(c => normalizar(c.nome)));
  const vistos = new Set();

  IMPORT_COLAB.linhas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((linha, i) => {
    const campos = linha.split(/[;\t,]/).map(c => c.trim().replace(/^"|"$/g, '').trim()).filter(Boolean);
    const email = (campos.find(c => c.includes('@')) || '').toLowerCase();
    const outros = campos.filter(c => !c.includes('@'));
    const nome = (outros[0] || '').replace(/\s+/g, ' ');
    const cargo = (outros[1] || cargoPadrao).replace(/\s+/g, ' ');
    if (i === 0 && !email && /^nome\b/i.test(nome)) return null; // cabeçalho
    const chave = email || normalizar(nome);
    let problema = null;
    if (!nome) problema = 'sem nome';
    else if (!cargo) problema = 'sem cargo';
    else if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problema = 'e-mail inválido';
    else if (vistos.has(chave)) problema = 'repetido na lista';
    else if (email ? emailsCadastrados.has(email) : nomesCadastrados.has(chave)) problema = 'já cadastrado';
    vistos.add(chave);
    return { nome, cargo, email, problema };
  }).filter(Boolean);

  const validas = IMPORT_COLAB.linhas.filter(l => !l.problema);
  const comProblema = IMPORT_COLAB.linhas.filter(l => l.problema);
  const avisoProblema = comProblema.length
    ? ` · <span class="falta">${comProblema.length} ${plural(comProblema.length, 'linha não será enviada', 'linhas não serão enviadas')}</span>`
    : '';
  document.getElementById('colab-previa').innerHTML = !IMPORT_COLAB.linhas.length ? '' : `
    <p class="importacao__resumo"><strong>${validas.length}</strong> ${plural(validas.length, 'pessoa pronta', 'pessoas prontas')} para cadastrar${avisoProblema}</p>
    <div class="relatorio__grupo importacao__tabela">
      <table class="relatorio__tabela">
        <thead><tr><th>Nome</th><th>Cargo</th><th>E-mail</th><th></th></tr></thead>
        <tbody>${[...comProblema, ...validas].map(l => `
          <tr><td>${esc(l.nome) || '—'}</td><td>${esc(l.cargo) || '—'}</td><td>${esc(l.email) || 'sem acesso'}</td>
          <td>${l.problema ? `<span class="falta">${l.problema}</span>` : 'ok'}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  const total = validas.length;
  const falta = !total ? 'Carregue a lista' : total > 500 ? 'Envie no máximo 500 pessoas por vez' : null;
  document.getElementById('colab-acao').innerHTML = `
    <button class="btn btn-primary" type="button" id="colab-import-salvar" onclick="salvarListaColaboradores()" ${falta ? 'disabled' : ''}>
      ${falta || `Cadastrar ${total} ${plural(total, 'pessoa', 'pessoas')}`}
    </button>`;
}

async function salvarListaColaboradores() {
  const isTutor = document.getElementById('colab-import-tutor').checked;
  const isProfessor = document.getElementById('colab-import-professor').checked;
  const lista = IMPORT_COLAB.linhas.filter(l => !l.problema).map(l => ({
    nome: l.nome, cargo: l.cargo, email: l.email || null,
    is_tutor: isTutor, is_professor: isProfessor, is_coordenador: false,
  }));
  if (!lista.length) return;
  const botao = document.getElementById('colab-import-salvar');
  botao.disabled = true;
  botao.textContent = 'Cadastrando...';
  try {
    await criarColaboradores(lista);
    mostrarToast(`${lista.length} ${plural(lista.length, 'pessoa cadastrada', 'pessoas cadastradas')}.`);
    renderTutores();
  } catch (e) {
    console.error('Erro ao importar colaboradores:', e);
    mostrarToast(/unique|duplicate/i.test(e.message || '')
      ? 'Algum e-mail da lista já está cadastrado. Nada foi salvo; recarregue a tela e tente de novo.'
      : `Erro ao cadastrar: ${e.message || 'falha no servidor.'} Nada foi salvo.`, 'erro');
    analisarListaColaboradores();
  }
}

init();