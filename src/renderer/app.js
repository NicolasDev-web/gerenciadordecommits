/* Interface do Meu GitHub Desktop */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  user: null,
  repos: [],
  current: null,          // caminho do repositório selecionado
  status: null,
  selectedFile: null,
  excluded: new Set(),    // arquivos desmarcados para o commit
  tab: 'changes',
  readme: { name: 'README.md', original: '', exists: false },
  githubRepos: null,
  cloneSel: null,
  cloneDir: '',
};

// ---------------------------------------------------------------- utilitários
// animações com personagens (art.js); nunca deixam uma falha atrapalhar o app
function celebrate(kind, opts) {
  try { window.Art?.celebrate(kind, opts); } catch (e) { console.error(e); }
}
function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), isErr ? 9000 : 4000);
}
let busyCount = 0;
async function busy(text, fn) {
  busyCount++;
  $('#busyText').textContent = text;
  $('#busy').classList.remove('hidden');
  try {
    return await fn();
  } catch (e) {
    toast(e.message, true);
    return undefined;
  } finally {
    if (--busyCount === 0) $('#busy').classList.add('hidden');
  }
}
function closePopups(except) {
  for (const id of ['#repoPanel', '#branchPanel', '#moreMenu', '#userMenu', '#addRepoMenu']) {
    if (id !== except) $(id).classList.add('hidden');
  }
  $$('.tb-btn').forEach((b) => b.classList.remove('open'));
}
function togglePopup(id, btn) {
  const el = $(id);
  const willOpen = el.classList.contains('hidden');
  closePopups();
  if (willOpen) { el.classList.remove('hidden'); btn?.classList.add('open'); }
  return willOpen;
}
const currentRepo = () => state.repos.find((r) => r.path === state.current);

// ---------------------------------------------------------------- login
// Aviso que sobrevive ao recarregar a página (ex.: "token expirado" depois do logout).
const NOTICE_KEY = 'loginNotice';
async function start() {
  const notice = sessionStorage.getItem(NOTICE_KEY);
  sessionStorage.removeItem(NOTICE_KEY);
  let user = null;
  try { user = await api.auth.status(); } catch (e) { toast(e.message, true); }
  if (user) return enterApp(user);
  showLogin({ notice });
}
// Tela de entrar. cancellable: veio de "Trocar token" com uma sessão ainda válida.
function showLogin({ notice = '', title = 'Entrar', cancellable = false } = {}) {
  closePopups();
  $('#cloneModal').classList.add('hidden');
  $('#loginTitle').textContent = title;
  $('#loginNotice').textContent = notice || '';
  $('#loginError').textContent = '';
  $('#loginCancel').classList.toggle('hidden', !cancellable);
  $('#login').classList.remove('hidden');
  $('#app').classList.add('hidden');
  $('#tokenInput').focus();
}
$('#loginCancel').onclick = (e) => {
  e.preventDefault();
  $('#tokenInput').value = '';
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
};
async function enterApp(user) {
  // Entrou com outra conta/token por cima de uma sessão aberta: recarrega para começar limpo.
  if (state.user) return location.reload();
  state.user = user;
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#avatar').src = user.avatar_url || '../../assets/icon.png';
  $('#userInfo').innerHTML = `<b>${esc(user.name || user.login)}</b><br><span class="muted">@${esc(user.login)}</span>`;
  // Pré-carrega a lista do GitHub em segundo plano: a janela de clone abre instantânea.
  fetchGithubRepos().catch(() => {});
  await loadRepos();
}
$('#loginBtn').onclick = async () => {
  $('#loginError').textContent = '';
  try {
    const user = await api.auth.login($('#tokenInput').value);
    $('#tokenInput').value = '';
    enterApp(user);
  } catch (e) { $('#loginError').textContent = e.message; }
};
$('#tokenInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#loginBtn').click(); });
$('#ghCliBtn').onclick = async () => {
  $('#loginError').textContent = '';
  try { enterApp(await api.auth.fromGhCli()); } catch (e) { $('#loginError').textContent = e.message; }
};
$('#createTokenLink').onclick = (e) => {
  e.preventDefault();
  api.open.external('https://github.com/settings/tokens/new?scopes=repo,read:org&description=Meu%20GitHub%20Desktop');
};

// ---------------------------------------------------------------- repositórios
// keepCurrent: se o repositório aberto continua na lista, só redesenha (não reseleciona).
async function loadRepos({ keepCurrent = false } = {}) {
  const { repos, lastRepo, cloneDir } = await api.repos.list();
  state.repos = repos;
  state.cloneDir = cloneDir;
  if (!$('#cloneModal').classList.contains('hidden')) $('#cloneDir').textContent = cloneDir;
  if (keepCurrent && state.current && repos.some((r) => r.path === state.current)) {
    renderRepoList();
    $('#repoName').textContent = currentRepo()?.name || 'Nenhum';
    return;
  }
  const target = repos.find((r) => r.path === lastRepo) ? lastRepo : repos[0]?.path || null;
  renderRepoList();
  await selectRepo(target);
}

