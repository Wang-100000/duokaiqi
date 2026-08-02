let accounts = [];
let tabs = [];
let activeTabId = null;
let editingAccountId = null;
let openMenuAccountId = null;
let dragAccountId = null;

const accountListEl = document.getElementById('account-list');
const tabBarEl = document.getElementById('tab-bar');
const webviewContainerEl = document.getElementById('webview-container');
const emptyStateEl = document.getElementById('empty-state');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const inputAlias = document.getElementById('input-alias');
const inputUrl = document.getElementById('input-url');
const inputAutoOpen = document.getElementById('input-auto-open');
const modalError = document.getElementById('modal-error');
const confirmOverlay = document.getElementById('confirm-overlay');
const confirmMessage = document.getElementById('confirm-message');
const confirmOkBtn = document.getElementById('confirm-ok');
const confirmCancelBtn = document.getElementById('confirm-cancel');
const addressBar = document.getElementById('address-bar');
const navBack = document.getElementById('nav-back');
const navForward = document.getElementById('nav-forward');
const navReload = document.getElementById('nav-reload');
const clearSessionBtn = document.getElementById('clear-session-btn');
const openInBrowserBtn = document.getElementById('open-in-browser-btn');
const dataPathEl = document.getElementById('data-path');
const sidebarEl = document.querySelector('.sidebar');
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
const extBtn = document.getElementById('ext-btn');
const extOverlay = document.getElementById('ext-overlay');
const extListEl = document.getElementById('ext-list');
const extError = document.getElementById('ext-error');
const extCloseBtn = document.getElementById('ext-close');
const extAddBtn = document.getElementById('ext-add');
const extSearchInput = document.getElementById('ext-search-input');
const extSearchBtn = document.getElementById('ext-search-btn');
const extSearchResults = document.getElementById('ext-search-results');
const extSearchError = document.getElementById('ext-search-error');
const extCrxBtn = document.getElementById('ext-crx-btn');
const extStoreBtn = document.getElementById('ext-store-btn');
const pinnedExtBarEl = document.getElementById('pinned-ext-bar');
const homeBtn = document.getElementById('home-btn');
const homeUrl = new URL('home.html', window.location.href).href;

function normalizeUrl(url) {
  url = url.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url;
  }
  return url;
}

function getAccountById(id) {
  return accounts.find(a => a.id === id);
}

function getPartition(account) {
  return `persist:account_${account.id}`;
}

async function loadAccounts() {
  accounts = await window.electronAPI.getAccounts();
  if (!Array.isArray(accounts)) accounts = [];
  renderSidebar();
  // 自动打开勾选账号
  let opened = false;
  accounts.forEach(acc => {
    if (acc.autoOpen) {
      openAccount(acc.id, false);
      opened = true;
    }
  });
  if (opened && tabs.length > 0) {
    activateTab(tabs[tabs.length - 1].id);
  } else {
    openHomeTab();
  }
}

async function saveAccounts() {
  try {
    const res = await window.electronAPI.saveAccounts(accounts);
    if (res && res.ok === false) {
      console.error('保存账号失败:', res.error);
      alert('保存账号失败：' + (res.error || '未知错误'));
    }
    return res;
  } catch (err) {
    console.error('保存账号异常:', err);
    alert('保存账号失败：' + (err && err.message ? err.message : String(err)));
  }
}

