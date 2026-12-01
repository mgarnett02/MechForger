// Exposes a small, file-only API to the page: save and open design files via native dialogs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mechforgerFiles', {
  /** Ask where to save, then write `text`. Resolves to the file name, or null if cancelled. */
  save: (suggestedName, text) => ipcRenderer.invoke('design:save', suggestedName, text),
  /** Ask which file to open. Resolves to { name, text }, or null if cancelled. */
  open: () => ipcRenderer.invoke('design:open'),
  /** MechForger's own Save / Load dialogs: the starting folder (the last one used, or Documents\MechForger). */
  home: () => ipcRenderer.invoke('files:home'),
  /** A folder's subfolders and .json files: { folder, parent, folders, files: [{ name, modified, text }] }. */
  list: (folder) => ipcRenderer.invoke('files:list', folder),
  /** Write a design into a folder; resolves to { saved } or, unless `overwrite`, { exists } if the file is there. */
  write: (folder, name, text, overwrite) => ipcRenderer.invoke('files:write', folder, name, text, overwrite),
  /** Remember a folder as the last one used (after loading from it). */
  used: (folder) => ipcRenderer.invoke('files:used', folder),
  /** Pick another folder with the system folder picker; resolves to its path, or null. */
  chooseFolder: (start) => ipcRenderer.invoke('files:chooseFolder', start),
});

contextBridge.exposeInMainWorld('mechforgerPrint', {
  /**
   * Print the page in portrait on 'letter' or 'a4' paper: through the system dialog, or with `direct`
   * ({ deviceName, copies, color }) straight to that printer. Resolves to { ok, reason }.
   */
  print: (paper, direct) => ipcRenderer.invoke('sheet:print', paper, direct),
  /** The printers available, as { name, displayName, isDefault }. */
  printers: () => ipcRenderer.invoke('sheet:printers'),
  /** Show the record sheets as they will print, in a preview window that can print or save them. */
  preview: (paper, title) => ipcRenderer.invoke('sheet:preview', paper, title),
});
