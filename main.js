const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs').promises;

// ???????????? exe ????? data ????
if (app.isPackaged) {
  app.setPath('userData', path.join(path.dirname(process.execPath), 'data'));
}

const ACCOUNTS_FILE = path.join(app.getPath('userData'), 'accounts.json');

async function readAccounts() {
  try {
    let data = await fs.readFile(ACCOUNTS_FILE, 'utf-8');
    data = data.replace(/^\uFEFF/, '');
    return JSON.parse(data);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeAccounts(accounts) {
  await fs.writeFile(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), 'utf-8');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: '账号多开器',
    icon: path.join(__dirname, 'tubiao.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  win.loadFile(path.join(__dirname, 'index.html'));

  win.webContents.on('console-message', (event, level, message) => {
    const levels = ['verbose', 'info', 'warning', 'error'];
    console.log(`[renderer:${levels[level] || level}] ${message}`);
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('get-accounts', async () => {
  return readAccounts();
});

ipcMain.handle('save-accounts', async (event, accounts) => {
  await writeAccounts(accounts);
  return true;
});

ipcMain.handle('clear-session', async (event, partition) => {
  const sess = session.fromPartition(partition);
  await sess.clearStorageData();
  return true;
});

ipcMain.handle('get-user-data-path', async () => {
  return app.getPath('userData');
});