function renderSidebar() {
  accountListEl.innerHTML = '';
  accounts.forEach(account => {
    const item = document.createElement('div');
    item.className = 'account-item';
    item.dataset.id = account.id;
    if (activeTabId) {
      const activeTab = tabs.find(t => t.id === activeTabId);
      if (activeTab && activeTab.accountId === account.id) {
        item.classList.add('active');
      }
    }

    const checkbox = document.createElement('div');
    checkbox.className = 'checkbox' + (account.autoOpen ? ' checked' : '');
    checkbox.title = '启动时自动打开';
    checkbox.addEventListener('click', (e) => {
      e.stopPropagation();
      account.autoOpen = !account.autoOpen;
      saveAccounts();
      renderSidebar();
    });

    const info = document.createElement('div');
    info.className = 'account-info';
    const name = document.createElement('div');
    name.className = 'account-name';
    name.textContent = account.alias || account.url;
    const url = document.createElement('div');
    url.className = 'account-url';
    url.textContent = account.url;
    info.appendChild(name);
    info.appendChild(url);

    const moreBtn = document.createElement('div');
    moreBtn.className = 'more-btn';
    moreBtn.innerHTML = '<span></span><span></span><span></span>';
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMenu(account.id, item);
    });

    const menu = document.createElement('div');
    menu.className = 'more-menu hidden';
    menu.innerHTML = `
      <div class="menu-item clear-session" data-action="clear">清除登录态</div>
      <div class="menu-item edit-account" data-action="edit">编辑</div>
      <div class="menu-item move-up" data-action="up">上移</div>
      <div class="menu-item move-down" data-action="down">下移</div>
      <div class="menu-item delete-account" data-action="delete">删除</div>
    `;
    menu.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = e.target.dataset.action;
      hideMenu();
      if (action === 'clear') clearAccountSession(account.id);
      if (action === 'edit') openEditModal(account.id);
      if (action === 'up') moveAccount(account.id, -1);
      if (action === 'down') moveAccount(account.id, 1);
      if (action === 'delete') deleteAccount(account.id);
    });

    item.appendChild(checkbox);
    item.appendChild(info);
    item.appendChild(moreBtn);
    item.appendChild(menu);

    item.addEventListener('click', () => {
      hideMenu();
      openAccount(account.id, true);
    });

    item.draggable = true;
    item.addEventListener('dragstart', (e) => {
      dragAccountId = account.id;
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', account.id); } catch (err) {}
    });
    item.addEventListener('dragend', () => {
      dragAccountId = null;
      accountListEl.querySelectorAll('.account-item').forEach(el => {
        el.classList.remove('dragging', 'drag-over');
      });
    });
    item.addEventListener('dragover', (e) => {
      if (!dragAccountId || dragAccountId === account.id) return;
      e.preventDefault();
      item.classList.add('drag-over');
    });
    item.addEventListener('dragleave', () => {
      item.classList.remove('drag-over');
    });
    item.addEventListener('drop', (e) => {
      e.preventDefault();
      item.classList.remove('drag-over');
      if (!dragAccountId || dragAccountId === account.id) return;
      const fromIdx = accounts.findIndex(a => a.id === dragAccountId);
      if (fromIdx === -1) { dragAccountId = null; return; }
      const [moved] = accounts.splice(fromIdx, 1);
      const toIdx = accounts.findIndex(a => a.id === account.id);
      accounts.splice(toIdx, 0, moved);
      dragAccountId = null;
      saveAccounts();
      renderSidebar();
    });

    accountListEl.appendChild(item);
  });
}

function moveAccount(accountId, delta) {
  const idx = accounts.findIndex(a => a.id === accountId);
  const target = idx + delta;
  if (idx === -1 || target < 0 || target >= accounts.length) return;
  const [moved] = accounts.splice(idx, 1);
  accounts.splice(target, 0, moved);
  saveAccounts();
  renderSidebar();
}

function toggleMenu(accountId, itemEl) {
  if (openMenuAccountId === accountId) {
    hideMenu();
    return;
  }
  hideMenu();
  const menu = itemEl.querySelector('.more-menu');
  if (menu) {
    menu.classList.remove('hidden');
    openMenuAccountId = accountId;
  }
}

function hideMenu() {
  if (openMenuAccountId) {
    const item = accountListEl.querySelector(`.account-item[data-id="${openMenuAccountId}"]`);
    if (item) {
      const menu = item.querySelector('.more-menu');
      if (menu) menu.classList.add('hidden');
    }
    openMenuAccountId = null;
  }
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.more-btn') && !e.target.closest('.more-menu')) {
    hideMenu();
  }
});

