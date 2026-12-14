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
    provas: 'Provas',
    tutores: 'Gerenciar Tutores',
    eletivas: 'Aprovar Eletivas',
    clubinhos: 'Aprovar Clubinhos',
    periodos: 'Períodos e Vagas',
    relatorios: 'Relatórios',
  };
  document.getElementById('modal-title').textContent = titulos[tipo];

  if (tipo === 'alunos') renderAlunos();
  else if (tipo === 'provas') renderProvas();
  else if (tipo === 'tutores') renderTutores();
  else if (tipo === 'eletivas') renderEletivas();
  else if (tipo === 'clubinhos') renderClubbinhos();
  else if (tipo === 'periodos') renderPeriodos();
  else if (tipo === 'relatorios') renderRelatorio(['geral', 'eletivas', 'clubinhos', 'tutoria'], 'geral', ANO);
}

function fecharModal() {
  // Prova em edição com alterações não salvas (provas-coordenacao.js)
  if (typeof provaTemAlteracoes === 'function' && provaTemAlteracoes()
      && !confirm('Fechar sem salvar? As alterações nesta prova serão perdidas.')) return;
  if (typeof PROVA !== 'undefined') PROVA = null;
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
// A coordenação carrega uma lista com nome e série de cada aluno e salva.
// Um e-mail que venha na lista (o institucional, por exemplo) é ignorado: o banco
// gera o e-mail padrão aluno.<primeiro nome>@<domínio>, cria a série se faltar
// e a conta de cada aluno. Depois disso o nome da série fica travado.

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
        <h3 class="secao-titulo">1. Relatório de alunos</h3>
        <p class="vagas-info">Envie a listagem de alunos em PDF (a do Portal do Docente, por exemplo): o sistema lê o nome de cada aluno e a série.
          Também funciona um .csv do Excel com nome e série. Depois você confere e corrige a lista antes de salvar.</p>
        <div class="field">
          <label for="imp-arquivo">Arquivo (.pdf, .csv ou .txt)</label>
          <input type="file" id="imp-arquivo" accept=".pdf,.csv,.txt,application/pdf,text/csv,text/plain" onchange="lerArquivoAlunos(this)">
        </div>
        <div id="imp-leitura"></div>
        <details class="importacao__nova">
          <summary>Ou cole a lista</summary>
          <div class="field">
            <label for="imp-texto">Uma linha por aluno: nome e série, separados por ponto e vírgula, vírgula ou tabulação</label>
            <textarea id="imp-texto" rows="6" placeholder="Laís Souza; 2°B&#10;Bruno Lima; 2°B; bruno.lima@escola.com"></textarea>
          </div>
          <button class="btn btn-outline btn--sm" type="button" onclick="carregarTextoColado()">Carregar lista colada</button>
        </details>
        <details class="importacao__nova">
          <summary>Série padrão e cadastro de séries</summary>
          <p class="vagas-info">A série padrão vale para os alunos que ficarem sem série na lista. Séries que ainda não existem são criadas ao salvar.</p>
          <div class="field">
            <label for="imp-serie">Série padrão</label>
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
        </details>
      </section>
      <section id="imp-previa"></section>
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
  select.innerHTML = '<option value="">Nenhuma: cada linha traz a série</option>' +
    IMPORTACAO.series.map(s => `<option value="${esc(s.nome)}">${esc(s.nome)} — ${s.alunos} ${plural(s.alunos, 'aluno', 'alunos')}</option>`).join('');
  if (IMPORTACAO.series.some(s => s.nome === atual)) select.value = atual;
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
    info.innerHTML = '';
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
  renderListaEditavel(); // a série padrão muda a lista (campos de série vazios)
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

// ---------- Leitura da lista (PDF, CSV/TXT ou texto colado) ----------

async function lerArquivoAlunos(input) {
  const arquivo = input.files[0];
  if (!arquivo) return;
  const leitura = document.getElementById('imp-leitura');
  const ehPdf = /\.pdf$/i.test(arquivo.name) || arquivo.type === 'application/pdf';
  if (arquivo.size > (ehPdf ? 10 : 1) * 1024 * 1024) {
    mostrarToast(`Arquivo grande demais (máximo ${ehPdf ? 10 : 1} MB).`, 'erro');
    input.value = '';
    return;
  }
  try {
    if (ehPdf) {
      leitura.innerHTML = '<p class="vagas-info">Lendo o PDF...</p>';
      const { formato, alunos, serie } = await lerAlunosDoPdf(arquivo);
      input.value = ''; // o PDF não fica preso na página: só o nome do arquivo é lembrado
      if (!alunos.length) {
        leitura.innerHTML = '<div class="alert alert--erro">Nenhum aluno encontrado neste PDF. Ele precisa ter texto (não pode ser uma foto ou digitalização). Formatos reconhecidos: a listagem de alunos do Portal do Docente e o Relatório CNS (Cartão SUS) do SIGE.</div>';
        return;
      }
      IMPORTACAO.arquivo = arquivo.name;
      if (formato === 'sige') {
        definirLista(alunos);
        prepararTurmas(alunos);
      } else {
        IMPORTACAO.turmas = [];
        leitura.innerHTML = `<p class="importacao__aviso">${alunos.length} ${plural(alunos.length, 'aluno encontrado', 'alunos encontrados')} em <strong>${esc(arquivo.name)}</strong>${serie
          ? `. Série lida no relatório: <strong>${esc(serie)}</strong>. Para usar outro nome de série, use "Mudar a série de todos" abaixo.`
          : '. A série não foi encontrada no relatório: preencha abaixo.'}</p>`;
        definirLista(alunos);
      }
    } else {
      const bytes = await arquivo.arrayBuffer();
      let texto = new TextDecoder('utf-8').decode(bytes);
      if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(bytes); // CSV do Excel
      const linhas = textoParaLinhas(texto.replace(/^﻿/, ''));
      leitura.innerHTML = `<p class="importacao__aviso">${linhas.length} ${plural(linhas.length, 'linha lida', 'linhas lidas')} de <strong>${esc(arquivo.name)}</strong>.</p>`;
      definirLista(linhas);
    }
  } catch (e) {
    console.error('Erro ao ler o arquivo:', e);
    leitura.innerHTML = `<div class="alert alert--erro">Não foi possível ler o arquivo: ${esc(e.message || 'formato não reconhecido.')}</div>`;
  }
}

function carregarTextoColado() {
  const linhas = textoParaLinhas(document.getElementById('imp-texto').value);
  if (!linhas.length) { mostrarToast('Cole a lista antes de carregar.', 'erro'); return; }
  document.getElementById('imp-leitura').innerHTML = '';
  definirLista(linhas);
}

// ---------- Turmas do relatório do SIGE ----------
// O relatório traz a escola inteira: a coordenação escolhe quais turmas cadastrar.
// Desmarcar uma turma tira os alunos dela da lista (guardando as correções feitas); marcar de novo devolve.

function prepararTurmas(alunos) {
  const contagem = new Map();
  alunos.forEach(a => contagem.set(a.turma, (contagem.get(a.turma) || 0) + 1));
  IMPORTACAO.turmas = [...contagem].map(([turma, total]) => ({ turma, total, marcada: true }))
    .sort((a, b) => a.turma.localeCompare(b.turma, 'pt-BR', { numeric: true }));
  IMPORTACAO.guardadas = {};
  renderTurmas();
}

function renderTurmas() {
  const leitura = document.getElementById('imp-leitura');
  const turmas = IMPORTACAO.turmas || [];
  if (!leitura || !turmas.length) return;
  const total = turmas.reduce((s, t) => s + t.total, 0);
  leitura.innerHTML = `
    <p class="importacao__aviso">Relatório do SIGE: <strong>${total} ${plural(total, 'aluno', 'alunos')}</strong> em ${turmas.length} ${plural(turmas.length, 'turma', 'turmas')},
      lidos de <strong>${esc(IMPORTACAO.arquivo || 'arquivo')}</strong>. Desmarque as turmas que não devem ser cadastradas agora.
      Cada turma vira uma série no portal (ex.: 2A → 2ª série A); o nome pode ser mudado na lista abaixo.</p>
    <fieldset class="provas__series importacao__turmas">
      <legend>Turmas a cadastrar (${IMPORTACAO.linhas.length} ${plural(IMPORTACAO.linhas.length, 'aluno', 'alunos')} na lista)</legend>
      ${turmas.map((t, i) => `
        <label class="provas__serie"><input type="checkbox" ${t.marcada ? 'checked' : ''} onchange="aplicarTurmas([${i}], this.checked)">
          ${esc(t.turma)} <span class="vagas-info">(${t.total})</span></label>`).join('')}
      <span class="importacao__turmas-botoes">
        <button class="btn btn-outline btn--sm" type="button" onclick="aplicarTurmas(IMPORTACAO.turmas.map((_, i) => i), true)">Marcar todas</button>
        <button class="btn btn-outline btn--sm" type="button" onclick="aplicarTurmas(IMPORTACAO.turmas.map((_, i) => i), false)">Desmarcar todas</button>
      </span>
    </fieldset>`;
}

function aplicarTurmas(indices, marcada) {
  for (const i of indices) {
    const t = IMPORTACAO.turmas[i];
    if (!t || t.marcada === marcada) continue;
    t.marcada = marcada;
    if (marcada) {
      IMPORTACAO.linhas.push(...(IMPORTACAO.guardadas[t.turma] || []));
      delete IMPORTACAO.guardadas[t.turma];
    } else {
      IMPORTACAO.guardadas[t.turma] = IMPORTACAO.linhas.filter(l => l.turma === t.turma);
      IMPORTACAO.linhas = IMPORTACAO.linhas.filter(l => l.turma !== t.turma);
    }
  }
  IMPORTACAO.linhas.sort((a, b) => a.ordem - b.ordem); // volta à ordem do relatório
  renderTurmas();
  renderListaEditavel();
}

// Cada linha: nome; série (e, se vier, um e-mail, que é ignorado).
// Números longos (matrícula, CPF, telefone) também são ignorados.
function textoParaLinhas(texto) {
  return texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((linha, i) => {
    const campos = linha.split(/[;\t,]/).map(c => c.trim().replace(/^"|"$/g, '').trim())
      .filter(c => c && !c.includes('@') && !/^\d{5,}$/.test(c));
    const nome = (campos[0] || '').replace(/\s+/g, ' ');
    if (i === 0 && /^(nome|aluno|estudante)/i.test(nome)) return null; // cabeçalho
    const serie = (campos.slice(1).find(c => /^\d/.test(c)) || '').replace(/\s+/g, ' ');
    return nome ? { nome: nomeProprio(nome), serie } : null;
  }).filter(Boolean);
}

// "ANA LAURA DE SOUZA" -> "Ana Laura de Souza" (só mexe em nomes todos em maiúsculas)
const PARTICULAS_NOME = new Set(['da', 'das', 'de', 'di', 'do', 'dos', 'du', 'e']);
function nomeProprio(nome) {
  nome = String(nome).trim().replace(/\s+/g, ' ');
  if (nome !== nome.toUpperCase()) return nome;
  return nome.toLowerCase().split(' ')
    .map((p, i) => (i > 0 && PARTICULAS_NOME.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

// ---------- PDF ----------
// O texto é lido no navegador com a pdf.js (carregada só quando um PDF é enviado).

const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
let carregandoPdfJs = null;

function carregarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  carregandoPdfJs ||= new Promise((ok, falha) => {
    const script = document.createElement('script');
    script.src = PDFJS_URL;
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      ok(window.pdfjsLib);
    };
    script.onerror = () => {
      carregandoPdfJs = null;
      falha(new Error('o leitor de PDF não carregou. Confira a conexão com a internet e tente de novo.'));
    };
    document.head.appendChild(script);
  });
  return carregandoPdfJs;
}

// Devolve { formato, alunos: [{ nome, serie, turma }] }.
// Dois formatos: a listagem do Portal do Docente (SENAI, uma turma) e o
// "Relatório CNS (Cartão SUS)" do SIGE (escola inteira, com série e turma de cada aluno).
//
// Dados pessoais: só nome, série e turma interessam. Cada página é "limpa" logo depois de
// lida, antes de qualquer outra coisa: no relatório do SIGE fica só o texto das colunas de
// nome, série e turma (CPF, nome da mãe, Cartão SUS, nascimento etc. são descartados ali);
// na listagem do Portal do Docente os e-mails viram só uma marca de posição e números
// longos (matrícula) são apagados. O PDF é lido no navegador e não é enviado a lugar nenhum.
async function lerAlunosDoPdf(arquivo) {
  const pdfjsLib = await carregarPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
  try {
    const paginas = [];
    let colunas = null; // colunas do relatório do SIGE (do último cabeçalho visto)
    for (let n = 1; n <= pdf.numPages; n++) {
      const pagina = await pdf.getPage(n);
      const brutos = (await pagina.getTextContent()).items.filter(it => it.str && it.str.trim())
        .map(it => ({ texto: it.str.trim(), x: it.transform[4], y: it.transform[5] }));
      const cabecalho = colunasSige(brutos);
      if (cabecalho) colunas = cabecalho;
      if (colunas) {
        const col = cabecalho || { ...colunas, topo: 812 }; // sem cabeçalho: tabela até o alto da página
        paginas.push({ col, itens: brutos.filter(i => dentroDasColunasSige(i, col)), bordas: await bordasHorizontais(pagina, pdfjsLib.OPS) });
      } else {
        paginas.push({ itens: brutos.map(i => ({ ...i, texto: mascararDadosPessoais(i.texto) })) });
      }
      brutos.length = 0;
      pagina.cleanup();
    }
    if (paginas.some(p => p.col)) {
      const alunos = alunosDoSige(paginas.filter(p => p.col))
        .map(a => ({ nome: nomeProprio(a.nome), serie: nomeSerieSige(a.serie, a.turma), turma: a.turma || a.serie }));
      return { formato: 'sige', alunos };
    }
    const { alunos, serie } = alunosDasPaginas(paginas.map(p => p.itens));
    return { formato: 'docente', alunos: alunos.map(nome => ({ nome, serie, turma: '' })), serie };
  } finally {
    pdf.destroy();
  }
}

// E-mail vira "@" (só marca a coluna); sequências de 4+ dígitos (matrícula, CPF, telefone) viram "#"
function mascararDadosPessoais(texto) {
  if (texto.includes('@')) return '@';
  return texto.replace(/\d{4,}/g, '#');
}

// Cabeçalho do relatório do SIGE ("Nome do Aluno", "Nome da Mãe", "CPF", "Turma"...): posição das colunas
function colunasSige(itens) {
  const cab = t => itens.find(i => i.texto === t);
  if (!(cab('Nome do') && cab('Nome da') && cab('Turma') && cab('CPF'))) return null;
  return {
    nome: cab('Nome do').x, mae: cab('Nome da').x, turma: cab('Turma').x,
    serie: cab('Série')?.x ?? cab('Turma').x - 23,
    topo: cab('Nome do').y - 15, // abaixo das três linhas do cabeçalho
  };
}

// Só o texto da tabela nas colunas de nome do aluno, série e turma
function dentroDasColunasSige(i, col) {
  if (i.y >= col.topo || i.y <= 25) return false;
  const naColunaNome = i.x >= col.nome - 8 && i.x < col.mae - 3;
  const naSerieOuTurma = i.x >= col.serie - 8 && i.x < col.turma + 25;
  return naColunaNome || naSerieOuTurma;
}

// Bordas horizontais da tabela (retângulos finos) em coordenadas da página: [{ x0, x1, y }]
async function bordasHorizontais(pagina, OPS) {
  const ops = await pagina.getOperatorList();
  const mult = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = [1, 0, 0, 1, 0, 0];
  const pilha = [];
  const bordas = [];
  ops.fnArray.forEach((f, i) => {
    const args = ops.argsArray[i];
    if (f === OPS.save) pilha.push(ctm);
    else if (f === OPS.restore) ctm = pilha.pop() || ctm;
    else if (f === OPS.transform) ctm = mult(ctm, args);
    else if (f === OPS.constructPath) {
      const [sub, c] = args;
      let k = 0;
      for (const op of sub) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = c.slice(k, k + 4);
          k += 4;
          const ponto = (px, py) => [ctm[0] * px + ctm[2] * py + ctm[4], ctm[1] * px + ctm[3] * py + ctm[5]];
          const [x0, y0] = ponto(x, y);
          const [x1, y1] = ponto(x + w, y + h);
          if (Math.abs(y1 - y0) < 1.5 && Math.abs(x1 - x0) > 5) bordas.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y: (y0 + y1) / 2 });
        } else if (op === OPS.moveTo || op === OPS.lineTo) k += 2;
        else if (op === OPS.curveTo) k += 6;
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) k += 4;
      }
    }
  });
  return bordas;
}

