# Web多开器（duokaiqi）

一个基于 Electron 的本地桌面多开工具：左侧管理常用网站/账号，右侧用内嵌浏览器按独立 Session 同时打开多个账号，互不干扰。支持加载浏览器插件（内置 Tampermonkey），并能一键把当前页面「带登录状态」跳转到本机 Edge/Chrome。

## 功能特性

- **多账号隔离**：每个账号使用独立浏览器会话（cookie / 存储 / 登录态互不干扰），可同时在线
- **内嵌浏览器**：地址栏、刷新、多标签页；网页里的 `window.open` / 新窗口在应用内打开，不弹独立对话框
- **账号管理**：添加网站并设置别名、勾选多个账号启动时自动打开、单独清除某个账号的登录态
- **插件系统**：加载本地扩展（如 Tampermonkey）、启用/停用、固定到工具栏；内置 Tampermonkey，并支持从 GitHub/Edge 扩展商店下载安装
- **外部浏览器带账号跳转**：点击工具栏「用系统浏览器打开当前页面」，应用会启动一个专用 Edge/Chrome 窗口，并自动把当前账号的登录态（cookie）同步进去
- **自动加载本机 Tampermonkey**：外部浏览器窗口会自动加载本机 Edge 已安装的 Tampermonkey 扩展
- **便携版**：数据存放在 exe 同级的 `data` 目录，换电脑/免安装 Node.js 直接运行

## 运行方式

### 方式一：便携版（推荐，无需安装 Node.js）

1. 到 [Releases](https://github.com/Wang-100000/duokaiqi/releases) 下载 `WebMultiOpen-Portable-v1.1.0.exe`
2. 放到任意目录，双击即可运行
3. 数据保存在 exe 同级的 `data` 目录（账号列表、登录态、插件配置等）

### 方式二：源码运行（适合开发/自定义）

1. 克隆仓库：`git clone https://github.com/Wang-100000/duokaiqi.git`
2. 安装依赖：`npm install`
3. 启动：双击`start.bat`

## 使用说明

### 添加账号

- 左侧点击「添加账号」，填入网址与别名（如「豆包小号」），保存后该账号使用独立会话打开
- 勾选「启动时自动打开」，下次启动会自动打开这些账号
- 右键/菜单可清除单个账号的登录态（相当于退出登录并清空该会话缓存）

### 使用插件

- 插件管理面板支持添加本地扩展目录（需要包含 `manifest.json` 的未打包扩展）
- 内置 Tampermonkey：应用启动时会自动注册，可固定到工具栏快速打开
- 注意：应用内嵌浏览器基于 Electron，其对 Chrome 扩展 API 支持有限，Tampermonkey 的用户脚本注入在内嵌页面中不可用（详见「已知限制」）

### 外部浏览器带账号跳转

1. 在某个账号的标签页中打开目标页面
2. 点击工具栏的「用系统浏览器打开当前页面」按钮
3. 应用会启动（或复用）该账号专用的 Edge/Chrome 窗口，并把当前账号的登录态同步过去，打开同一页面

## 项目结构

```
├── main.js                # Electron 主进程：窗口、账号会话、插件加载、外部浏览器跳转
├── external-browser.js    # 外部浏览器：发现 Edge/Chrome、CDP 连接、cookie 同步、加载本机 Tampermonkey
├── preload.js             # 主进程与渲染进程的安全通信桥
├── renderer.js            # 界面逻辑：账号列表、标签页、插件管理、工具栏
├── index.html             # 主界面
├── styles.css             # 样式
├── home.html              # 首页/搜索页
├── extensions/            # 内置扩展源码（tampermonkey）
├── build/                 # 打包图标等
└── dist/                  # 打包输出（便携版 exe）
```

## 打包成 exe

```bash
npm run build:portable
```

产物位于 `dist/Web多开器-便携版.exe`。

## 已知限制

- **内嵌浏览器中的 Tampermonkey 用户脚本无法注入**：Electron 未实现 Chrome 的 `userScripts` API，且不触发扩展所需的页面事件，这是内核层面的限制，不是设置问题
- **外部浏览器使用独立档案**：带账号跳转打开的 Edge/Chrome 使用应用自己的数据目录，与日常浏览器相互隔离；Tampermonkey 脚本数据不会自动从本机迁移
- **外部浏览器依赖本机已安装 Edge 或 Chrome**：找不到时回退为系统默认浏览器打开
- 应用内嵌浏览器对部分扩展 API 支持有限（如 cookies / downloads / notifications 等权限不可用）

## 数据与隐私

- 账号列表（`accounts.json`）、登录态、插件数据均保存在本地，不会上传到 GitHub
- `accounts.json` 与 `node_modules` 已在 `.gitignore` 中排除
