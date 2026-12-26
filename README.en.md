# Sift (DiskAegis) — AI Disk & Memory Governance

[中文](README.md) | **English**

**Sift** (formerly *DiskAegis*) is an AI-assisted Windows disk space and RAM governance desktop app built on **real local filesystem inspection**. Powered by **Electron + a concurrent native Node.js scanner + dual-protocol LLM Tool Calling + a read-only MCP Server**, it replaces mock estimates and blind hard deletes with an Apple-inspired dual-theme interface, a DeepSeek-style streaming thinking copilot, and recoverable safe cleanup.

> Current release: **v1.5.0** — rebuilt real scanner engine, Apple-inspired light/dark UI, DeepSeek-style streaming reasoning copilot, Recycle Bin / quarantine restore workflow, and a zero-dependency read-only MCP Server.

---

## Screenshots

### Overview (Light / Dark Themes)

| Light Mode | Dark Mode |
| :---: | :---: |
| ![Sift Overview Light](docs/screenshots/1_overview_light.png) | ![Sift Overview Dark](docs/screenshots/2_overview_dark.png) |

### Real-Data Scan & Cleanup List

![Sift Cleanup List](docs/screenshots/3_cleanup_list.png)

### DeepSeek-Style "AI Clean" Copilot

| Light Mode | Dark Mode |
| :---: | :---: |
| ![AI Clean Light](docs/screenshots/4_ai_clean_light.png) | ![AI Clean Dark](docs/screenshots/5_ai_clean_dark.png) |

### Model & MCP Configuration

| Provider & Local Key Storage | Read-Only MCP Server |
| :---: | :---: |
| ![Model & MCP Config](docs/screenshots/6_model_mcp_config.png) | ![MCP Server Config](docs/screenshots/7_mcp_server_dark.png) |

---

## Key Features

### 1. Fast Real-Data Scanner (Zero Mock Data)
- **Concurrent Native Traversal**: Replaces legacy PowerShell loops with a batched `fs.promises.readdir({ withFileTypes: true })` engine, safely skipping symlinks/junctions and Sift's own quarantine directory. Zero mock data or fake local fallback decisions.
- **Deep C: Drive Focus**: Targets `C:\Users\<user>`, `AppData\Local`, `AppData\Roaming`, `AppData\LocalLow`, browser caches, vendor containers (JetBrains, NVIDIA, AMD, Intel, Google, Microsoft, Adobe, Tencent, etc.), Downloads, and workspace build artifacts.
- **Scope Toggle & Live SSE Progress**: Switch between **C: Drive Focus** and **All Drives**, stream live scan paths and elapsed time over SSE, and **drill down** into any large directory.

### 2. DeepSeek-Style "AI Clean" Copilot (Streaming Reasoning + Tool Calling)
- **Dual Protocol Support**: Natively speaks both **OpenAI-compatible** APIs (DeepSeek, OpenAI, Moonshot, Ollama, custom relays) and **Anthropic Messages** APIs (Claude).
- **Live Thinking Process**: Streams `reasoning_content` (OpenAI-compatible / DeepSeek) and `thinking` deltas (Anthropic) inside a collapsible **"Thought for Xs"** section with a live timer.
- **Transparent Tool Call Trace**: Runs multi-turn tool calls (`scan_storage`, `inspect_directory`, `find_large_files`, `find_duplicates`, `find_orphan_appdata`, `create_cleanup_plan`, `propose_selection`) with expandable JSON arguments and millisecond latency per step.
- **XSS-Safe Markdown & Human-in-the-Loop**: Renders headings, bold text, lists, blockquotes, tables (with non-wrapping metric cells), and copyable code blocks. The AI **never deletes files directly** — it only proposes candidate paths for your review in the Cleanup List.
- **Interruptible UX**: Stop generation anytime (`AbortController`), `Enter` to send / `Shift+Enter` for newline, copy reply, and regenerate.

### 3. Safe & Recoverable Cleanup
- **Move to Windows Recycle Bin (default)**: Delegates removal to the Windows Shell Recycle Bin API.
- **Sift Same-Drive Quarantine**: Instant move to `.sift-quarantine` with a JSON manifest (`data/cleanup_history.json`) supporting **one-click restore** or full purge.
- **Permanent Delete**: Requires explicit selection and secondary confirmation; critical OS directories, drive roots, and symlinks are hard-blocked by [safety.js](safety.js).

### 4. Advanced Storage Diagnostics
- **Large Files Top 50**: Finds single files `>= 100 MB` (`.iso`, `.mp4`, `.zip`, `.vhdx`, `.exe`, etc.) across C: or all drives.
- **3-Stage SHA-256 Duplicate Finder**: Deduplicates via `size → head/tail fingerprint → full SHA-256`, **including `AppData` by default** (toggleable), with suggested keep tags and one-click selection of extra copies.
- **Orphan AppData Detector**: Cross-checks Windows uninstall registry entries, `Program Files`, and running processes to flag low-confidence leftover directories for manual verification.

### 5. Zero-Dependency Read-Only MCP Server
- Ships with [mcp_server.js](mcp_server.js) (`npm run mcp`), a standard stdio JSON-RPC 2.0 MCP Server.
- Exposes **8 read-only inspection & planning tools** with **zero delete capability**. Copy the ready-to-use JSON snippet with your exact local path from **"Model & MCP Settings"** to connect Claude Desktop, Codex, or Antigravity.

### 6. Apple-Inspired Dual Theme & Native Polish
- Adaptive Light and Dark themes with a frameless unified title bar (`titleBarStyle: 'hidden'` + `titleBarOverlay`) and custom multi-size **Sift** rounded window/taskbar icons (`sift.ico`).
- Critically damped spring Segmented Controls, translucent frosted chrome, interactive DaisyDisk-style SVG Space Lens, Inset Grouped lists, plus full `prefers-reduced-motion`, `prefers-reduced-transparency`, and `prefers-contrast` support.
- **Live RAM Monitor & Trim**: Refreshes physical memory load and top processes every 8 seconds with safe idle working-set trimming.

