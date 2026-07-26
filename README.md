# 账号多开器（duokaiqi）

一个本地运行的桌面小工具，左侧管理网址/账号，右侧用 WebView 按不同 Session 隔离打开多个账号。

## 运行要求

- Windows 系统
- 已安装 [Node.js](https://nodejs.org/)（建议 LTS 版本）

## 下载后如何运行

### 方式一：便携版（推荐，无需安装 Node.js）

1. 到 [Releases](https://github.com/Wang-100000/duokaiqi/releases) 下载 `duokaiqi-portable.exe`。
2. 把 `.exe` 放到任意文件夹，双击即可运行。
3. 第一次运行会稍等片刻生成缓存文件，之后直接打开。

### 方式二：源码运行（适合开发/自定义）

1. 从 GitHub 下载并解压文件夹。
2. 双击文件夹内的 `start.bat` 或 `启动.bat`。
3. 第一次打开会自动运行 `npm install` 安装依赖，稍等片刻即可。
4. 安装完成后程序窗口会自动弹出。

## 主要功能

- 左侧添加常用网址，每个条目使用独立的浏览器 Session，互不干扰。
- 支持给每个网址设置别名（如 `B站小号1`）。
- 可勾选多个网址，启动后自动全部打开。
- 支持清除单个账号的登录状态/缓存。
- 账号列表自动保存在本地（不会被推送到 GitHub）。

## 项目文件

- `main.js`：Electron 主进程
- `renderer.js` / `index.html` / `styles.css`：界面与交互
- `preload.js`：主进程与渲染进程的安全通信桥接
- `启动.bat` / `start.bat`：源码一键启动脚本
- `dist/duokaiqi-portable.exe`：打包好的便携版程序

## 注意事项

- `accounts.json` 和 `node_modules` 不会被提交到 GitHub，下载源码后首次运行会自动生成/安装。
- 如果双击 `启动.bat` 后出现乱码，请使用 `start.bat`。
- 便携版已经内置 Electron，换电脑无需再安装 Node.js。