function openAccount(accountId, activate = true) {
  const existing = tabs.find(t => t.accountId === accountId);
  if (existing) {
    if (activate) activateTab(existing.id);
    return;
  }
  const account = getAccountById(accountId);
  if (!account) return;
  createTab({
    accountId: account.id,
    src: account.url,
    partition: getPartition(account),
    title: account.alias || account.url,
  });
  if (activate) activateTab(tabs[tabs.length - 1].id);
}

function createTab(config) {
  const tabId = config.id || 'tab_' + crypto.randomUUID();
  const webview = document.createElement('webview');
  webview.setAttribute('src', config.src);
  webview.setAttribute('partition', config.partition);
  webview.setAttribute('allowpopups', '');
  webview.setAttribute('webpreferences', 'contextIsolation=yes,nodeIntegration=no,sandbox=yes');

  webview.addEventListener('did-navigate', () => onTabNavigate(tabId));
  webview.addEventListener('did-navigate-in-page', () => onTabNavigate(tabId));
  webview.addEventListener('page-title-updated', (e) => {
    updateTabTitle(tabId, e.title || config.title);
  });
  webviewContainerEl.appendChild(webview);
  if (config.accountId) {
    const account = getAccountById(config.accountId);
    if (account) window.electronAPI.ensureExtensions(getPartition(account)).catch(() => {});
  }

  const tabEl = document.createElement('div');
  tabEl.className = 'tab';
  tabEl.dataset.tabId = tabId;
  tabEl.innerHTML = `
    <span class="tab-title">${escapeHtml(config.title || '')}</span>
    <span class="tab-close">&#10005;</span>
  `;
  tabEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close')) {
      e.stopPropagation();
      closeTab(tabId);
    } else {
      activateTab(tabId);
    }
  });

  tabBarEl.appendChild(tabEl);
  tabs.push({
    id: tabId,
    accountId: config.accountId || null,
    kind: config.kind || (config.accountId ? 'account' : 'url'),
    webview,
    tabEl,
  });
}

function openHomeTab() {
  const existing = tabs.find(t => t.kind === 'home');
  if (existing) {
    try { existing.webview.loadURL(homeUrl); } catch (e) {}
    activateTab(existing.id);
    return;
  }
  createTab({ accountId: null, kind: 'home', src: homeUrl, partition: 'persist:home', title: '首页' });
  activateTab(tabs[tabs.length - 1].id);
}

function openUrlInNewTab(url, partition) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
  const account = accounts.find(a => getPartition(a) === partition) || null;
  createTab({
    accountId: account ? account.id : null,
    src: url,
    partition,
    title: account ? account.alias : url,
  });
  activateTab(tabs[tabs.length - 1].id);
}

function activateTab(tabId) {
  if (!tabs.find(t => t.id === tabId)) return;
  activeTabId = tabId;

  tabs.forEach(t => {
    const isActive = t.id === tabId;
    t.tabEl.classList.toggle('active', isActive);
    t.webview.classList.toggle('active', isActive);
  });

  updateContentVisibility();
  renderSidebar();
  updateToolbar();
}

function closeTab(tabId) {
  const idx = tabs.findIndex(t => t.id === tabId);
  if (idx === -1) return;
  const tab = tabs[idx];
  tab.webview.remove();
  tab.tabEl.remove();
  tabs.splice(idx, 1);

  if (activeTabId === tabId) {
    if (tabs.length > 0) {
      const newIdx = Math.min(idx, tabs.length - 1);
      activateTab(tabs[newIdx].id);
    } else {
      activeTabId = null;
      updateContentVisibility();
      renderSidebar();
      updateToolbar();
    }
  } else {
    updateToolbar();
  }
}

function updateContentVisibility() {
  const hasTabs = tabs.length > 0;
  emptyStateEl.style.display = hasTabs ? 'none' : 'flex';
  webviewContainerEl.style.display = hasTabs ? 'block' : 'none';
}

