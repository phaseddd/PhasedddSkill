---
name: triad-orchestrate
description: >-
  跨领域 3→N 多 Agent / 多 Harness 编排框架与硬门禁执行引擎（「三生万物」）。
  基于「三元内核（5 条底盘不变量 × 可扩展 N 维问题态坐标系 × OODA 驱动环）+ 12 个领域无关核心范式 + 插口 A/B 扩展协议」，
  通过零依赖本地编排引擎物理落地五分区状态黑板、编译隔离派单包（PACKET.md）、强制不变量静态拦截、动态遥测无标签定岗与原子化人类决策卡。
  适用于需要组织 3 个及以上异构执行体协同攻坚、打破上下文洗白与「弱带偏强」、或用户显式调用 /triad-orchestrate 进行多执行体编排的任何领域任务。
---

# triad-orchestrate — 跨领域 3 → N 多执行体编排运行协议

> **架构之魂**：在有限注意力与非零协调代价下，通过显式治理「信息边界、决策权边界与协作拓扑」，把不确定性转化为经验证的权威产出（或高信噪比的人类抉择）。

本技能不是被动阅读的理论长文，而是一套**「满血知识资产库（`catalog/`）+ 物理分区状态工作区 + 零依赖门禁引擎（`scripts/orchestrate.mjs`）」**联动的实战指挥体系：
- **100% 领域无关**：内核不绑任何具体行业，通过插口 A 零样本速写或外部挂件适配任意领域；
- **100% 传输无关**：不绑任何特定多会话/终端调度工具；引擎编译出物理隔离的自包含派单包与单行派发指针，主控可经当前环境任意独立会话通道异步投递；
- **尊重用户意图与「三生万物」**：绝不预设“单执行体更好”的保守红线，用户协作意图为第一等输入，核心目标是让 3 → N 个异构执行体沿正交轴稳定产生正增益；
- **无永久模型标签**：参战执行体全部从 `probation` 起步，凭实时遥测动态定岗、换位、降权或退场。

---

## 一、核心底盘（5 条不可违背不变量，已由引擎物理强检）

1. **真相源对齐（Oracle Alignment）**：每拍先定验证层级；一切输出与汇报强制分立 `[已由外化判据证实]` 与 `[推论、建议与待裁决]`，严禁拿代理指标冒充最高真相源。
2. **信息边界显式治理（Explicit Information Topology）**：逐角色显式声明 `Visible` 白名单与 `Blind` 硬屏蔽清单；洁净室审计、冷启动会诊与盲态发散由引擎物理拦截信息泄露。
3. **三权分离与单一落盘（Proposal / Challenge / Commit）**：提案权开放、质疑权独立、权威态落盘权严格收口至唯一整合口；并行草案一律落入物理隔离的 `proposals/`。
4. **人类主权高信噪比界面（Atomic, Native-Modality Interface）**：触及价值/审美取舍、目标变化或临时妥协，必须一卡一事（严禁打包）并以对应真相源的原生可感知形态呈报。
5. **有界收敛与显式止损（Bounded Convergence & Explicit Exit）**：每拍派发前必须锁死正常收敛信号、时间盒与异常熔断阈值。

---

## 二、技能资产地图（按需精准加载，零上下文浪费）

| 路径 | 角色与何时读取 |
| :--- | :--- |
| [scripts/orchestrate.mjs](scripts/orchestrate.mjs) | 零依赖 Node.js 编排内核与硬门禁引擎（主控每拍必经入口） |
| [catalog/kernel.md](catalog/kernel.md) | 4 条底层物理、5 条不变量、4+N 问题态坐标系、合法升维判据与 OODA 耦合机理（首次上手或需深度核对坐标原理时读） |
| [catalog/scaling-and-roster.md](catalog/scaling-and-roster.md) | 3→N 四条扩容结构律、异构动态定岗状态机、3 道防「弱带偏强」防火墙与 3 套高频连招 |
| [catalog/sockets.md](catalog/sockets.md) | 插口 A（领域物理 5 槽位 + 执行体生态 3 槽位）、插口 B（5 要素蓝图 + 4 道准入审计门）与三阶代谢治理 |
| [catalog/patterns.json](catalog/patterns.json) | 12 个核心范式的机器路由与门禁策略索引 |
| `catalog/patterns/01..12.md` | 12 张满血范式实战卡片（**不要一次全读！** 用 `pattern show <编号>` 按本拍路由结果精准调阅） |
| [profiles/_template.json](profiles/_template.json) | 插口 A 外部领域挂件空白契约模板（默认零预装行业包） |