// Relatório do SIGE (páginas já limpas: só nome, série e turma). Cada aluno é uma linha da
// tabela, com o nome quebrado em várias linhas de texto. As bordas da tabela separam os alunos;
// o aluno é reconhecido pela célula da turma. Um trecho sem turma no alto da página é o resto
// do nome do último aluno da página anterior (linha da tabela cortada na virada de página).
function alunosDoSige(paginas) {
  const alunos = [];
  const juntar = arr => [...arr].sort((p, q) => q.y - p.y || p.x - q.x).map(i => i.texto).join(' ').replace(/\s+/g, ' ').trim();
  for (const { col, itens, bordas } of paginas) {
    const meio = col.nome + 10;
    const ys = bordas.filter(b => b.x0 < meio && b.x1 > meio && b.y < col.topo - 2).map(b => b.y)
      .sort((a, b) => b - a).filter((y, i, arr) => i === 0 || arr[i - 1] - y > 2); // cada borda vem dupla
    const cortes = [col.topo, ...ys, 25];
    for (let k = 0; k < cortes.length - 1; k++) {
      const trecho = itens.filter(i => i.y < cortes[k] && i.y > cortes[k + 1]);
      const nome = juntar(trecho.filter(i => i.x >= col.nome - 8 && i.x < col.mae - 3));
      if (!nome) continue;
      const turma = juntar(trecho.filter(i => i.x >= col.turma - 6 && i.x < col.turma + 25));
      if (turma) {
        alunos.push({ nome, turma, serie: juntar(trecho.filter(i => i.x >= col.serie - 8 && i.x < col.turma - 6)) });
      } else if (k === 0 && alunos.length) {
        alunos[alunos.length - 1].nome += ' ' + nome;
      }
    }
  }
  return alunos.filter(a => /[A-Za-zÀ-ÿ]/.test(a.nome));
}