// Lista do GitHub (o processo principal guarda cache de 5 min; force ignora o cache).
async function fetchGithubRepos(force = false) {
  const list = await api.github.repos(force);
  state.githubRepos = list;
  state.githubReposAt = Date.now();
  if (!$('#cloneModal').classList.contains('hidden')) renderCloneList();
  return list;
}

// Atualizar: repositórios novos na pasta de clones + lista do GitHub sem cache.
let reposRefreshing = false;
async function refreshRepos() {
  if (reposRefreshing || $('#app').classList.contains('hidden')) return;
  reposRefreshing = true;
  const btns = $$('[data-refresh-repos]');
  btns.forEach((b) => { b.classList.add('spinning'); b.setAttribute('aria-busy', 'true'); });
  try {
    const before = new Set((state.githubRepos || []).map((r) => r.fullName));
    const hadList = !!state.githubRepos;
    const [local, remote] = await Promise.allSettled([
      api.repos.refresh().then(async (r) => { await loadRepos({ keepCurrent: true }); return r; }),
      fetchGithubRepos(true),
    ]);
    if (local.status === 'rejected') toast(local.reason?.message || String(local.reason), true);
    if (remote.status === 'rejected') toast(remote.reason?.message || String(remote.reason), true);
    if (local.status === 'rejected' && remote.status === 'rejected') return;
    const n = (local.status === 'fulfilled' ? local.value.added.length : 0)
      + (remote.status === 'fulfilled' && hadList ? remote.value.filter((r) => !before.has(r.fullName)).length : 0);
    toast(n ? `${n} novo${n === 1 ? '' : 's'}` : 'Atualizado');
  } finally {
    reposRefreshing = false;
    btns.forEach((b) => { b.classList.remove('spinning'); b.removeAttribute('aria-busy'); });
  }
}
$$('[data-refresh-repos]').forEach((b) => {
  b.addEventListener('click', (e) => { e.stopPropagation(); refreshRepos(); });
});
function renderRepoList() {
  const f = $('#repoFilter').value.toLowerCase();
  const list = state.repos.filter((r) => !f || r.name.toLowerCase().includes(f) || (r.fullName || '').toLowerCase().includes(f));
  $('#repoList').innerHTML = list.length
    ? list.map((r) => `
      <li data-path="${esc(r.path)}" class="${r.path === state.current ? 'selected' : ''}" title="${esc(r.path)}">
        ${Art.icon('repo', 'repo-icon')}
        <span class="grow">${esc(r.name)}${r.fullName && r.fullName.split('/')[0] !== state.user?.login ? ` <span class="owner">${esc(r.fullName.split('/')[0])}</span>` : ''}</span>
        <button class="x" data-remove="${esc(r.path)}" title="Remover da lista" aria-label="Remover da lista">${Art.icon('x')}</button>
      </li>`).join('')
    : `<li class="empty">${state.repos.length ? 'Nada encontrado' : 'Nenhum repositório'}</li>`;
}
$('#repoList').onclick = async (e) => {
  const rm = e.target.closest('[data-remove]');
  if (rm) {
    e.stopPropagation();
    await api.repos.remove(rm.dataset.remove);
    return loadRepos();
  }
  const li = e.target.closest('li[data-path]');
  if (!li) return;
  closePopups();
  await selectRepo(li.dataset.path);
};
$('#repoFilter').oninput = renderRepoList;
$('#repoFilter').onkeydown = (e) => {
  if (e.key === 'Enter') { const first = $('#repoList li[data-path]'); if (first) first.click(); }
  if (e.key === 'Escape') closePopups();
};
$('#repoBtn').onclick = () => {
  if (togglePopup('#repoPanel', $('#repoBtn'))) { $('#repoFilter').value = ''; renderRepoList(); $('#repoFilter').focus(); }
};
$('#addRepoMenuBtn').onclick = (e) => { e.stopPropagation(); $('#addRepoMenu').classList.toggle('hidden'); };
$('#addExistingBtn').onclick = addExisting;
$('#welcomeAdd').onclick = addExisting;
$('#cloneOpenBtn').onclick = openClone;
$('#welcomeClone').onclick = openClone;

async function addExisting() {
  closePopups();
  const r = await busy('Adicionando…', () => api.repos.addExisting());
  if (r) { toast(`${r.name} adicionado`); await loadRepos(); }
}

