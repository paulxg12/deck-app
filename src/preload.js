const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  pick: () => ipcRenderer.invoke('project:pick'),
  initial: () => ipcRenderer.invoke('project:initial'),
  start: (id, cols, rows, withTask) => ipcRenderer.invoke('agent:start', id, cols, rows, withTask),
  requestPlan: (lead, feature) => ipcRenderer.invoke('plan:request', lead, feature),
  approvePlan: tasks => ipcRenderer.invoke('plan:approve', tasks),
  markDone: agent => ipcRenderer.invoke('task:done', agent),
  endRun: () => ipcRenderer.invoke('run:end'),
  combine: () => ipcRenderer.invoke('run:combine'),
  test: command => ipcRenderer.invoke('run:test', command),
  stopTests: () => ipcRenderer.invoke('run:stopTests'),
  merge: untested => ipcRenderer.invoke('run:merge', untested),
  reopen: agent => ipcRenderer.invoke('task:reopen', agent),
  onStale: cb => ipcRenderer.on('review:stale', () => cb()),
  onPlan: cb => ipcRenderer.on('plan:proposed', (_, p) => cb(p)),
  onRun: cb => ipcRenderer.on('run:changed', (_, p) => cb(p)),
  stopAll: () => ipcRenderer.invoke('agent:stopAll'),
  write: (id, data) => ipcRenderer.send('agent:write', id, data),
  resize: (id, cols, rows) => ipcRenderer.send('agent:resize', id, cols, rows),
  post: (text, re) => ipcRenderer.invoke('room:post', text, re),
  onRoom: cb => ipcRenderer.on('room:entries', (_, p) => cb(p)),
  onConnected: cb => ipcRenderer.on('agent:connected', (_, p) => cb(p)),
  onData: cb => ipcRenderer.on('agent:data', (_, p) => cb(p)),
  onExit: cb => ipcRenderer.on('agent:exit', (_, p) => cb(p))
});