*脚本路径约定*：下文简写 `ORCH` 代表 `node <本技能目录>/scripts/orchestrate.mjs`（如在当前仓库运行即 `node triad-orchestrate/scripts/orchestrate.mjs`；环境注入 `${CLAUDE_SKILL_DIR}` 时可用 `node ${CLAUDE_SKILL_DIR}/scripts/orchestrate.mjs`）。复杂入参强烈建议写临时 JSON 文件配合 `--spec <file.json>` 或 `--stdin`，避免跨平台终端引号转义问题。

---

## 三、标准 OODA 实战运行规程（Step 0 → Step 6）

### Step 0：建场锁锚 + 插口 A 挂载（`init`）

开工第一动作：创建物理五分区工作区（默认 `<cwd>/.orchestration/<mission-id>/`，可用 `--workspace <dir>` 覆盖），原字锁定用户原始目标至 `anchor/v1.md`（SHA-256 校验防私改），完成插口 A 零样本速写（或 `--profile` 挂载外部挂件），并登记参战异构阵容（全员默认 `probation`）：

```bash
ORCH init --mission <id> \
  --anchor-file <用户原始需求原文.md> \
  --domain-notes "权威态=...; 真相源媒介=...; 不可硬切核心=...; 不可逆边界=..." \
  --workers worker-a,worker-b,worker-c
```

### Step 1：标定 4+N 问题态坐标 → 路由核心范式或走插口 B（`beat`）

每一拍开始前，先标定本拍 4 根基础正交坐标（按需经合法升维判据挂载扩展轴 `latency_quota` / `volatility` / `privilege` 或自定义合法轴）：
- `--intent`：`explore`（扩熵探路/差异启发）| `converge`（收敛交付）| `falsify`（证伪排雷）| `unblock`（破局解死结）
- `--oracle`（可逗号叠选）：`objective` | `proxy` | `sovereign` | `delayed`（引擎自动推断最高真相源，亦可用 `--highest-oracle` 指定）
- `--coupling`：`low`（可加可切）| `medium`（强界面依赖）| `high`（高耦合整体通感，忌横向切段落笔）
- `--cost`：`low`（廉价可逆）| `high-sunk`（高沉没链式锁死）| `irreversible`（不可逆外部副作用）

执行开拍与自动路由：

```bash
ORCH beat --mission <id> \
  --intent explore --oracle sovereign --coupling high --cost low \
  --goal "多异构盲态产出方向对照样本供人类定锚"
```

- **核对简报与满血范式卡**：引擎生成 `beats/beat-XX-DOSSIER.md` 并拉出本拍核心范式的二/三阶反噬护栏；首次使用该范式时运行 `ORCH pattern show <编号>` 精读其完整实战卡。
- **双轨判定（何时走插口 B）**：仅当核心 12 范式及其跨拍/同拍组合**均无法无损解决本拍主导瓶颈**时，按 [catalog/sockets.md](catalog/sockets.md) 编写新范式 JSON，通过 `ORCH beat ... --custom-pattern <custom.json>` 接受 **5 要素 + 4 道准入审计门** 静态硬检（缺二三阶反噬或 3→N 扩容检验将被 Exit 2 硬拦截）。

### Step 2：补齐 5 项不变量接线 → 编译物理隔离派单包（`dispatch`）

将本拍的 **5 项不变量接线（`wiring`）** 与 **逐角色派单声明（`roles`）** 写入 JSON（见第四节速查），交由引擎执行硬门禁校验与派单包编译：

```bash
ORCH dispatch --mission <id> --spec <dispatch.json>
```

