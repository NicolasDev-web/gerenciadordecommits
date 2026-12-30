// Processo principal do Electron: janela, configuração local, git e API do GitHub.
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeTheme } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const os = require('os');
const { execFile, spawn } = require('child_process');

const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');

// ---------------------------------------------------------------- config ---
function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
  } catch {
    return { repos: [], lastRepo: null, cloneDir: path.join(os.homedir(), 'GitHub'), token: null };
  }
}
function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
}
let config;

// Relê o config.json do disco (pode ter sido mudado fora do app). Os dados de autenticação
// continuam os da memória, coerentes com o token decifrado em cache e os cabeçalhos do git.
// Arquivo ausente ou corrompido: mantém o config atual.
function reloadConfig() {
  let disk;
  try { disk = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8')); } catch { return; }
  if (!disk || typeof disk !== 'object' || Array.isArray(disk)) return;
  config = {
    ...config,
    ...disk,
    token: config.token,
    tokenEncrypted: config.tokenEncrypted,
    user: config.user,
    repos: Array.isArray(disk.repos)
      ? disk.repos.filter((r) => r && typeof r.path === 'string' && typeof r.name === 'string')
      : config.repos,
    cloneDir: typeof disk.cloneDir === 'string' && disk.cloneDir ? disk.cloneDir : config.cloneDir,
  };
}

// Subpastas diretas de root que têm .git (1 nível; ocultas são ignoradas).
function listGitDirs(root) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const dir = path.join(root, e.name);
    try {
      const isDir = e.isDirectory() || (e.isSymbolicLink() && fs.statSync(dir).isDirectory());
      if (isDir && fs.existsSync(path.join(dir, '.git'))) out.push(dir);
    } catch {}
  }
  return out.sort();
}

let tokenCache; // token decifrado fica em memória (decifrar a cada comando é lento)
function getToken() {
  if (tokenCache !== undefined) return tokenCache;
  tokenCache = readToken();
  return tokenCache;
}
function readToken() {
  if (!config.token) return null;
  try {
    if (config.tokenEncrypted && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(config.token, 'base64'));
    }
    return Buffer.from(config.token, 'base64').toString('utf8');
  } catch {
    return null;
  }
}
function setToken(token) {
  tokenCache = undefined;
  authArgsCache = null;
  if (!token) {
    config.user = null;
    config.token = null;
    config.tokenEncrypted = false;
  } else if (safeStorage.isEncryptionAvailable()) {
    config.token = safeStorage.encryptString(token).toString('base64');
    config.tokenEncrypted = true;
  } else {
    // Sem chaveiro do sistema: guarda apenas no arquivo de config (permissão 600).
    config.token = Buffer.from(token, 'utf8').toString('base64');
    config.tokenEncrypted = false;
  }
  saveConfig(config);
}

// ------------------------------------------------------- token expirado ---
// Quando o GitHub recusa o token guardado (expirou, foi revogado ou perdeu permissão),
// avisa a interface uma única vez para ela levar à tela de reconectar.
let mainWin = null;
let authExpiredSent = false;
function notifyAuthExpired() {
  if (authExpiredSent || !getToken()) return;
  authExpiredSent = true;
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('auth:expired', config.user?.login || null);
}
// Mensagens do git quando o token enviado no cabeçalho é recusado.
// Só conta se o erro for do github.com (o token não vale para remotos de outros servidores).
const GIT_AUTH_FAIL = /Authentication failed|Invalid username or password|could not read Username|Bad credentials|returned error: 401/i;
const gitAuthFailed = (msg) => GIT_AUTH_FAIL.test(msg) && /github\.com/i.test(msg);

// ---------------------------------------------------------------- github ---
async function gh(endpoint, opts = {}) {
  const usingStored = !opts.token;
  const token = opts.token || getToken();
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method: opts.method || 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'meu-github-desktop',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).message || msg; } catch {}
    if (res.status === 401) {
      if (usingStored) notifyAuthExpired();
      const err = new Error('GitHub: token inválido, expirado ou revogado. Gere um novo token e entre de novo.');
      err.status = 401;
      throw err;
    }
    throw new Error(`GitHub: ${msg}`);
  }
  if (opts.raw) return { data: await res.json(), link: res.headers.get('link') };
  return res.json();
}

