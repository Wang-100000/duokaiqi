const { app, BrowserWindow, ipcMain, session, Menu, dialog, net, shell } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const externalBrowser = require('./external-browser');

// 便携版运行时，数据存放到 exe 同级的 data 目录
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'data'));
}

const ACCOUNTS_FILE = path.join(app.getPath('userData'), 'accounts.json');
const EXTENSIONS_FILE = path.join(app.getPath('userData'), 'extensions.json');
const EXT_DIR_ROOT = path.join(app.getPath('userData'), 'extensions');
const EXT_CACHE_DIR = path.join(app.getPath('userData'), 'extension-cache');
const BUNDLED_REMOVED_FILE = path.join(app.getPath('userData'), 'bundled-removed.json');
const githubReleaseCache = new Map();

// 随应用内置的插件：首次启动自动复制到数据目录并注册
const BUNDLED_EXTENSIONS = [
  {
    key: 'tampermonkey',
    src: path.join(__dirname, 'extensions', 'tampermonkey'),
    dest: path.join(app.getPath('userData'), 'extensions', 'bundled-tampermonkey'),
  },
];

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
  await fs.mkdir(path.dirname(ACCOUNTS_FILE), { recursive: true });
  await fs.writeFile(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), 'utf-8');
}

async function readExtensions() {
  try {
    let data = await fs.readFile(EXTENSIONS_FILE, 'utf-8');
    data = data.replace(/^\uFEFF/, '');
    const list = JSON.parse(data);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeExtensions(list) {
  await fs.writeFile(EXTENSIONS_FILE, JSON.stringify(list, null, 2), 'utf-8');
}

async function readBundledRemoved() {
  try {
    const data = JSON.parse(await fs.readFile(BUNDLED_REMOVED_FILE, 'utf-8'));
    return Array.isArray(data) ? data : [];
  } catch (e) {
    return [];
  }
}

async function writeBundledRemoved(keys) {
  await fs.writeFile(BUNDLED_REMOVED_FILE, JSON.stringify(keys, null, 2), 'utf-8');
}

// 首次启动把内置插件复制到数据目录并登记，之后随普通插件一起自动加载
async function ensureBundledExtensions() {
  const list = await readExtensions();
  const removed = await readBundledRemoved();
  let changed = false;
  for (const be of BUNDLED_EXTENSIONS) {
    if (list.some(e => e.bundled === be.key)) continue;
    if (removed.includes(be.key)) continue;
    const manifest = await readManifest(be.src).catch(() => null);
    if (!manifest) {
      console.warn(`[ext] 内置插件目录无效: ${be.src}`);
      continue;
    }
    try {
      await fs.rm(be.dest, { recursive: true, force: true });
      await fs.cp(be.src, be.dest, { recursive: true });
      list.push({
        path: be.dest,
        id: '',
        name: (await resolveManifestName(manifest, be.src)) || be.key,
        version: manifest.version || '',
        bundled: be.key,
        addedAt: Date.now(),
      });
      changed = true;
    } catch (e) {
      console.warn(`[ext] 内置插件复制失败: ${be.key} - ${e.message || e}`);
    }
  }
  if (changed) await writeExtensions(list);
  return list;
}

// 把已保存的插件加载进指定 session（每个账号 partition 一个独立 session）
async function loadExtensionsInto(ses) {
  const list = await readExtensions();
  let changed = false;
  for (const item of list) {
    if (item.enabled === false) continue;
    try {
      const ext = await ses.extensions.loadExtension(item.path, { allowFileAccess: true });
      if (!item.id || item.id !== ext.id) {
        item.id = ext.id;
        changed = true;
      }
      if (item.name !== ext.name) {
        item.name = ext.name;
        changed = true;
      }
      if (item.version !== ext.version) {
        item.version = ext.version;
        changed = true;
      }
    } catch (err) {
      // 已加载、目录被删、或插件不受支持时忽略
      console.warn(`[ext] 加载插件失败: ${item.path} - ${err.message || err}`);
    }
  }
  if (changed) await writeExtensions(list);
  return list;
}

function uniquePartitions(partitions) {
  const seen = new Set();
  return (Array.isArray(partitions) ? partitions : []).filter(p => {
    if (typeof p !== 'string' || !p.startsWith('persist:') || seen.has(p)) return false;
    seen.add(p);
    return true;
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Web多开器',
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

  // 网页里的 window.open / target=_blank：不再弹独立窗口，改为应用内新标签页
  win.webContents.on('did-attach-webview', (event, guestContents) => {
    guestContents.setWindowOpenHandler(({ url }) => {
      win.webContents.send('open-url-as-tab', url);
      return { action: 'deny' };
    });
  });

  win.webContents.on('console-message', (event, level, message) => {
    const levels = ['verbose', 'info', 'warning', 'error'];
    console.log(`[renderer:${levels[level] || level}] ${message}`);
  });
}

function createAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: '关于' },
              { type: 'separator' },
              { role: 'hide', label: '隐藏' },
              { role: 'hideOthers', label: '隐藏其他' },
              { role: 'unhide', label: '全部显示' },
              { type: 'separator' },
              { role: 'quit', label: '退出' },
            ],
          },
        ]
      : []),
    {
      label: '文件(&F)',
      submenu: [
        isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑(&E)',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        ...(isMac
          ? [
              { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
              { role: 'delete', label: '删除' },
              { role: 'selectAll', label: '全选' },
            ]
          : [
              { role: 'delete', label: '删除' },
              { type: 'separator' },
              { role: 'selectAll', label: '全选' },
            ]),
      ],
    },
    {
      label: '视图(&V)',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '窗口(&W)',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front', label: '前置全部窗口' }]
          : [{ role: 'close', label: '关闭窗口' }]),
      ],
    },
    {
      label: '帮助(&H)',
      submenu: [
        {
          label: '关于 Web多开器',
          click: () => {
            dialog.showMessageBox({
              type: 'info',
              title: '关于 Web多开器',
              message: 'Web多开器',
              detail: `版本：${app.getVersion()}\nElectron：${process.versions.electron}\nChromium：${process.versions.chrome}\nNode.js：${process.versions.node}`,
              buttons: ['确定'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await ensureBundledExtensions();
  createAppMenu();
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
  try {
    await writeAccounts(accounts);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('clear-session', async (event, partition) => {
  const sess = session.fromPartition(partition);
  await sess.clearStorageData();
  return true;
});

ipcMain.handle('get-user-data-path', async () => {
  return app.getPath('userData');
});

// 用系统默认浏览器（Edge/Chrome）打开当前页面
ipcMain.handle('open-in-browser', async (event, url, partition) => {
  const target = typeof url === 'string' ? url.trim() : '';
  if (!/^https?:\/\//i.test(target)) {
    return { ok: false, error: '仅支持 http/https 网址' };
  }
  try {
    const browserPath = externalBrowser.findBrowserPath();
    if (!browserPath) throw new Error('未找到 Edge/Chrome');
    const profileId = externalBrowser.normalizeProfileId(partition);
    const profileDir = path.join(app.getPath('userData'), 'external-browser', profileId);
    const result = await externalBrowser.syncCookiesAndNavigate(partition, target, browserPath, profileDir);
    return { ok: true, ...result };
  } catch (err) {
    // 兜底：找不到浏览器或启动失败时，退回系统默认浏览器
    await shell.openExternal(target);
    return { ok: true, fallback: true, error: err.message || String(err) };
  }
});

ipcMain.handle('get-extensions', async () => {
  const list = await readExtensions();
  const out = [];
  for (const item of list) {
    const manifest = await readManifest(item.path);
    out.push({
      path: item.path,
      id: item.id || '',
      name: item.name || (manifest && manifest.name) || '未知插件',
      version: item.version || (manifest && manifest.version) || '',
      storeCrxId: item.storeCrxId || '',
      bundled: item.bundled || '',
      enabled: item.enabled !== false,
      pinned: item.pinned === true,
      description: await resolveManifestString(manifest, item.path, 'description'),
      iconPath: pickIconPath(item.path, manifest),
    });
  }
  return out;
});

// 打开账号标签页时，把已保存的插件加载进该账号的 session
ipcMain.handle('ensure-extensions', async (event, partition) => {
  if (typeof partition !== 'string' || !partition.startsWith('persist:')) return [];
  return loadExtensionsInto(session.fromPartition(partition));
});

ipcMain.handle('add-extension', async (event, partitions) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: '选择插件文件夹',
    properties: ['openDirectory'],
    buttonLabel: '选择此文件夹',
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, list: await readExtensions() };
  }

  const extPath = result.filePaths[0];
  const list = await readExtensions();
  if (list.some(e => e.path === extPath)) {
    return { ok: false, error: '该插件已经添加过了', list };
  }

  let name = path.basename(extPath);
  let version = '';
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(extPath, 'manifest.json'), 'utf-8'));
    name = manifest.name || name;
    version = manifest.version || '';
  } catch (e) {
    // manifest 读取失败时用文件夹名兜底，加载时大概率也会报错
  }

  const item = { path: extPath, id: '', name, version, addedAt: Date.now() };
  for (const p of uniquePartitions(partitions)) {
    try {
      const ext = await session.fromPartition(p).extensions.loadExtension(extPath, { allowFileAccess: true });
      if (ext) item.id = ext.id;
    } catch (err) {
      console.warn(`[ext] 加载插件失败: ${extPath} - ${err.message || err}`);
    }
  }
  list.push(item);
  await writeExtensions(list);
  return { ok: true, list };
});

ipcMain.handle('remove-extension', async (event, extPath, partitions) => {
  const list = await readExtensions();
  const item = list.find(e => e.path === extPath);
  const next = list.filter(e => e.path !== extPath);
  if (item && item.id) {
    for (const p of uniquePartitions(partitions)) {
      try {
        session.fromPartition(p).extensions.removeExtension(item.id);
      } catch (e) {
        // 忽略：该 session 未加载此插件
      }
    }
  }
  if (item && item.storeCrxId) {
    await fs.unlink(crxCachePath(item.storeCrxId)).catch(() => {});
    await fs.unlink(zipCachePath(item.storeCrxId)).catch(() => {});
  }
  if (item && item.bundled) {
    // 用户主动移除内置插件后不再自动恢复
    const removed = await readBundledRemoved();
    if (!removed.includes(item.bundled)) {
      removed.push(item.bundled);
      await writeBundledRemoved(removed);
    }
  }
  await writeExtensions(next);
  return next;
});

// 启用/停用、固定/取消固定插件
ipcMain.handle('set-extension-state', async (event, extPath, changes, partitions) => {
  const list = await readExtensions();
  const item = list.find(e => e.path === extPath);
  if (!item) return list;
  if (typeof changes.enabled === 'boolean') item.enabled = changes.enabled;
  if (typeof changes.pinned === 'boolean') item.pinned = changes.pinned;
  await writeExtensions(list);
  if (typeof changes.enabled === 'boolean' && changes.enabled) {
    await installExtensionInto(extPath, partitions, list);
    await writeExtensions(list);
  } else if (typeof changes.enabled === 'boolean' && !changes.enabled) {
    for (const p of uniquePartitions(partitions)) {
      try {
        session.fromPartition(p).extensions.removeExtension(item.id);
      } catch (e) {
        // 忽略：该 session 未加载此插件
      }
    }
  }
  return list;
});

// 打开插件界面前的公共准备：确保插件已加载进目标 session
async function prepareExtensionPage(extPath, partition) {
  const list = await readExtensions();
  const item = list.find(e => e.path === extPath);
  if (!item) return { error: '插件不存在' };
  const manifest = await readManifest(item.path);
  if (!manifest) return { error: '无法读取插件 manifest' };
  let p = (typeof partition === 'string' && partition.startsWith('persist:')) ? partition : 'persist:extui';
  if (!p.startsWith('persist:')) p = 'persist:extui';
  const ses = session.fromPartition(p);
  if (!item.id || !ses.extensions.getExtension(item.id)) {
    await loadExtensionsInto(ses);
  }
  const fresh = (await readExtensions()).find(e => e.path === extPath);
  if (!fresh || !fresh.id) return { error: '插件加载失败' };
  return { id: fresh.id, manifest, partition: p, name: fresh.name || item.name || '插件' };
}

// 打开插件设置页（如 Tampermonkey 的脚本管理面板）
ipcMain.handle('open-extension-page', async (event, extPath, partition) => {
  const r = await prepareExtensionPage(extPath, partition);
  if (r.error) return { ok: false, error: r.error };
  const page = r.manifest.options_page || (r.manifest.options_ui && r.manifest.options_ui.page);
  if (!page) return { ok: false, error: '该插件没有设置页面' };
  const win = new BrowserWindow({
    width: 1000,
    height: 720,
    title: r.name,
    webPreferences: { partition: r.partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(`chrome-extension://${r.id}/${page}`);
  return { ok: true };
});

// 打开插件弹出面板（固定到工具栏后点击）：优先 action popup，其次设置页
ipcMain.handle('open-extension-popup', async (event, extPath, partition) => {
  const r = await prepareExtensionPage(extPath, partition);
  if (r.error) return { ok: false, error: r.error };
  const page =
    (r.manifest.action && r.manifest.action.default_popup) ||
    (r.manifest.browser_action && r.manifest.browser_action.default_popup) ||
    r.manifest.options_page ||
    (r.manifest.options_ui && r.manifest.options_ui.page);
  if (!page) return { ok: false, error: '该插件没有可打开的界面' };
  const win = new BrowserWindow({
    width: 380,
    height: 520,
    resizable: true,
    title: r.name,
    webPreferences: { partition: r.partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(`chrome-extension://${r.id}/${page}`);
  return { ok: true };
});

// 插件文件更新后，无需重启应用：先卸载再重新加载
ipcMain.handle('reload-extension', async (event, extPath, partitions) => {
  const list = await readExtensions();
  const item = list.find(e => e.path === extPath);
  if (!item) return list;
  for (const p of uniquePartitions(partitions)) {
    const ses = session.fromPartition(p);
    if (item.id) {
      try {
        ses.extensions.removeExtension(item.id);
      } catch (e) {
        // 忽略：该 session 未加载此插件
      }
    }
    try {
      const ext = await ses.extensions.loadExtension(item.path, { allowFileAccess: true });
      if (ext) item.id = ext.id;
    } catch (err) {
      console.warn(`[ext] 重新加载插件失败: ${item.path} - ${err.message || err}`);
    }
  }
  await writeExtensions(list);
  return list;
});

/* ---------------- 商店搜索与一键安装 ---------------- */

function psQuote(p) {
  return "'" + String(p).replace(/'/g, "''") + "'";
}

function runPowerShell(script) {
  const { execFile } = require('child_process');
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || '').trim() || err.message));
      else resolve(stdout);
    });
  });
}

async function expandZipFile(zipPath, destDir) {
  await fs.rm(destDir, { recursive: true, force: true });
  await fs.mkdir(destDir, { recursive: true });
  await runPowerShell(`Expand-Archive -LiteralPath ${psQuote(zipPath)} -DestinationPath ${psQuote(destDir)} -Force`);
  // 某些包解压后内容在一个子目录里，提升到顶层
  const entries = await fs.readdir(destDir);
  if (entries.length === 1) {
    const only = path.join(destDir, entries[0]);
    const st = await fs.stat(only).catch(() => null);
    const hasManifest = await fs.access(path.join(only, 'manifest.json')).then(() => true).catch(() => false);
    if (st && st.isDirectory() && hasManifest) {
      for (const f of await fs.readdir(only)) {
        await fs.rename(path.join(only, f), path.join(destDir, f));
      }
      await fs.rmdir(only);
    }
  }
}

async function unpackCrx(crxPath, destDir) {
  const buf = await fs.readFile(crxPath);
  if (buf.length < 16 || buf.toString('ascii', 0, 4) !== 'Cr24') {
    throw new Error('不是有效的 .crx 文件');
  }
  let zipStart;
  const version = buf.readUInt32LE(4);
  if (version === 2) {
    const pubLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    zipStart = 16 + pubLen + sigLen;
  } else if (version === 3) {
    const headerSize = buf.readUInt32LE(8);
    zipStart = 12 + headerSize;
  } else {
    throw new Error('不支持的 CRX 版本: ' + version);
  }
  const zipPath = crxPath + '.zip';
  await fs.writeFile(zipPath, buf.subarray(zipStart));
  try {
    await expandZipFile(zipPath, destDir);
  } finally {
    await fs.unlink(zipPath).catch(() => {});
  }
}

async function readManifest(extPath) {
  try {
    return JSON.parse(await fs.readFile(path.join(extPath, 'manifest.json'), 'utf-8'));
  } catch (e) {
    return null;
  }
}

// 解析 manifest 里的 __MSG_xxx__ 占位符为本地化文本
async function resolveManifestString(manifest, extPath, key) {
  let value = manifest && manifest[key] !== undefined ? String(manifest[key]) : '';
  const m = /^__MSG_([A-Za-z0-9_]+)__$/.exec(value);
  if (m) {
    const locale = manifest.default_locale || 'en';
    try {
      const messages = JSON.parse(await fs.readFile(path.join(extPath, '_locales', locale, 'messages.json'), 'utf-8'));
      if (messages[m[1]] && messages[m[1]].message) value = messages[m[1]].message;
    } catch (e) {
      // 本地化文件缺失时保留原始占位符
    }
  }
  return value;
}

async function resolveManifestName(manifest, extPath) {
  return resolveManifestString(manifest, extPath, 'name');
}

// 从 manifest 挑选合适的图标路径
function pickIconPath(extPath, manifest) {
  if (!manifest) return '';
  const pick = (obj, prefer) => {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    const keys = Object.keys(obj);
    keys.sort((a, b) => Math.abs(prefer - Number(a)) - Math.abs(prefer - Number(b)));
    return keys.length ? obj[keys[0]] : '';
  };
  let rel = pick(manifest.icons, 48);
  if (!rel) {
    const action = manifest.action || manifest.browser_action || {};
    rel = pick(action.default_icon, 32);
  }
  if (!rel) return '';
  return path.join(extPath, rel);
}

// 下载 crx：先试谷歌更新接口，再试微软 Edge 接口（net.fetch 会走系统代理）
async function downloadCrx(crxId) {
  const endpoints = [
    `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=130.0.2849.46&acceptformat=crx2,crx3&x=id%3D${encodeURIComponent(crxId)}%26uc`,
    `https://edge.microsoft.com/extensionwebstorebase/v1/crx?response=redirect&prodversion=130.0.2849.46&acceptformat=crx2,crx3&x=id%3D${encodeURIComponent(crxId)}%26uc`,
  ];
  let lastErr = null;
  for (const url of endpoints) {
    try {
      const res = await net.fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 16 || buf.toString('ascii', 0, 4) !== 'Cr24') {
        throw new Error('下载内容不是有效的 CRX');
      }
      return buf;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('下载失败');
}

async function installExtensionInto(extPath, partitions, list) {
  const item = list.find(e => e.path === extPath);
  if (!item) return;
  // 若当前没有任何打开的账号标签页，也加载到后台会话，保证插件 id 立即就位
  const targets = uniquePartitions(partitions);
  if (targets.length === 0) targets.push('persist:extui');
  for (const p of targets) {
    try {
      const ext = await session.fromPartition(p).extensions.loadExtension(extPath, { allowFileAccess: true });
      if (ext) item.id = ext.id;
    } catch (err) {
      console.warn(`[ext] 加载插件失败: ${extPath} - ${err.message || err}`);
    }
  }
}

async function netFetchJson(url) {
  const res = await net.fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function githubRepoFromUrl(url) {
  if (typeof url !== 'string') return null;
  const m = url.match(/github\.com\/([^/?#\s]+)\/([^/?#\s]+)/i);
  if (!m) return null;
  return { owner: m[1].replace(/\.git$/, ''), repo: m[2].replace(/\.git$/, '') };
}

async function githubReleaseAssets(owner, repo) {
  const key = `${owner}/${repo}`;
  if (githubReleaseCache.has(key)) return githubReleaseCache.get(key);
  const url = `https://api.github.com/repos/${key}/releases/latest`;
  const data = await netFetchJson(url);
  const assets = (data.assets || []).map(a => ({ name: a.name, size: a.size, url: a.url }));
  githubReleaseCache.set(key, assets);
  return assets;
}

function pickGithubAsset(assets) {
  if (!assets || !assets.length) return null;
  const isBad = n => /firefox|\.xpi$|\.msix|source|\.dmg|\.exe|\.apk|\.zip\.sha/i.test(n);
  const prefer = assets.find(a => /chromium|\.crx$/i.test(a.name) && !isBad(a.name));
  if (prefer) return prefer;
  return assets.find(a => /\.(zip|crx)$/i.test(a.name) && !isBad(a.name)) || null;
}

async function downloadTo(url, destPath, extraHeaders) {
  const res = await net.fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', ...(extraHeaders || {}) },
    redirect: 'follow',
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('下载内容为空');
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, buf);
  return destPath;
}

function crxCachePath(crxId) {
  return path.join(EXT_CACHE_DIR, crxId + '.crx');
}

function zipCachePath(crxId) {
  return path.join(EXT_CACHE_DIR, crxId + '.zip');
}

async function validateCachedZip(zipPath) {
  const tmp = path.join(app.getPath('temp'), 'cache-check-' + Date.now() + '-' + Math.floor(Math.random() * 1e6));
  try {
    await expandZipFile(zipPath, tmp);
    return (await readManifest(tmp)) !== null;
  } catch (e) {
    return false;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

// 解析插件下载来源：本地缓存 -> GitHub 发布资产 -> 谷歌/Edge 更新接口
async function resolveExtensionSource(item, opts = {}) {
  const crxId = item.crxId;
  if (!crxId) throw new Error('缺少插件 ID');

  const crxP = crxCachePath(crxId);
  const zipP = zipCachePath(crxId);
  if (await fs.access(crxP).then(() => true).catch(() => false)) {
    return { path: crxP, kind: 'crx', source: 'cache' };
  }
  if (await fs.access(zipP).then(() => true).catch(() => false)) {
    if (await validateCachedZip(zipP)) return { path: zipP, kind: 'zip', source: 'cache' };
  }

  // GitHub：详情接口里的开发者网址指向仓库时，取发布资产
  try {
    const detail = await netFetchJson(`https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${crxId}?hl=zh-CN&gl=CN`);
    const repo = githubRepoFromUrl(detail.publisherWebsiteUri);
    if (repo) {
      const asset = pickGithubAsset(await githubReleaseAssets(repo.owner, repo.repo));
      if (asset) {
        if (/\.crx$/i.test(asset.name)) {
          await downloadTo(asset.url, crxP, { Accept: 'application/octet-stream' });
          return { path: crxP, kind: 'crx', source: 'github' };
        }
        await downloadTo(asset.url, zipP, { Accept: 'application/octet-stream' });
        if (await validateCachedZip(zipP)) return { path: zipP, kind: 'zip', source: 'github' };
      }
    }
  } catch (e) {
    console.warn('[ext] GitHub 获取失败:', e.message || e);
  }

  if (opts.skipUpdate) {
    throw new Error('未能从 GitHub 获取该插件');
  }
  try {
    const buf = await downloadCrx(crxId);
    await fs.writeFile(crxP, buf);
    return { path: crxP, kind: 'crx', source: 'update' };
  } catch (e) {
    throw new Error('当前网络无法访问插件下载服务器（谷歌/微软）。可开代理/VPN 重试，或用其他方式下载 .crx 文件后点「安装 .crx 文件」。');
  }
}

ipcMain.handle('search-extensions', async (event, query) => {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://microsoftedge.microsoft.com/addons/v4/getfilteredorderedsearch?hl=zh-CN&gl=CN&filteredCategories=Edge-Extensions&filteredAddon=0&filterFeaturedAddons=false&filteredRating=0&sortBy=Relevance&pgNo=1&Query=${encodeURIComponent(q)}`;
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  if (!res.ok) throw new Error('搜索失败（HTTP ' + res.status + '）');
  const data = await res.json();
  return (data.extensionList || []).map(x => ({
    name: x.name || '',
    crxId: x.crxId || '',
    storeProductId: x.storeProductId || '',
    rating: typeof x.averageRating === 'number' ? x.averageRating : 0,
    ratingCount: x.noOfRatings || 0,
    description: (x.shortDescription || '').slice(0, 140),
    developer: x.developerName || '',
    logoUrl: x.logoUrl ? 'https:' + x.logoUrl : '',
  }));
});

// 从商店一键安装：下载 crx -> 解压 -> 加载进各账号 session -> 记录
ipcMain.handle('install-store-extension', async (event, item, partitions, cacheHint) => {
  const crxId = item && item.crxId;
  if (!crxId) return { ok: false, error: '缺少插件 ID', list: await readExtensions() };
  const list = await readExtensions();
  if (list.some(e => e.storeCrxId === crxId)) {
    return { ok: false, error: '该插件已经安装过了', list };
  }

  let name = (item && item.name) || crxId;
  let version = '';
  try {
    const detailRes = await net.fetch(`https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${crxId}?hl=zh-CN&gl=CN`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    });
    if (detailRes.ok) {
      const detail = await detailRes.json();
      if (detail.name) name = detail.name;
      if (detail.manifest) {
        const m = JSON.parse(detail.manifest);
        if (m && m.version) version = m.version;
      }
    }
  } catch (e) {
    // 详情获取失败不影响安装
  }

  let src = null;
  if (cacheHint && cacheHint.path && (cacheHint.kind === 'crx' || cacheHint.kind === 'zip')) {
    src = cacheHint;
  }
  if (!src) {
    try {
      src = await resolveExtensionSource(item);
    } catch (err) {
      return { ok: false, error: err.message || '下载失败', list };
    }
  }

  const tmp = path.join(app.getPath('temp'), `inst-${crxId}.${src.kind === 'crx' ? 'crx' : 'zip'}`);
  const destDir = path.join(EXT_DIR_ROOT, crxId);
  try {
    await fs.copyFile(src.path, tmp);
    if (src.kind === 'zip') {
      await expandZipFile(tmp, destDir);
    } else {
      await unpackCrx(tmp, destDir);
    }
    const manifest = await readManifest(destDir);
    if (!manifest) throw new Error('解压后未找到 manifest.json');
    const entry = {
      path: destDir,
      id: '',
      name: name || manifest.name || crxId,
      version: version || manifest.version || '',
      storeCrxId: crxId,
      addedAt: Date.now(),
    };
    list.push(entry);
    await writeExtensions(list);
    await installExtensionInto(destDir, partitions, list);
    await writeExtensions(list);
    return { ok: true, list };
  } catch (err) {
    await fs.rm(destDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, error: '安装失败：' + (err.message || err), list: await readExtensions() };
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
});

// 搜索结果出来后后台预取：下载到本地缓存，点安装时直接装
ipcMain.handle('prefetch-extension', async (event, item) => {
  if (!item || !item.crxId) return { ok: false };
  try {
    const src = await resolveExtensionSource(item, { skipUpdate: true });
    return { ok: true, source: src.source, path: src.path, kind: src.kind };
  } catch (e) {
    return { ok: false, error: e.message || '获取失败' };
  }
});

// 选择并安装本地 .crx 文件（无需手动解压）
ipcMain.handle('pick-crx-file', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: '选择插件 .crx 文件',
    properties: ['openFile'],
    filters: [{ name: 'Chrome/Edge 扩展', extensions: ['crx'] }],
    buttonLabel: '选择此文件',
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('install-crx-file', async (event, crxPath, partitions) => {
  if (typeof crxPath !== 'string' || !crxPath) return { ok: false, error: '未选择文件', list: await readExtensions() };
  const list = await readExtensions();
  if (list.some(e => e.path === crxPath)) {
    return { ok: false, error: '该插件已经安装过了', list };
  }
  const baseName = path.basename(crxPath, '.crx').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim();
  const destDir = path.join(EXT_DIR_ROOT, 'local-' + (baseName || 'ext'));
  try {
    await unpackCrx(crxPath, destDir);
    const manifest = await readManifest(destDir);
    if (!manifest) throw new Error('解压后未找到 manifest.json');
    const entry = {
      path: destDir,
      id: '',
      name: (await resolveManifestName(manifest, destDir)) || path.basename(crxPath),
      version: manifest.version || '',
      addedAt: Date.now(),
    };
    list.push(entry);
    await writeExtensions(list);
    await installExtensionInto(destDir, partitions, list);
    await writeExtensions(list);
    return { ok: true, list };
  } catch (err) {
    await fs.rm(destDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, error: '安装失败：' + (err.message || err), list: await readExtensions() };
  }
});