async function selectRepo(p) {
  state.current = p;
  state.selectedFile = null;
  state.excluded.clear();
  renderRepoList();
  $('#repoName').textContent = currentRepo()?.name || 'Nenhum';
  $('#app').classList.toggle('no-repo', !p);
  if (!p) {
    $('#welcome').classList.remove('hidden');
    ['#diffView', '#noChanges', '#readmeView'].forEach((s) => $(s).classList.add('hidden'));
    $('#branchName').textContent = '—';
    $('#fileList').innerHTML = '';
    $('#logList').innerHTML = '';
    return;
  }
  api.repos.select(p).catch(() => {}); // salvar a escolha não precisa travar a troca
  await refresh();
  if (state.tab === 'history') loadLog();
  if (state.tab === 'readme') loadReadme();
}

// ---------------------------------------------------------------- status / alterações
let refreshing = false;
async function refresh(force = true) {
  if (!state.current || refreshing) return;
  refreshing = true;
  try {
    const st = await api.git.status(state.current);
    const sig = state.current + JSON.stringify(st);
    if (!force && sig === state.sig) return; // nada mudou: não redesenha (mantém a rolagem do diff)
    state.sig = sig;
    state.status = st;
    renderStatus();
  } catch (e) {
    toast(e.message, true);
  } finally { refreshing = false; }
}
function renderStatus() {
  const st = state.status;
  $('#branchName').textContent = st.branch || '—';
  $('#commitBranch').textContent = st.branch || '';
  // botão de sincronização no estilo do GitHub Desktop
  if (!st.upstream) { $('#syncLabel').textContent = 'Branch sem upstream'; $('#syncValue').textContent = 'Publicar branch'; }
  else if (st.behind > 0) { $('#syncLabel').textContent = `${st.behind} commit(s) no remoto`; $('#syncValue').textContent = `Pull origin ↓${st.behind}`; }
  else if (st.ahead > 0) { $('#syncLabel').textContent = `${st.ahead} commit(s) para enviar`; $('#syncValue').textContent = `Push origin ↑${st.ahead}`; }
  else { $('#syncLabel').textContent = 'Sincronizado'; $('#syncValue').textContent = 'Fetch origin'; }

  const files = st.files;
  // remove exclusões que não existem mais
  for (const p of [...state.excluded]) if (!files.find((f) => f.path === p)) state.excluded.delete(p);
  $('#changesCount').textContent = files.length;
  $('#selectAllLabel').textContent = `${files.length} arquivo${files.length === 1 ? '' : 's'}`;
  $('#selectAll').checked = files.length > 0 && state.excluded.size === 0;
  $('#selectAll').indeterminate = state.excluded.size > 0 && state.excluded.size < files.length;
  const letter = { new: 'A', modified: 'M', deleted: 'D', renamed: 'R', conflict: '!' };
  const KIND = { new: 'novo', modified: 'modificado', deleted: 'removido', renamed: 'renomeado', conflict: 'conflito' };
  const MAX_LIST = 1500; // listas gigantes (ex.: node_modules sem .gitignore) não travam a tela
  $('#fileList').innerHTML = files.slice(0, MAX_LIST).map((f) => `
    <li data-file="${esc(f.path)}" class="${f.path === state.selectedFile ? 'selected' : ''}" title="${esc(f.path)}">
      <input type="checkbox" data-check="${esc(f.path)}" ${state.excluded.has(f.path) ? '' : 'checked'} />
      <span class="fname">&lrm;${pathHtml(f.path)}&lrm;</span>
      <span class="status-dot st-${f.kind}" title="${KIND[f.kind]}">${letter[f.kind]}</span>
    </li>`).join('') + (files.length > MAX_LIST ? `<li class="empty">+${files.length - MAX_LIST} não exibidos</li>` : '');
  updateCommitBtn();

  if (state.tab === 'changes') {
    if (!files.length) {
      showContent('#noChanges');
      const st2 = state.status;
      $('#noChangesHint').textContent = st2.ahead > 0
        ? `${st2.ahead} commit${st2.ahead === 1 ? '' : 's'} para enviar`
        : 'Tudo em dia.';
      $('#noChangesPush').classList.toggle('hidden', !(st2.ahead > 0 || !st2.upstream));
      $('#noChangesPush').textContent = st2.upstream ? 'Push origin' : 'Publicar branch';
    } else if (!state.selectedFile || !files.find((f) => f.path === state.selectedFile)) {
      selectFile(files[0].path);
    } else {
      showDiff(files.find((f) => f.path === state.selectedFile));
    }
  }
}
// caminho com a pasta mais clara que o nome do arquivo
function pathHtml(p) {
  const i = p.lastIndexOf('/');
  return i < 0 ? esc(p) : `<span class="dir">${esc(p.slice(0, i + 1))}</span>${esc(p.slice(i + 1))}`;
}
function showContent(id) {
  for (const s of ['#welcome', '#diffView', '#noChanges', '#readmeView']) $(s).classList.toggle('hidden', s !== id);
}
function updateCommitBtn() {
  const n = (state.status?.files.length || 0) - state.excluded.size;
  $('#commitBtn').disabled = !($('#commitSummary').value.trim() && n > 0);
}
$('#commitSummary').oninput = updateCommitBtn;

