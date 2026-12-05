const { contextBridge, ipcRenderer } = require('electron');
const inv = c => (...a) => ipcRenderer.invoke(c, ...a);
const events = ['launcher:log', 'launcher:progress', 'launcher:dl', 'launcher:closed', 'launcher:error', 'launcher:status', 'mods:downloaded', 'voice:pick'];
contextBridge.exposeInMainWorld('redland', {
  versions: inv('launcher:versions'), installed: inv('launcher:installed'),
  profiles: inv('launcher:profiles'), addProfile: inv('launcher:addProfile'), removeProfile: inv('launcher:removeProfile'),
  getSettings: inv('settings:get'), setSettings: inv('settings:set'),
  pickJava: inv('launcher:pickJava'), microsoftLogin: inv('launcher:microsoftLogin'),
  launch: inv('launcher:launch'), storage: inv('launcher:storage'), openFolder: inv('launcher:openFolder'),
  installFiles: inv('launcher:installFiles'), listFiles: inv('launcher:listFiles'), removeFile: inv('launcher:removeFile'), toggleFile: inv('launcher:toggleFile'),
  modSearch: inv('mods:search'), modInstall: inv('mods:install'), setWebType: inv('mods:setWebType'),
  boostSystem: inv('boost:system'), boostApply: inv('boost:apply'), boostRestore: inv('boost:restore'),
  openExternal: u => ipcRenderer.invoke('app:openExternal', u),
  pickResult: p => ipcRenderer.send('voice:picked', p),
  on: (ch, fn) => { if (events.includes(ch)) ipcRenderer.on(ch, (_e, d) => fn(d)); }
});