---

## Requirements

- **OS**: Windows 10 / Windows 11 (64-bit)
- **Runtime**: Node.js 18+ (Node.js 22 LTS recommended)
- **AI Endpoint**: Any OpenAI-compatible or Anthropic API endpoint (or keyless local Ollama)

---

## Quick Start

### 1. Clone and install

```bash
git clone https://github.com/ihav2carryon-blip/DiskAegis.git
cd DiskAegis
npm install
```

### 2. Run

```bash
# Electron desktop client (recommended, no black console window)
npm run electron

# Or local web server only (http://localhost:3928)
npm start

# Or standalone read-only MCP Server (stdio)
npm run mcp
```

On Windows, you can also double-click `启动应用.bat` or `静默启动.vbs`.

### 3. Configure AI Provider & API Key

1. Open **"Model & MCP Config" (模型与MCP配置)** in the left sidebar.
2. Pick a provider preset (DeepSeek / Claude / OpenAI / Moonshot / Ollama / Custom) and protocol.
3. Paste your API Key — it is **automatically persisted via atomic write** to your local `config.json` (ignored by `.gitignore`). The UI simply displays `Saved locally` (`已保存至本机`); clicking **Show** retrieves it only over localhost loopback.
4. Customize your role profile and protection rules, then click **Test Connection**.

---

## Provider Presets

| Provider | Protocol | Base URL | Recommended Models |
| :--- | :--- | :--- | :--- |
| DeepSeek | OpenAI-compatible | `https://api.deepseek.com` | `deepseek-v4-flash`, `deepseek-v4-pro`, `deepseek-reasoner` |
| DeepSeek | Anthropic | `https://api.deepseek.com/anthropic` | `deepseek-v4-flash`, `deepseek-v4-pro` |
| OpenAI | OpenAI-compatible | `https://api.openai.com/v1` | `gpt-4o`, `gpt-4o-mini` |
| Anthropic Claude | Anthropic | `https://api.anthropic.com` | `claude-3-5-sonnet-20241022` |
| Moonshot Kimi | OpenAI-compatible | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| Local Ollama | OpenAI-compatible | `http://localhost:11434/v1` | `qwen2.5:7b` |

---

## MCP Server Configuration

```json
{
  "mcpServers": {
    "sift-storage": {
      "command": "node",
      "args": ["<absolute-path-to-repo>/mcp_server.js"]
    }
  }
}
```

Exposed tools: `get_disk_status`, `get_ram_status`, `scan_storage`, `inspect_directory`, `find_large_files`, `find_duplicates`, `find_orphan_appdata`, `create_cleanup_plan`.

---

## Packaging for Windows

```bash
# Portable Windows zip (automatically backs up & strips local config.json)
npm run pack:release

# Optional Inno Setup installer
npm run pack:setup
```

---

## Project Structure

```text
DiskAegis/
├── main.js                  # Electron main process (hidden titlebar, theme sync, taskbar icon, windowsHide)
├── preload.js               # Safe contextBridge IPC preload
├── server.js                # Express backend (SSE scan, streaming AI chat, atomic config, cleanup APIs)
├── scanner.js               # Concurrent native disk scanner (Users / AppData / drill-down / large files)
├── analyzer.js              # 3-stage SHA-256 duplicate finder & registry-based orphan AppData detector
├── cleaner.js               # Recycle Bin (default) / quarantine / permanent delete & restore manifest
├── safety.js                # Path normalization & OS/symlink safety guardrails
├── tools.js                 # Shared read-only tool layer for AI copilot & MCP Server
├── mcp_server.js            # Zero-dependency stdio JSON-RPC 2.0 read-only MCP Server
├── agent.js                 # Multi-turn Tool Calling orchestrator with live reasoning & tool traces
├── ai_client.js             # Dual-protocol LLM client (SSE streaming reasoning_content / thinking)
├── public/
│   ├── index.html           # Desktop UI markup
│   ├── css/style.css        # Apple fluid dual-theme & DeepSeek-style chat styles
│   ├── js/app.js            # State, safe streaming Markdown renderer, springs, SVG lens
│   └── images/              # Sift logo & multi-size Windows ICO/PNG icons
├── config.example.json      # Sanitized config template
├── build_release.ps1        # Automated Windows build script with secret stripping
├── installer.iss            # Inno Setup installer script
└── diskaegis-v2/            # Reserved Tauri 2 + Rust + React/TS starter template for V2
```

---

## Security & Privacy

- **Local-First**: All scanning, hashing, and cleanup happen locally. Your API key is stored atomically in local `config.json` and requests go directly to your configured endpoint.
- **Git Hygiene**: `.gitignore` excludes `config.json`, `data/`, `.sift-quarantine/`, `temp_scan.json`, and `dist/`.
- **Key Redaction**: `GET /api/config` omits the raw `apiKey`; `/api/config/reveal-key` accepts loopback (`127.0.0.1` / `::1`) requests only.
- **Read-Only AI Boundary**: Neither the MCP Server nor the AI Clean copilot exposes destructive delete tools.

---

## Roadmap

- **v1.5 (Current)**: Electron + concurrent native scanner, DeepSeek-style streaming reasoning copilot, recoverable cleanup, zero-dependency read-only MCP Server.
- **v2 (Planned)**: Gradual migration in `diskaegis-v2/` toward **Tauri 2 + Rust Core + React/TypeScript** with an independent Asset KB and Policy Engine.

## License

Released under the [MIT License](LICENSE).