$('#fileList').onclick = (e) => {
  const chk = e.target.closest('[data-check]');
  if (chk) {
    if (chk.checked) state.excluded.delete(chk.dataset.check); else state.excluded.add(chk.dataset.check);
    renderStatus();
    return;
  }
  const li = e.target.closest('li[data-file]');
  if (li) selectFile(li.dataset.file);
};
$('#fileList').oncontextmenu = async (e) => {
  const li = e.target.closest('li[data-file]');
  if (!li) return;
  const f = state.status.files.find((x) => x.path === li.dataset.file);
  if (!f) return;
  if (confirm(`Descartar as alterações em "${f.path}"? Isso não pode ser desfeito.`)) {
    await busy('Descartando…', () => api.git.discard(state.current, f));
    refresh();
  }
};
$('#selectAll').onchange = () => {
  if ($('#selectAll').checked) state.excluded.clear();
  else state.status.files.forEach((f) => state.excluded.add(f.path));
  renderStatus();
};
function selectFile(p) {
  state.selectedFile = p;
  $$('#fileList li').forEach((li) => li.classList.toggle('selected', li.dataset.file === p));
  showDiff(state.status.files.find((f) => f.path === p));
}

let diffSeq = 0;
async function showDiff(file) {
  if (!file) return;
  showContent('#diffView');
  const seq = ++diffSeq;
  let text;
  try { text = await api.git.diff(state.current, file); } catch (e) { text = null; toast(e.message, true); }
  if (seq !== diffSeq) return;
  $('#diffView').innerHTML = `<div class="diff-head">${file.from ? `${pathHtml(file.from)} <span class="arrow">→</span> ` : ''}${pathHtml(file.path)}</div>` + renderDiff(text);
}
function renderDiff(text) {
  if (text == null) return '<div class="note">Diff indisponível.</div>';
  if (!text.trim()) return '<div class="note">Sem diferenças de conteúdo.</div>';
  if (text === 'Arquivo binário' || /^Binary files/m.test(text)) return '<div class="note">Arquivo binário.</div>';
  const rows = [];
  let a = 0, b = 0;
  for (const line of text.split('\n')) {
    const h = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
    if (h) { a = +h[1]; b = +h[2]; rows.push(`<tr class="hunk"><td class="num"></td><td class="num"></td><td>${esc(line)}</td></tr>`); continue; }
    if (line.startsWith('+')) rows.push(`<tr class="add"><td class="num"></td><td class="num">${b++}</td><td><span class="mk">+</span>${esc(line.slice(1))}</td></tr>`);
    else if (line.startsWith('-')) rows.push(`<tr class="del"><td class="num">${a++}</td><td class="num"></td><td><span class="mk">−</span>${esc(line.slice(1))}</td></tr>`);
    else if (line.startsWith('\\')) rows.push(`<tr><td class="num"></td><td class="num"></td><td class="muted">${esc(line)}</td></tr>`);
    else if (line.length || a || b) rows.push(`<tr><td class="num">${a++}</td><td class="num">${b++}</td><td>${esc(line)}</td></tr>`);
  }
  return `<table>${rows.join('')}</table>`;
}

// ---------------------------------------------------------------- commit / sync
async function doCommit() {
  if ($('#commitBtn').disabled) return;
  const files = state.status.files.filter((f) => !state.excluded.has(f.path));
  const ok = await busy('Commit…', async () => {
    await api.git.commit(state.current, files, $('#commitSummary').value, $('#commitDesc').value);
    return true;
  });
  if (!ok) return;
  $('#commitSummary').value = '';
  $('#commitDesc').value = '';
  celebrate('commit', { branch: state.status.branch });
  state.selectedFile = null;
  await refresh();
  if ($('#pushAfter').checked) await doPush();
}
$('#commitBtn').onclick = doCommit;

async function doPush() {
  const r = await busy('Push…', async () => { await api.git.push(state.current); return true; });
  if (r) {
    celebrate('push');
  }
  await refresh();
}
async function doPull() {
  const r = await busy('Pull…', async () => { await api.git.pull(state.current); return true; });
  if (r) toast('Pull concluído');
  await refresh();
  if (state.tab === 'history') loadLog();
  if (state.tab === 'readme') loadReadme();
}
async function doFetch() {
  const r = await busy('Fetch…', async () => { await api.git.fetch(state.current); return true; });
  if (r) toast('Fetch concluído');
  await refresh();
}
$('#syncBtn').onclick = () => {
  const st = state.status;
  if (!state.current || !st) return;
  if (!st.upstream || (st.ahead > 0 && st.behind === 0)) return doPush();
  if (st.behind > 0) return doPull();
  return doFetch();
};
$('#noChangesPush').onclick = doPush;