// ------------------------------------------------------------------- git ---
let authArgsCache = null;
function authArgs() {
  if (authArgsCache) return authArgsCache;
  const token = getToken();
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  authArgsCache = ['-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`];
  return authArgsCache;
}

// Ambiente do git: sem prompts, saída em inglês (para o parser) e sem travas opcionais
// (o "git status" periódico não briga com outros comandos pelo index.lock).
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' };

// auth fica ligado por padrão: com clone parcial, o git pode buscar arquivos sob demanda
// em qualquer comando (histórico, checkout), e repositórios privados precisam do token.
function git(cwd, args, { auth = true, allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    const full = [...(auth ? authArgs() : []), ...args];
    execFile('git', full, {
      cwd,
      maxBuffer: 256 * 1024 * 1024,
      env: GIT_ENV,
    }, (err, stdout, stderr) => {
      if (err && !allowFail) {
        const msg = (stderr || err.message || '').toString().trim();
        if (auth && gitAuthFailed(msg)) notifyAuthExpired();
        reject(new Error(msg.replace(/AUTHORIZATION: basic \S+/g, 'AUTHORIZATION: ***')));
      } else {
        resolve({ stdout: stdout.toString(), stderr: stderr.toString(), code: err ? err.code : 0 });
      }
    });
  });
}

// Versão do git que transmite o progresso (stderr) linha a linha, usada no clone.
function gitStream(cwd, args, onProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...authArgs(), ...args], { cwd, env: GIT_ENV });
    let errTail = '';
    let last = 0;
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      errTail = (errTail + text).slice(-4000);
      const now = Date.now();
      if (onProgress && now - last > 100) { // no máximo 10 atualizações por segundo
        last = now;
        const lines = text.split(/[\r\n]+/).filter(Boolean);
        if (lines.length) onProgress(lines[lines.length - 1]);
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve();
      if (gitAuthFailed(errTail)) notifyAuthExpired();
      reject(new Error(errTail.trim().split('\n').slice(-3).join('\n').replace(/AUTHORIZATION: basic \S+/g, 'AUTHORIZATION: ***')));
    });
  });
}

function parseStatus(raw) {
  const parts = raw.split('\0');
  const files = [];
  let branch = null, upstream = null, ahead = 0, behind = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (p.startsWith('## ')) {
      let h = p.slice(3).replace(/^(No commits yet on |Initial commit on )/, '');
      let info = '';
      const br = h.indexOf(' [');
      if (br >= 0) { info = h.slice(br + 2, -1); h = h.slice(0, br); }
      const [b0, up] = h.split('...');
      branch = b0 === 'HEAD (no branch)' ? '(sem branch)' : b0;
      upstream = up || null;
      const a = info.match(/ahead (\d+)/); const b = info.match(/behind (\d+)/);
      ahead = a ? +a[1] : 0; behind = b ? +b[1] : 0;
      continue;
    }
    const xy = p.slice(0, 2);
    let file = p.slice(3);
    let from = null;
    if (xy[0] === 'R' || xy[0] === 'C') { from = parts[++i]; }
    let kind = 'modified';
    if (xy === '??') kind = 'new';
    else if (xy.includes('D')) kind = 'deleted';
    else if (xy.includes('A')) kind = 'new';
    else if (xy[0] === 'R') kind = 'renamed';
    else if (xy.includes('U') || xy === 'AA' || xy === 'DD') kind = 'conflict';
    files.push({ path: file, from, xy, kind });
  }
  return { branch, upstream, ahead, behind, files };
}

const identityOk = new Set();
async function ensureIdentity(cwd) {
  if (identityOk.has(cwd)) return;
  const [e, n] = await Promise.all([
    git(cwd, ['config', 'user.email'], { allowFail: true, auth: false }),
    git(cwd, ['config', 'user.name'], { allowFail: true, auth: false }),
  ]);
  const email = e.stdout.trim(), name = n.stdout.trim();
  if (email && name) { identityOk.add(cwd); return; }
  const user = config.user || await gh('/user');
  if (!name) await git(cwd, ['config', 'user.name', user.name || user.login]);
  if (!email) await git(cwd, ['config', 'user.email', `${user.id}+${user.login}@users.noreply.github.com`]);
  identityOk.add(cwd);
}

function findReadme(repoPath) {
  const names = fs.readdirSync(repoPath);
  const pref = ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README.markdown', 'README', 'README.txt'];
  for (const n of pref) if (names.includes(n)) return n;
  return names.find((n) => /^readme(\.|$)/i.test(n)) || null;
}

// --------------------------------------------------------------- handlers ---
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });
}