// "2ª Série" + "2A" -> "2ª série A";  "9º Ano" + "9D" -> "9º ano D";  sem número -> a turma como veio
function nomeSerieSige(serie, turma) {
  const s = String(serie).match(/^(\d+)\s*([ªº°])\s*(s[ée]rie|ano)/i);
  const t = String(turma).match(/^(\d+)\s*([A-Z])$/i);
  if (s && t && s[1] === t[1]) return `${s[1]}${s[2]} ${s[3].toLowerCase()} ${t[2].toUpperCase()}`;
  return String(turma || serie).trim();
}

// Recebe os pedaços de texto de cada página ({ texto, x, y }) e devolve { alunos: [nomes], serie }.
// Uma linha de aluno começa pelo número de matrícula, seguido do nome; o que vem depois
// do nome (e-mail, telefone) é descartado. Nome quebrado em duas linhas é juntado.
function alunosDasPaginas(paginas) {
  const alunos = [];
  let textoTodo = '';
  for (const itens of paginas) {
    // Agrupa os pedaços em linhas pela altura (y), de cima para baixo
    const linhas = [];
    [...itens].sort((a, b) => b.y - a.y || a.x - b.x).forEach(it => {
      const linha = linhas.find(l => Math.abs(l.y - it.y) <= 3);
      if (linha) linha.itens.push(it); else linhas.push({ y: it.y, itens: [it] });
    });
    let anterior = null; // colunas do nome e do e-mail da última linha de aluno
    for (const linha of linhas) {
      const itensLinha = linha.itens.sort((a, b) => a.x - b.x);
      textoTodo += itensLinha.map(i => i.texto).join(' ') + '\n';

      const matricula = itensLinha[0].texto.match(/^(#)(?:\s+(.*))?$/); // número de matrícula (mascarado)
      if (matricula) {
        const resto = matricula[2] ? [{ texto: matricula[2], x: itensLinha[0].x }, ...itensLinha.slice(1)] : itensLinha.slice(1);
        const iEmail = resto.findIndex(it => it.texto.includes('@'));
        const pedacos = iEmail < 0 ? resto : resto.slice(0, iEmail);
        const bruto = pedacos.map(it => it.texto).join(' ').trim();
        // "15262 - FULANO" (docente, código de curso) não é aluno: o nome começa por letra
        if (/^[A-Za-zÀ-ÿ]/.test(bruto) && limparNomePdf(bruto)) {
          alunos.push(limparNomePdf(bruto));
          anterior = { xNome: pedacos[0].x, xEmail: iEmail < 0 ? Infinity : resto[iEmail].x };
        } else {
          anterior = null;
        }
        continue;
      }
      if (!anterior) continue;
      // Linha sem matrícula logo abaixo de um aluno: pode ser o resto do nome ou do e-mail
      const naColunaNome = itensLinha.filter(it => it.x >= anterior.xNome - 3 && it.x < anterior.xEmail - 3);
      const fora = itensLinha.filter(it => !naColunaNome.includes(it));
      if (!fora.every(it => it.x >= anterior.xEmail - 3)) { anterior = null; continue; } // rodapé, cabeçalho...
      if (!naColunaNome.length) continue; // só o e-mail quebrado
      const bruto = naColunaNome.map(it => it.texto).join(' ');
      if (/^[A-Za-zÀ-ÿ' .-]+$/.test(bruto)) alunos[alunos.length - 1] += ' ' + limparNomePdf(bruto);
      else anterior = null;
    }
  }
  return { alunos: alunos.map(nomeProprio), serie: serieDoTexto(textoTodo) };
}

function limparNomePdf(texto) {
  return texto.replace(/\s+/g, ' ').replace(/[^A-Za-zÀ-ÿ' .-]/g, '').replace(/\s+/g, ' ').trim();
}

// "SEGUNDA SÉRIE" ou "2ª SÉRIE" -> "2ª série"
function serieDoTexto(texto) {
  const ordinais = { primeira: 1, segunda: 2, terceira: 3, quarta: 4 };
  const porExtenso = texto.match(/\b(primeira|segunda|terceira|quarta)\s+s[ée]rie\b/i);
  if (porExtenso) return `${ordinais[porExtenso[1].toLowerCase()]}ª série`;
  const numero = texto.match(/\b([1-4])\s*[ªº°oa]?\s*s[ée]rie\b/i);
  return numero ? `${numero[1]}ª série` : '';
}

// ---------- Lista editável ----------

function definirLista(linhas) {
  // turma e ordem: usadas para tirar e devolver turmas inteiras (relatório do SIGE)
  IMPORTACAO.linhas = linhas.map((l, i) => ({ nome: l.nome || '', serie: l.serie || '', turma: l.turma || '', ordem: i }));
  IMPORTACAO.turmas = [];
  IMPORTACAO.guardadas = {};
  IMPORTACAO.resultado = null;
  document.getElementById('imp-resultado').innerHTML = '';
  renderListaEditavel();
  if (IMPORTACAO.linhas.length) document.getElementById('imp-previa').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Confere cada linha: série final (a da linha ou a padrão, na grafia já cadastrada),
// e-mail previsto e problema. A prévia resolve e-mails repetidos dentro da lista;
// o banco confere os já cadastrados e tem a palavra final.
function avaliarLinhas() {
  const padrao = serieSelecionada()?.nome || '';
  const vistos = new Set();
  const loginsPrevia = new Set();
  return IMPORTACAO.linhas.map(l => {
    const nome = l.nome.trim().replace(/\s+/g, ' ');
    const digitada = l.serie.trim().replace(/\s+/g, ' ') || padrao;
    const existente = IMPORTACAO.series.find(s => s.nome.toLowerCase() === digitada.toLowerCase());
    const serie = existente ? existente.nome : digitada;
    const chave = `${normalizarNome(nome)}|${serie.toLowerCase()}`;
    let problema = null;
    if (!nome) problema = 'sem nome';
    else if (!/[a-z]/.test(normalizarNome(nome))) problema = 'nome inválido';
    else if (!serie) problema = 'sem série';
    else if (!/^\d/.test(serie)) problema = 'a série deve começar pelo número do ano';
    else if (serie.length > 30) problema = 'série com mais de 30 caracteres';
    else if (vistos.has(chave)) problema = 'repetido na lista';
    vistos.add(chave);
    const login = problema ? null : gerarLoginAluno(nome, loginsPrevia);
    if (login) loginsPrevia.add(login);
    return { nome, serie, serieNova: !!serie && !existente, email: login ? `${login}@${DOMINIO_EMAIL_ALUNOS}` : '', problema };
  });
}

function renderListaEditavel() {
  renderTurmas();
  const area = document.getElementById('imp-previa');
  if (!area) return;
  if (!IMPORTACAO.linhas.length) { area.innerHTML = ''; atualizarBotaoImportar(); return; }
  const padrao = serieSelecionada()?.nome || '';
  area.innerHTML = `
    <hr class="divider">
    <h3 class="secao-titulo">2. Conferir e editar</h3>
    <p class="vagas-info">Corrija o nome e a série de quem precisar, remova quem não deve ser cadastrado ou adicione alguém que faltou.
      Cada aluno recebe um e-mail no padrão <strong>aluno.nome@${esc(DOMINIO_EMAIL_ALUNOS)}</strong>; o login é o que vem antes do @.
      Se o e-mail já existir, o sistema usa o sobrenome (aluno.nome.sobrenome) e, se preciso, um número: o definitivo aparece depois de salvar.</p>
    <div class="importacao__linha">
      <div class="field">
        <label for="imp-serie-todos">Mudar a série de todos</label>
        <input type="text" id="imp-serie-todos" maxlength="30" list="imp-series-lista" placeholder="${EXEMPLO_SERIE}">
        <datalist id="imp-series-lista">${IMPORTACAO.series.map(s => `<option value="${esc(s.nome)}">`).join('')}</datalist>
      </div>
      <button class="btn btn-outline btn--sm" type="button" onclick="aplicarSerieTodos()">Aplicar a todos</button>
    </div>
    <p class="importacao__resumo" id="imp-resumo"></p>
    <div class="relatorio__grupo importacao__tabela importacao__tabela--editavel">
      <table class="relatorio__tabela importacao__editavel">
        <thead><tr><th>#</th><th>Nome do aluno</th><th>Série</th><th>E-mail previsto</th><th>Situação</th><th><span class="sr-only">Remover</span></th></tr></thead>
        <tbody>${IMPORTACAO.linhas.map((l, i) => `
          <tr id="imp-linha-${i}">
            <td class="importacao__num">${i + 1}</td>
            <td><input type="text" aria-label="Nome do aluno ${i + 1}" maxlength="120" value="${esc(l.nome)}" oninput="editarLinha(${i}, 'nome', this.value)"></td>
            <td><input type="text" aria-label="Série do aluno ${i + 1}" maxlength="30" list="imp-series-lista" value="${esc(l.serie)}" placeholder="${esc(padrao || 'Ex.: 2°B')}" oninput="editarLinha(${i}, 'serie', this.value)"></td>
            <td id="imp-email-${i}" class="importacao__email"></td>
            <td id="imp-status-${i}"></td>
            <td><button class="btn btn-outline btn--sm" type="button" onclick="removerLinha(${i})" aria-label="Remover ${esc(l.nome) || `linha ${i + 1}`}" title="Remover">✕</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <button class="btn btn-outline btn--sm importacao__adicionar" type="button" onclick="adicionarLinha()">+ Adicionar aluno</button>`;
  atualizarStatusLinhas();
}

// Atualiza e-mail, situação, resumo e botão sem redesenhar os campos (não tira o foco de quem digita)
function atualizarStatusLinhas() {
  const avaliadas = avaliarLinhas();
  avaliadas.forEach((l, i) => {
    const email = document.getElementById(`imp-email-${i}`);
    const status = document.getElementById(`imp-status-${i}`);
    if (!email || !status) return;
    email.textContent = l.email || '—';
    status.innerHTML = l.problema ? `<span class="falta">${esc(l.problema)}</span>`
      : `ok${l.serieNova ? ' <span class="tag">série nova</span>' : ''}`;
  });
  const validas = avaliadas.filter(l => !l.problema).length;
  const comProblema = avaliadas.length - validas;
  const resumo = document.getElementById('imp-resumo');
  if (resumo) {
    resumo.innerHTML = `<strong>${validas}</strong> ${plural(validas, 'aluno pronto', 'alunos prontos')} para cadastrar${comProblema
      ? ` · <span class="falta">${comProblema} ${plural(comProblema, 'linha com problema não será enviada', 'linhas com problema não serão enviadas')}</span>` : ''}`;
  }
  atualizarBotaoImportar(avaliadas);
}

function editarLinha(i, campo, valor) {
  if (!IMPORTACAO.linhas[i]) return;
  IMPORTACAO.linhas[i][campo] = valor;
  atualizarStatusLinhas();
}

function removerLinha(i) {
  IMPORTACAO.linhas.splice(i, 1);
  renderListaEditavel();
}

function adicionarLinha() {
  const ordem = Math.max(-1, ...IMPORTACAO.linhas.map(l => l.ordem), ...Object.values(IMPORTACAO.guardadas || {}).flat().map(l => l.ordem)) + 1;
  IMPORTACAO.linhas.push({ nome: '', serie: IMPORTACAO.linhas.at(-1)?.serie || '', turma: '', ordem });
  renderListaEditavel();
  document.querySelector(`#imp-linha-${IMPORTACAO.linhas.length - 1} input`)?.focus();
}

function aplicarSerieTodos() {
  const campo = document.getElementById('imp-serie-todos');
  const serie = campo.value.trim().replace(/\s+/g, ' ');
  if (!serie) { mostrarToast('Digite a série.', 'erro'); campo.focus(); return; }
  if (!/^\d/.test(serie)) { mostrarToast('Comece pelo número do ano, como 2°Série JD, 2ºAno JD ou 2°B.', 'erro'); campo.focus(); return; }
  IMPORTACAO.linhas.forEach(l => { l.serie = serie; });
  renderListaEditavel();
  mostrarToast(`Série ${serie} aplicada a ${IMPORTACAO.linhas.length} ${plural(IMPORTACAO.linhas.length, 'aluno', 'alunos')}.`);
}

function atualizarBotaoImportar(avaliadas = avaliarLinhas()) {
  const acao = document.getElementById('imp-acao');
  if (!acao) return;
  const validas = avaliadas.filter(l => !l.problema);
  const total = validas.length;
  if (!IMPORTACAO.linhas.length) { acao.innerHTML = ''; return; }
  const series = [...new Set(validas.map(l => l.serie))];
  const novas = [...new Set(validas.filter(l => l.serieNova).map(l => l.serie))];
  const travam = series.filter(nome => IMPORTACAO.series.some(s => s.nome === nome && s.alunos === 0));
  const falta = !total ? 'Nenhum aluno pronto para salvar'
    : null;
  const avisos = falta ? '' : [
    novas.length ? `${plural(novas.length, 'Série nova', 'Séries novas')}, ${plural(novas.length, 'criada', 'criadas')} ao salvar: <strong>${novas.map(esc).join(', ')}</strong>.` : '',
    novas.length || travam.length ? 'Depois de salvar, o nome dessas séries fica travado.' : '',
    'Cada aluno recebe uma conta de acesso.',
  ].filter(Boolean).join(' ');
  acao.innerHTML = `
    <hr class="divider">
    ${avisos ? `<p class="importacao__aviso">${avisos}</p>` : ''}
    <button class="btn btn-primary" type="button" id="imp-salvar" onclick="salvarListaAlunos()" ${falta ? 'disabled' : ''}>
      ${falta || `Salvar ${total} ${plural(total, 'aluno', 'alunos')}${series.length === 1 ? ` em ${esc(series[0])}` : ` em ${series.length} séries`}`}
    </button>`;
}

// Listas grandes vão em lotes de 200, um depois do outro (o banco aceita até 500 por chamada,
// mas lotes menores ficam longe do tempo máximo de uma chamada no Supabase).
// Cada lote é salvo por inteiro ou não é salvo; se um lote falhar, os anteriores já ficaram salvos
// e a lista pode ser enviada de novo (quem já foi cadastrado na mesma série é ignorado).
const LOTE_CADASTRO = 200;

async function salvarListaAlunos() {
  const alunos = avaliarLinhas().filter(l => !l.problema).map(({ nome, serie }) => ({ nome, serie }));
  if (!alunos.length) return;
  const botao = document.getElementById('imp-salvar');
  botao.disabled = true;
  const resultado = [];
  try {
    for (let i = 0; i < alunos.length; i += LOTE_CADASTRO) {
      botao.textContent = alunos.length > LOTE_CADASTRO
        ? `Salvando ${Math.min(i + LOTE_CADASTRO, alunos.length)} de ${alunos.length}...` : 'Salvando...';
      resultado.push(...await cadastrarAlunosAuto(alunos.slice(i, i + LOTE_CADASTRO)));
    }
  } catch (e) {
    console.error('Erro ao cadastrar alunos:', e);
    if (!resultado.length) {
      mostrarToast(`Erro ao cadastrar: ${e.message || 'falha no servidor.'} Nada foi salvo.`, 'erro');
      atualizarBotaoImportar();
      return;
    }
    mostrarToast(`${resultado.length} de ${alunos.length} foram processados; o restante deu erro (${e.message || 'falha no servidor'}). Envie a lista de novo: quem já foi cadastrado é ignorado.`, 'erro');
    await carregarSeries();
    mostrarResultadoImportacao(resultado);
    return;
  }
  IMPORTACAO.linhas = [];
  IMPORTACAO.turmas = [];
  IMPORTACAO.guardadas = {};
  document.getElementById('imp-texto').value = '';
  document.getElementById('imp-arquivo').value = '';
  document.getElementById('imp-leitura').innerHTML = '';
  await carregarSeries(); // redesenha a lista (agora vazia) e o botão
  mostrarResultadoImportacao(resultado);
}

function mostrarResultadoImportacao(resultado) {
  IMPORTACAO.resultado = resultado;
  const novos = resultado.filter(r => r.situacao === 'cadastrado').length;
  const ignorados = resultado.length - novos;
  const avisoIgnorados = ignorados
    ? ` ${ignorados} ${plural(ignorados, 'não foi cadastrado', 'não foram cadastrados')} (veja a situação abaixo).`
    : '';
  const area = document.getElementById('imp-resultado');
  area.innerHTML = `
    <div class="alert alert--info importacao__fim">
      <strong>${novos} ${plural(novos, 'aluno cadastrado', 'alunos cadastrados')}.</strong>${avisoIgnorados}
      <br>Baixe os logins e senhas agora: as senhas iniciais não aparecem de novo.
    </div>
    <button class="btn btn-outline btn--sm" type="button" onclick="baixarLoginsImportados()">Baixar logins e senhas (.csv)</button>
    <div class="relatorio__grupo importacao__tabela">
      <table class="relatorio__tabela">
        <thead><tr><th>Nome</th><th>Série</th><th>E-mail</th><th>Login</th><th>Senha inicial</th><th>Situação</th></tr></thead>
        <tbody>${resultado.map(r => `
          <tr><td>${esc(r.aluno_nome)}</td><td>${esc(r.aluno_serie) || '—'}</td><td>${esc(r.aluno_email) || '—'}</td>
          <td>${esc(r.login) || '—'}</td><td>${esc(r.senha_inicial) || '—'}</td>
          <td>${r.situacao === 'cadastrado' ? esc(r.situacao) : `<span class="falta">${esc(r.situacao)}</span>`}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  area.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function baixarLoginsImportados() {
  const linhas = IMPORTACAO.resultado;
  if (!linhas) return;
  const campo = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [['Nome', 'Série', 'E-mail', 'Login', 'Senha inicial', 'Situação'],
    ...linhas.map(r => [r.aluno_nome, r.aluno_serie, r.aluno_email, r.login, r.senha_inicial || '', r.situacao])]
    .map(l => l.map(campo).join(';')).join('\r\n');
  const series = [...new Set(linhas.map(r => r.aluno_serie).filter(Boolean))];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `logins-${(series.length === 1 ? series[0] : 'alunos').replace(/[^\w-]+/g, '_')}.csv`;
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