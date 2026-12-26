# Sift (DiskAegis) — AI Disk & Memory Governance

**中文** | [English](README.en.md)

**Sift**（原名 *DiskAegis / 神盾智盘*）是一款聚焦 **Windows 本地真实数据治理** 的智能化磁盘空间与运行内存桌面应用。基于 **Electron + Node.js 原生并发扫描引擎 + 双协议 LLM Tool Calling + 只读 MCP Server** 构建，告别模拟数据与硬编码黑盒删除，提供媲美原生桌面软件的双主题流体体验、DeepSeek 风格实时思考对话以及可恢复的安全清理机制。

> 当前版本：**v1.5.0**（在保持 Electron + Node.js 稳定运行的前提下，完成了扫描内核重写、Apple 风格双主题重塑、DeepSeek 式流式 AI 清理副驾、安全回收站/隔离区与只读 MCP Server 落地）。

---

## 界面预览

### 总览（浅色 / 深色双主题）

| 浅色模式（macOS Light） | 深色模式（Graphite Dark） |
| :---: | :---: |
| ![Sift 总览浅色](docs/screenshots/1_overview_light.png) | ![Sift 总览深色](docs/screenshots/2_overview_dark.png) |

### 真实扫描与清理清单

![Sift 清理清单](docs/screenshots/3_cleanup_list.png)

### DeepSeek 风格「AI 清理」（流式思考 + 只读工具调用）

| 浅色模式 | 深色模式 |
| :---: | :---: |
| ![AI 清理浅色](docs/screenshots/4_ai_clean_light.png) | ![AI 清理深色](docs/screenshots/5_ai_clean_dark.png) |

### 模型与 MCP 配置（密钥本机自动保存 + 只读 MCP Server）

| 模型接口与保护规则 | MCP Server（只读接入） |
| :---: | :---: |
| ![模型与MCP配置](docs/screenshots/6_model_mcp_config.png) | ![MCP Server 配置](docs/screenshots/7_mcp_server_dark.png) |

---

## 核心特性

### 1. 高速真实扫描引擎（零模拟数据）
- **原生并发遍历**：以 Node.js `fs.promises.readdir({ withFileTypes: true })` 并发批次引擎替代旧版 PowerShell 循环脚本，跳过符号链接/Junction 与自身隔离区，彻底移除所有模拟数据和本地伪兜底裁决。
- **重点穿透 C 盘**：深度扫描 `C:\Users\<user>`、`AppData\Local`、`AppData\Roaming`、`AppData\LocalLow`、主流浏览器缓存、厂商容器目录（JetBrains / NVIDIA / AMD / Intel / Google / Microsoft / Adobe / Tencent 等）二级下钻、下载目录与工作区构建产物。
- **双模式与 SSE 实时进度**：支持 **仅 C 盘 / 全盘** 快速切换，通过 SSE 实时推送当前扫描路径、已发现项数与耗时，支持任意大目录 **二级钻取**。

### 2. DeepSeek 风格「AI 清理」副驾（流式思考 + Tool Calling）
- **双协议原生支持**：无缝适配 **OpenAI 兼容协议**（DeepSeek、OpenAI、Moonshot、Ollama、聚合中转）与 **Anthropic Messages 协议**（Claude）。
- **实时展示深度思考**：完整解析并流式推送模型的 `reasoning_content` / `thinking` 字段，提供可折叠 **「已深度思考（用时 Xs）」** 栏（生成中自动展开并实时计时）。
- **工具调用轨迹透明可见**：AI 可按需多轮调用 `scan_storage`、`inspect_directory`、`find_large_files`、`find_duplicates`、`find_orphan_appdata`、`create_cleanup_plan` 与 `propose_selection`，每步工具耗时与参数均可展开核查。
- **防 XSS Markdown 排版 & 人工确认闭环**：支持标题、粗体、列表、引用、代码块一键复制与表格渲染；AI **绝不直接删除文件**，仅将候选路径推送至「清理清单」等待你亲自勾选确认。
- **可中断与快捷键**：支持生成中一键停止（`AbortController`）、`Enter` 发送 / `Shift+Enter` 换行、一键复制与重新生成。

