// 带账号跳转：启动/接管一个专用的 Edge/Chrome 实例，
// 通过 CDP（Chrome DevTools Protocol）把当前账号的 cookie 写入后跳转。
const { app, session } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');

const BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

const EDGE_USER_DATA_BASE = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'User Data');

// 只加载 Tampermonkey 一个扩展（Edge 商店官方 ID）
const TAMPERMONKEY_EXTENSION_ID = 'iikmkjmpaadaobahmlepeloendndfphd';

const START_TIMEOUT = 20000;
const POLL_INTERVAL = 300;

function findBrowserPath() {
  for (const p of BROWSER_CANDIDATES) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (e) { /* ignore */ }
  }
  return null;
}

// 扫描本机 Edge 中 Tampermonkey 的安装目录（默认档案 + 所有 Profile）
function getLocalTampermonkeyExtension() {
  const out = [];
  if (!EDGE_USER_DATA_BASE || !fs.existsSync(EDGE_USER_DATA_BASE)) return out;

  const profileNames = ['Default'];
  for (let i = 1; i <= 20; i++) {
    const p = `Profile ${i}`;
    if (fs.existsSync(path.join(EDGE_USER_DATA_BASE, p))) profileNames.push(p);
  }

  const seen = new Set();
  for (const profile of profileNames) {
    const extRoot = path.join(EDGE_USER_DATA_BASE, profile, 'Extensions');
    let entries = [];
    try { entries = fs.readdirSync(extRoot, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name !== TAMPERMONKEY_EXTENSION_ID) continue;
      const idDir = path.join(extRoot, ent.name);
      let versions = [];
      try { versions = fs.readdirSync(idDir, { withFileTypes: true }); } catch (e) { continue; }
      for (const v of versions) {
        if (!v.isDirectory()) continue;
        const dir = path.join(idDir, v.name);
        if (fs.existsSync(path.join(dir, 'manifest.json'))) {
          const key = dir.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            out.push(dir);
          }
        }
      }
    }
  }
  return out;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function httpJson(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error('响应解析失败: ' + e.message)); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('请求超时')); });
    req.on('error', reject);
  });
}

async function readDevToolsPort(profileDir) {
  try {
    const text = await fsp.readFile(path.join(profileDir, 'DevToolsActivePort'), 'utf8');
    const port = parseInt(text.split(/\r?\n/)[0], 10);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch (e) {
    return null;
  }
}

async function isPortAlive(port) {
  try {
    await httpJson(`http://127.0.0.1:${port}/json/version`, 2000);
    return true;
  } catch (e) {
    return false;
  }
}

async function getPageWsUrl(port) {
  const list = await httpJson(`http://127.0.0.1:${port}/json/list`);
  if (!Array.isArray(list)) return null;
  const page = list.find(t => t.type === 'page');
  return page && page.webSocketDebuggerUrl ? page.webSocketDebuggerUrl : null;
}

function cdpConnect(wsUrl, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      reject(new Error('WebSocket 创建失败: ' + e.message));
      return;
    }
    const pending = new Map();
    let nextId = 1;
    const timer = setTimeout(() => {
      try { ws.close(); } catch (e) { /* ignore */ }
      reject(new Error('CDP 连接超时'));
    }, timeoutMs);

    ws.onopen = () => {
      clearTimeout(timer);
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = nextId++;
            pending.set(id, { resolve: res, reject: rej });
            try {
              ws.send(JSON.stringify({ id, method, params }));
            } catch (e) {
              pending.delete(id);
              rej(e);
            }
          });
        },
        close() {
          try { ws.close(); } catch (e) { /* ignore */ }
        },
      });
    };

    ws.onmessage = ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg && msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP 错误'));
        else p.resolve(msg.result);
      }
    };

    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('WebSocket 连接失败'));
    };

    ws.onclose = () => {
      for (const p of pending.values()) p.reject(new Error('CDP 连接已关闭'));
      pending.clear();
    };
  });
}

async function startBrowser(browserPath, profileDir, extraArgs = []) {
  await fsp.mkdir(profileDir, { recursive: true });
  const loadExtensions = getLocalTampermonkeyExtension();
  const args = [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    ...(loadExtensions.length > 0 ? [`--load-extension=${loadExtensions.join(',')}`] : []),
    ...extraArgs,
    'about:blank',
  ];
  const child = spawn(browserPath, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();

  const deadline = Date.now() + START_TIMEOUT;
  let lastError = null;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL);
    const port = await readDevToolsPort(profileDir);
    if (port && (await isPortAlive(port))) return port;
    lastError = port ? '调试端口不可用' : '未生成调试端口';
  }
  throw new Error('浏览器启动超时: ' + lastError);
}

async function getOrStartBrowser(browserPath, profileDir, extraArgs = []) {
  const existing = await readDevToolsPort(profileDir);
  if (existing && (await isPortAlive(existing))) return existing;
  return startBrowser(browserPath, profileDir, extraArgs);
}

function mapSameSite(s) {
  switch (s) {
    case 'lax': return 'Lax';
    case 'strict': return 'Strict';
    case 'no_restriction': return 'None';
    default: return undefined;
  }
}

function normalizeProfileId(partition) {
  if (typeof partition !== 'string') return 'home';
  return partition.replace(/^persist:(account_)?/, '') || 'home';
}

async function syncCookiesAndNavigate(partition, url, browserPath, profileDir, options = {}) {
  const extraArgs = [];
  if (options.headless) extraArgs.push('--headless=new');

  const port = await getOrStartBrowser(browserPath, profileDir, extraArgs);
  const wsUrl = await getPageWsUrl(port);
  if (!wsUrl) throw new Error('找不到可调试的页面');

  const cdp = await cdpConnect(wsUrl);
  try {
    await cdp.send('Network.enable');

    const cookies = await session.fromPartition(partition).cookies.get({ url });
    const list = cookies.map(c => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      secure: !!c.secure,
      httpOnly: !!c.httpOnly,
      sameSite: mapSameSite(c.sameSite),
      ...(typeof c.expirationDate === 'number' ? { expires: c.expirationDate } : {}),
    }));

    if (list.length > 0) {
      await cdp.send('Network.setCookies', { cookies: list });
    }
    await cdp.send('Page.navigate', { url });
    return { port, cookieCount: list.length };
  } finally {
    cdp.close();
  }
}

module.exports = {
  findBrowserPath,
  getLocalTampermonkeyExtension,
  syncCookiesAndNavigate,
  getOrStartBrowser,
  normalizeProfileId,
};
