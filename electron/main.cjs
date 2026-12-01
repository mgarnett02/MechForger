// Electron entry point: shows the built MechForger UI (dist/) in a desktop window.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Design files: each design is saved as its own .json file, by default in Documents\MechForger.
const JSON_FILTERS = [{ name: 'MechForger design', extensions: ['json'] }];
let lastFolder = null;

function designFolder() {
  if (lastFolder && fs.existsSync(lastFolder)) return lastFolder;
  const folder = path.join(app.getPath('documents'), 'MechForger');
  try { fs.mkdirSync(folder, { recursive: true }); } catch { return app.getPath('documents'); }
  return folder;
}

/** Keep a file name to safe characters and a .json extension. */
function safeName(name) {
  const base = String(name).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'Unnamed';
  return /\.json$/i.test(base) ? base : `${base}.json`;
}

ipcMain.handle('design:save', async (event, suggestedName, text) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Save design',
    defaultPath: path.join(designFolder(), safeName(suggestedName)),
    filters: JSON_FILTERS,
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, String(text), 'utf8');
  lastFolder = path.dirname(filePath);
  return path.basename(filePath);
});

ipcMain.handle('design:open', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Load design',
    defaultPath: designFolder(),
    filters: JSON_FILTERS,
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  lastFolder = path.dirname(filePaths[0]);
  return { name: path.basename(filePaths[0]), text: fs.readFileSync(filePaths[0], 'utf8') };
});

// MechForger's own Save / Load dialogs work on one folder at a time: list it, read a design, write a design.
// Every call names the folder; files must be plain .json names inside it (no paths, so nothing outside it).
const MAX_FILES = 1000;
const MAX_BYTES = 4 * 1024 * 1024;

function folderOrThrow(folder) {
  const dir = path.resolve(String(folder || ''));
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('That folder no longer exists');
  return dir;
}
function fileIn(folder, name) {
  const base = String(name || '');
  if (!base || base !== path.basename(base) || !/\.json$/i.test(base)) throw new Error('Not a design file name');
  return path.join(folderOrThrow(folder), base);
}

ipcMain.handle('files:home', () => designFolder());

ipcMain.handle('files:list', (_event, folder) => {
  const dir = folderOrThrow(folder);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const folders = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || !/\.json$/i.test(e.name) || files.length >= MAX_FILES) continue;
    const full = path.join(dir, e.name);
    const stat = fs.statSync(full);
    files.push({ name: e.name, modified: stat.mtimeMs, text: stat.size <= MAX_BYTES ? fs.readFileSync(full, 'utf8') : null });
  }
  const parent = path.dirname(dir);
  return { folder: dir, parent: parent !== dir ? parent : null, folders, files };
});

ipcMain.handle('files:write', (_event, folder, name, text, overwrite) => {
  const file = fileIn(folder, name);
  if (fs.existsSync(file) && !overwrite) return { exists: true };
  fs.writeFileSync(file, String(text), 'utf8');
  lastFolder = path.dirname(file);
  return { saved: path.basename(file) };
});

ipcMain.handle('files:used', (_event, folder) => { lastFolder = folderOrThrow(folder); });

ipcMain.handle('files:chooseFolder', async (event, start) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for designs',
    defaultPath: start && fs.existsSync(start) ? start : designFolder(),
    properties: ['openDirectory', 'createDirectory'],
  });
  return canceled || !filePaths[0] ? null : filePaths[0];
});

// Record sheets: portrait on the chosen paper size. With `direct` (MechForger's own print dialog), straight to
// that printer with its copies and colour; otherwise through the system print dialog, which would otherwise
// start from the printer's own orientation.
ipcMain.handle('sheet:print', (event, paper, direct) => new Promise((resolve) => {
  const options = { landscape: false, pageSize: paper === 'a4' ? 'A4' : 'Letter', printBackground: true };
  if (direct && typeof direct.deviceName === 'string') {
    Object.assign(options, {
      silent: true,
      deviceName: direct.deviceName,
      copies: Math.max(1, Math.min(99, Math.round(Number(direct.copies) || 1))),
      color: direct.color !== false,
    });
  }
  event.sender.print(options, (success, reason) => resolve({ ok: success, reason: success ? undefined : reason }));
}));

// The printers MechForger's print dialog offers.
ipcMain.handle('sheet:printers', async (event) => {
  const printers = await event.sender.getPrintersAsync();
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: !!(p.isDefault || p.options?.isDefault === 'true' || p.options?.['printer-is-default'] === 'true'),
  }));
});

// Print preview: Electron's print dialog has no preview, so render the sheets to a PDF exactly as they would
// print (the page's @page size and margins, print styles, backgrounds) and show it in a window of its own,
// whose PDF viewer can zoom, page through, print or save it. The temporary file goes when the window closes.
ipcMain.handle('sheet:preview', async (event, paper, title) => {
  const data = await event.sender.printToPDF({
    landscape: false,
    pageSize: paper === 'a4' ? 'A4' : 'Letter',
    printBackground: true,
    preferCSSPageSize: true,
  });
  const name = String(title || 'Record sheet').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').slice(0, 80);
  const file = path.join(app.getPath('temp'), `MechForger ${name} ${Date.now()}.pdf`);
  fs.writeFileSync(file, data);
  const preview = new BrowserWindow({
    width: 1000,
    height: 1050,
    title: `Print preview – ${title || 'Record sheet'}`,
    parent: BrowserWindow.fromWebContents(event.sender) ?? undefined,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true },
  });
  preview.on('closed', () => fs.rm(file, { force: true }, () => {}));
  // Keep the window's own title (the PDF viewer would replace it with the file name).
  preview.on('page-title-updated', (e) => e.preventDefault());
  await preview.loadURL(pathToFileURL(file).href);
  return true;
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 900,
    minHeight: 600,
    title: 'MechForger',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    // Show the window straight away (in the page's background colour) rather than after the first
    // render, so there is immediate feedback while the app starts.
    backgroundColor: '#f4f2ee',
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      // No text fields need spell checking; skipping it avoids loading the dictionaries at startup.
      spellcheck: false,
      // Cache compiled JavaScript so later launches skip most of the parsing.
      v8CacheOptions: 'bypassHeatCheck',
    },
  });

  // Open any external links in the user's browser instead of inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) {
      event.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  // No menu bar: the app has its own buttons for everything in it. Its keyboard shortcuts (zoom, reload,
  // developer tools, copy and paste) still work.
  win.setMenuBarVisibility(false);

  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

const menu = Menu.buildFromTemplate([
  { role: 'fileMenu' },
  { role: 'editMenu' },
  {
    label: 'View',
    submenu: [
      { role: 'reload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  },
  { role: 'windowMenu' },
]);

app.whenReady().then(() => {
  Menu.setApplicationMenu(menu);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
