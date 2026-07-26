let accounts = [];
let tabs = [];
let activeTabId = null;
let editingAccountId = null;
let openMenuAccountId = null;

const accountListEl = document.getElementById('account-list');
const tabBarEl = document.getElementById('tab-bar');
const webviewContainerEl = document.getElementById('webview-container');
const emptyStateEl = document.getElementById('empty-state');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const inputAlias = document.getElementById('input-alias');
const inputUrl = document.getElementById('input-url');
const inputAutoOpen = document.getElementById('input-auto-open');
const addressBar = document.getElementById('address-bar');
const navBack = document.getElementById('nav-back');
const navForward = document.getElementById('nav-forward');
const navReload = document.getElementById('nav-reload');
const clearSessionBtn = document.getElementById('clear-session-btn');
const dataPathEl = document.getElementById('data-path');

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
    updateContentVisibility();
  }
}

async function saveAccounts() {
  await window.electronAPI.saveAccounts(accounts);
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
      <div class="menu-item delete-account" data-action="delete">删除</div>
    `;
    menu.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = e.target.dataset.action;
      hideMenu();
      if (action === 'clear') clearAccountSession(account.id);
      if (action === 'edit') openEditModal(account.id);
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

    accountListEl.appendChild(item);
  });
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
  createTab(account);
  if (activate) activateTab(tabs[tabs.length - 1].id);
}

function createTab(account) {
  const tabId = 'tab_' + crypto.randomUUID();
  const webview = document.createElement('webview');
  webview.setAttribute('src', account.url);
  webview.setAttribute('partition', getPartition(account));
  webview.setAttribute('allowpopups', '');
  webview.setAttribute('webpreferences', 'contextIsolation=yes,nodeIntegration=no,sandbox=yes');

  webview.addEventListener('did-navigate', () => onTabNavigate(tabId));
  webview.addEventListener('did-navigate-in-page', () => onTabNavigate(tabId));
  webview.addEventListener('page-title-updated', (e) => {
    updateTabTitle(tabId, e.title || account.alias);
  });

  webviewContainerEl.appendChild(webview);

  const tabEl = document.createElement('div');
  tabEl.className = 'tab';
  tabEl.dataset.tabId = tabId;
  tabEl.innerHTML = `
    <span class="tab-title">${escapeHtml(account.alias)}</span>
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
  tabs.push({ id: tabId, accountId: account.id, webview, tabEl });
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
  clearSessionBtn.disabled = false;

  try {
    addressBar.value = tab.webview.getURL() || '';
  } catch (e) {
    addressBar.value = '';
  }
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

function deleteAccount(accountId) {
  const account = getAccountById(accountId);
  if (!account) return;
  if (!confirm(`确定删除账号 "${account.alias || account.url}" 吗？`)) return;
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
  modalOverlay.classList.remove('hidden');
  inputAlias.focus();
}

function openEditModal(accountId) {
  const account = getAccountById(accountId);
  if (!account) return;
  editingAccountId = accountId;
  modalTitle.textContent = '编辑账号';
  inputAlias.value = account.alias || '';
  inputUrl.value = account.url || '';
  inputAutoOpen.checked = !!account.autoOpen;
  modalOverlay.classList.remove('hidden');
  inputAlias.focus();
}

function closeModal() {
  modalOverlay.classList.add('hidden');
  editingAccountId = null;
}

async function saveModal() {
  const alias = inputAlias.value.trim();
  let url = inputUrl.value.trim();
  if (!alias) {
    alert('请输入别名');
    return;
  }
  url = normalizeUrl(url);
  if (!url) {
    alert('请输入有效的网址');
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

clearSessionBtn.addEventListener('click', async () => {
  const account = getActiveAccount();
  if (!account) return;
  if (!confirm(`确定清除 "${account.alias || account.url}" 的登录态吗？`)) return;
  await clearAccountSession(account.id);
});

/* Modal events */
document.getElementById('add-account-btn').addEventListener('click', openAddModal);
document.getElementById('modal-cancel').addEventListener('click', closeModal);
document.getElementById('modal-save').addEventListener('click', saveModal);
modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) closeModal();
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
loadAccounts();