// ---------------------------------------------------------------- branches
async function openBranches() {
  if (!state.current) return;
  if (!togglePopup('#branchPanel', $('#branchBtn'))) return;
  $('#branchFilter').value = '';
  $('#branchFilter').focus();
  try { state.branches = await api.git.branches(state.current); } catch (e) { state.branches = []; toast(e.message, true); }
  renderBranches();
}
function renderBranches() {
  const f = $('#branchFilter').value.toLowerCase();
  const local = state.branches.filter((b) => !b.name.startsWith('origin/'));
  const remote = state.branches.filter((b) => b.name.startsWith('origin/') && !local.find((l) => 'origin/' + l.name === b.name));
  const items = [...local, ...remote].filter((b) => !f || b.name.toLowerCase().includes(f));
  $('#branchList').innerHTML = items.map((b) => `
    <li data-branch="${esc(b.name)}" class="${b.current ? 'selected' : ''}">
      ${Art.icon('branch', 'repo-icon')}<span class="grow mono">${esc(b.name)}</span>
      ${b.name.startsWith('origin/') ? '<span class="badge">remoto</span>' : ''}
    </li>`).join('') || '<li class="empty">Nenhuma branch</li>';
}
$('#branchBtn').onclick = openBranches;
$('#branchFilter').oninput = renderBranches;
$('#branchFilter').onkeydown = (e) => { if (e.key === 'Escape') closePopups(); };
$('#branchList').onclick = async (e) => {
  const li = e.target.closest('li[data-branch]');
  if (!li) return;
  closePopups();
  const r = await busy('Trocando…', async () => { await api.git.checkout(state.current, li.dataset.branch); return true; });
  if (r) toast(`Em ${li.dataset.branch.replace(/^origin\//, '')}`);
  await refresh();
  if (state.tab === 'history') loadLog();
  if (state.tab === 'readme') loadReadme();
};
$('#newBranchBtn').onclick = async () => {
  const name = $('#branchFilter').value.trim().replace(/\s+/g, '-');
  if (!name) { toast('Digite o nome da branch', true); $('#branchFilter').focus(); return; }
  closePopups();
  const r = await busy('Criando…', async () => { await api.git.newBranch(state.current, name); return true; });
  if (r) toast(`${name} criada`);
  refresh();
};

// ---------------------------------------------------------------- histórico
async function loadLog() {
  if (!state.current) return;
  const log = await api.git.log(state.current).catch((e) => { toast(e.message, true); return []; });
  $('#logList').innerHTML = log.map((c) => `
    <li data-hash="${esc(c.hash)}">
      <span class="subj">${esc(c.subject)}</span>
      <span class="meta"><span>${esc(c.author)} · ${esc(c.date)}</span><code>${esc(c.short)}</code></span>
    </li>`).join('') || '<li class="empty">Nenhum commit</li>';
  showContent('#diffView');
  $('#diffView').innerHTML = '<div class="note">Selecione um commit.</div>';
}
$('#logList').onclick = async (e) => {
  const li = e.target.closest('li[data-hash]');
  if (!li) return;
  $$('#logList li').forEach((x) => x.classList.toggle('selected', x === li));
  const out = await api.git.show(state.current, li.dataset.hash).catch((err) => { toast(err.message, true); return ''; });
  const idx = out.search(/^diff --git /m);
  const header = idx >= 0 ? out.slice(0, idx) : out;
  const patch = idx >= 0 ? out.slice(idx) : '';
  const blocks = patch.split(/^diff --git .*$/m).filter((s) => s.trim());
  const names = [...patch.matchAll(/^diff --git a\/(.*) b\/(.*)$/gm)].map((m) => m[2]);
  showContent('#diffView');
  $('#diffView').innerHTML = `<pre class="raw">${esc(header.trim())}</pre>` + blocks.map((blk, i) => {
    const body = blk.split('\n').filter((l) => !/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(l)).join('\n');
    return `<div class="diff-head">${pathHtml(names[i] || '')}</div>${renderDiff(body)}`;
  }).join('');
};

