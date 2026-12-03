// Ponte segura entre a interface e o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, ...args) => {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.data;
};

const channels = [
  'auth:status', 'auth:login', 'auth:fromGhCli', 'auth:logout',
  'github:repos',
  'repos:list', 'repos:select', 'repos:remove', 'repos:addExisting', 'repos:chooseCloneDir', 'repos:clone',
  'repos:refresh',
  'git:status', 'git:diff', 'git:commit', 'git:push', 'git:pull', 'git:fetch', 'git:log', 'git:show',
  'git:branches', 'git:checkout', 'git:newBranch', 'git:discard',
  'readme:read', 'readme:write',
  'open:vscode', 'open:folder', 'open:terminal', 'open:external',
];

const api = {};
for (const ch of channels) {
  const [ns, fn] = ch.split(':');
  api[ns] = api[ns] || {};
  api[ns][fn] = (...args) => call(ch, ...args);
}

// Eventos enviados pelo processo principal (progresso do clone, token expirado).
api.on = (event, cb) => {
  if (!['progress', 'auth:expired'].includes(event)) return;
  ipcRenderer.on(event, (_e, ...args) => cb(...args));
};

contextBridge.exposeInMainWorld('api', api);