function updateTabTitle(tabId, title) {
  const tab = tabs.find(t => t.id === tabId);
  if (!tab) return;
  if (tab.accountId === null) {
    tab.tabEl.querySelector('.tab-title').textContent = title || '首页';
    return;
  }
  const account = getAccountById(tab.accountId);
  const display = title && title !== account.url ? title : (account.alias || account.url);
  tab.tabEl.querySelector('.tab-title').textContent = display;
}

function onTabNavigate(tabId) {
  if (activeTabId !== tabId) return;
  updateToolbar();
}

function updateToolbar() {
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab) {
    addressBar.value = '';
    navBack.disabled = true;
    navForward.disabled = true;
    navReload.disabled = true;
    clearSessionBtn.disabled = true;
    updateOpenInBrowserState();
    return;
  }

  try {
    navBack.disabled = !tab.webview.canGoBack();
    navForward.disabled = !tab.webview.canGoForward();
  } catch (e) {
    navBack.disabled = true;
    navForward.disabled = true;
  }
  navReload.disabled = false;
  clearSessionBtn.disabled = !getActiveAccount();

  try {
    addressBar.value = tab.webview.getURL() || '';
  } catch (e) {
    addressBar.value = '';
  }
  updateOpenInBrowserState();
}

function updateOpenInBrowserState() {
  const tab = tabs.find(t => t.id === activeTabId);
  let url = '';
  if (tab) {
    try { url = tab.webview.getURL() || ''; } catch (e) {}
  } else {
    url = addressBar.value.trim();
  }
  openInBrowserBtn.disabled = !/^https?:\/\//i.test(url);
}

function getActiveAccount() {
  if (!activeTabId) return null;
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab) return null;
  return getAccountById(tab.accountId);
}

async function clearAccountSession(accountId) {
  const account = getAccountById(accountId);
  if (!account) return;
  await window.electronAPI.clearSession(getPartition(account));
  // 如果该账号有打开的标签页，刷新它
  const tab = tabs.find(t => t.accountId === accountId);
  if (tab) {
    tab.webview.reload();
  }
}

async function deleteAccount(accountId) {
  const account = getAccountById(accountId);
  if (!account) return;
  const ok = await showConfirm(`确定删除账号 "${account.alias || account.url}" 吗？`);
  if (!ok) return;
  accounts = accounts.filter(a => a.id !== accountId);
  saveAccounts();
  // 关闭相关标签
  const relatedTabs = tabs.filter(t => t.accountId === accountId);
  relatedTabs.forEach(t => closeTab(t.id));
  renderSidebar();
}

function openAddModal() {
  editingAccountId = null;
  modalTitle.textContent = '添加账号';
  inputAlias.value = '';
  inputUrl.value = '';
  inputAutoOpen.checked = false;
  clearModalError();
  // 若当前有打开的网页，自动预填网址和别名，只需确认（可修改）
  const tab = tabs.find(t => t.id === activeTabId);
  if (tab) {
    let url = '';
    try { url = tab.webview.getURL() || ''; } catch (e) {}
    if (/^https?:\/\//i.test(url)) {
      inputUrl.value = url;
      const tabTitleEl = tab.tabEl.querySelector('.tab-title');
      inputAlias.value = suggestAlias(url, tabTitleEl ? tabTitleEl.textContent : '');
    }
  }
  modalOverlay.classList.remove('hidden');
  inputAlias.focus();
}

function suggestAlias(url, tabTitle) {
  let alias = '';
  if (typeof tabTitle === 'string') {
    const first = tabTitle.split(/\s+-\s+/)[0].trim();
    if (first && first.length <= 12) alias = first;
  }
  if (!alias) {
    try {
      alias = new URL(url).hostname.replace(/^www\./, '');
    } catch (e) {}
  }
  return alias.slice(0, 20);
}

function openEditModal(accountId) {
  const account = getAccountById(accountId);
  if (!account) return;
  editingAccountId = accountId;
  modalTitle.textContent = '编辑账号';
  inputAlias.value = account.alias || '';
  inputUrl.value = account.url || '';
  inputAutoOpen.checked = !!account.autoOpen;
  clearModalError();
  modalOverlay.classList.remove('hidden');
  inputAlias.focus();
}