// ---------------------------------------------------------------- README
let previewTimer;
async function loadReadme() {
  if (!state.current) return;
  showContent('#readmeView');
  try {
    const r = await api.readme.read(state.current);
    state.readme = { name: r.name, original: r.content, exists: r.exists };
    $('#readmeEditor').value = r.exists ? r.content : `# ${currentRepo()?.name || 'Projeto'}\n\nDescreva seu projeto aqui.\n`;
    $('#readmeName').textContent = r.name;
    $('#readmeMsg').value = r.exists ? `Atualiza ${r.name}` : `Cria ${r.name}`;
    renderPreview();
    updateReadmeState();
  } catch (e) { toast(e.message, true); }
}
// O README pode vir de qualquer repositório clonado: o HTML passa pelo DOMPurify, sem
// formulários, campos (só caixinhas de tarefa), estilos inline, <meta>/<base>/<link> nem javascript:.
// Assim um README não consegue simular uma tela do app (ex.: "cole seu token") nem navegar sozinho.
const PURIFY_OPTS = {
  ADD_TAGS: ['input'], ADD_ATTR: ['checked', 'disabled', 'type'], // caixinhas de lista de tarefas
  FORBID_TAGS: ['form', 'button', 'textarea', 'select', 'option', 'meta', 'base', 'link', 'style', 'iframe', 'frame', 'object', 'embed', 'dialog'],
  FORBID_ATTR: ['style', 'formaction', 'action', 'srcset', 'ping'],
};
function renderPreview() {
  const src = $('#readmeEditor').value;
  const prev = $('#readmePreview');
  // Sem o DOMPurify (ex.: "npm install" não rodou), mostra o texto puro em vez de HTML não filtrado.
  if (!window.marked || !window.DOMPurify) { prev.innerHTML = `<pre>${esc(src)}</pre>`; return; }
  const frag = window.DOMPurify.sanitize(window.marked.parse(src, { gfm: true, breaks: false }), { ...PURIFY_OPTS, RETURN_DOM_FRAGMENT: true });
  // <input> só como caixinha de lista de tarefas, sempre desativada
  frag.querySelectorAll('input').forEach((i) => { if (i.type !== 'checkbox') i.remove(); else i.disabled = true; });
  prev.innerHTML = '';
  prev.appendChild(frag);
  // imagens relativas não carregam fora do GitHub; indica isso
  prev.querySelectorAll('img').forEach((img) => { if (!/^(https?:|data:)/.test(img.getAttribute('src') || '')) img.alt = `[imagem: ${img.getAttribute('src')}]`; });
}
// Links do preview: abre no navegador só no clique (https) e nunca navega dentro do app.
$('#readmePreview').addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (href.startsWith('#')) return; // âncora dentro do próprio README
  e.preventDefault();
  if (/^https:\/\//i.test(href)) api.open.external(href).catch((err) => toast(err.message, true));
  else toast('Só links https abrem no navegador.', true);
});
function updateReadmeState() {
  const dirty = $('#readmeEditor').value !== state.readme.original;
  $('#readmeState').textContent = !state.readme.exists ? 'Sem README ainda' : dirty ? 'Não salvo' : 'Salvo';
}
$('#readmeEditor').addEventListener('input', () => {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 150);
  updateReadmeState();
});
$('#readmeEditor').addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { // Tab insere espaços em vez de trocar de campo
    e.preventDefault();
    const t = e.target; const s = t.selectionStart;
    t.setRangeText('  ', s, t.selectionEnd, 'end');
    t.dispatchEvent(new Event('input'));
  }
});
async function saveReadme() {
  if (!state.current) return false;
  await api.readme.write(state.current, state.readme.name, $('#readmeEditor').value);
  state.readme.original = $('#readmeEditor').value;
  state.readme.exists = true;
  updateReadmeState();
  return true;
}
$('#readmeSave').onclick = async () => { if (await busy('Salvando…', saveReadme)) { toast('README salvo'); refresh(); } };
async function readmeCommit(push) {
  const ok = await busy('Commit…', async () => {
    await saveReadme();
    await refresh();
    const f = state.status.files.find((x) => x.path === state.readme.name);
    if (!f) throw new Error('README sem alterações');
    await api.git.commit(state.current, [f], $('#readmeMsg').value || `Atualiza ${state.readme.name}`, '');
    return true;
  });
  if (!ok) return;
  celebrate('commit', { branch: state.status?.branch });
  await refresh();
  if (push) await doPush();
}
$('#readmeCommit').onclick = () => readmeCommit(false);
$('#readmeCommitPush').onclick = () => readmeCommit(true);
$('#readmeReload').onclick = () => {
  if ($('#readmeEditor').value === state.readme.original || confirm('Descartar o que você digitou?')) loadReadme();
};