function registerHandlers(win) {
  mainWin = win;
  // cache da lista de repositórios do GitHub (ver 'github:repos'); zerado ao trocar de token
  let reposCache = null, reposCacheAt = 0, reposInflight = null, reposSeq = 0, reposCacheSeq = 0;

  // Autenticação
  // Abre na hora com o usuário guardado; confere o token com o GitHub em segundo plano.
  const slimUser = (u) => ({ login: u.login, name: u.name, id: u.id, avatar_url: u.avatar_url, html_url: u.html_url });
  handle('auth:status', async () => {
    if (!getToken()) return null;
    if (config.user) {
      // token recusado (401): gh() já avisa a interface com 'auth:expired'
      gh('/user').then((u) => { config.user = slimUser(u); saveConfig(config); }).catch(() => {});
      return config.user;
    }
    try {
      config.user = slimUser(await gh('/user'));
    } catch (err) {
      if (err.status === 401) return null; // vai para a tela de entrar (com o aviso de token expirado)
      throw err;
    }
    saveConfig(config);
    return config.user;
  });
  // Troca de conta/token: nada da sessão anterior pode vazar para a nova.
  const resetSession = () => {
    reposCache = null; reposCacheAt = 0; reposInflight = null; reposSeq++; reposCacheSeq = reposSeq;
    authExpiredSent = false;
  };
  const loginWith = async (token, invalidMsg) => {
    if (!token) throw new Error('Cole um token do GitHub.');
    let user;
    try { user = await gh('/user', { token }); } catch (err) {
      throw err.status === 401 ? new Error(invalidMsg) : err;
    }
    resetSession();
    setToken(token);
    config.user = slimUser(user);
    saveConfig(config);
    return config.user;
  };
  handle('auth:login', async (token) => loginWith(
    (token || '').trim(),
    'Token inválido ou expirado. Clique em "Criar token" para gerar um novo.',
  ));
  handle('auth:fromGhCli', async () => {
    const token = await new Promise((resolve, reject) => {
      execFile('gh', ['auth', 'token'], (err, out) => (err ? reject(new Error('GitHub CLI (gh) não encontrado ou sem login. Rode "gh auth login" primeiro.')) : resolve(out.toString().trim())));
    });
    return loginWith(token, 'O token do gh CLI também expirou. Rode "gh auth login" no terminal e tente de novo.');
  });
  handle('auth:logout', async () => { resetSession(); setToken(null); return true; });

  // Repositórios do GitHub
  // Busca a 1ª página, descobre quantas existem pelo cabeçalho Link e baixa o resto em paralelo.
  // O resultado fica em cache por 5 minutos (e é pré-carregado logo após o login).
  const fetchAllRepos = async () => {
    const q = (page) => `/user/repos?per_page=100&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`;
    const first = await gh(q(1), { raw: true });
    const all = [...first.data];
    const lastMatch = (first.link || '').match(/[?&]page=(\d+)>; rel="last"/);
    const last = Math.min(lastMatch ? +lastMatch[1] : 1, 30);
    if (last > 1) {
      const rest = await Promise.all(Array.from({ length: last - 1 }, (_, i) => gh(q(i + 2))));
      for (const b of rest) all.push(...b);
    }
    return all.map((r) => ({
      fullName: r.full_name, name: r.name, owner: r.owner.login, private: r.private,
      description: r.description, cloneUrl: r.clone_url, htmlUrl: r.html_url,
      updatedAt: r.updated_at, defaultBranch: r.default_branch, language: r.language,
    }));
  };
  handle('github:repos', async (force = false) => {
    if (!force && reposCache && Date.now() - reposCacheAt < 5 * 60 * 1000) return reposCache;
    // Com force, não reaproveita uma busca já em andamento (ela pode ter começado antes
    // de o repositório ser criado). Só a busca mais recente pode gravar o cache.
    if (force || !reposInflight) {
      const seq = ++reposSeq;
      const p = fetchAllRepos().then((r) => {
        if (seq >= reposCacheSeq) { reposCache = r; reposCacheAt = Date.now(); reposCacheSeq = seq; }
        return r;
      }).finally(() => { if (reposInflight === p) reposInflight = null; });
      reposInflight = p;
    }
    return reposInflight;
  });

  // Repositórios locais
  handle('repos:list', async () => ({
    repos: config.repos.filter((r) => fs.existsSync(r.path)),
    lastRepo: config.lastRepo,
    cloneDir: config.cloneDir,
  }));
  handle('repos:select', async (repoPath) => { config.lastRepo = repoPath; saveConfig(config); return true; });
  handle('repos:remove', async (repoPath) => {
    config.repos = config.repos.filter((r) => r.path !== repoPath);
    if (config.lastRepo === repoPath) config.lastRepo = config.repos[0]?.path || null;
    // lembra a remoção: a varredura da pasta de clones (repos:refresh) não traz de volta
    config.ignoredRepos = [...new Set([...(config.ignoredRepos || []), repoPath])];
    saveConfig(config);
    return true;
  });
  // select: torna o repositório o selecionado (lastRepo); save: grava o config na hora.
  const addRepo = async (dir, { select = true, save = true } = {}) => {
    const top = (await git(dir, ['rev-parse', '--show-toplevel'])).stdout.trim();
    const remote = (await git(top, ['remote', 'get-url', 'origin'], { allowFail: true })).stdout.trim();
    const m = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
    const entry = { path: top, name: path.basename(top), fullName: m ? m[1] : null };
    config.repos = config.repos.filter((r) => r.path !== top);
    config.repos.push(entry);
    config.repos.sort((a, b) => a.name.localeCompare(b.name));
    if (config.ignoredRepos) config.ignoredRepos = config.ignoredRepos.filter((p) => p !== top);
    if (select) config.lastRepo = top;
    if (save) saveConfig(config);
    return entry;
  };
  // Atualizar: relê o config do disco, procura repositórios novos na pasta de clones
  // (ex.: clonados pelo terminal) e descarta o cache da lista do GitHub.
  handle('repos:refresh', async () => {
    reloadConfig();
    const known = new Set(config.repos.map((r) => r.path));
    const ignored = new Set(config.ignoredRepos || []);
    const added = [];
    for (const dir of listGitDirs(config.cloneDir)) {
      let real = dir;
      try { real = fs.realpathSync(dir); } catch {}
      if (known.has(dir) || known.has(real) || ignored.has(dir) || ignored.has(real)) continue;
      try {
        const entry = await addRepo(dir, { select: false, save: false });
        if (!known.has(entry.path)) { known.add(entry.path); added.push({ name: entry.name, path: entry.path }); }
      } catch {} // pasta com .git quebrado, sem permissão etc.: ignora
    }
    if (added.length) saveConfig(config);
    reposCache = null; reposCacheAt = 0;
    return { added };
  });
  handle('repos:addExisting', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Escolha a pasta do repositório', properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    try {
      return await addRepo(res.filePaths[0]);
    } catch {
      throw new Error('Essa pasta não é um repositório git.');
    }
  });
  handle('repos:chooseCloneDir', async () => {
    const res = await dialog.showOpenDialog(win, { title: 'Pasta onde os repositórios serão clonados', defaultPath: config.cloneDir, properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths[0]) return config.cloneDir;
    config.cloneDir = res.filePaths[0];
    saveConfig(config);
    return config.cloneDir;
  });
  handle('repos:clone', async (cloneUrl, name) => {
    fs.mkdirSync(config.cloneDir, { recursive: true });
    // "dono/nome" do repositório (compara remotos sem ligar para .git, maiúsculas ou ssh/https)
    const slug = (url) => ((url || '').match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i) || [])[1]?.toLowerCase() || null;
    const want = slug(cloneUrl);
    const owner = want ? want.split('/')[0] : 'outro';
    // Pasta que já existe: se for um clone deste mesmo repositório, só adiciona à lista.
    // Se for outro (ex.: um fork com o mesmo nome), tenta "dono-nome" em vez de fingir que clonou.
    let dest = null;
    for (const cand of [path.join(config.cloneDir, name), path.join(config.cloneDir, `${owner}-${name}`)]) {
      if (!fs.existsSync(cand)) { dest = cand; break; }
      if (!fs.existsSync(path.join(cand, '.git'))) continue;
      const origin = (await git(cand, ['remote', 'get-url', 'origin'], { allowFail: true, auth: false })).stdout.trim();
      if (want && slug(origin) === want) return addRepo(cand);
    }
    if (!dest) throw new Error(`Já existem pastas "${name}" e "${owner}-${name}" em ${config.cloneDir} com outro conteúdo. Escolha outra pasta de clones.`);
    // Clone parcial (--filter=blob:none): baixa todo o histórico de commits, mas só o conteúdo
    // dos arquivos da versão atual. Versões antigas são buscadas sob demanda. Bem mais rápido.
    // feature.manyFiles liga index v4 + cache de não rastreados: "git status" fica mais rápido.
    const send = (line) => { if (!win.isDestroyed()) win.webContents.send('progress', line); };
    await gitStream(config.cloneDir, [
      '-c', 'pack.threads=0', '-c', 'checkout.workers=0',
      'clone', '--progress', '--filter=blob:none', '--config', 'feature.manyFiles=true',
      '--config', 'core.untrackedCache=true', cloneUrl, dest,
    ], send);
    return addRepo(dest);
  });

  // Git
  handle('git:status', async (repo) => parseStatus((await git(repo, ['status', '--porcelain=v1', '--branch', '-z', '-uall', '--no-renames'], { auth: false })).stdout));
  handle('git:diff', async (repo, file) => {
    // Uma única chamada ao git: arquivo não rastreado é lido direto do disco.
    let out = null;
    if (file.xy !== '??') {
      out = await git(repo, ['diff', '--no-color', '--no-ext-diff', '-M', 'HEAD', '--', file.path, ...(file.from ? [file.from] : [])], { allowFail: true });
      if (out.code !== 0) out = null; // repositório sem nenhum commit ainda
    }
    if (!out) {
      const full = path.join(repo, file.path);
      if (!fs.existsSync(full)) return '';
      const buf = fs.readFileSync(full);
      if (buf.includes(0)) return 'Arquivo binário';
      const lines = buf.toString('utf8').split('\n');
      if (lines[lines.length - 1] === '') lines.pop();
      return `@@ -0,0 +1,${lines.length} @@ arquivo novo\n` + lines.map((l) => '+' + l).join('\n');
    }
    return out.stdout.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ |similarity|rename |new file|deleted file)/.test(l)).join('\n');
  });
  handle('git:commit', async (repo, files, summary, description) => {
    if (!summary || !summary.trim()) throw new Error('Escreva um resumo para o commit.');
    if (!files.length) throw new Error('Selecione ao menos um arquivo.');
    await ensureIdentity(repo);
    const paths = [];
    for (const f of files) { paths.push(f.path); if (f.from) paths.push(f.from); }
    const chunks = (list, fn) => list.reduce((p, _, i) => (i % 1000 ? p : p.then(() => fn(list.slice(i, i + 1000)))), Promise.resolve());
    // Merge em andamento (ex.: pull com conflito resolvido): o commit tem de ser o de merge.
    // Um "git reset" aqui apagaria o MERGE_HEAD e o merge viraria um commit comum.
    const merging = (await git(repo, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true, auth: false })).code === 0;
    if (merging) {
      const marked = [];
      for (const f of files) {
        try {
          const txt = fs.readFileSync(path.join(repo, f.path), 'utf8');
          if (/^<{7} |^>{7} /m.test(txt)) marked.push(f.path);
        } catch {}
      }
      if (marked.length) throw new Error(`Ainda há marcas de conflito (<<<<<<< / >>>>>>>) em: ${marked.slice(0, 5).join(', ')}. Resolva antes de concluir o merge.`);
    } else {
      // Tira do stage só o que estava no stage e não foi marcado (sem mexer no resto do índice).
      const selected = new Set(paths);
      const staged = (await git(repo, ['diff', '--cached', '--name-only', '-z', '--no-renames'], { allowFail: true, auth: false })).stdout
        .split('\0').filter((p) => p && !selected.has(p));
      const hasHead = (await git(repo, ['rev-parse', '-q', '--verify', 'HEAD'], { allowFail: true, auth: false })).code === 0;
      await chunks(staged, (part) => git(repo, hasHead ? ['reset', '-q', '--', ...part] : ['rm', '-q', '--cached', '-r', '--', ...part], { auth: false }));
    }
    await chunks(paths, (part) => git(repo, ['add', '-A', '--', ...part], { auth: false }));
    const args = ['commit', '-m', summary.trim()];
    if (description && description.trim()) args.push('-m', description.trim());
    return (await git(repo, args)).stdout;
  });
  handle('git:push', async (repo) => {
    const up = await git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFail: true, auth: false });
    if (up.code !== 0) return (await git(repo, ['push', '-u', 'origin', 'HEAD'], { auth: true })).stderr;
    return (await git(repo, ['push'], { auth: true })).stderr;
  });
  handle('git:pull', async (repo) => (await git(repo, ['pull', '--no-rebase', '--no-edit'], { auth: true })).stdout);
  handle('git:fetch', async (repo) => (await git(repo, ['fetch', '--prune', '--no-tags', 'origin'], { auth: true })).stderr);
  handle('git:log', async (repo) => {
    const out = await git(repo, ['log', '-n', '200', '--date=format:%d/%m/%Y %H:%M', '--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s%x1e'], { allowFail: true });
    return out.stdout.split('\x1e').map((s) => s.trim()).filter(Boolean).map((s) => {
      const [hash, short, author, date, subject] = s.split('\x1f');
      return { hash, short, author, date, subject };
    });
  });
  handle('git:show', async (repo, hash) => {
    const out = await git(repo, ['show', '--no-color', '--stat', '--patch', '--format=%an <%ae>%n%ad%n%n%B', hash]);
    return out.stdout;
  });
  handle('git:branches', async (repo) => {
    const out = await git(repo, ['branch', '-a', '--format=%(refname:short)%09%(HEAD)']);
    const list = out.stdout.split('\n').filter(Boolean).map((l) => {
      const [name, head] = l.split('\t');
      return { name, current: head === '*' };
    }).filter((b) => b.name !== 'origin/HEAD' && b.name !== 'origin');
    return list;
  });
  handle('git:checkout', async (repo, branch) => {
    if (branch.startsWith('origin/')) {
      const local = branch.slice(7);
      const exists = (await git(repo, ['rev-parse', '--verify', local], { allowFail: true })).code === 0;
      return (await git(repo, exists ? ['checkout', local] : ['checkout', '-b', local, '--track', branch])).stderr;
    }
    return (await git(repo, ['checkout', branch])).stderr;
  });
  handle('git:newBranch', async (repo, name) => (await git(repo, ['checkout', '-b', name])).stderr);
  handle('git:discard', async (repo, file) => {
    if (file.kind === 'new' && file.xy === '??') {
      fs.rmSync(path.join(repo, file.path), { force: true, recursive: true });
    } else {
      await git(repo, ['checkout', 'HEAD', '--', file.path]);
    }
    return true;
  });

  // README
  handle('readme:read', async (repo) => {
    const name = findReadme(repo);
    if (!name) return { name: 'README.md', content: '', exists: false };
    return { name, content: fs.readFileSync(path.join(repo, name), 'utf8'), exists: true };
  });
  handle('readme:write', async (repo, name, content) => {
    if (name.includes('/') || name.includes('\\') || name.includes('..')) throw new Error('Nome inválido.');
    fs.writeFileSync(path.join(repo, name), content, 'utf8');
    return true;
  });

  // Integrações externas
  handle('open:vscode', async (repo) => {
    const candidates = [
      ['code', [repo]],
      ['codium', [repo]],
      ['/usr/share/code/bin/code', [repo]],
      ['/snap/bin/code', [repo]],
      ['flatpak', ['run', 'com.visualstudio.code', repo]],
    ];
    for (const [cmd, args] of candidates) {
      const ok = await new Promise((resolve) => {
        const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
        child.on('error', () => resolve(false));
        child.on('spawn', () => { child.unref(); resolve(true); });
      });
      if (ok) return cmd;
    }
    throw new Error('VS Code não encontrado. Instale com: sudo apt install ./code_*.deb (baixado de code.visualstudio.com).');
  });
  handle('open:folder', async (repo) => shell.openPath(repo));
  handle('open:terminal', async (repo) => {
    for (const cmd of ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xfce4-terminal', 'xterm']) {
      const ok = await new Promise((resolve) => {
        const child = spawn(cmd, [], { cwd: repo, detached: true, stdio: 'ignore' });
        child.on('error', () => resolve(false));
        child.on('spawn', () => { child.unref(); resolve(true); });
      });
      if (ok) return cmd;
    }
    throw new Error('Nenhum terminal encontrado.');
  });
  handle('open:external', async (url) => {
    if (!/^https:\/\//.test(url)) throw new Error('URL inválida');
    return shell.openExternal(url);
  });
}

// ---------------------------------------------------------------- window ---
function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Meu GitHub Desktop',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1710' : '#efe6cf',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  // Links externos abrem no navegador, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Recarregar a própria tela é permitido (o "Sair" e o aviso de token expirado recarregam
  // a página para voltar ao login); qualquer outra navegação é bloqueada.
  const INDEX_URL = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
  win.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] === INDEX_URL) return;
    // Só bloqueia: navegação automática (ex.: README malicioso) nunca vira abrir o navegador.
    // Links clicados no preview do README são abertos pelo renderer (api.open.external).
    e.preventDefault();
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });
  registerHandlers(win);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  config = loadConfig();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