function closeModal() {
  modalOverlay.classList.add('hidden');
  editingAccountId = null;
}

function clearModalError() {
  modalError.classList.add('hidden');
  modalError.textContent = '';
}

function showModalError(msg) {
  modalError.textContent = msg;
  modalError.classList.remove('hidden');
}

let confirmResolve = null;

function showConfirm(message) {
  return new Promise(resolve => {
    confirmResolve = resolve;
    confirmMessage.textContent = message;
    confirmOverlay.classList.remove('hidden');
    confirmOkBtn.focus();
  });
}

function resolveConfirm(value) {
  if (confirmOverlay.classList.contains('hidden')) return;
  confirmOverlay.classList.add('hidden');
  if (confirmResolve) {
    const r = confirmResolve;
    confirmResolve = null;
    r(value);
  }
}

async function saveModal() {
  const alias = inputAlias.value.trim();
  let url = inputUrl.value.trim();
  if (!alias) {
    showModalError('请输入别名');
    inputAlias.focus();
    return;
  }
  url = normalizeUrl(url);
  if (!url) {
    showModalError('请输入有效的网址');
    inputUrl.focus();
    return;
  }

  if (editingAccountId) {
    const account = getAccountById(editingAccountId);
    if (account) {
      account.alias = alias;
      account.url = url;
      account.autoOpen = inputAutoOpen.checked;
      // 如果 URL 变化，刷新已打开的标签
      const tab = tabs.find(t => t.accountId === account.id);
      if (tab && tab.webview.getURL() !== url) {
        tab.webview.loadURL(url);
      }
    }
  } else {
    const newAccount = {
      id: crypto.randomUUID(),
      alias,
      url,
      autoOpen: inputAutoOpen.checked,
    };
    accounts.push(newAccount);
    await saveAccounts();
    renderSidebar();
    openAccount(newAccount.id, true);
    closeModal();
    return;
  }

  await saveAccounts();
  renderSidebar();
  closeModal();
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/* Toolbar events */
toggleSidebarBtn.addEventListener('click', () => {
  const hidden = !sidebarEl.classList.contains('hidden');
  sidebarEl.classList.toggle('hidden', hidden);
  localStorage.setItem('sidebarHidden', hidden ? '1' : '0');
  toggleSidebarBtn.title = hidden ? '显示账号列表' : '隐藏账号列表';
});

homeBtn.addEventListener('click', openHomeTab);

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    addressBar.focus();
    addressBar.select();
  }
});

navBack.addEventListener('click', () => {
  const tab = tabs.find(t => t.id === activeTabId);
  if (tab) tab.webview.goBack();
});

navForward.addEventListener('click', () => {
  const tab = tabs.find(t => t.id === activeTabId);
  if (tab) tab.webview.goForward();
});

navReload.addEventListener('click', () => {
  const tab = tabs.find(t => t.id === activeTabId);
  if (tab) tab.webview.reload();
});

addressBar.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab) return;
  const url = normalizeUrl(addressBar.value);
  if (url) tab.webview.loadURL(url);
});

addressBar.addEventListener('input', updateOpenInBrowserState);