### 3. 三种安全清理模式与可恢复日志
- **移入 Windows 系统回收站（默认）**：调用系统回收站 API，误删可在系统回收站恢复。
- **移入 Sift 同盘隔离区**：同盘毫秒级移动至 `.sift-quarantine`，写入 `data/cleanup_history.json` Manifest，支持在「历史还原」中 **一键精确还原** 或批量清空。
- **永久删除**：显式二次确认后执行；核心系统目录、盘符根目录与符号链接受底层 [safety.js](safety.js) 强硬拦截保护。

### 4. 进阶存储体检工具集
- **单一超大文件 Top 50**：按真实体积快速定位 `>= 100 MB` 的 `.iso` / `.mp4` / `.zip` / `.vhdx` / `.exe` 等大文件（支持仅扫 C 盘 / 全盘）。
- **三阶段 SHA-256 重复文件检测**：`文件大小 → 头尾指纹 → 完整 SHA-256` 精准查重，**默认包含 `AppData`**（可取消勾选），一键勾选多余副本并标注建议保留项。
- **AppData 疑似卸载残留**：比对 Windows 注册表已安装软件、`Program Files` 与运行进程，提示低置信度孤儿目录并支持钻取/打开资源管理器人工核对。

### 5. 零依赖只读 MCP Server
- 内置符合 JSON-RPC 2.0 stdio 规范的 [mcp_server.js](mcp_server.js)（`npm run mcp`）。
- 仅暴露 **8 个只读检查与计划工具**（**零删除权限**），在应用的 **「模型与MCP配置」** 页面可直接一键复制适配本机真实路径的 JSON 配置，接入 Claude Desktop、Codex 或 Antigravity。

### 6. Apple 风格双主题与原生桌面细节
- 浅色 / 深色双主题自适配，无边框一体化标题栏（`titleBarStyle: 'hidden'` + `titleBarOverlay`），同步自定义 **Sift** 多尺寸圆角窗口与 Windows 任务栏图标（`sift.ico`）。
- 物理弹簧 Segmented Control、半透明磨砂侧边栏与工具栏、DaisyDisk 风格交互式 SVG 空间透镜、Inset Grouped 分组列表，并完整适配 `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast`。
- **物理内存监控与释放**：每 8 秒刷新内存负荷与 TOP 占用进程，支持一键安全收缩闲置工作集。

---

## 系统要求

- **操作系统**：Windows 10 / Windows 11（64 位）
- **运行环境**：Node.js 18+（推荐 Node.js 22 LTS）
- **AI 接口**：任意 OpenAI 兼容或 Anthropic 协议端点（或本地 Ollama 免密钥）

---

## 快速开始

### 1. 克隆仓库并安装依赖

```bash
git clone https://github.com/ihav2carryon-blip/DiskAegis.git
cd DiskAegis
npm install
```

### 2. 启动应用

```bash
# 桌面客户端模式（推荐，隐藏控制台黑框）
npm run electron

# 或仅启动本地 Web 服务（访问 http://localhost:3928）
npm start

# 或独立运行只读 MCP Server（stdio 模式）
npm run mcp
```

Windows 下也可直接双击根目录的 `启动应用.bat` 或 `静默启动.vbs`。

### 3. 配置模型与密钥

1. 打开左侧 **「模型与MCP配置」**。
2. 选择供应商模板（DeepSeek / Claude / OpenAI / Moonshot / Ollama / 自定义）与调用协议。
3. 填入你的 API Key：**密钥会实时自动原子保存至本机 `config.json`**（已被 `.gitignore` 忽略，重启自动保留；界面仅显示 `已保存至本机`，点击「显示」才通过本机回环接口核对）。
4. 填写你的职业画像与最高优先级保护规则，点击「测试连接」验证连通性。

---

## 常用模型配置参考

| 供应商 / 类型 | 协议 | Base URL | 推荐模型 |
| :--- | :--- | :--- | :--- |
| DeepSeek 官方 | OpenAI 兼容 | `https://api.deepseek.com` | `deepseek-v4-flash`, `deepseek-v4-pro`, `deepseek-reasoner` |
| DeepSeek 官方 | Anthropic 协议 | `https://api.deepseek.com/anthropic` | `deepseek-v4-flash`, `deepseek-v4-pro` |
| OpenAI 官方 | OpenAI 兼容 | `https://api.openai.com/v1` | `gpt-4o`, `gpt-4o-mini` |
| Anthropic Claude | Anthropic 协议 | `https://api.anthropic.com` | `claude-3-5-sonnet-20241022` |
| Moonshot Kimi | OpenAI 兼容 | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 本地 Ollama | OpenAI 兼容 | `http://localhost:11434/v1` | `qwen2.5:7b` |

