# Statuslines

为终端 AI 编码工具打造的自定义状态栏集合。与 [Skills](../) 和 [Output Styles](../output-styles/) 不同，状态栏负责在终端底部实时呈现模型、上下文圆环、缓存命中率、5h/7d 额度配速、Git 现场与费用遥测。

## 可用状态栏

| 目录 | 适用工具 | 说明 |
|------|----------|------|
| [codex-cometix](./codex-cometix/) | Codex CLI (`v0.174.0+` / `v0.175.0`) | 零运行时依赖单文件 Node 状态栏（纯 MCP `2026-07-28` + 原生 `col`/`spacer`/`badge` 布局）：视觉对齐 [agy-zh-pack](https://github.com/ncdeng/agy-zh-pack) 与 [CCometixLine](https://github.com/Haleclipse/CCometixLine)，内置 17 套深/浅色板、4 套皮肤、双线配速条与可选最右缘超链接槽（`eggLink`） |

## 快速安装（以 `codex-cometix` 为例）

仓库内已预构建零依赖单文件 [codex-cometix/dist/index.mjs](./codex-cometix/dist/index.mjs)，克隆后**无需 `npm install`** 即可直接使用（需要 Node.js ≥ 20）：

```powershell
# 一键写入 $CODEX_HOME/config.toml（自动开启 mcp_2026_07_28 与自定义状态栏）
node statuslines/codex-cometix/dist/index.mjs install

# 直接在当前终端预览默认效果（含演示超链接槽位）
node statuslines/codex-cometix/dist/index.mjs preview

# 全量预览全部 4 套皮肤 × 17 套深浅色板 + 星座模型图标 + thin/pace 配速条对比
node statuslines/codex-cometix/dist/index.mjs preview --all
```

更多配色、皮肤、配速条样式与配置热重载说明见 [codex-cometix/README.md](./codex-cometix/README.md)。