// ---------------------------------------------------------------- abas
function setTab(tab) {
  if (state.tab === 'readme' && tab !== 'readme' && $('#readmeEditor').value !== state.readme.original && state.readme.exists) {
    if (!confirm('O README tem alterações não salvas. Sair mesmo assim?')) return;
  }
  state.tab = tab;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  for (const t of ['changes', 'history', 'readme']) $(`#tab-${t}`).classList.toggle('hidden', t !== tab);
  if (!state.current) return showContent('#welcome');
  if (tab === 'changes') { state.selectedFile = null; refresh(); }
  if (tab === 'history') loadLog();
  if (tab === 'readme') loadReadme();
}
$$('.tab').forEach((t) => (t.onclick = () => setTab(t.dataset.tab)));

// ---------------------------------------------------------------- clone
async function openClone() {
  closePopups();
  $('#cloneModal').classList.remove('hidden');
  $('#cloneDir').textContent = state.cloneDir;
  $('#cloneFilter').value = '';
  $('#cloneFilter').focus();
  state.cloneSel = null;
  $('#cloneBtn').disabled = true;
  if (!state.githubRepos) {
    $('#cloneList').innerHTML = '<li class="empty">Carregando…</li>';
    try { await fetchGithubRepos(); } catch (e) {
      $('#cloneList').innerHTML = `<li class="empty">${esc(e.message)}</li>`;
      return;
    }
  } else if (!reposRefreshing && Date.now() - (state.githubReposAt || 0) > 5 * 60 * 1000) {
    fetchGithubRepos(true).catch(() => {}); // lista antiga: mostra já e atualiza em segundo plano
  }
  renderCloneList();
}
const PT_PROGRESS = [
  [/^Receiving objects/i, 'Recebendo objetos'], [/^Resolving deltas/i, 'Resolvendo deltas'],
  [/^Updating files/i, 'Extraindo arquivos'], [/^remote: Counting objects/i, 'Contando objetos'],
  [/^remote: Compressing objects/i, 'Compactando no GitHub'], [/^remote: Enumerating/i, 'Listando objetos'],
  [/^Cloning into/i, 'Iniciando clone'],
];
api.on('progress', (line) => {
  const pct = (line.match(/(\d+)%/) || [])[1];
  const speed = (line.match(/\|\s*([\d.,]+ [KMG]iB\/s)/) || [])[1];
  const label = (PT_PROGRESS.find(([re]) => re.test(line)) || [null, line.slice(0, 60)])[1];
  $('#busyText').textContent = `${state.cloning ? state.cloning + ' · ' : ''}${label}${pct ? ` ${pct}%` : ''}${speed ? ` · ${speed}` : ''}`;
});
// O GitHub recusou o token (expirou ou foi revogado): sai e leva para a tela de entrar
// com um aviso. Os repositórios locais continuam na lista.
api.on('auth:expired', (login) => {
  sessionStorage.setItem(NOTICE_KEY, `O token${login ? ` de @${login}` : ''} expirou ou foi revogado. `
    + 'Clique em "Criar token", gere um novo e cole aqui para reconectar. Seus repositórios continuam na lista.');
  api.auth.logout().finally(() => location.reload());
});
function renderCloneList() {
  const f = $('#cloneFilter').value.toLowerCase();
  const local = new Set(state.repos.map((r) => (r.fullName || '').toLowerCase()));
  const list = (state.githubRepos || []).filter((r) => !f || r.fullName.toLowerCase().includes(f) || (r.description || '').toLowerCase().includes(f));
  $('#cloneList').innerHTML = list.map((r) => `
    <li data-full="${esc(r.fullName)}" class="${state.cloneSel === r.fullName ? 'selected' : ''}">
      ${Art.icon(r.private ? 'lock' : 'repo', 'repo-icon')}
      <span class="grow"><span class="full">${esc(r.fullName)}</span><span class="desc">${esc(r.description || '')}</span></span>
      ${r.language ? `<span class="lang">${esc(r.language)}</span>` : ''}
      ${local.has(r.fullName.toLowerCase()) ? `<span class="cloned" title="Já clonado">${Art.icon('check')}</span>` : ''}
    </li>`).join('') || '<li class="empty">Nada encontrado</li>';
}
$('#cloneFilter').oninput = renderCloneList;
$('#cloneList').onclick = (e) => {
  const li = e.target.closest('li[data-full]');
  if (!li) return;
  state.cloneSel = li.dataset.full;
  $('#cloneBtn').disabled = false;
  renderCloneList();
};
$('#cloneList').ondblclick = (e) => { if (e.target.closest('li[data-full]')) $('#cloneBtn').click(); };
$('#cloneDirBtn').onclick = async () => {
  state.cloneDir = await api.repos.chooseCloneDir();
  $('#cloneDir').textContent = state.cloneDir;
};
$('#cloneBtn').onclick = async () => {
  const r = state.githubRepos.find((x) => x.fullName === state.cloneSel);
  if (!r) return;
  $('#cloneModal').classList.add('hidden');
  state.cloning = r.fullName;
  const t0 = performance.now();
  const entry = await busy(`Clonando ${r.fullName}…`, () => api.repos.clone(r.cloneUrl, r.name));
  state.cloning = null;
  if (entry) console.log(`clone em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  if (entry) { toast(`${r.fullName} clonado`); await loadRepos(); }
};
$$('[data-close]').forEach((b) => (b.onclick = () => $('#cloneModal').classList.add('hidden')));

// ---------------------------------------------------------------- menus e ações
async function openVSCode() {
  if (!state.current) return toast('Selecione um repositório', true);
  try {
    await api.open.vscode(state.current);
    celebrate('vscode');
  } catch (e) { toast(e.message, true); }
}
$('#vscodeBtn').onclick = openVSCode;
$('#noChangesVscode').onclick = openVSCode;
$('#moreBtn').onclick = () => togglePopup('#moreMenu', $('#moreBtn'));
$('#userBtn').onclick = () => togglePopup('#userMenu', $('#userBtn'));
$('#moreMenu').onclick = async (e) => {
  // arte de fundo: escolha no próprio menu, que continua aberto para o estado ficar visível
  const arte = e.target.closest('[data-arte-opt]');
  if (arte) { window.Theme?.art.set(arte.dataset.arteOpt); return; }
  const tema = e.target.closest('[data-arte-tema-opt]');
  if (tema) { window.Theme?.art.tema.set(tema.dataset.arteTemaOpt); return; }
  const act = e.target.dataset.act;
  if (!act) return;
  closePopups();
  if (!state.current) return toast('Selecione um repositório', true);
  const repo = currentRepo();
  try {
    if (act === 'pull') await doPull();
    if (act === 'push') await doPush();
    if (act === 'fetch') await doFetch();
    if (act === 'folder') await api.open.folder(state.current);
    if (act === 'terminal') await api.open.terminal(state.current);
    if (act === 'github') {
      if (!repo.fullName) throw new Error('Sem remoto no GitHub');
      await api.open.external(`https://github.com/${repo.fullName}`);
    }
    if (act === 'remove' && confirm(`Remover "${repo.name}" da lista? Os arquivos continuam no disco.`)) {
      await api.repos.remove(state.current);
      await loadRepos();
    }
  } catch (err) { toast(err.message, true); }
};
$('#userMenu').onclick = async (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  closePopups();
  if (act === 'profile') api.open.external(state.user.html_url);
  if (act === 'switchToken') {
    showLogin({
      title: 'Trocar token',
      notice: `Conectado como @${state.user.login}. Cole um token novo (ou use o gh CLI); o atual só é trocado se o novo funcionar.`,
      cancellable: true,
    });
  }
  if (act === 'logout' && confirm('Sair da conta? Seus repositórios locais continuam na lista.')) {
    await api.auth.logout();
    state.githubRepos = null;
    location.reload();
  }
};
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.dropdown, .menu, .tb-btn')) closePopups();
});