---

## MCP Server 接入示例

在 **「模型与MCP配置」** 页直接复制本机真实路径配置，或参考：

```json
{
  "mcpServers": {
    "sift-storage": {
      "command": "node",
      "args": ["<你的项目绝对路径>/mcp_server.js"]
    }
  }
}
```

暴露的 8 个只读/计划工具：`get_disk_status`、`get_ram_status`、`scan_storage`、`inspect_directory`、`find_large_files`、`find_duplicates`、`find_orphan_appdata`、`create_cleanup_plan`。

---

## 打包为 Windows 发行版

```bash
# 构建免安装绿色压缩包（自动备份/剥离本地 config.json，防止泄露密钥）
npm run pack:release

# 或使用 Inno Setup 生成 Setup.exe 安装包
npm run pack:setup
```

---

## 项目结构

```text
DiskAegis/
├── main.js                  # Electron 主进程（无边框标题栏、主题同步、任务栏图标、隐藏后端控制台）
├── preload.js               # 安全 IPC 桥接（contextBridge）
├── server.js                # Express 核心服务（SSE 扫描、流式 AI 清理、配置原子存储、安全清理接口）
├── scanner.js               # 高速并发原生磁盘扫描引擎（Users / AppData / 钻取 / 大文件 Top 50）
├── analyzer.js              # 三阶段 SHA-256 重复文件检测与注册表 AppData 残留分析
├── cleaner.js               # 回收站（默认）/ 同盘隔离区 / 永久删除与 Manifest 还原日志
├── safety.js                # 统一路径规范化与核心目录/符号链接安全拦截守卫
├── tools.js                 # 共享只读工具层（AI 清理与 MCP Server 共用）
├── mcp_server.js            # 零依赖 stdio JSON-RPC 2.0 只读 MCP Server
├── agent.js                 # 多轮 Tool Calling AI 清理编排（实时推送思考过程与工具轨迹）
├── ai_client.js             # 双协议统一 AI 客户端（含 SSE 流式 reasoning_content / thinking 解析）
├── public/
│   ├── index.html           # 桌面应用主界面
│   ├── css/style.css        # Apple 流体材质双主题与 DeepSeek 风格对话样式
│   ├── js/app.js            # 状态管理、流式 Markdown 渲染、弹簧交互与图表逻辑
│   └── images/              # Sift Logo 与多尺寸 Windows ICO/PNG 图标
├── config.example.json      # 脱敏配置模板
├── build_release.ps1        # 自动剥离敏感密钥的 Windows 打包脚本
├── installer.iss            # Inno Setup 安装包配置
└── diskaegis-v2/            # V2（Tauri 2 + Rust + React/TS）演进预留模板目录
```

---

## 安全与隐私承诺

- **本地直连**：所有扫描、查重、哈希计算与清理均在本机完成；API Key 仅以原子写入方式存储在本地 `config.json`，请求由本机直连你配置的模型端点。
- **仓库隔离**：`.gitignore` 已严格排除 `config.json`、`data/`、`.sift-quarantine/`、`temp_scan.json` 与 `dist/`。
- **接口脱敏**：`GET /api/config` 不返回顶层明文密钥；`/api/config/reveal-key` 仅响应本机回环地址按需查看。
- **只读 AI 边界**：MCP Server 与 AI 清理副驾均不包含直接删除工具，最终执行权始终归用户所有。

---

## 演进路线

- **V1.5（当前）**：Electron + Node.js 原生并发真实扫描、DeepSeek 式流式思考对话、可恢复安全清理、零依赖只读 MCP Server。
- **V2（规划中）**：基于 `diskaegis-v2/` 逐步演进至 **Tauri 2 + Rust Core + React/TypeScript**，引入独立 Asset KB 与 Policy Engine（详见本地迁移规划）。

## 许可证

本项目遵循 [MIT License](LICENSE) 开源。