**退出码处理纪律（绝不绕过）**：
- **Exit 0**：5 条不变量硬门禁与防火墙全部通过。引擎已在 `dispatches/beat-XX/<role_id>/PACKET.md` 生成自包含隔离派单包（内嵌原字锚点、精确 `Visible/Blind` 边界、强制输出结构契约），并打印每路**单行派发指针**。
- **Exit 2（底盘不变量硬拦截 — 不可绕过）**：说明存在锚点被篡改、洁净室/冷启动混入上游推演史、盲态分支偷看同拍提案、同拍出现多个 `integrator-commit` 写口、`visible` 含不存在的本地路径或非法前缀、或缺失 5 项接线。**必须修正拓扑与隔离声明后重试。**
- **Exit 3（策略级防火墙阻断）**：说明触犯了防「弱带偏强」防火墙（例如试图把 `probation` 或 `degraded` 执行体直接放到 `integrator-commit` 或无门禁 `upstream-serial`）。优先调整拓扑将未校准节点改置并行提案区/外围卫星轨；仅当人类明确知情授权时，方可附 `--override-reason "<具体理由>"` 留痕放行。

**`visible` 与 `visible_scopes` 边界契约（零幽灵路径）**：
- `visible` 只放**可校验的实体定位**：分区引用（`anchor:latest`、`anchor:v<N>`、`evidence:all`、`evidence:<文件>`、`authority:all`、`authority:<文件>`、`proposals:<相对路径>`）、真实存在的本地路径（绝对路径、`~/` 或工作区相对路径）、外部只读 `http(s)://` URL，或内联 `scope:<说明>`；本地路径在编译期强检存在性。
- `visible_scopes`（可选数组）专门放**非文件型外部/概念只读范围**（如公开互联网检索、官方文档、本机 CLI `--help` / 只读元数据查询），编译进 `PACKET.md` 独立小节且同样受洁净室/盲态隔离硬检。

### Step 3：传输无关并发派发（多独立会话执行约定）

拿到引擎打印的逐角色**单行派发指针**后，主控通过**当前运行环境支持的任意独立执行通道**（如独立终端会话、独立 CLI 进程、隔离工作区或独立子代理），将对应指针分别投递给各参战执行体：

- **绝对保持会话上下文物理隔离**：每路执行体在各自干净上下文中仅阅读自己的 `PACKET.md`，严禁把其他并发分支的会话内容粘贴进它的窗口；
- **异步落盘到专属提案槽**：每路执行体各自将结果写入 `proposals/beat-XX/<role_id>/OUTPUT.md`；
- **长尾与阻塞治理**：对挂载 `latency_quota` 或关键阻塞路径，严格按 `#09 对冲执行` 守住「软时间窗 + 最低质量门槛」，超硬时限果断止损切换，不无限死等单一慢节点。

### Step 4：回收观测 + 动态遥测更新 + 熔断检测（`observe`）

各路落盘（或触发超时止损）后，运行 `observe` 扫描落盘完整性、查验强制双栏与三级缺陷格式、**自动捕获所有 `[临时妥协]` 披露**，并录入本拍各参战执行体的 4 项实测信号（1~5 分制：`adherence` / `falsification` / `divergence` / `stability`，及是否 `stall`）：

```bash
ORCH observe --mission <id> --spec <telemetry.json>
```

引擎自动滚动更新 `roster.json` 并推算各执行体实时状态（`probation` → `active` / `specialist` / `degraded` / `benched`）：
- 发现 `[临时妥协]` 暴露或连续受阻 → 按预警决定立即切入 `intent=unblock` 触发 **#04 冷启动隔离会诊**，或走 `gate decide` 交人类单点裁决；
- 发现某执行体状态跌至 `degraded` / `benched` → 下一拍立即调离关键路径或移出本轮阵容。

### Step 5：受控门禁晋升、原子人类决策卡与锚点演进（`gate`）

严格遵循**防火墙 2 与 3**：未通过验证的 `proposals/` 绝不进入强执行体上下文，更禁止直接写入 `authority/`；哪怕弱节点仅撞出 1 条真事实、混杂 9 条废话，主控只提纯那 1 条经核实的原子事实写入独立干净文档后再晋升。

1. **晋升已证实事实或最终权威态（`gate promote`）**：
   ```bash
   # 晋升至 evidence/（硬性要求 --source 一手来源）
   ORCH gate promote --mission <id> --from <提纯后事实文件> --to evidence --name <文件名.md> --source "<一手实证来源>"

   # 晋升至 authority/（要求 --verified-by 洁净室审计或外化校验依据）
   ORCH gate promote --mission <id> --from <过门成品文件> --to authority --name <文件名> --verified-by "beat-03/audit-logic + beat-03/audit-anchor"
   ```