openInBrowserBtn.addEventListener('click', () => {
  let url = '';
  let partition = '';
  const tab = tabs.find(t => t.id === activeTabId);
  if (tab) {
    try { url = tab.webview.getURL() || ''; } catch (e) {}
    try { partition = tab.webview.getAttribute('partition') || ''; } catch (e) {}
  } else {
    url = addressBar.value.trim();
  }
  if (!/^https?:\/\//i.test(url)) return;
  window.electronAPI.openInBrowser(url, partition).catch(() => {});
});

clearSessionBtn.addEventListener('click', async () => {
  const account = getActiveAccount();
  if (!account) return;
  const ok = await showConfirm(`确定清除 "${account.alias || account.url}" 的登录态吗？`);
  if (!ok) return;
  await clearAccountSession(account.id);
});

/* Modal events */
document.getElementById('add-account-btn').addEventListener('click', openAddModal);
document.getElementById('modal-cancel').addEventListener('click', closeModal);
document.getElementById('modal-save').addEventListener('click', saveModal);
inputAlias.addEventListener('input', clearModalError);
inputUrl.addEventListener('input', clearModalError);
modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) closeModal();
});
confirmOkBtn.addEventListener('click', () => resolveConfirm(true));
confirmCancelBtn.addEventListener('click', () => resolveConfirm(false));
confirmOverlay.addEventListener('click', (e) => {
  if (e.target === confirmOverlay) resolveConfirm(false);
});

/* 插件管理 */
function getOpenPartitions() {
  return tabs
    .map(t => {
      const a = getAccountById(t.accountId);
      return a ? getPartition(a) : null;
    })
    .filter(Boolean);
}

function showExtError(msg) {
  extError.textContent = msg;
  extError.classList.remove('hidden');
}

async function refreshExtList() {
  let list = [];
  try {
    list = await window.electronAPI.getExtensions();
  } catch (e) {
    showExtError('读取插件列表失败：' + (e.message || e));
    return;
  }
  extListEl.innerHTML = '';
  if (!Array.isArray(list) || list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ext-empty';
    empty.textContent = '还没有安装插件，可在上方搜索或安装 .crx 文件';
    extListEl.appendChild(empty);
    refreshPinnedBar();
    return;
  }
  list.forEach(item => {
    const row = document.createElement('div');
    row.className = 'ext-item' + (item.enabled ? '' : ' disabled');
    const icon = document.createElement('img');
    icon.className = 'ext-icon';
    icon.alt = '';
    icon.title = item.name;
    if (item.iconPath) icon.src = item.iconPath;
    const info = document.createElement('div');
    info.className = 'ext-info';
    const name = document.createElement('div');
    name.className = 'ext-name';
    name.textContent = item.name + (item.version ? ' v' + item.version : '');
    const desc = document.createElement('div');
    desc.className = 'ext-desc';
    desc.textContent = item.description || '——';
    desc.title = item.path;
    info.appendChild(name);
    info.appendChild(desc);
    const toggle = document.createElement('div');
    toggle.className = 'toggle' + (item.enabled ? ' on' : '');
    toggle.title = item.enabled ? '停用' : '启用';
    toggle.addEventListener('click', async () => {
      try {
        await window.electronAPI.setExtensionState(item.path, { enabled: !item.enabled }, getOpenPartitions());
        refreshExtList();
        refreshPinnedBar();
      } catch (e) {
        showExtError('操作失败：' + (e.message || e));
      }
    });
    const moreBtn = document.createElement('button');
    moreBtn.className = 'ext-more-btn';
    moreBtn.textContent = '⋮';
    moreBtn.title = '更多操作';
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideExtMenu();
      showExtMenu(row, item);
    });
    row.appendChild(icon);
    row.appendChild(info);
    row.appendChild(toggle);
    row.appendChild(moreBtn);
    extListEl.appendChild(row);
  });
  refreshPinnedBar();
}

let extMenuEl = null;

function hideExtMenu() {
  if (extMenuEl) {
    extMenuEl.remove();
    extMenuEl = null;
  }
}

function showExtMenu(row, item) {
  const menu = document.createElement('div');
  menu.className = 'ext-menu';
  const actions = [
    { label: '打开设置', fn: () => openExtSettings(item) },
    { label: '重新加载', fn: () => reloadExt(item) },
    { label: item.pinned ? '取消固定' : '固定到工具栏', fn: () => setPinned(item, !item.pinned) },
    { label: '移除', fn: () => removeExt(item), danger: true },
  ];
  actions.forEach(a => {
    const el = document.createElement('div');
    el.className = 'ext-menu-item' + (a.danger ? ' danger' : '');
    el.textContent = a.label;
    el.addEventListener('click', () => {
      hideExtMenu();
      a.fn();
    });
    menu.appendChild(el);
  });
  row.appendChild(menu);
  extMenuEl = menu;
}

