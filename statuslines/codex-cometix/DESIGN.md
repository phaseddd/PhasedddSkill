# codex-cometix — 架构设计、Codex v0.172 协议解析与源码导读

本文档面向希望**阅读源码、理解设计取舍或二次扩展**的开发者，完整梳理 `codex-cometix` 的系统架构、Codex CLI 状态栏协议不变量、核心算法与各模块实现细节。

如需快速安装、预览与配置说明，请直接查阅 [README.md](./README.md)。
如需直接对照屏幕位置图、图标数据字典、大肥鱼像素帧、易读反细节或快速微调手册，可直接跳转 **第 7–10 节**。

---

## 1. 项目定位与核心设计目标

`codex-cometix` 是为 **Codex CLI v0.171+ / v0.172+** 打造的自定义状态栏 MCP Server，视觉与指标设计灵感源自 [CCometixLine](https://github.com/Haleclipse/CCometixLine) 与 [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack)，并内置「DS 大肥鱼（DeepSeek 蓝鲸）纯像素《落泪》热舞特供版」。

工程实现围绕四个硬约束展开：

| 设计约束 | 实现策略 |
| --- | --- |
| **零运行时依赖 · 跨平台单文件** | 仅依赖 Node.js ≥ 20 内置模块，经 `esbuild` 打包为单一 ESM 文件 [dist/index.mjs](./dist/index.mjs)，无需 Python、无需 `npm install`、无需按系统交叉编译 |
| **1 秒轮询绝不超时熔断** | Codex 对 `resources/read` 施加硬 1s 超时且遇错即停；所有 Git 探测、磁盘读、账本落盘均采用**非阻塞异步 SWR** 或 **stat 版本缓存**，确保单次渲染 `< 10ms` |
| **严守 TUI 渲染树预算与 3 行天花板** | 内置 `inspectUiTree` 校验器与三层自动降级熔断；像素鲸鱼通过 Unicode 半块字符精准雕刻为 **3 终端行 × 14 列**，在 3 行视口下零裁切 |
| **无损接入用户环境** | 手写零依赖外科手术式 TOML 编辑器修改 `~/.codex/config.toml`，完整保留用户原有注释、空行、换行符与权限 |

---

## 2. Codex CLI v0.172 协议与 TUI 渲染器不变量

阅读协议层与渲染层代码前，必须先理解 Codex CLI 状态栏子系统的底层约定：

1. **传输协议**：基于 `stdin` / `stdout` 的按行分隔 JSON-RPC 2.0 MCP 协议（协商版本 `protocolVersion: "2025-06-18"`）。
   - **铁律**：绝不可向 `stdout` 输出任何非 JSON-RPC 内容（例如调试 `console.log`），否则会直接破坏帧解析。
2. **单进程双入口**：同一个 MCP Server 在 `tools/list` 中暴露两个工具，每个工具通过 `_meta["openai/ui"].entrypoints` 绑定唯一的状态栏资源 URI：
   - `statusline` → `ui://codex-cometix/standard`（`Cometix Studio · 双行仪表盘`）
   - `statusline-whale` → `ui://codex-cometix/whale`（`Cometix Studio · DS大肥鱼热舞版`）
   用户无需安装两个服务，在 Codex 内执行 `/statusline` 即可热切。
3. **状态注入与轮询预算**：
   - Codex 每 **1 秒**调用一次 `resources/read`，将实时会话快照塞入 `params._meta["com.openai/codex-statusline-state"]`。
   - 超时阈值为硬 **1 秒**；一旦返回 JSON-RPC 错误或超时，Codex 会停止后续轮询。因此单次渲染异常时应降级返回合法的 `"null"` 树，而不是抛错中断轮询。
4. **UiTree 四大硬上限**（对应 [src/protocol/types.ts](./src/protocol/types.ts) 中的 `CODEX_LIMITS`）：
   - 序列化 JSON 体积 ≤ **64 KiB**（`65536` 字节）
   - 全部字符串叶子 UTF-8 总字节数 ≤ **16 KiB**（`16384` 字节）
   - 非 `null` 节点总数 ≤ **256**
   - 树嵌套深度 ≤ **16**
   - 额外约束：所有 `row.props.gap` 必须为非负安全整数。
5. **TUI 布局与排版特性**：
   - **3 行视口上限**：实测 Codex `v0.172.0` 状态栏 TUI 区域最高仅渲染 **3 终端行**。因此标准版占用 2 行，DS 大肥鱼版左右两列严格对齐为 3 行（像素画布 `6×14` 压缩为 `3×14`）。
   - **连续 ASCII 空格折叠**：文本叶子中的连续普通空格会被折叠；代码统一使用 `\u00A0`（NBSP）和 `row.gap` 锁定精确间距与空白占位，进度条空槽也用 `░` / `-` 而非空格。
   - **纵向堆叠技巧（`vstack`）**：Codex 的 `UiElement` 没有独立的 `column` 节点，且 `row.background` 按行绘制；使用 `row(gap: 10000, wrap: "wrap")` 可强制每个子元素独占一行。
   - **两列右贴边布局（`layout_band` 语义）**：将左侧 `vstack` 与右侧定宽 `vstack` 放入外层 `row(gap: 2, wrap: "nowrap")` 中，Codex 渲染器会先保留右列宽度，把右列紧贴终端最右缘对齐，同时让左列在剩余宽度内自动排版。

---

## 3. 整体架构与单次轮询数据流

Codex 每秒发出一次 `resources/read` 请求时，数据在常驻进程内沿以下单向链路流转：

```mermaid
flowchart LR
    Codex["Codex CLI · 1s 轮询"] -->|"stdin · resources/read 快照"| MCP["protocol/mcp-server.ts"]
    MCP -->|"按 URI 分发 standard / whale"| Index["index.ts 组装层"]

    Index -->|"stat 版本热重载"| Cfg["config/schema.ts · ConfigLoader"]
    Index -->|"buildRenderContext()"| Tracker["collectors/session-tracker.ts"]

    Tracker -->|"异步 SWR · TTL 4s"| Git["collectors/git.ts · GitCollector"]
    Tracker -->|"跨进程原子日账本"| Ledger["collectors/ledger.ts · CostLedger"]
    Tracker -->|"本地缓存 + 外部阶梯价"| Models["config/models-cache.ts"]
    Tracker -->|"兜底估算单价"| Pricing["config/pricing.ts"]

    Tracker -->|"RenderContext"| Renderer["design/renderer.ts · renderStatusline"]
    Cfg -->|"UserConfig"| Renderer

    Renderer --> Pal["design/palettes.ts · 8 套色板"]
    Renderer --> Gly["design/glyphs.ts · 3 套字形与进度条"]
    Renderer --> Whale["design/whale.ts · 6x14 半块像素引擎"]

    Renderer -->|"inspectUiTree + 3 级熔断"| MCP
    MCP -->|"stdout · UiTree JSON"| Codex
```

---

## 4. 目录结构与推荐源码阅读路线

### 4.1 模块目录树

```text
statuslines/codex-cometix/
├── dist/index.mjs                   # esbuild 预构建单文件产物（零运行时依赖）
├── src/
│   ├── index.ts                     # 多模式 CLI 总入口：MCP Server（默认）、preview、install、uninstall
│   ├── protocol/
│   │   ├── types.ts                 # Codex 协议线缆类型、内部契约、CODEX_LIMITS 与 inspectUiTree 校验器
│   │   └── mcp-server.ts            # 按行 JSON-RPC 2.0 stdio MCP 服务端（背压保序 + 错误降级）
│   ├── config/
│   │   ├── schema.ts                # 默认配置、逐字段容错归一化与基于 stat 的配置热重载
│   │   ├── models-cache.ts          # 读取 models_cache.json 与 cometix-prices.json（兼容 agy-zh-pack 阶梯价）
│   │   └── pricing.ts               # 内置模型价格表、四级最长匹配解析与 Token 费用估算
│   ├── collectors/
│   │   ├── git.ts                   # 非阻塞异步 SWR Git 采集器（--no-optional-locks、porcelain v2 -z、worktree）
│   │   ├── ledger.ts                # 跨进程原子今日费用账本（目录锁、.pending 侧车合并、本地午夜增量切日）
│   │   └── session-tracker.ts       # 按 thread 聚合上下文、火花线、缓存命中率、5h/7d 配速、耗时与 EWMA t/s
│   ├── design/
│   │   ├── palettes.ts              # 8 套深/浅/自适应语义色板（含鲸鱼独立浅底/深底像素配色）
│   │   ├── glyphs.ts                # Nerd / Unicode / ASCII 三套字形 + 1/8 亚像素进度条与火花线算法
│   │   ├── whale.ts                 # 3×14（6×14 像素）DS 大肥鱼精灵表与半块 RLE 压缩渲染引擎
│   │   └── renderer.ts              # 3 皮肤 × 双布局渲染器 + 固定槽位防抖动 + 256 节点三层熔断保护
│   └── cli/
│       ├── ansi.ts                  # 忠实复刻 Codex UiTree 语义的本地 24-bit ANSI 终端渲染器
│       ├── preview.ts               # 终端静态画廊、全皮肤/全色板对比与 1 FPS 实时动画预览
│       └── installer.ts             # 零依赖无损外科手术式 ~/.codex/config.toml 安装/卸载器
└── test/
    ├── protocol.test.ts             # JSON-RPC 帧处理、双入口路由、异常与超限树降级测试
    ├── renderer.test.ts             # 精灵表尺寸校验 + 全量 3皮肤×8色板×全动画帧 256 节点预算压测
    ├── models-cache.test.ts         # models_cache 上下文补齐、四级定价覆盖与 UTC 08:00 阶梯切日测试
    └── collectors.test.ts           # 配置热重载、Git 解析、跨进程账本并发与 TOML 无损编辑测试
```

### 4.2 推荐阅读顺序（由浅入深，5 步看透全貌）

> 第一遍阅读可先跳过 `dist/`（打包产物）、`node_modules/`（开发依赖）、`test/`（改完再验）与 `src/cli/installer.ts`（安装时改 TOML）。每次渲染的核心主线只有三行：`configLoader.get()` → `tracker.buildRenderContext(state, config, variant)` → `renderStatusline(ctx)`（见 [src/index.ts](./src/index.ts#L58-L62)）。

1. **先看入口与契约**：[src/index.ts](./src/index.ts) → [src/protocol/types.ts](./src/protocol/types.ts)
   先建立全局视角：了解 CLI 四种运行模式，以及 `StatuslineState`（Codex 传入）、`RenderContext`（内部汇总）、`UiTree`（渲染输出）三大核心数据结构。
2. **再看 MCP 通信壳**：[src/protocol/mcp-server.ts](./src/protocol/mcp-server.ts)
   仅 131 行，快速看懂如何零依赖实现 JSON-RPC 2.0 握手、双入口声明以及永不崩坏轮询的 `uiText()` 防护。
3. **深入遥测与状态采集**：[src/collectors/session-tracker.ts](./src/collectors/session-tracker.ts) → [src/collectors/git.ts](./src/collectors/git.ts) → [src/collectors/ledger.ts](./src/collectors/ledger.ts) → [src/config/models-cache.ts](./src/config/models-cache.ts) & [src/config/pricing.ts](./src/config/pricing.ts)
   这里是工程含金量最高的部分，集中体现了非阻塞 SWR、跨进程并发账本和多源定价合并设计。
4. **欣赏视觉与像素渲染引擎**：[src/design/renderer.ts](./src/design/renderer.ts) → [src/design/whale.ts](./src/design/whale.ts) → [src/design/glyphs.ts](./src/design/glyphs.ts) & [src/design/palettes.ts](./src/design/palettes.ts)
   看懂如何在 256 节点与 3 行高度限制下，榨干 Unicode 半块字符和 RLE 压缩做出精致仪表盘与像素热舞动画。
5. **最后看周边 CLI 工具**：[src/cli/installer.ts](./src/cli/installer.ts) → [src/cli/ansi.ts](./src/cli/ansi.ts) → [src/cli/preview.ts](./src/cli/preview.ts)
   值得细读 `installer.ts` 中的手写无损 TOML 解析与区间替换引擎，以及 `ansi.ts` 对 Codex Rust 布局算法的 1:1 模拟。

---

## 5. 核心子系统深度解析

### 5.1 协议层与安全校验（`src/protocol/`）

- **单趟非递归树校验（`inspectUiTree` in [types.ts](./src/protocol/types.ts)）**：
  使用显式栈（而非递归）遍历整棵 `UiTree`，同步统计 `nodes`、`maxDepth`、`textBytes`（UTF-8 字节）与 `jsonBytes`，并校验每个 `row.props.gap` 均为非负安全整数。
- **二次序列化防穿透（`uiText` in [mcp-server.ts](./src/protocol/mcp-server.ts)）**：
  先 `JSON.stringify` 再 `JSON.parse` 后送入 `inspectUiTree`，可以顺带拦截循环引用和自定义 `toJSON()` 产出的畸形树；任何异常或超限都安全回退为 `"null"`，保证 Codex 下一秒继续正常轮询。
- **顺序保序与背压控制（`startMcpServer`）**：
  采用 `for await (const line of reader)` 逐行消费 `stdin`，每次 `output.write` 都 `await` 写回调完成后再处理下一行，避免高频请求下响应乱序或写缓冲区无限膨胀。
- **通知静默规范**：
  严格区分 JSON-RPC Request（带 `id`）与 Notification（无 `id`，如 `notifications/initialized`、`notifications/cancelled`）：对通知直接返回 `null`，不触发渲染也不写回任何内容。

---

### 5.2 配置热重载与多级动态定价（`src/config/`）

#### 配置归一化与热重载（[schema.ts](./src/config/schema.ts)）
- **四元组版本指纹**：每次轮询调用 `ConfigLoader.get()` 时仅做一次轻量的 `statSync(filePath, { bigint: true, throwIfNoEntry: false })`，拼接 `${mtimeNs}/${ctimeNs}/${ino}/${size}` 作为缓存键；文件未变时直接命中内存对象，零文件读取开销。
- **逐字段独立容错（`normalizeConfig`）**：即便用户只写错其中一个字段（例如拼错了 `palette` 名称或把 `barWidth` 设为 `0`），只有该字段回退默认值，其余合法配置依然生效；文件头部若带 UTF-8 BOM（`\uFEFF`）也会自动剥离。

#### 本地模型缓存与外部价格表（[models-cache.ts](./src/config/models-cache.ts)）
- **延迟提交版本键**：与配置加载器不同，`LocalModelsRegistry` 在刷新 `$CODEX_HOME/models_cache.json` 和 `$CODEX_HOME/cometix-prices.json` 时，**仅当读盘与 `JSON.parse` 全部成功后才更新 `modelsCacheVer` / `externalPricesVer`**。这样在 Windows 上遇到 Codex 正在写入缓存文件的瞬态读取失败时，下一秒轮询会自动重试恢复，而不是把失败状态缓存住。
- **上下文窗口兜底**：当 Codex 快照未下发 `context_window_size` 时，`SessionTracker` 会按 `model.id` / `model.display_name` 查 `models_cache.json` 的 `context_window` 补齐。
- **兼容 `agy-zh-pack` 日期阶梯价**：支持 `{ "t": [["2027-01-01", { "in": 3, "cache": 0.3, "out": 12 }], [null, ...]] }` 格式。阶梯判断**不在读盘时固化，而是在每次查询时根据 `nowMs` 动态求值**；日界线对齐 `agy-zh-pack` 惯例，按 `nowMs - 8h`（即 UTC 08:00 / 太平洋午夜）切日。

#### 四级费用来源与最长匹配规则（[pricing.ts](./src/config/pricing.ts)）
会话费用按以下严格优先级决策（越高越优先）：

1. **Codex 原生费用**：`thread.usage.cost.total_cost_usd`（精确值，显示时不带 `~` 前缀）
2. **用户配置覆盖**：`cometix-statusline.json` 中的 `pricingOverrides`（经键归一化，大小写变体如 `GPT-6.2-SOL` 也能覆盖外部小写键）
3. **外部价格表**：`$CODEX_HOME/cometix-prices.json`（含日期阶梯价）
4. **本地模型缓存**：`$CODEX_HOME/models_cache.json` 中模型条目若自带 `pricing` / `cost` / `billing` 字段
5. **内置价格表**：[pricing.ts](./src/config/pricing.ts) 内置的 `BUILTIN_PRICING`（覆盖 GPT-6 / GPT-5 / o3 / o4 / Codex / Claude / Gemini / DeepSeek 常见模型）

匹配算法 `longestMatch()` 先对模型名做统一归一化（小写、空白/下划线/Unicode 连字符转 `-`、将 `claude-opus-4.6` 规整为 `claude-opus-4-6`），再按「**键长优先，同长度按匹配级别 `精确 id (4) > id 前缀 (3) > id 子串 (2) > displayName 子串 (1)`**」选出最具体的单价；估算时 `other_input_tokens + cache_write_input_tokens` 按输入价计，`cache_read_input_tokens` 按缓存读价计，`output_tokens` 按输出价计，并标记 `estimated: true`（界面显示 `~` 前缀）。

---

### 5.3 实时遥测采集与跨进程账本（`src/collectors/`）

#### 非阻塞异步 SWR Git 采集器（[git.ts](./src/collectors/git.ts)）
- **Stale-While-Revalidate（SWR）**：`GitCollector.get(cwd)` 永远**同步立即返回**内存缓存的 `GitSnapshot`（首次冷启动返回 `null`）。如果缓存过期（默认 `ttlMs = 4000ms`）且没有在途任务，通过 `setImmediate` 排入后台异步刷新，绝不拖慢当前 `resources/read` 响应。
- **对用户工作区零侵入**：调用 `git` 时强制带上 `--no-optional-locks`（不抢 `index.lock`，绝不干扰用户或 Agent 正在执行的 `git commit`）和 `-c core.fsmonitor=false`，并设置 `windowsHide: true`（Windows 下绝不闪黑框）、`timeout: 1500ms` 以及 `LC_ALL=C` / `LANGUAGE=C` 锁定英文输出供正则解析。
- **机器可读解析细节**：
  - `git status --porcelain=v2 --branch --untracked-files=normal -z`：采用 NUL 分隔避免文件名含空格/换行时解析错乱；遇到重命名/复制行（以 `2 ` 开头）时置 `skipOriginalPath = true` 跳过紧随其后的原始路径字段；游离 HEAD 时自动取 7 位短 SHA。
  - **Linked Worktree 检测**：通过 `git rev-parse --path-format=absolute --git-dir --git-common-dir` 比较两路径是否不同。
  - **未提交新仓库（Unborn HEAD）兼容**：检测到 `# branch.oid (initial)` 时不会对不存在的 `HEAD` 执行 `git diff HEAD`，而是并行统计 `--cached` 与工作区 diff 之和。
  - **瞬态失败保留旧值**：若 `git` 因瞬态超时失败但已有旧快照，不清空旧数据；仅在明确 `ENOENT` 或 `not a git repository` 时落为 `isRepo: false`。

#### 跨进程原子今日费用账本（[ledger.ts](./src/collectors/ledger.ts)）
多个 Codex 终端窗口会启动多个独立的 `codex-cometix` 进程，它们共同读写 `~/.codex/cometix-ledger.json`。`CostLedger` 在零外部依赖下解决了三大并发难题：

1. **类 CRDT 单调合并数据结构**：
   磁盘持久化格式不是“今日累加总和”，而是按**本地日期 → 会话 ID → 当日见过的最大累计花费**存储的检查点字典：
   ```json
   {
     "2026-11-24": { "thread-a": 0.85, "thread-b": 1.20 },
     "2026-11-25": { "thread-a": 1.40, "thread-c": 0.30 }
   }
   ```
   合并任意两份账本只需对每个 `(day, threadId)` 取 `max`，天然满足交换律、结合律与幂等律，不会因并发覆盖导致重复计费或丢数。
2. **跨本地午夜增量扣减（`getTodayTotal`）**：
   像上例中 `thread-a` 从昨天跨午夜运行到今天（昨天结束时累计 `$0.85`，今天涨到 `$1.40`），计算今天总花费时会查找该 `threadId` 在所有早于今天的日期中的最大历史检查点，只计入增量 `max(0, 1.40 - 0.85) = $0.55`！因此今日花费与 `thread-c` 的 `$0.30` 相加精准等于 `$0.85`。
3. **无锁库原子落盘 + `.pending` 侧车机制**：
   - 常规写入做 `150ms` 防抖（`timer.unref()` 不阻塞进程退出），通过原子创建锁目录 `cometix-ledger.json.lock` 实现进程间互斥，并内置 `60s` 僵尸锁（`STALE_LOCK_MS`）自动清理；写入时先以 `flag: "wx", mode: 0o600` 写临时文件，再 `rename` 原子替换主文件。
   - **进程退出不争锁不丢数（`flushSync`）**：如果进程退出时恰好被另一个 Codex 窗口持锁，它不会死等也不会丢弃未保存数据，而是把自己的检查点原子落盘为侧车文件 `cometix-ledger.json.<pid>-<uuid>.pending`。任意存活进程在下次持锁落盘或每隔 `4s` 后台刷新（`REFRESH_INTERVAL_MS`）时，会自动合并所有 `.pending` 文件并在主账本替换成功后清理它们。

#### 会话遥测状态机（[session-tracker.ts](./src/collectors/session-tracker.ts)）
按 `threadId` 维护独立的 `ThreadMetrics`：
- **上下文火花线**：仅在 `usedTokens` 发生变化时压入环形历史（最多保留 8 个采样点，渲染器取最近 5 个绘制微折线）。
- **5h / 7d 额度筛选与配速偏移（`computePaceDeltaPct`）**：
  优先选用 `limit_id === "codex"` 的限额组，识别 `window_minutes === 300`（`5h`）和 `10080`（`7d`）并确保 `5h` 在前。配速偏移计算公式为：
  ```text
  elapsed      = clamp((windowSec - (resetsAt - nowSec)) / windowSec, 0, 1)
  paceDeltaPct = round(usedPct - elapsed * 100)
  ```
  正值（`⇡`）表示消耗速度快于均匀配速，负值（`⇣`）表示仍有富余，绝对值 `≤ 2` 时显示匀速符号 `≈`。
- **轮次计时与 EWMA 实时吞吐（`updateTiming`）**：
  仅在 `working` / `thinking` 状态下开启当前轮次计时，并用指数加权移动平均（权重 `α = 0.35`）平滑相邻轮询间的输出速率 `outputTps`，防止 1s 粒度采样导致数字剧烈跳动；回到 `ready` 后自动清零并切换为显示总会话时长。
- **自然 1 FPS 动画时钟**：每次 `buildRenderContext` 自增 `animationTick`，与 Codex 的 1s 轮询天然同步驱动旋转符与像素鲸鱼帧切换。

---

### 5.4 视觉与像素渲染引擎（`src/design/`）

#### 色板与字形系统（[palettes.ts](./src/design/palettes.ts)、[glyphs.ts](./src/design/glyphs.ts)）
- **8 套色板分为三种模式**：浅色（`gruvbox-light`、`catppuccin-latte`）、深色（`gruvbox-dark`、`catppuccin-mocha`、`tokyo-night`、`rose-pine`、`nord`）、终端自适应（`terminal`，使用 Codex 原生语义色如 `status-model`、`status-path`、`primary` 等，不硬编码背景块）。
- **鲸鱼双主题调色**：专门为浅色底和深色底分别手调了 `WHALE_LIGHT` 与 `WHALE_DARK` 两套 12 色像素色板，避免深蓝轮廓在暗底糊掉或淡蓝泡泡在亮底看不清。
- **1/8 亚像素进度条（`buildProgressBar`）**：结合 `█` 与 7 级左对齐部分块 `▏▎▍▌▋▊▉`，即使只有 `5` 格宽度也能表达 `40` 个细分刻度；当使用率 `> 0%` 但不足 1/8 格时仍额外补一条最细发丝 `▏`，避免“非零却看起来全空”。

#### DS 大肥鱼半块像素引擎（[whale.ts](./src/design/whale.ts)）
- **半块垂直双像素编码（`encodeHalfBlockCell`）**：每个终端字符格在垂直方向承载上下 2 个像素（`6` 像素行 → 严格 `3` 终端行）：

  | 上像素 `top` | 下像素 `bottom` | 输出字符 | 前景色 `fg` | 背景色 `bg` |
  | --- | --- | --- | --- | --- |
  | 透明 | 透明 | `\u00A0`（NBSP） | `null` | `null` |
  | 有色 | 透明 | `▀` | `top` | `null` |
  | 透明 | 有色 | `▄` | `bottom` | `null` |
  | 同色 | 同色 | `█` | `top` | `null` |
  | 异色 | 异色 | `▀` | `top` | `bottom`（外包 `row.background`） |

- **节点数极致压缩**：Codex 整棵树最多只能有 256 个节点，而像素画有 `3 × 14 = 42` 个字符格。`buildWhaleTerminalRow()` 先做水平 **RLE 游程合并**（合并相邻 `(fg, bg)` 相同的字符），再把连续的“无背景段”收拢进同一个 `text` 容器内，仅在真正出现上下异色（需要 `row.background`）时才拆分出子 `row`，把整条彩色像素鲸鱼控制在极低节点数内。
- **双状态编舞**：
  - 待机态（`ready` / `waiting` / `starting`）：循环播放 4 帧 `WHALE_IDLE_FRAMES`（水平漂浮、吐泡泡、眨眼）。
  - 活跃态（`working` / `thinking`）：立刻切入 8 拍 `WHALE_DANCE_FRAMES`（直立用肥尾站立，按拍摇摆、比心 `R`、落泪瀑布 `T`、音符 `M` 与闪星 `Y` 循环《落泪》热舞）。

#### 布局编排与节点预算熔断（[renderer.ts](./src/design/renderer.ts)）
- **固定宽度运行态槽位防抖**：在 `renderRunState()` 中，5 个状态文本全部通过 NBSP 补齐为 **7 字符等宽**：`"working"`、`"think\u00A0\u00A0"`、`"waiting"`、`"booting"`、`"ready\u00A0\u00A0"`，因此 Agent 在思考、工作、就绪之间来回切换时，右侧的目录名与 Git 分支位置纹丝不动。
- **两种布局结构**：
  - **标准双行版（`variant === "standard"`）**：外层 `row([leftCol, rightCol], gap: 2, wrap: "nowrap")`，`leftCol` 纵向堆叠行 1（模型/状态/目录/Git）与行 2（上下文/缓存/额度），`rightCol` 纵向堆叠费用与耗时/速率并自动贴终端右缘（若右侧两项都无数据则退化为单列 `vstack`）。
  - **DS 大肥鱼版（`variant === "whale"`）**：外层 `row([vstack(leftRows), whaleCol], gap: 2, wrap: "nowrap")`，左侧固定产出 3 行（行 1 模型+Git、行 2 上下文+缓存+额度、行 3 费用+耗时，缺行时用 NBSP 补位保持 3 行对齐），右侧固定 3×14 像素鲸鱼贴右缘。
- **三层 256 节点预算熔断（`renderStatusline`）**：
  1. 正常渲染完整树，经 `inspectUiTree()` 校验通过直接返回；
  2. 若极端配置（例如 `pill` 皮肤额外圆角包裹 + 长内容）超出预算，自动降级为紧凑模式（`pill → editorial`、关闭火花线、进度条缩短为 5/3 格）；
  3. 极端兜底退化为单行纯文本 `"${model} · ctx ${pct}% · ${state}"` 或 `"Codex"`，确保 100% 不触碰 Codex 协议红线。

---

### 5.5 CLI 工具链与无损安装器（`src/cli/`）

#### 无损外科手术式 TOML 编辑器（[installer.ts](./src/cli/installer.ts)）
为了避免引入第三方 TOML 依赖或在重写 `~/.codex/config.toml` 时丢失用户注释与排版，`installer.ts` 内置了一个完整的区间扫描与局部替换引擎：
- **词法与结构扫描（`scanToml` / `inlineEntries`）**：完整支持基础字符串、多行字符串、字面量字符串、转义序列、点分键（`a.b = 1`）、标准表头 `[a.b]`、数组表 `[[a.b]]` 以及嵌套行内表 `{ server = "...", tool = "..." }`。
- **注释无损抢救（`commentsIn`）**：删除或替换某个键值/表时，先抽取该区间内的 `#` 注释行并回贴到安全位置，绝不吞掉用户的手写注释；同时保留文件原有换行符（`\r\n` 或 `\n`）、BOM、软链接真实目标（`realpathSync`）和原文件权限位，采用临时文件 `wx` + `renameSync` 原子写入。
- **精确写入的配置键**：
  - `[features]` → `tui_extensions_statusline = true`
  - `[tui]` → `status_line_provider = { server = "codex-cometix", tool = "statusline" | "statusline-whale" }`
  - `[mcp_servers.codex-cometix]` → `command = '<realpath node>'`、`args = ['<resolved dist/index.mjs>']`（同时清理 `url`、`enabled` 等可能冲突的旧字段）
  - 卸载时仅当 `status_line_provider.server === "codex-cometix"` 才移除 provider 配置，避免误伤用户已切走的其他状态栏插件。

#### 本地 ANSI 渲染器与预览器（[ansi.ts](./src/cli/ansi.ts)、[preview.ts](./src/cli/preview.ts)）
- `ansi.ts` 完整复刻 Codex Rust 端的 `UiTree` 布局语义（`gap >= 1000` 纵向堆叠、双列右贴边 `isTwoColFlex`、CJK 宽字符宽度计算、24-bit Truecolor ANSI 转义码、浅/深色模拟画布背景），确保终端直接执行 `preview` 所见即 Codex 内所得。
- `preview.ts` 每张预览卡片标题都会实时打印 `inspectUiTree` 的节点计数与 JSON 字节数（如 `118/256 nodes · 3420B`），方便开发调试样式时一眼盯住协议预算。

---

## 6. 测试矩阵与验证体系

执行 `npm run check` 会串联运行 TypeScript 严格类型检查（`tsc --noEmit`）、`esbuild` 单文件打包和全部单元测试（使用 Node 原生 `node:test`）：

| 测试文件 | 覆盖重点 |
| --- | --- |
| [test/protocol.test.ts](./test/protocol.test.ts) | MCP `initialize` / `ping` / `tools/list` / `resources/list` / `resources/read` 路由；JSON-RPC 错误码（`-32700` / `-32600` / `-32601` / `-32602`）；通知静默；超深、超节点、超字节、循环引用、渲染抛错的 `"null"` 降级 |
| [test/renderer.test.ts](./test/renderer.test.ts) | 所有待机与热舞精灵帧严格满足 `6×14` 尺寸与合法色键；**穷举 3 皮肤 × 8 色板 × 全状态 & 全 12 帧鲸鱼动画**，断言峰值节点数始终 ≤ 256；ANSI 预览渲染验证 |
| [test/models-cache.test.ts](./test/models-cache.test.ts) | `models_cache.json` 补齐 `context_window`；四级定价覆盖优先级（含大小写变体覆盖）；同一实例跨越 `UTC 08:00` 边界时的动态阶梯切价 |
| [test/collectors.test.ts](./test/collectors.test.ts) | 配置逐字段归一化与热重载恢复；定价最长匹配与缓存写/读计费；Git porcelain v2（含 `-z` 重命名、worktree、unborn 仓库）与 SWR 缓存；多进程账本原子锁、`.pending` 合并与跨本地午夜增量；会话火花线、配速与 EWMA `t/s`；TOML 安装/卸载无损保留注释与行内表 |

---

## 7. 屏幕位置图解与图标数据字典

两张图使用同一组会话数据。虚线连接标注和对应指标；徽章、进度条和配速沿用 `gruvbox-dark` 的源码配色，终端图标用矢量图形示意。顺着第一张图右侧的费用和计时往下看，就能在第二张图左下找到它们。[palettes.ts L151](./src/design/palettes.ts#L151)

### 标准双行仪表盘 · `statusline`

<svg viewBox="0 0 854 174" width="100%" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;max-width:100%;height:auto" role="img" aria-label="标准双行状态栏" font-family="Consolas,Menlo,monospace" id="cometix-standard">
<title>标准双行状态栏</title>
<desc>左上为模型、服务层级、状态、目录与 Git，左下为上下文、缓存和额度。右侧上方为费用，下方为耗时与输出速度。</desc>
<rect x="1" y="1" width="852" height="172" fill="#282828" rx="10" stroke="#504945"/>
<text x="73" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">模型与档位</text>
<path d="M73 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="73" cy="51" r="1.75" fill="#A89984"/>
<text x="143" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">服务层</text>
<path d="M143 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="143" cy="51" r="1.75" fill="#A89984"/>
<text x="230" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">运行状态</text>
<path d="M230 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="230" cy="51" r="1.75" fill="#A89984"/>
<text x="318" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">目录</text>
<path d="M318 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="318" cy="51" r="1.75" fill="#A89984"/>
<text x="465" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">Git 分支与改动</text>
<path d="M465 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="465" cy="51" r="1.75" fill="#A89984"/>
<text x="753" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">会话费 · 今日费</text>
<path d="M753 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="753" cy="51" r="1.75" fill="#A89984"/>
<rect x="17" y="58" width="154" height="24" fill="#458588" rx="4"/>
<g transform="translate(28 71)"><path d="M0 -6 L5 0 L0 6 L-5 0 Z" fill="#FBF1C7"/></g>
<text x="39" y="76" fill="#FBF1C7" font-size="14" font-weight="bold">GPT-6</text>
<text x="84" y="76" fill="#FABD2F" font-size="14">· max</text>
<g transform="translate(132 71)"><path d="M1 -7 L-5 1 H-1 L-2 7 L5 -2 H1 Z" fill="#FABD2F"/></g>
<text x="140" y="76" fill="#FABD2F" font-size="12">fast</text>
<path d="M176 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="185" y="58" width="91" height="24" fill="#4D3422" rx="4"/>
<g transform="translate(197 71)"><circle cx="0" cy="0" r="5.6" fill="none" stroke="#FE8019" stroke-width="1.5"/><path d="M0 -5.5 A5.5 5.5 0 0 1 0 5.5Z" fill="#FE8019"/></g>
<text x="210" y="76" fill="#FE8019" font-size="14" font-weight="bold">working</text>
<path d="M285 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(301 71)"><path d="M-7 -4 H-2 L0 -2 H7 V5 H-7 Z" fill="none" stroke="#FABD2F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="315" y="76" fill="#FABD2F" font-size="14">app</text>
<path d="M350 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(365 71)"><path d="M-4 6 V-4 M-4 2 C-3 0 4 2 4 -4" fill="none" stroke="#D3869B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="-4" cy="-5" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/><circle cx="4" cy="-5" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/><circle cx="-4" cy="6" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/></g>
<text x="379" y="76" fill="#D3869B" font-size="14">main</text>
<text x="420" y="76" fill="#FE8019" font-size="14">●+?</text>
<text x="458" y="76" fill="#83A598" font-size="14">↑2↓1</text>
<text x="500" y="76" fill="#B8BB26" font-size="14">+148</text>
<text x="535" y="76" fill="#FB4934" font-size="14">/-23</text>
<g transform="translate(24 103)"><circle cx="0" cy="0" r="6" fill="none" stroke="#83A598" stroke-width="1.5"/><path d="M0 -6 A6 6 0 0 0 0 6Z" fill="#83A598"/></g>
<rect x="36" y="98" width="28" height="9" fill="#504945"/>
<rect x="36" y="98" width="14" height="9" fill="#83A598"/>
<rect x="41.25" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="46.85" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="52.449999999999996" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="58.05" y="98" width="0.7" height="9" fill="#282828"/>
<text x="70" y="108" fill="#83A598" font-size="14">50%</text>
<text x="100" y="108" fill="#A89984" font-size="12">· 100k</text>
<rect x="147" y="107" width="3.5" height="2" fill="#8EC07C"/>
<rect x="151.3" y="105" width="3.5" height="4" fill="#8EC07C"/>
<rect x="155.6" y="102" width="3.5" height="7" fill="#8EC07C"/>
<rect x="159.9" y="99" width="3.5" height="10" fill="#8EC07C"/>
<rect x="164.2" y="95" width="3.5" height="14" fill="#8EC07C"/>
<path d="M177 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(188 103)"><path d="M-5.5 -3.5 V4 C-5.5 7 5.5 7 5.5 4 V-3.5 M-5.5 0 C-5.5 3 5.5 3 5.5 0" fill="none" stroke="#8EC07C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="0" cy="-3.5" rx="5.5" ry="2.5" fill="none" stroke="#8EC07C" stroke-width="1.5"/></g>
<text x="200" y="108" fill="#8EC07C" font-size="14">94%</text>
<text x="231" y="108" fill="#A89984" font-size="12">hit</text>
<path d="M260 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(272 103)"><circle cx="0" cy="1" r="5.2" fill="none" stroke="#FABD2F" stroke-width="1.5"/><path d="M0 1 V-2 M-2 -6 H2" fill="none" stroke="#FABD2F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="283" y="108" fill="#FABD2F" font-size="14">5h</text>
<rect x="305" y="98" width="25" height="9" fill="#504945"/>
<rect x="305" y="98" width="17.5" height="9" fill="#FABD2F"/>
<rect x="310.9" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="317.15" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="323.4" y="98" width="0.7" height="9" fill="#282828"/>
<text x="336" y="108" fill="#FABD2F" font-size="14">70%</text>
<text x="367" y="108" fill="#A89984" font-size="12.5">02:09</text>
<g transform="translate(411 103)"><path d="M0 6 V-4" fill="none" stroke="#FE8019" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2"/><path d="M-3.5 -1 L0 -5 L3.5 -1" fill="none" stroke="#FE8019" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="418" y="108" fill="#FE8019" font-size="13.5" font-weight="bold">20%</text>
<path d="M453 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(466 103)"><path d="M-6 -4 H6 V6 H-6 Z M-6 -1 H6 M-3 -6 V-3 M3 -6 V-3" fill="none" stroke="#D3869B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="477" y="108" fill="#D3869B" font-size="14">7d</text>
<rect x="499" y="98" width="25" height="9" fill="#504945"/>
<rect x="499" y="98" width="7.5" height="9" fill="#D3869B"/>
<rect x="504.9" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="511.15" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="517.4" y="98" width="0.7" height="9" fill="#282828"/>
<text x="530" y="108" fill="#D3869B" font-size="14">30%</text>
<text x="561" y="108" fill="#A89984" font-size="12.5">Wed 11:39</text>
<g transform="translate(638 103)"><path d="M0 -6 V4" fill="none" stroke="#8EC07C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2"/><path d="M-3.5 1 L0 5 L3.5 1" fill="none" stroke="#8EC07C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="645" y="108" fill="#8EC07C" font-size="13.5">20%</text>
<text x="690" y="76" fill="#B8BB26" font-size="15" font-weight="bold">$0.42</text>
<text x="741" y="76" fill="#FABD2F" font-size="13.6">· $1.85 day</text>
<g transform="translate(696 103)"><circle cx="0" cy="0" r="6" fill="none" stroke="#FE8019" stroke-width="1.5"/><path d="M0 -3 V0 L3 2" fill="none" stroke="#FE8019" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="708" y="108" fill="#FE8019" font-size="14">14s</text>
<text x="740" y="108" fill="#A89984" font-size="14">·</text>
<g transform="translate(761 103)"><path d="M-6 4 A7 7 0 0 1 6 4 M0 2 L3 -2" fill="none" stroke="#83A598" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="774" y="108" fill="#83A598" font-size="13.5">86 t/s</text>
<path d="M69 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="69" cy="116" r="1.75" fill="#A89984"/>
<text x="69" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">上下文</text>
<path d="M155 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="155" cy="116" r="1.75" fill="#A89984"/>
<text x="155" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">趋势</text>
<path d="M218 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="218" cy="116" r="1.75" fill="#A89984"/>
<text x="218" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">缓存命中</text>
<path d="M364 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="364" cy="116" r="1.75" fill="#A89984"/>
<text x="364" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">5 小时额度</text>
<path d="M561 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="561" cy="116" r="1.75" fill="#A89984"/>
<text x="561" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">7 天额度</text>
<path d="M759 139 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="759" cy="116" r="1.75" fill="#A89984"/>
<text x="759" y="160" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">耗时 · 输出速度</text>
</svg>

先沿左边读：第一行回答“谁在什么目录做事”，第二行回答“上下文和额度用了多少”。再扫右边：费用在上，耗时和输出速度在下。若费用缺失而计时可用，计时会移到右上。[renderer.ts L447](./src/design/renderer.ts#L447)

### DS 大肥鱼三行热舞版 · `statusline-whale`

<svg viewBox="0 0 854 207" width="100%" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;max-width:100%;height:auto" role="img" aria-label="大肥鱼三行状态栏" font-family="Consolas,Menlo,monospace" id="cometix-whale">
<title>大肥鱼三行状态栏</title>
<desc>左侧三行依次为工作现场、用量额度、费用计时。右侧为《落泪》第四帧。</desc>
<rect x="1" y="1" width="852" height="205" fill="#282828" rx="10" stroke="#504945"/>
<text x="73" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">模型与档位</text>
<path d="M73 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="73" cy="51" r="1.75" fill="#A89984"/>
<text x="143" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">服务层</text>
<path d="M143 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="143" cy="51" r="1.75" fill="#A89984"/>
<text x="230" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">运行状态</text>
<path d="M230 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="230" cy="51" r="1.75" fill="#A89984"/>
<text x="318" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">目录</text>
<path d="M318 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="318" cy="51" r="1.75" fill="#A89984"/>
<text x="465" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">Git 分支与改动</text>
<path d="M465 33 V51" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="465" cy="51" r="1.75" fill="#A89984"/>
<text x="753" y="26" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">热舞第 4 拍</text>
<path d="M753 33 V61" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="753" cy="61" r="1.75" fill="#A89984"/>
<rect x="17" y="58" width="154" height="24" fill="#458588" rx="4"/>
<g transform="translate(28 71)"><path d="M0 -6 L5 0 L0 6 L-5 0 Z" fill="#FBF1C7"/></g>
<text x="39" y="76" fill="#FBF1C7" font-size="14" font-weight="bold">GPT-6</text>
<text x="84" y="76" fill="#FABD2F" font-size="14">· max</text>
<g transform="translate(132 71)"><path d="M1 -7 L-5 1 H-1 L-2 7 L5 -2 H1 Z" fill="#FABD2F"/></g>
<text x="140" y="76" fill="#FABD2F" font-size="12">fast</text>
<path d="M176 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="185" y="58" width="91" height="24" fill="#4D3422" rx="4"/>
<g transform="translate(197 71)"><circle cx="0" cy="0" r="5.6" fill="none" stroke="#FE8019" stroke-width="1.5"/><path d="M0 -5.5 A5.5 5.5 0 0 1 0 5.5Z" fill="#FE8019"/></g>
<text x="210" y="76" fill="#FE8019" font-size="14" font-weight="bold">working</text>
<path d="M285 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(301 71)"><path d="M-7 -4 H-2 L0 -2 H7 V5 H-7 Z" fill="none" stroke="#FABD2F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="315" y="76" fill="#FABD2F" font-size="14">app</text>
<path d="M350 65v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(365 71)"><path d="M-4 6 V-4 M-4 2 C-3 0 4 2 4 -4" fill="none" stroke="#D3869B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="-4" cy="-5" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/><circle cx="4" cy="-5" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/><circle cx="-4" cy="6" r="1.7" fill="none" stroke="#D3869B" stroke-width="1.5"/></g>
<text x="379" y="76" fill="#D3869B" font-size="14">main</text>
<text x="420" y="76" fill="#FE8019" font-size="14">●+?</text>
<text x="458" y="76" fill="#83A598" font-size="14">↑2↓1</text>
<text x="500" y="76" fill="#B8BB26" font-size="14">+148</text>
<text x="535" y="76" fill="#FB4934" font-size="14">/-23</text>
<g transform="translate(24 103)"><circle cx="0" cy="0" r="6" fill="none" stroke="#83A598" stroke-width="1.5"/><path d="M0 -6 A6 6 0 0 0 0 6Z" fill="#83A598"/></g>
<rect x="36" y="98" width="28" height="9" fill="#504945"/>
<rect x="36" y="98" width="14" height="9" fill="#83A598"/>
<rect x="41.25" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="46.85" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="52.449999999999996" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="58.05" y="98" width="0.7" height="9" fill="#282828"/>
<text x="70" y="108" fill="#83A598" font-size="14">50%</text>
<text x="100" y="108" fill="#A89984" font-size="12">· 100k</text>
<rect x="147" y="107" width="3.5" height="2" fill="#8EC07C"/>
<rect x="151.3" y="105" width="3.5" height="4" fill="#8EC07C"/>
<rect x="155.6" y="102" width="3.5" height="7" fill="#8EC07C"/>
<rect x="159.9" y="99" width="3.5" height="10" fill="#8EC07C"/>
<rect x="164.2" y="95" width="3.5" height="14" fill="#8EC07C"/>
<path d="M177 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(188 103)"><path d="M-5.5 -3.5 V4 C-5.5 7 5.5 7 5.5 4 V-3.5 M-5.5 0 C-5.5 3 5.5 3 5.5 0" fill="none" stroke="#8EC07C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="0" cy="-3.5" rx="5.5" ry="2.5" fill="none" stroke="#8EC07C" stroke-width="1.5"/></g>
<text x="200" y="108" fill="#8EC07C" font-size="14">94%</text>
<text x="231" y="108" fill="#A89984" font-size="12">hit</text>
<path d="M260 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(272 103)"><circle cx="0" cy="1" r="5.2" fill="none" stroke="#FABD2F" stroke-width="1.5"/><path d="M0 1 V-2 M-2 -6 H2" fill="none" stroke="#FABD2F" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="283" y="108" fill="#FABD2F" font-size="14">5h</text>
<rect x="305" y="98" width="25" height="9" fill="#504945"/>
<rect x="305" y="98" width="17.5" height="9" fill="#FABD2F"/>
<rect x="310.9" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="317.15" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="323.4" y="98" width="0.7" height="9" fill="#282828"/>
<text x="336" y="108" fill="#FABD2F" font-size="14">70%</text>
<text x="367" y="108" fill="#A89984" font-size="12.5">02:09</text>
<g transform="translate(411 103)"><path d="M0 6 V-4" fill="none" stroke="#FE8019" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2"/><path d="M-3.5 -1 L0 -5 L3.5 -1" fill="none" stroke="#FE8019" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="418" y="108" fill="#FE8019" font-size="13.5" font-weight="bold">20%</text>
<path d="M453 97v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(466 103)"><path d="M-6 -4 H6 V6 H-6 Z M-6 -1 H6 M-3 -6 V-3 M3 -6 V-3" fill="none" stroke="#D3869B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="477" y="108" fill="#D3869B" font-size="14">7d</text>
<rect x="499" y="98" width="25" height="9" fill="#504945"/>
<rect x="499" y="98" width="7.5" height="9" fill="#D3869B"/>
<rect x="504.9" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="511.15" y="98" width="0.7" height="9" fill="#282828"/>
<rect x="517.4" y="98" width="0.7" height="9" fill="#282828"/>
<text x="530" y="108" fill="#D3869B" font-size="14">30%</text>
<text x="561" y="108" fill="#A89984" font-size="12.5">Wed 11:39</text>
<g transform="translate(638 103)"><path d="M0 -6 V4" fill="none" stroke="#8EC07C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2"/><path d="M-3.5 1 L0 5 L3.5 1" fill="none" stroke="#8EC07C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="645" y="108" fill="#8EC07C" font-size="13.5">20%</text>
<text x="19" y="143" fill="#B8BB26" font-size="15" font-weight="bold">$0.42</text>
<text x="70" y="143" fill="#FABD2F" font-size="13.6">· $1.85 day</text>
<path d="M175 132v12" fill="none" stroke="#665C54" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(196 138)"><circle cx="0" cy="0" r="6" fill="none" stroke="#FE8019" stroke-width="1.5"/><path d="M0 -3 V0 L3 2" fill="none" stroke="#FE8019" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="208" y="143" fill="#FE8019" font-size="14">14s</text>
<text x="240" y="143" fill="#A89984" font-size="14">·</text>
<g transform="translate(261 138)"><path d="M-6 4 A7 7 0 0 1 6 4 M0 2 L3 -2" fill="none" stroke="#83A598" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
<text x="274" y="143" fill="#83A598" font-size="13.5">86 t/s</text>
<g id="cometix-fish-mini" shape-rendering="crispEdges"><rect x="691" y="65" width="12" height="12" fill="#FB7185"/>
<rect x="739" y="65" width="12" height="12" fill="#4D6BFE"/>
<rect x="751" y="65" width="12" height="12" fill="#8CA2FF"/>
<rect x="763" y="65" width="12" height="12" fill="#8CA2FF"/>
<rect x="775" y="65" width="12" height="12" fill="#4D6BFE"/>
<rect x="787" y="65" width="12" height="12" fill="#4D6BFE"/>
<rect x="823" y="65" width="12" height="12" fill="#FB7185"/>
<rect x="715" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="727" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="739" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="751" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="763" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="775" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="787" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="799" y="77" width="12" height="12" fill="#4D6BFE"/>
<rect x="691" y="89" width="12" height="12" fill="#3651D9"/>
<rect x="703" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="715" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="727" y="89" width="12" height="12" fill="#0F172A"/>
<rect x="739" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="751" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="763" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="775" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="787" y="89" width="12" height="12" fill="#0F172A"/>
<rect x="799" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="811" y="89" width="12" height="12" fill="#4D6BFE"/>
<rect x="823" y="89" width="12" height="12" fill="#3651D9"/>
<rect x="679" y="101" width="12" height="12" fill="#3651D9"/>
<rect x="703" y="101" width="12" height="12" fill="#4D6BFE"/>
<rect x="715" y="101" width="12" height="12" fill="#FF7AA2"/>
<rect x="727" y="101" width="12" height="12" fill="#38BDF8"/>
<rect x="739" y="101" width="12" height="12" fill="#EDF2FF"/>
<rect x="751" y="101" width="12" height="12" fill="#EDF2FF"/>
<rect x="763" y="101" width="12" height="12" fill="#EDF2FF"/>
<rect x="775" y="101" width="12" height="12" fill="#EDF2FF"/>
<rect x="787" y="101" width="12" height="12" fill="#38BDF8"/>
<rect x="799" y="101" width="12" height="12" fill="#FF7AA2"/>
<rect x="811" y="101" width="12" height="12" fill="#4D6BFE"/>
<rect x="835" y="101" width="12" height="12" fill="#3651D9"/>
<rect x="703" y="113" width="12" height="12" fill="#4D6BFE"/>
<rect x="727" y="113" width="12" height="12" fill="#38BDF8"/>
<rect x="739" y="113" width="12" height="12" fill="#EDF2FF"/>
<rect x="751" y="113" width="12" height="12" fill="#EDF2FF"/>
<rect x="763" y="113" width="12" height="12" fill="#EDF2FF"/>
<rect x="775" y="113" width="12" height="12" fill="#EDF2FF"/>
<rect x="787" y="113" width="12" height="12" fill="#4D6BFE"/>
<rect x="799" y="113" width="12" height="12" fill="#38BDF8"/>
<rect x="811" y="113" width="12" height="12" fill="#4D6BFE"/>
<rect x="703" y="125" width="12" height="12" fill="#3651D9"/>
<rect x="715" y="125" width="12" height="12" fill="#3651D9"/>
<rect x="739" y="125" width="12" height="12" fill="#4D6BFE"/>
<rect x="751" y="125" width="12" height="12" fill="#4D6BFE"/>
<rect x="763" y="125" width="12" height="12" fill="#4D6BFE"/>
<rect x="775" y="125" width="12" height="12" fill="#4D6BFE"/>
<rect x="799" y="125" width="12" height="12" fill="#3651D9"/>
<rect x="811" y="125" width="12" height="12" fill="#3651D9"/></g>
<path d="M88 172 V151" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="88" cy="151" r="1.75" fill="#A89984"/>
<text x="88" y="193" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">会话与今日费用</text>
<path d="M253 172 V151" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="253" cy="151" r="1.75" fill="#A89984"/>
<text x="253" y="193" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">耗时与输出速度</text>
<path d="M400 172 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="400" cy="116" r="1.75" fill="#A89984"/>
<text x="400" y="193" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">5 小时额度</text>
<path d="M592 172 V116" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="592" cy="116" r="1.75" fill="#A89984"/>
<text x="592" y="193" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">7 天额度</text>
</svg>

第二行仍按**上下文 → 缓存 → 5h → 7d** 阅读。费用和计时移到左下，右侧整列留给大肥鱼。图中使用第 4 拍的原始像素和 `WHALE_DARK` 配色，第 8 节可放大对照每一格。[renderer.ts L466](./src/design/renderer.ts#L466) · [whale.ts L131](./src/design/whale.ts#L131)

**读表方法**：第一列是便于辨认的图形，第二列是去 `glyphs.ts` 搜得到的名称或键，第三列才是它在状态栏上表达的数据。内置三套字形由 `getGlyphs` 选择。默认主题是 `editorial` 皮肤、`gruvbox-dark` 色板、`nerd` 字形。[glyphs.ts L46](./src/design/glyphs.ts#L46) · [glyphs.ts L94](./src/design/glyphs.ts#L94) · [glyphs.ts L133](./src/design/glyphs.ts#L133) · [schema.ts L15](./src/config/schema.ts#L15)

### 第一行 · 模型、状态、目录与 Git

| 看见什么 | 字形与降级对照 | 含义、数据与渲染位置 |
| --- | --- | --- |
| 🚀 `GPT-6` | `model` · `fa-rocket` / `\u{f135}`；Unicode `◆`，ASCII `*` | 当前模型。取 `thread.model.display_name`，缺失时取 `id`，再回退为 `Codex`。[renderer.ts L152](./src/design/renderer.ts#L152) |
| `max ⚡fast` | `effort` · `fa-bolt` / `\u{f0e7}`；Unicode `⚡`，ASCII 省略闪电 | `max` 来自 `reasoning_level`。闪电修饰后面的服务层级，优先取 `service_tier_display_name`，其次取 `service_tier`。`default / normal / standard` 会隐藏。[renderer.ts L155](./src/design/renderer.ts#L155) |
| `● ready`、`◌ waiting`、`◦ booting` | `stateReady / stateWaiting / stateStarting`；ASCII 依次为 `o / . / .` | 由 `thread.agent.state` 决定。分别表示就绪、等待、启动；输入 `starting` 在画面上写成 `booting`。[renderer.ts L188](./src/design/renderer.ts#L188) |
| `⠋ working`、`✦ think` | `stateWorking` 是旋转点阵，Unicode 为 `◐◓◑◒`；`stateThinking` 是交替闪星，Unicode 为 `✦✧` | `working` 表示工作，`thinking` 表示思考。`animationTick` 随刷新推进，决定当前显示哪一帧。[glyphs.ts L71](./src/design/glyphs.ts#L71) · [renderer.ts L198](./src/design/renderer.ts#L198) · [session-tracker.ts L211](./src/collectors/session-tracker.ts#L211) |
| 📁 `app` | `dir` · `md-folder` / `\u{f024b}`；Unicode `▣`，ASCII `dir` | 取 `thread.workspace.cwd` 的最后一级目录；显示名最多保留 16 个字符（含截断符）。[renderer.ts L131](./src/design/renderer.ts#L131) · [renderer.ts L237](./src/design/renderer.ts#L237) |
| 🌿 `main` | `git` · `md-git` / `\u{f02a2}`；Unicode `⎇`，ASCII `git` | 插件在上述目录后台运行 Git。第一次读取可能还没拿到快照；有效分支才显示。游离 HEAD 显示为 `@` 加短提交号。[git.ts L14](./src/collectors/git.ts#L14) · [git.ts L71](./src/collectors/git.ts#L71) · [renderer.ts L246](./src/design/renderer.ts#L246) |

**拆开一串 Git 状态。** 从分支名往右读，数字有两种单位：箭头后数的是提交，末尾数的是代码行。

```text
⎇ main ●+? ↑2↓1 +148/-23
  ▲    ▲   ▲    ▲
  │    │   │    └── 对比 HEAD：增 148 行、删 23 行
  │    │   └── 领先 2 个提交、落后 1 个提交
  │    └── ● 未暂存或冲突，+ 已暂存，? 未跟踪
  └── 当前分支 main
```

`git status --porcelain=v2 --branch` 提供分支、状态、上游差距。普通仓库的行数另从 `git diff --shortstat HEAD` 取得，包含已暂存及未暂存的已跟踪改动；未跟踪文件只点亮 `?`。尚无首次提交时，代码分别统计暂存区与工作区再相加。三种改动标记都没有时显示 `✓`。ASCII 把 `✓ / ● / ↑ / ↓` 换成 `ok / * / ^ / v`。[git.ts L112](./src/collectors/git.ts#L112) · [git.ts L140](./src/collectors/git.ts#L140) · [renderer.ts L256](./src/design/renderer.ts#L256)

### 第二行 · 上下文、缓存与账号额度

| 看见什么 | 字形与降级对照 | 含义、数据与渲染位置 |
| --- | --- | --- |
| `○ ◔ ◑ ◕ ●` | `contextRings`；Nerd Font 八档 `\u{f0a9e}` 至 `\u{f0aa5}`；Unicode 五档，ASCII 显示 `ctx` | 圆环按上下文**已用比例**选档。优先用 `thread.usage.context.used_percentage`，缺失时用已用 token ÷ 窗口容量；窗口容量还能从本地模型缓存补齐。[glyphs.ts L81](./src/design/glyphs.ts#L81) · [glyphs.ts L224](./src/design/glyphs.ts#L224) · [session-tracker.ts L154](./src/collectors/session-tracker.ts#L154) |
| `▕██▌░░▏ 50% · 100k` | `barFrameLeft/Right` 是两端，`█` 整格，`▏▎▍▌▋▊▉` 是部分填充，`░` 是空轨；ASCII 用 `[`、`]`、`=`、`-` | 条和百分数服从 `percentMode`。例中 200k 的窗口已用 100k，所以是 50%。后面的 `100k` 始终取 `used_tokens`。进度条和数字按已用达到 60%、85% 切换警戒色和危急色。[glyphs.ts L192](./src/design/glyphs.ts#L192) · [renderer.ts L142](./src/design/renderer.ts#L142) · [renderer.ts L276](./src/design/renderer.ts#L276) |
| `▁▂▄▆█` | `sparkLevels`；Unicode 八档，ASCII 五档 `_ . - = ^` | 从左到右是同一线程的上下文已用 token 样本，相邻相同值不重复存。保留最多 8 个，取最后 5 个作图，至少有 2 个才出现。高度按这一小段的最小值、最大值缩放。[session-tracker.ts L163](./src/collectors/session-tracker.ts#L163) · [renderer.ts L301](./src/design/renderer.ts#L301) · [glyphs.ts L232](./src/design/glyphs.ts#L232) |
| 🗄️ `94% hit` | `cache` · `fa-database` / `\u{f1c0}`；Unicode `≈`，ASCII `cache` | `thread.usage.total.cache_read_input_tokens / total_input_tokens`，取整。没有正的输入总量时隐藏。Unicode 的 `≈ 94% hit` 靠 `hit` 就能与额度末尾的 `≈` 区分。[session-tracker.ts L173](./src/collectors/session-tracker.ts#L173) · [renderer.ts L312](./src/design/renderer.ts#L312) |
| ⏲️ `5h`、📅 `7d` | `quota5h` · `md-timer-outline` / `\u{f0520}`；`quota7d` · `fa-calendar` / `\u{f073}`。Unicode 用 `◷ / ◶`，ASCII 用 `5h / 7d` | 从 `account.rate_limits` 的主、副窗口中按时长认出 300 和 10080 分钟；优先选 `limit_id === "codex"` 的有效快照。每个窗口有自己的用量条、百分比、重置时刻与配速。[session-tracker.ts L55](./src/collectors/session-tracker.ts#L55) · [session-tracker.ts L80](./src/collectors/session-tracker.ts#L80) · [renderer.ts L323](./src/design/renderer.ts#L323) |

**额度配速怎么读。** 先看额度条知道“用了多少”，再看末尾箭头知道“照这个窗口已经走过的时间，花得快还是慢”。两条额度可以同时一快一慢。

```text
◷ 5h ██▊░ 70% 02:09 ⇡20%
  ▲  ▲        ▲     ▲
  │  │        │     └── 比匀速多用 20 个百分点
  │  │        └── 本地时间 02:09 重置
  │  └── 进度条与数字均表示已用 70%
  └── 5 小时的账号额度窗口
```

计算式为 **配速差 = 已用百分比 − 窗口已过时间百分比**，结果四舍五入到整数。以本地周六 23:39 为读图时刻，假设两个窗口都刚走过一半：

| 窗口和用量 | 计算 | 状态栏读法 |
| --- | --- | --- |
| 5h 已过 2.5 小时，用了 70% | 70 − 50 = +20 | `02:09 ⇡20%`，周日凌晨重置，比匀速多用 20 个百分点。 |
| 7d 已过 3.5 天，用了 30% | 30 − 50 = −20 | `Wed 11:39 ⇣20%`，周三重置，比匀速少用 20 个百分点。 |
| 任一窗口已过一半，用了 48% 至 52% | 差值在 −2 到 +2 之间 | `≈`，落在匀速容差内。 |

`paceFast / paceSlow / paceEven` 对应 `⇡ / ⇣ / ≈`，ASCII 用 `+ / - / =`。提前消耗达到 15 个百分点时快箭头会加粗；缺少有效重置时间时，配速也会隐藏。[session-tracker.ts L31](./src/collectors/session-tracker.ts#L31) · [session-tracker.ts L40](./src/collectors/session-tracker.ts#L40) · [renderer.ts L345](./src/design/renderer.ts#L345)

### 标准版右侧 / 大肥鱼版第三行 · 费用、计时与速度

| 看见什么 | 字形与降级对照 | 含义、数据与渲染位置 |
| --- | --- | --- |
| 💵 `$0.42` 或 `~$0.42` | `cost` · `fa-money` / `\u{f0d6}`；Unicode 和 ASCII 共用金额自带的 `$` | 当前会话费用。优先用 `thread.usage.cost.total_cost_usd`；缺失时按输入、缓存读取、输出 token 和对应模型单价估算，金额前加 `~`。两种来源都不可用时隐藏。[session-tracker.ts L177](./src/collectors/session-tracker.ts#L177) · [pricing.ts L141](./src/config/pricing.ts#L141) · [renderer.ts L364](./src/design/renderer.ts#L364) |
| `· $1.85 day` | 实际后缀为 `day`，字形表另有 `today` 键 | 本地账本汇总各线程在**本地当天**的费用增量；跨日线程会扣除之前已记录的金额。开启 `cost` 和 `todayCost` 且今日金额大于零时显示。[ledger.ts L101](./src/collectors/ledger.ts#L101) · [renderer.ts L370](./src/design/renderer.ts#L370) |
| 🕒 `14s` | `timer` · `fa-clock-o` / `\u{f017}`；Unicode `⏱`，ASCII `t` | `working / thinking` 显示本轮连续活跃时长；空闲后显示本进程从首次见到该线程起累计的会话时长。[session-tracker.ts L93](./src/collectors/session-tracker.ts#L93) · [session-tracker.ts L148](./src/collectors/session-tracker.ts#L148) · [renderer.ts L377](./src/design/renderer.ts#L377) |
| 🏎️ `86 t/s`（速度表） | `speed` · `fa-tachometer` / `\u{f0e4}`；Unicode `»`，ASCII 省略图标 | 相邻两次 `output_tokens` 的增量除以时间差，得到每秒输出 token 数；平滑时新样本占 35%。活跃时要先积累样本，离开活跃态会清空。[session-tracker.ts L93](./src/collectors/session-tracker.ts#L93) · [renderer.ts L398](./src/design/renderer.ts#L398) |

**纯排版符号。** `│`（`sep`）分隔模块，`·`（`dot`）分隔模块内的值。`pill` 皮肤用间距分组，有背景时可用 `pillLeft` / `\u{e0b6}` 与 `pillRight` / `\u{e0b4}` 做圆端；Unicode 省略圆端，ASCII 用 `[ ]`。`plain` 去底色，`editorial` 主要给模型和状态加底色。[glyphs.ts L64](./src/design/glyphs.ts#L64) · [renderer.ts L70](./src/design/renderer.ts#L70) · [renderer.ts L409](./src/design/renderer.ts#L409)

---

## 8. 大肥鱼像素帧解剖（6×14 网格对照）

下面是 `WHALE_DANCE_FRAMES[3]`，名字叫 `dance-4-crying-squash`。图里每个格子都对应帧中的一个字符：第一行两颗爱心夹着额头高光，中间两道青色眼泪落在白肚皮两侧。透明格露出终端底色。[whale.ts L131](./src/design/whale.ts#L131) · [palettes.ts L87](./src/design/palettes.ts#L87)

<svg viewBox="0 0 535 255" width="100%" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;max-width:100%;height:auto" role="img" aria-label="《落泪》第 4 拍的 6 行 14 列像素" font-family="Consolas,Menlo,monospace" id="cometix-pixels">
<title>《落泪》第 4 拍的 6 行 14 列像素</title>
<desc>第 1 行有两颗粉红爱心和额头高光；第 3 行是眼睛，第 4、5 行是泪和白色肚皮。透明像素露出底色。</desc>
<rect x="1" y="1" width="533" height="253" fill="#282828" rx="10" stroke="#504945"/>
<text x="62" y="26" fill="#EBDBB2" font-size="17" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">R  爱心</text>
<path d="M62 33 V54" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="62" cy="54" r="1.75" fill="#A89984"/>
<text x="182" y="26" fill="#EBDBB2" font-size="17" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">H  额头高光</text>
<path d="M182 33 V54" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="182" cy="54" r="1.75" fill="#A89984"/>
<g id="cometix-fish-grid" shape-rendering="crispEdges"><rect x="50" y="58" width="24" height="24" fill="#FB7185"/>
<rect x="146" y="58" width="24" height="24" fill="#4D6BFE"/>
<rect x="170" y="58" width="24" height="24" fill="#8CA2FF"/>
<rect x="194" y="58" width="24" height="24" fill="#8CA2FF"/>
<rect x="218" y="58" width="24" height="24" fill="#4D6BFE"/>
<rect x="242" y="58" width="24" height="24" fill="#4D6BFE"/>
<rect x="314" y="58" width="24" height="24" fill="#FB7185"/>
<rect x="98" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="122" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="146" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="170" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="194" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="218" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="242" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="266" y="82" width="24" height="24" fill="#4D6BFE"/>
<rect x="50" y="106" width="24" height="24" fill="#3651D9"/>
<rect x="74" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="98" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="122" y="106" width="24" height="24" fill="#0F172A"/>
<rect x="146" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="170" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="194" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="218" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="242" y="106" width="24" height="24" fill="#0F172A"/>
<rect x="266" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="290" y="106" width="24" height="24" fill="#4D6BFE"/>
<rect x="314" y="106" width="24" height="24" fill="#3651D9"/>
<rect x="26" y="130" width="24" height="24" fill="#3651D9"/>
<rect x="74" y="130" width="24" height="24" fill="#4D6BFE"/>
<rect x="98" y="130" width="24" height="24" fill="#FF7AA2"/>
<rect x="122" y="130" width="24" height="24" fill="#38BDF8"/>
<rect x="146" y="130" width="24" height="24" fill="#EDF2FF"/>
<rect x="170" y="130" width="24" height="24" fill="#EDF2FF"/>
<rect x="194" y="130" width="24" height="24" fill="#EDF2FF"/>
<rect x="218" y="130" width="24" height="24" fill="#EDF2FF"/>
<rect x="242" y="130" width="24" height="24" fill="#38BDF8"/>
<rect x="266" y="130" width="24" height="24" fill="#FF7AA2"/>
<rect x="290" y="130" width="24" height="24" fill="#4D6BFE"/>
<rect x="338" y="130" width="24" height="24" fill="#3651D9"/>
<rect x="74" y="154" width="24" height="24" fill="#4D6BFE"/>
<rect x="122" y="154" width="24" height="24" fill="#38BDF8"/>
<rect x="146" y="154" width="24" height="24" fill="#EDF2FF"/>
<rect x="170" y="154" width="24" height="24" fill="#EDF2FF"/>
<rect x="194" y="154" width="24" height="24" fill="#EDF2FF"/>
<rect x="218" y="154" width="24" height="24" fill="#EDF2FF"/>
<rect x="242" y="154" width="24" height="24" fill="#4D6BFE"/>
<rect x="266" y="154" width="24" height="24" fill="#38BDF8"/>
<rect x="290" y="154" width="24" height="24" fill="#4D6BFE"/>
<rect x="74" y="178" width="24" height="24" fill="#3651D9"/>
<rect x="98" y="178" width="24" height="24" fill="#3651D9"/>
<rect x="146" y="178" width="24" height="24" fill="#4D6BFE"/>
<rect x="170" y="178" width="24" height="24" fill="#4D6BFE"/>
<rect x="194" y="178" width="24" height="24" fill="#4D6BFE"/>
<rect x="218" y="178" width="24" height="24" fill="#4D6BFE"/>
<rect x="266" y="178" width="24" height="24" fill="#3651D9"/>
<rect x="290" y="178" width="24" height="24" fill="#3651D9"/></g>
<path d="M26 58v144 M50 58v144 M74 58v144 M98 58v144 M122 58v144 M146 58v144 M170 58v144 M194 58v144 M218 58v144 M242 58v144 M266 58v144 M290 58v144 M314 58v144 M338 58v144 M362 58v144 M26 58h336 M26 82h336 M26 106h336 M26 130h336 M26 154h336 M26 178h336 M26 202h336" fill="none" stroke="#665C54" stroke-width="0.65" stroke-opacity="0.65"/>
<path d="M110 220 V205" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="110" cy="205" r="1.75" fill="#A89984"/>
<text x="110" y="241" fill="#EBDBB2" font-size="17" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">D  轮廓</text>
<path d="M206 220 V205" fill="none" stroke="#A89984" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="206" cy="205" r="1.75" fill="#A89984"/>
<text x="206" y="241" fill="#EBDBB2" font-size="17" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="middle">B  身体</text>
<rect x="398" y="53" width="16" height="16" fill="#0F172A" rx="2" stroke="#665C54"/>
<text x="426" y="66" fill="#FBF1C7" font-size="16">E</text>
<text x="448" y="66" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="start">眼睛</text>
<rect x="398" y="83" width="16" height="16" fill="#FF7AA2" rx="2" stroke="#665C54"/>
<text x="426" y="96" fill="#FBF1C7" font-size="16">P</text>
<text x="448" y="96" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="start">腮红</text>
<rect x="398" y="113" width="16" height="16" fill="#38BDF8" rx="2" stroke="#665C54"/>
<text x="426" y="126" fill="#FBF1C7" font-size="16">T</text>
<text x="448" y="126" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="start">泪滴</text>
<rect x="398" y="143" width="16" height="16" fill="#EDF2FF" rx="2" stroke="#665C54"/>
<text x="426" y="156" fill="#FBF1C7" font-size="16">W</text>
<text x="448" y="156" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="start">肚皮</text>
<rect x="398" y="173" width="16" height="16" fill="#282828" rx="2" stroke="#A89984"/>
<text x="426" y="186" fill="#FBF1C7" font-size="16">.</text>
<text x="448" y="186" fill="#EBDBB2" font-size="16" font-family="'Microsoft YaHei','PingFang SC','Noto Sans CJK SC',sans-serif" text-anchor="start">透明</text>
</svg>

**可复制的帧数据**（从上到下 6 行，每行 14 个字符）：

```text
.R...BHHBB..R.
...BBBBBBBB...
.DBBEBBBBEBBD.
D.BPTWWWWTPB.D
..B.TWWWWBTB..
..DD.BBBB.DD..
```

**像素键**：`.` 透明、`B` 蓝身体、`D` 深色轮廓、`H` 高光、`W` 白肚皮、`E` 眼睛、`P` 腮红、`T` 眼泪、`R` 红心、`Y` 金色闪光、`O` 泡泡、`M` 音符。要移一颗心，把 `R` 与相邻的 `.` 交换即可，行宽仍是 14。要换心的颜色，找 `palette.whale.heart`。[whale.ts L193](./src/design/whale.ts#L193) · [palettes.ts L72](./src/design/palettes.ts#L72)

**两行像素怎样放进一行终端。** 对同一列，`encodeHalfBlockCell` 一次读上、下两点。例如上图第 1、2 行的第 2 列是 `R / .`，对应红色 `▀`；第 4 列是 `. / B`，对应蓝色 `▄`。

```text
上半像素      B      .      B      T      .
下半像素      .      B      B      W      .
              ↓      ↓      ↓      ↓      ↓
终端字符      ▀      ▄      █      ▀     空白
前景色        蓝     蓝     蓝     泪色
背景色                             肚皮色
```

同一格里上下颜色不同，用 `▀` 画上半格，再用背景色填下半格。如此将第 1+2、3+4、5+6 行配对，**6×14 像素就占 3 行 × 14 列**。相邻前景、背景相同的格子还会合并，以节省布局节点。`working / thinking` 选 8 帧舞步，其他状态选 4 帧待机；每次刷新用 `animationTick % 帧数` 选帧。[whale.ts L229](./src/design/whale.ts#L229) · [whale.ts L255](./src/design/whale.ts#L255) · [whale.ts L322](./src/design/whale.ts#L322) · [whale.ts L334](./src/design/whale.ts#L334) · [renderer.ts L467](./src/design/renderer.ts#L467)

---

## 9. 六个容易读反的细节

> [!NOTE] **1 · 02:09 是几点重置**
> `resets_at` 转成**本地时区的钟表时刻**。与当前时刻相差超过 24 小时时才加星期，如 `Wed 04:17`。想知道还要等多久，需要与现在的时间相减。[session-tracker.ts L31](./src/collectors/session-tracker.ts#L31)

> [!NOTE] **2 · 闪电属于它右边的服务层级**
> `max ⚡fast` 里，`max` 表示推理档位，`⚡fast` 表示服务层级。虽然字形键名为 `effort`，只给出 `reasoning_level: "max"` 时画面上也只会出现 `max`。[renderer.ts L155](./src/design/renderer.ts#L155)

> [!NOTE] **3 · 改了 ∑，今日费用为什么没变**
> 字形表里有 `today: "∑"`，`renderCost` 却直接拼接 `day`。想把 `$1.85 day` 换个写法，就改这一处金额模板。[glyphs.ts L61](./src/design/glyphs.ts#L61) · [renderer.ts L370](./src/design/renderer.ts#L370)

> [!NOTE] **4 · ▁▂▄▆█ 最后一根满格，窗口也可能很空**
> 例如 200k 窗口里最近五次从 1k 升到 2k，最后一根仍能到 `█`，实际占用只有 1%。看绝对占用读圆环和百分比，看最近的起伏读火花线。[renderer.ts L301](./src/design/renderer.ts#L301) · [glyphs.ts L232](./src/design/glyphs.ts#L232)

> [!NOTE] **5 · 配置给 10 格，为什么只画了 5 格**
> 默认 `barWidth: 10`、`quotaBarWidth: 7`。普通渲染先把上下文条截到最多 5 格、额度条截到最多 4 格，底层造条函数再保证至少 3 格。预算降级后的紧凑版固定取 5 格和 3 格。[schema.ts L15](./src/config/schema.ts#L15) · [renderer.ts L284](./src/design/renderer.ts#L284) · [renderer.ts L334](./src/design/renderer.ts#L334) · [glyphs.ts L192](./src/design/glyphs.ts#L192)

> [!NOTE] **6 · 先问这枚符号拿什么作比较**
> Git 的 `✓ ↑2` 可以共存：前者看工作区和暂存区是否干净，后者看相对上游领先几个提交。单独 `+` 是已暂存标记，`+148` 是 diff 新增的行数。同样，切到 `percentMode: "remaining"` 后，条形和百分数展示剩余，**上下文圆环、警戒色、额度配速仍按已用计算**。[git.ts L14](./src/collectors/git.ts#L14) · [git.ts L140](./src/collectors/git.ts#L140) · [renderer.ts L280](./src/design/renderer.ts#L280) · [renderer.ts L330](./src/design/renderer.ts#L330) · [session-tracker.ts L40](./src/collectors/session-tracker.ts#L40)

---

## 10. 动手微调与最短验证循环

| 想改什么 | 最短修改路径 | 怎么验 |
| --- | --- | --- |
| **换图标** | 改 `glyphs.ts` 中正在使用的表。默认字形里换就绪圆点找 `NERD_GLYPHS.stateReady`，换 Git 脏标记找 `gitDirty`。`hit / day / t/s` 等文字去对应的 `renderXxx`。[glyphs.ts L46](./src/design/glyphs.ts#L46) | 跑默认预览，同时看 ready 和 working。 |
| **调配色与警戒阈值** | 到当前色板改 `ctxWarn / ctxCrit / barTrack` 等字段。触发阈值在 `heatColor`，上下文和两条额度共用。[palettes.ts L102](./src/design/palettes.ts#L102) · [renderer.ts L142](./src/design/renderer.ts#L142) | `--all-palettes` 看深浅底色；要验边界，将预览样例用量分别设在 59 / 60 与 84 / 85。 |
| **改布局顺序与条宽** | 交换 `buildTree` 里的节点，例如 Git 与目录换位。标准版看 `line1Left`，大肥鱼版看 `whaleLine1`。要突破 5 / 4 格的上限，改两个渲染函数的 `barLen`。[renderer.ts L447](./src/design/renderer.ts#L447) · [renderer.ts L471](./src/design/renderer.ts#L471) · [renderer.ts L284](./src/design/renderer.ts#L284) · [renderer.ts L334](./src/design/renderer.ts#L334) | 用 `--width 90` 看窄窗口，再用 `--width 116` 比较两版。 |
| **用 JSON 开关模块** | `~/.codex/cometix-statusline.json` 支持 `git / cache / sparkline / cost / todayCost / timer / tps / quotas`，例如 `{"modules":{"sparkline":false}}`。`ConfigLoader.get()` 每次渲染检查文件版本，有变化才重读；路径可用 `CODEX_COMETIX_CONFIG` 指定。[schema.ts L22](./src/config/schema.ts#L22) · [schema.ts L35](./src/config/schema.ts#L35) · [schema.ts L92](./src/config/schema.ts#L92) | 配置改动可在下次会话刷新看到，也可再跑一次现有包的预览。 |
| **练手新增线程名** | `ctx.state.thread?.name` 已在输入中。照 `renderDirectory` 增加 `renderThreadName`，无值时返回 `null`；将节点插进两个布局。需要开关，再给 `UserConfig.modules` 和 `DEFAULT_CONFIG.modules` 加布尔键。现有预览样板已给线程名。[types.ts L125](./src/protocol/types.ts#L125) · [renderer.ts L237](./src/design/renderer.ts#L237) · [renderer.ts L429](./src/design/renderer.ts#L429) · [types.ts L255](./src/protocol/types.ts#L255) · [schema.ts L22](./src/config/schema.ts#L22) · [preview.ts L64](./src/cli/preview.ts#L64) | 先看样板名能否出现；再在样板里把 `name` 设为 `null`，看旁边是否留下多余分隔线。 |
| **改大肥鱼画风与动作** | 改轮廓、姿势、泡泡或眼泪，从 `WHALE_IDLE_FRAMES` 和 `WHALE_DANCE_FRAMES` 下手；改颜色找 `WHALE_LIGHT / WHALE_DARK`。改何时起舞看 `buildTree` 的 `isActive`，改如何循环看 `selectWhaleFrame`。[whale.ts L42](./src/design/whale.ts#L42) · [whale.ts L94](./src/design/whale.ts#L94) · [palettes.ts L72](./src/design/palettes.ts#L72) · [renderer.ts L467](./src/design/renderer.ts#L467) · [whale.ts L322](./src/design/whale.ts#L322) | `--frames` 看静态姿势，`--animate` 看动作衔接，再用 `npm run check` 检查帧尺寸、合法色键和渲染预算。 |

### 从仓库根目录进入项目

看现有打包版只需要 Node.js 20 或更高版本。如果新检出的项目还没有装开发依赖，先进入项目目录运行一次 `npm ci`，后面的 `npm run preview` 和 `npm run check` 就能使用本地的 esbuild 和 TypeScript。[package.json L12](./package.json#L12)

```powershell
cd .\statuslines\codex-cometix

# 第一次看现有打包版
node dist/index.mjs preview

# 改过 src 后，重新构建并预览
npm run preview

# 复用刚生成的包，按需比较
node dist/index.mjs preview --all-skins
node dist/index.mjs preview --whale --all-palettes
node dist/index.mjs preview --skin plain --width 90
node dist/index.mjs preview --frames
node dist/index.mjs preview --whale --animate

# 改完收尾：类型检查、构建、测试
npm run check
```

`--frames` 会打印 **1 张待机样图 + 全部 8 张舞步**。想边构建边看动画，也可以单用 `npm run preview:whale`。预览直接使用构造好的 `RenderContext`，所以改 Git 解析、配速公式或费用计算后，还要看采集器测试里的输入与期望值。[preview.ts L210](./src/cli/preview.ts#L210) · [package.json L14](./package.json#L14) · [collectors.test.ts L292](./test/collectors.test.ts#L292) · [collectors.test.ts L342](./test/collectors.test.ts#L342)

> [!TIP] **看节点数，再看你想保留的东西还在不在**
> 预览卡标题显示 `nodes/256` 和 JSON 字节数。若原树超预算，渲染器会尝试将 `pill` 换成 `editorial`、关火花线并使用紧凑条宽；仍超限还会退到单行摘要。因此应同时验两件事：数字在预算内，画面上也确实保留了预期的模块、鱼帧和行数。[preview.ts L155](./src/cli/preview.ts#L155) · [renderer.ts L487](./src/design/renderer.ts#L487) · [renderer.test.ts L68](./test/renderer.test.ts#L68)