2. **生成严格单点原子化人类决策卡（`gate decide`）**：
   触及价值/审美取舍、不可解冲突、目标方向抉择或临时妥协时，调用 `gate decide --spec <decision.json>`。引擎强制校验：**一卡一事（拒绝多议题打包）+ 双栏分立 + 原生可感知媒介产物链接**（当坐标含 `sovereign` 且未给对比产物文件时硬拦截，除非显式声明 `--text-is-native-modality`）。呈报人类后，用 `gate resolve-decision` 落账：
   ```bash
   ORCH gate resolve-decision --mission <id> --id D001 --choice "选项 1" --rationale "人类补充要求"
   ```

3. **人类目标演进时立刻刷新不可变锚点（`gate revise-anchor`）**：
   人类看完对比样本后合理调整目标时，**绝不可静默编辑 `v1.md`**，也**绝不可拖着不更新导致洁净室审计拿旧锚点误杀新方向**——立即追加锁定新版本：
   ```bash
   ORCH gate revise-anchor --mission <id> --anchor-file <新锚点原文.md> --reason "人类据 D001 确认调整方向" --decision-ref D001
   ```

### Step 6：态迁移进入下一拍 & 定期黑板策展（`status` / `curate`）

- 随时用 `ORCH status --mission <id>` 核查锚点完整性、当前坐标、分区计数与全员动态遥测表；
- 根据本拍落态重新标定下一拍坐标，循环进入 Step 1（如 `explore` → `converge` → `falsify`）；
- 长任务或采用 `#08 分区黑板` 时，每 2~3 拍运行 `ORCH curate --mission <id>` 归档旧拍未晋升提案至 `archive/`，严防黑板膨胀反噬上下文。

---

## 四、高频 JSON Spec 速查模板（领域无关，拿来即用）

### 1. `dispatch` 派单 JSON 示例（以 3 节点洁净室正交多维审计为例）

```json
{
  "wiring": {
    "oracle_plan": "外化硬底线由确定性规则核查；锚点一致与真实体验由双正交洁净室盲审，最终价值取舍交人类裁决",
    "commit_owner": "hub-integrator（本拍仅审计，权威态写入锁定）",
    "human_escalation_trigger": "出现任何 [疑似锚点偏离] 或硬伤与核心体验冲突时单点原子化升级",
    "stop_condition": "双轨审计输出落盘并完成三级缺陷分类即收束",
    "timeout_minutes": 15
  },
  "roles": [
    {
      "role_id": "audit-objective",
      "worker_id": "worker-a",
      "role_type": "clean-room-audit",
      "mission": "以主动证伪姿态核查成品的客观事实一致性、逻辑硬伤与极端边界反例，严格按三级缺陷分类输出。",
      "visible": ["anchor:latest", "evidence:all", "proposals/beat-02/hub-main/OUTPUT.md"],
      "visible_scopes": ["公开官方文档与只读参考资料（不对应单一本地路径）"],
      "blind": ["作者推演过程与自我辩解", "主控中间规格转述", "同拍其他审计轨提案"]
    },
    {
      "role_id": "audit-anchor-experience",
      "worker_id": "worker-b",
      "role_type": "clean-room-audit",
      "mission": "直连原始锚点与实际可感知成品，专查漏做项、未授权私增、静默降级与伪装临时妥协，严格按三级缺陷分类输出。",
      "visible": ["anchor:latest", "proposals/beat-02/hub-main/OUTPUT.md"],
      "blind": ["作者推演过程与自我辩解", "主控中间规格转述", "同拍其他审计轨提案"]
    }
  ]
}
```

### 2. `observe` 遥测更新 JSON 示例

```json
{
  "telemetry": [
    { "worker_id": "worker-a", "adherence": 5, "falsification": 5, "stability": 4, "note": "精准抓出 2 处真实边界硬伤，零废话" },
    { "worker_id": "worker-b", "adherence": 4, "falsification": 4, "stability": 5, "note": "准确暴露 1 处未授权增项" },
    { "worker_id": "worker-c", "adherence": 2, "stability": 2, "stall": true, "note": "长尾超时且未按双栏契约输出" }
  ]
}
```