async function openExtSettings(item) {
  try {
    const res = await window.electronAPI.openExtensionPage(item.path, getOpenPartitions()[0]);
    if (res && !res.ok) showExtError(res.error || '无法打开设置页');
  } catch (e) {
    showExtError('打开设置页失败：' + (e.message || e));
  }
}

async function reloadExt(item) {
  try {
    await window.electronAPI.reloadExtension(item.path, getOpenPartitions());
    refreshExtList();
  } catch (e) {
    showExtError('重新加载失败：' + (e.message || e));
  }
}

async function setPinned(item, pinned) {
  try {
    await window.electronAPI.setExtensionState(item.path, { pinned }, getOpenPartitions());
    refreshExtList();
  } catch (e) {
    showExtError('操作失败：' + (e.message || e));
  }
}

async function removeExt(item) {
  try {
    await window.electronAPI.removeExtension(item.path, getOpenPartitions());
    refreshExtList();
  } catch (e) {
    showExtError('移除失败：' + (e.message || e));
  }
}

async function refreshPinnedBar() {
  let list = [];
  try {
    list = await window.electronAPI.getExtensions();
  } catch (e) {
    return;
  }
  pinnedExtBarEl.innerHTML = '';
  list.filter(i => i.pinned && i.enabled).forEach(item => {
    const icon = document.createElement('img');
    icon.className = 'pinned-ext-icon';
    icon.alt = '';
    icon.title = item.name + '（点击打开）';
    if (item.iconPath) icon.src = item.iconPath;
    icon.addEventListener('click', async () => {
      const res = await window.electronAPI.openExtensionPopup(item.path, getOpenPartitions()[0]);
      if (res && !res.ok) {
        icon.title = item.name + '（' + (res.error || '无法打开') + '）';
      }
    });
    pinnedExtBarEl.appendChild(icon);
  });
}

extBtn.addEventListener('click', () => {
  extError.classList.add('hidden');
  extSearchResults.classList.add('hidden');
  extSearchResults.innerHTML = '';
  extSearchError.classList.add('hidden');
  extSearchError.textContent = '';
  extOverlay.classList.remove('hidden');
  refreshExtList();
});

extCloseBtn.addEventListener('click', () => {
  extOverlay.classList.add('hidden');
});

extOverlay.addEventListener('click', (e) => {
  if (e.target === extOverlay) extOverlay.classList.add('hidden');
});

extStoreBtn.addEventListener('click', () => {
  extSearchInput.focus();
  extSearchInput.select();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.ext-menu') && !e.target.closest('.ext-more-btn')) hideExtMenu();
});

extAddBtn.addEventListener('click', async () => {
  extError.classList.add('hidden');
  extAddBtn.disabled = true;
  try {
    const res = await window.electronAPI.addExtension(getOpenPartitions());
    if (res && res.error) showExtError(res.error);
    refreshExtList();
  } catch (e) {
    showExtError('添加插件失败：' + (e.message || e));
  } finally {
    extAddBtn.disabled = false;
  }
});

function showExtSearchError(msg) {
  extSearchError.textContent = msg;
  extSearchError.classList.remove('hidden');
}

