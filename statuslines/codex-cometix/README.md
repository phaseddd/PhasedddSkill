# codex-cometix

> 为 **Codex CLI v0.171+ / v0.172+** 打造的零运行时依赖自定义状态栏 MCP Server。
> 融合 [CCometixLine](https://github.com/Haleclipse/CCometixLine) 与 [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack) 的精密信息密度与美学克制，并内置「**DS 大肥鱼（DeepSeek 蓝鲸）纯像素《落泪》热舞特供版**」。

---

## 核心特性一览

- **零运行时依赖 · 单文件跨平台**：TypeScript 预构建为单一 [dist/index.mjs](./dist/index.mjs)，仅需 **Node.js ≥ 20**，克隆即用，无需 `npm install`、无需 Python，也无需按操作系统交叉编译。
- **双入口秒切**：同一个 MCP Server 在 Codex 的 `/statusline` 选择器中并列注册两个入口，随时无缝切换：
  - `Cometix Studio · 双行仪表盘`（标准精密双行版，左右分栏、右侧贴边）
  - `Cometix Studio · DS大肥鱼热舞版`（左侧 3 行指标 + 最右侧 3 行 × 14 列真彩半块像素蓝鲸：待机浮游吐泡泡，进入 `working / thinking` 立刻直立跳 8 拍纯像素《落泪》热舞，精准契合 Codex `v0.172.0` 的 3 行视口上限）
- **三套皮肤 × 八套精调色板 × 三套字形集**：
  - 皮肤：`editorial`（默认：通透编辑风 + 焦点微徽章）、`pill`（柔色圆角胶囊）、`plain`（纯文字彩色图标）
  - 色板：`gruvbox-dark`（默认）、`gruvbox-light`、`catppuccin-latte`、`catppuccin-mocha`、`tokyo-night`、`rose-pine`、`nord`、`terminal`
  - 字形：`nerd`（推荐，适配 Maple Mono NF CN 等 Nerd Font v3）、`unicode`、`ascii`
- **常驻进程低延迟遥测（`< 10ms`，绝不阻塞 1s 轮询）**：
  - 后台异步 SWR 探测 Git（不抢锁、不弹黑框、支持 worktree 与未提交新仓库）
  - 跨进程原子今日费用账本（支持多开 Codex 窗口并发合并与跨本地午夜自动增量切日）
  - 四级动态模型定价与上下文窗口自动补齐（兼容 `agy-zh-pack` 阶梯日期价格式）
- **配置热重载**：修改 `~/.codex/cometix-statusline.json` 后下一秒自动生效，无需重启 Codex CLI。

---

## 状态栏信息分区说明

### 1. 标准双行仪表盘（`statusline`）

左侧两行展示工作现场与用量，右侧贴终端右缘展示花费与速度：

| 区域 | 展示内容 | 说明 |
| --- | --- | --- |
| **第 1 行 · 左** | 模型 + 推理档位 / 服务层 · 运行脉搏 · 当前目录 · Git 现场 | 运行状态固定 7 字符宽槽位（`ready` / `working` / `think` / `waiting` / `booting`），切换时右侧不抖动；Git 显示分支名（游离 HEAD 显示 `@短SHA`）、干净/脏/暂存/未跟踪标记（`✓` / `●` / `+` / `?`）、`↑ahead↓behind` 与 `+增/-删` 行数 |
| **第 2 行 · 左** | 上下文圆环 + 1/8 亚像素进度条 + 百分比 + Token 数 + 火花线 · 缓存命中率 · `5h` / `7d` 额度条 | 进度条使用 `▏▎▍▌▋▊▉█` 提供 1/8 格精度，超 60% 变警戒色、超 85% 变危急色；火花线 `▁▂▄▆` 追踪最近 5 次上下文增长趋势；额度条附带重置时间与相对均匀消耗的配速偏移（`⇡` 偏快、`⇣` 富余、`≈` 匀速） |
| **右侧 · 贴边** | 会话花费 · 今日累计花费 / 轮次或会话耗时 · 实时 `t/s` | 原生费用直接展示，估算费用带 `~` 前缀；活跃时显示当前轮次计时与 EWMA 平滑输出速率 `t/s`，空闲时切换为会话总时长 |

### 2. DS 大肥鱼热舞版（`statusline-whale`）

严格对齐 Codex `v0.172.0` 的 **3 行高度上限**：
- **左侧 3 行**：第 1 行为模型 / 状态 / 目录 / Git，第 2 行为上下文 / 缓存 / 额度，第 3 行为费用 / 耗时 / `t/s`。
- **右侧 3×14 像素画布**：使用 Unicode 半块字符（`▀▄█`）将 `6×14` 真彩像素压进 3 行：
  - **待机态**（`ready` / `waiting` / `starting`）：4 帧水平浮游、吐泡泡与眨眼动画。
  - **活跃态**（`working` / `thinking`）：立刻直立进入 8 拍《落泪》热舞循环（比心、捂脸落泪、暴哭震肚、DJ 蹦迪与扭腰）。

---

## 快速开始（免构建直接安装）

仓库已附带预构建的 [dist/index.mjs](./dist/index.mjs)，无需安装依赖，直接用 `node` 运行即可：

```bash
# 1. 在终端直接预览效果（所见即 Codex 内效果）
node dist/index.mjs preview
node dist/index.mjs preview --whale --animate     # 播放 1 FPS 待机 → 《落泪》热舞实时动画
node dist/index.mjs preview --frames              # 静态展开全部 8 拍热舞动作
node dist/index.mjs preview --all-skins           # 对比 editorial / pill / plain 三套皮肤
node dist/index.mjs preview --all-palettes        # 对比全部 8 套深/浅色板

# 2. 一键写入 ~/.codex/config.toml（默认启用 DS 大肥鱼热舞版）
node dist/index.mjs install --whale

# 或默认启用标准双行仪表盘
node dist/index.mjs install --standard

# 如曾安装过旧版 Python 状态栏脚本，可加 --clean-legacy 顺带清理
node dist/index.mjs install --whale --clean-legacy

# 3. 卸载（无损移除 codex-cometix 相关配置，不影响其它 MCP Server）
node dist/index.mjs uninstall
```

安装完成后重启 Codex CLI，输入 `/statusline` → **Choose a status line provider**，即可随时在「双行仪表盘」和「DS 大肥鱼热舞版」之间切换。

> **安装器会修改哪些配置？**
> `install` 使用内置无损 TOML 编辑器仅更新 `~/.codex/config.toml` 中的以下三处，完整保留你的注释、空行和其余配置：
> - `[features]` 下开启 `tui_extensions_statusline = true`
> - `[tui]` 下设置 `status_line_provider = { server = "codex-cometix", tool = "statusline-whale" | "statusline" }`
> - `[mcp_servers.codex-cometix]` 下写入当前 `node` 绝对路径与 `dist/index.mjs` 路径

### 全部 CLI 预览参数速查

| 参数 | 说明 |
| --- | --- |
| `--whale` | 预览 DS 大肥鱼热舞版（不传则预览标准双行版） |
| `--animate` | 在终端原地播放 12 秒 1 FPS 实时动画（前 3 拍待机 → 后 9 拍热舞） |
| `--frames` | 静态逐帧打印待机帧与全部 8 拍热舞帧 |
| `--all-skins` | 同屏对比 `editorial`、`pill`、`plain` 三套皮肤 |
| `--all-palettes` | 同屏对比全部 8 套色板（并模拟对应终端底色） |
| `--skin <name>` | 临时指定皮肤（`editorial` / `pill` / `plain`） |
| `--palette <name>` | 临时指定色板 |
| `--width <cols>` | 模拟指定终端列宽（默认按当前终端宽度自动在 76~116 列间取值） |

---

## 皮肤与色板一览

### 三套皮肤

| 皮肤名 | 风格说明 |
| --- | --- |
| `editorial`（默认） | 通透编辑风：仅模型与运行状态带焦点底色微徽章，其余指标以细竖线 `│` 分隔，视觉轻盈耐看 |
| `pill` | 柔色圆角胶囊：配合 Nerd Font 的 `...` 包裹每个指标模块，区块感强 |
| `plain` | 纯文字极简：去掉所有背景底色块，仅保留前景语义色与图标，兼容任意极简终端 |

### 八套精调色板

| 色板名 | 明暗模式 | 适用场景 |
| --- | --- | --- |
| `gruvbox-dark`（默认） | 深色 | 经典暖调深色终端，对比度舒适 |
| `gruvbox-light` | 浅色 | 暖米纸底色（`#FBF1C7`）浅色终端精调 |
| `catppuccin-latte` | 浅色 | 清爽淡灰白底色浅色终端 |
| `catppuccin-mocha` | 深色 | 柔和马卡龙暗色终端 |
| `tokyo-night` | 深色 | 靛蓝夜色系深色终端 |
| `rose-pine` | 深色 | 低饱和玫瑰紫雾暗色终端 |
| `nord` | 深色 | 北欧冰蓝冷色系暗色终端 |
| `terminal` | 自适应 | 不硬编码真彩背景，直接使用 Codex 原生语义主题色跟随终端配色 |

---

## 自定义配置与热重载

创建或编辑 `~/.codex/cometix-statusline.json`（修改后下一秒自动热重载，无需重启 Codex）：

```json
{
  "skin": "editorial",
  "palette": "gruvbox-dark",
  "glyphs": "nerd",
  "percentMode": "used",
  "barWidth": 10,
  "quotaBarWidth": 7,
  "modules": {
    "git": true,
    "cache": true,
    "sparkline": true,
    "cost": true,
    "todayCost": true,
    "timer": true,
    "tps": true,
    "quotas": true
  },
  "pricingOverrides": {
    "my-custom-model": {
      "inputPerMillion": 2.0,
      "cachedInputPerMillion": 0.2,
      "outputPerMillion": 10.0
    }
  }
}
```

### 配置项说明

| 配置键 | 可选值 / 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `skin` | `"editorial"` \| `"pill"` \| `"plain"` | `"editorial"` | 视觉皮肤风格 |
| `palette` | 见上文 8 套色板名 | `"gruvbox-dark"` | 语义配色方案 |
| `glyphs` | `"nerd"` \| `"unicode"` \| `"ascii"` | `"nerd"` | 图标字形集；如未安装 Nerd Font 可改 `unicode` 或 `ascii` |
| `percentMode` | `"used"` \| `"remaining"` | `"used"` | 上下文与额度显示“已用 %”或“剩余 %”（警戒色仍始终按已用比例触发） |
| `barWidth` | 正整数 | `10` | 上下文进度条宽度（为保证窄屏不换行，当前渲染器上限裁剪至 5 格，最小 3 格） |
| `quotaBarWidth` | 正整数 | `7` | 5h/7d 额度进度条宽度（当前渲染器上限裁剪至 4 格，最小 3 格） |
| `modules.*` | 布尔值 | 全部 `true` | 按需开关 `git`、`cache`、`sparkline`、`cost`、`todayCost`、`timer`、`tps`、`quotas` |
| `pricingOverrides` | `Record<string, ModelPriceRate>` | `{}` | 自定义模型每百万 Token 单价（美元），优先级高于外部价格表与内置价格表 |

> 任意字段写错或 JSON 临时损坏都不会导致状态栏崩溃：合法字段会被保留，非法字段自动回退到默认值。

### 动态定价与外部价格表（兼容 `agy-zh-pack`）

当 Codex 未直接下发精确费用（`total_cost_usd`）时，`codex-cometix` 按以下优先级自动估算会话花费并在金额前显示 `~`：

1. **Codex 原生费用**（精确值，不带 `~`）
2. `cometix-statusline.json` 中的 `pricingOverrides`
3. 外部价格文件 `$CODEX_HOME/cometix-prices.json`（支持直接单价对象，也完整兼容 `agy-zh-pack` 的日期阶梯价格式，按 UTC 08:00 / 太平洋午夜动态切日）
4. `$CODEX_HOME/models_cache.json` 中模型自带的 `pricing` / `cost` / `billing` 字段（同时用于补齐缺失的 `context_window`）
5. 内置价格表（覆盖 GPT-6 / GPT-5 / o3 / o4 / Codex / Claude / Gemini / DeepSeek 常见模型）

`~/.codex/cometix-prices.json` 阶梯价示例：

```json
{
  "schema": 1,
  "models": {
    "gpt-6.2-sol": {
      "t": [
        ["2027-01-01", { "in": 2.0, "cache": 0.1, "out": 10.0 }],
        [null, { "in": 4.0, "cache": 0.2, "out": 20.0 }]
      ]
    }
  }
}
```

### 环境变量速查

| 环境变量 | 默认路径 | 用途 |
| --- | --- | --- |
| `CODEX_HOME` | `~/.codex` | Codex 主目录（影响 `config.toml`、`models_cache.json`、`cometix-prices.json`） |
| `CODEX_COMETIX_CONFIG` | `~/.codex/cometix-statusline.json` | 覆盖用户配置文件路径 |
| `CODEX_COMETIX_LEDGER` | `~/.codex/cometix-ledger.json` | 覆盖今日费用账本文件路径 |
| `CODEX_COMETIX_PRICES` | `$CODEX_HOME/cometix-prices.json` | 覆盖外部动态价格表路径 |
| `CODEX_MODELS_CACHE_PATH` | `$CODEX_HOME/models_cache.json` | 覆盖 Codex 本地模型缓存路径 |

---

## 本地开发与源码导读

想修改代码、新增皮肤/色板或深入理解实现细节，推荐先看完整架构与源码导读文档：👉 **[DESIGN.md](./DESIGN.md)**

```bash
npm install                # 安装开发期依赖（仅 TypeScript 与 esbuild）
npm run typecheck          # TypeScript 严格模式类型检查
npm run build              # 重新打包零依赖单文件 dist/index.mjs
npm test                   # 编译并运行全部单元测试（node:test）
npm run check              # 一键执行 typecheck + build + test
npm run preview            # 构建并预览默认画廊
npm run preview:whale      # 构建并播放大肥鱼 1 FPS 热舞动画
```

**5 分钟快速读懂核心源码路线**：
1. [src/index.ts](./src/index.ts) — CLI 分发与依赖装配
2. [src/protocol/types.ts](./src/protocol/types.ts) & [src/protocol/mcp-server.ts](./src/protocol/mcp-server.ts) — Codex 状态栏协议与 256 节点安全阀
3. [src/collectors/session-tracker.ts](./src/collectors/session-tracker.ts)、[git.ts](./src/collectors/git.ts)、[ledger.ts](./src/collectors/ledger.ts) — 非阻塞 SWR Git、跨进程原子日账本与实时遥测
4. [src/design/renderer.ts](./src/design/renderer.ts) & [src/design/whale.ts](./src/design/whale.ts) — 双布局排版与 3×14 半块像素蓝鲸引擎
5. [src/cli/installer.ts](./src/cli/installer.ts) & [src/cli/ansi.ts](./src/cli/ansi.ts) — 无损 TOML 编辑器与本地终端预览器

---

## 常见问题

- **图标显示为方框或问号？**
  请确保终端字体已启用 Nerd Font（推荐 `Maple Mono NF CN`、`JetBrainsMono Nerd Font` 等）；如果不想换字体，可在配置中把 `"glyphs"` 改为 `"unicode"` 或 `"ascii"`，下一秒即生效。
- **终端是浅色背景，默认配色对比度不理想？**
  默认色板为适配深色终端的 `gruvbox-dark`。浅色终端推荐在配置中改为 `"gruvbox-light"`、`"catppuccin-latte"`，或直接使用自适应的 `"terminal"`。
- **费用数字前面有个 `~` 是什么意思？**
  表示 Codex 当前未返回原生账单金额，状态栏正基于 Token 用量与价格表进行估算；若需微调某个中转站/自定义模型的单价，在 `pricingOverrides` 中覆盖即可。
- **刚进入 Git 仓库的第一秒没看到分支信息？**
  这是刻意设计：为严格保证 `< 10ms` 响应、绝不触碰 Codex 的 1s 超时红线，Git 探测在后台异步执行（SWR），下一秒轮询刷新时分支与变更统计就会出现。

---

## 致谢

视觉语言、信息密度设计与定价格式灵感源自 [CCometixLine](https://github.com/Haleclipse/CCometixLine) 与 [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack)。