// atalhos de teclado
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closePopups(); $('#cloneModal').classList.add('hidden'); }
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); window.Theme?.cycle(); return; }
  if (!e.ctrlKey || $('#app').classList.contains('hidden')) return;
  const k = e.key.toLowerCase();
  if (k === 't' && !e.shiftKey) { e.preventDefault(); $('#repoBtn').click(); }
  else if (k === 'b' && !e.shiftKey) { e.preventDefault(); openBranches(); }
  else if (k === 'a' && e.shiftKey) { e.preventDefault(); openVSCode(); }
  else if (k === 'p' && !e.shiftKey) { e.preventDefault(); if (state.current) doPush(); }
  else if (k === 'p' && e.shiftKey) { e.preventDefault(); if (state.current) doPull(); }
  else if (k === 's' && state.tab === 'readme') { e.preventDefault(); $('#readmeSave').click(); }
  else if (k === 'enter' && state.tab === 'changes') { e.preventDefault(); doCommit(); }
  else if (k === 'o' && !e.shiftKey) { e.preventDefault(); openClone(); }
  else if (k === 'r' && !e.shiftKey) { e.preventDefault(); refresh(); }
  else if (k === 'r' && e.shiftKey) { e.preventDefault(); refreshRepos(); }
  else if (/^[1-9]$/.test(e.key)) { // Ctrl+1..9 troca rápido entre os primeiros projetos
    const r = state.repos[+e.key - 1];
    if (r) { e.preventDefault(); selectRepo(r.path); }
  }
});

// atualiza ao voltar para a janela e periodicamente
window.addEventListener('focus', () => { if (state.tab === 'changes') refresh(true); });
setInterval(() => { if (document.hasFocus() && state.tab === 'changes') refresh(false); }, 5000);

start();