async function runExtSearch() {
  const q = extSearchInput.value.trim();
  if (!q) return;
  extSearchError.classList.add('hidden');
  extSearchError.textContent = '';
  extSearchResults.classList.remove('hidden');
  extSearchResults.innerHTML = '<div class="ext-empty">搜索中…</div>';
  extSearchBtn.disabled = true;
  try {
    const items = await window.electronAPI.searchExtensions(q);
    if (!items.length) {
      extSearchResults.innerHTML = '<div class="ext-empty">没有找到相关插件</div>';
      return;
    }
    extSearchResults.innerHTML = '';
    const cacheHints = {};
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'ext-item';
      const icon = document.createElement('img');
      icon.className = 'ext-icon';
      icon.alt = '';
      if (item.logoUrl) icon.src = item.logoUrl;
      const info = document.createElement('div');
      info.className = 'ext-info';
      const name = document.createElement('div');
      name.className = 'ext-name';
      name.textContent = item.name;
      const meta = document.createElement('div');
      meta.className = 'ext-meta';
      meta.textContent = `★ ${item.rating || '-'} (${item.ratingCount}) · ${item.developer || '未知开发者'}`;
      const desc = document.createElement('div');
      desc.className = 'ext-desc';
      desc.textContent = item.description || '';
      desc.title = item.description || '';
      info.appendChild(name);
      info.appendChild(meta);
      info.appendChild(desc);
      const installBtn = document.createElement('button');
      installBtn.className = 'btn btn-save ext-install';
      installBtn.dataset.crxId = item.crxId;
      installBtn.textContent = '准备中…';
      installBtn.disabled = true;
      installBtn.addEventListener('click', async () => {
        installBtn.disabled = true;
        installBtn.textContent = '安装中…';
        try {
          const res = await window.electronAPI.installStoreExtension(item, getOpenPartitions(), cacheHints[item.crxId]);
          if (res && res.ok) {
            installBtn.textContent = '已安装';
            refreshExtList();
          } else {
            installBtn.textContent = '安装';
            showExtSearchError((res && res.error) || '安装失败');
          }
        } catch (e) {
          installBtn.textContent = '安装';
          showExtSearchError('安装失败：' + (e.message || e));
        }
      });
      row.appendChild(icon);
      row.appendChild(info);
      row.appendChild(installBtn);
      extSearchResults.appendChild(row);
    });
    // 后台预取 crx/zip 到缓存，点击「立即安装」时直接安装
    items.forEach(item => {
      window.electronAPI.prefetchExtension(item).then(res => {
        const btn = extSearchResults.querySelector(`.ext-install[data-crx-id="${item.crxId}"]`);
        if (!btn) return;
        if (res && res.ok) {
          cacheHints[item.crxId] = { path: res.path, kind: res.kind };
          btn.textContent = '立即安装';
          btn.title = `已就绪（来源：${res.source || ''}）`;
        } else {
          btn.textContent = '在线安装';
          btn.title = (res && res.error) || '自动获取失败，点击可重试';
        }
        btn.disabled = false;
      });
    });
  } catch (e) {
    extSearchResults.innerHTML = '';
    showExtSearchError('搜索失败：' + (e.message || e));
  } finally {
    extSearchBtn.disabled = false;
  }
}

extSearchBtn.addEventListener('click', runExtSearch);
extSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runExtSearch();
});

extCrxBtn.addEventListener('click', async () => {
  extSearchError.classList.add('hidden');
  extError.classList.add('hidden');
  try {
    const crxPath = await window.electronAPI.pickCrxFile();
    if (!crxPath) return;
    const res = await window.electronAPI.installCrxFile(crxPath, getOpenPartitions());
    if (res && res.ok) {
      refreshExtList();
    } else {
      showExtError((res && res.error) || '安装失败');
    }
  } catch (e) {
    showExtError('安装失败：' + (e.message || e));
  }
});

/* Footer */
(async () => {
  try {
    const p = await window.electronAPI.getUserDataPath();
    dataPathEl.title = p;
    dataPathEl.textContent = '数据目录: ' + p;
  } catch (e) {
    dataPathEl.textContent = '';
  }
})();

/* Init */
window.electronAPI.onOpenUrlAsTab((url) => {
  const tab = tabs.find(t => t.id === activeTabId);
  const partition = tab ? tab.webview.getAttribute('partition') : 'persist:home';
  openUrlInNewTab(url, partition);
});

if (localStorage.getItem('sidebarHidden') === '1') {
  sidebarEl.classList.add('hidden');
  toggleSidebarBtn.title = '显示账号列表';
}
refreshPinnedBar();
loadAccounts();