### 3. `gate decide` 原子人类决策卡 JSON 示例

```json
{
  "topic": "是否采纳方案 A 的高上限结构（伴随较高锁定代价）还是方案 B 的可逆稳健结构",
  "context": "红队事前验尸暴露方案 A 在上游变化时退出成本较高，但当前体验上限显著高于方案 B。",
  "verified_facts": [
    "两套方案均已通过本拍全部外化刚性底线检验",
    "红队验尸确认方案 A 存在二阶耦合锁定，已附带明确退出阈值"
  ],
  "unverified_for_human": [
    "高上限体验与长期可逆性之间的战略取舍需人类主权拍板"
  ],
  "native_artifacts": [
    "proposals/beat-01/blind-a/OUTPUT.md",
    "proposals/beat-01/blind-b/OUTPUT.md"
  ],
  "options": [
    { "label": "选方案 A（高上限 + 挂退出阈值监控）", "upside": "当前上限与整体通感最优", "cost": "未来方向大变时重构代价较高" },
    { "label": "选方案 B（保守稳健 + 低锁定）", "upside": "随时低成本转向或替换", "cost": "当前表现略保守，后期需二次精修" }
  ]
}
```

### 4. 插口 B 开放新范式 JSON 骨架（5 要素 + 4 道准入审计门）

```json
{
  "name": "新范式专业名称",
  "lifecycle": "ad-hoc",
  "elements": {
    "partition_axis": "新增 3→N 执行体沿什么正交轴拉开差异",
    "communication_topology": "非全连通 O(N) 拓扑说明（严禁扁平群聊）",
    "visibility_matrix": {
      "role-1": { "visible": ["anchor:latest"], "blind": ["其他角色预期假设"] },
      "role-2": { "visible": ["anchor:latest"], "blind": ["role-1 推演史"] }
    },
    "convergence_authority": "多路如何汇聚及唯一落盘权归属",
    "temporal_dynamics": "步进节奏、正常收敛信号与熔断止损线"
  },
  "gate1_coordinate_transition": {
    "bottleneck": "专克哪类现有 12 范式及组合无法无损化解的主导瓶颈",
    "from_state": "进入前问题态坐标",
    "to_state": "预期迁移后的目标坐标",
    "rollback_state": "失败或噪声超标时的回弹目标"
  },
  "gate2_invariants_binding": {
    "oracle_alignment": "真相源对齐方式",
    "information_topology": "可见/屏蔽隔离说明",
    "authority_separation": "提案/质疑/落盘权分离说明",
    "human_interface": "原生媒介单点原子化升级点",
    "bounded_exit": "明确停止与熔断条件"
  },
  "gate3_scaling_3_to_n_check": {
    "sub_quadratic_proof": "扩至 6~10 节点时如何守住 O(N) 不退化为群聊",
    "anti_weak_link_firewall": "如何确保弱节点无法污染强节点上游"
  },
  "gate4_backfire_and_guardrails": {
    "second_order_backfires": ["用过头引发的二阶/三阶反噬 1", "反噬 2"],
    "mandatory_guardrails": ["对应强制护栏 1", "对应强制护栏 2"]
  }
}
```

---

## 五、主控运行自检红线（反走形纪律）

- **禁止绕过引擎口头派单**：不经 `dispatch` 编译隔离派单包，极易在多轮上下文衰减中不知不觉把上游辩解泄给洁净室节点。
- **禁止把未过门提案整坨喂进主干**：遵循防火墙 2 与 3，淘汰分支静默销毁，混杂噪音的发现仅提纯经核实的原子事实入 `evidence/`。
- **禁止打包人类决策卡或纯文字盲签**：一卡只决一事；凡涉及感知/体验/品味裁决，必须递交原生可感知对比产物。
- **禁止目标演进后遗忘 `revise-anchor`**：人类合法改方向后必须立刻追加新版本锚点，杜绝后续审计拿旧尺子误杀新意。
- **禁止贴死永久模型标签或为凑人数硬塞废节点**：实时遥测说了算，表现稳健则托付主干，持续拉胯即果断换位或退场。
