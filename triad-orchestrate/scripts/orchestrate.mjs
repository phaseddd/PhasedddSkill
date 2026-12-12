#!/usr/bin/env node
/**
 * triad-orchestrate — 跨领域多 Agent / 多 Harness 编排与不变量门禁引擎（零外部依赖）
 *
 * 职责：
 *   1. 物理落盘五分区工作区（anchor / evidence / proposals / dispatches / decisions / authority / archive）
 *   2. 校验不可变锚点 SHA-256 完整性，防止上下文洗白与静默篡改
 *   3. 基于 4+N 问题态坐标系路由核心 12 范式，或校验插口 B（5 要素 + 4 道准入审计门）
 *   4. 编译物理隔离的逐角色派单包（PACKET.md），静态硬拦截不变量违规与防「弱带偏强」防火墙越界
 *   5. 维护异构执行体实时遥测账本（roster.json），无永久死标签动态定岗
 *   6. 受控门禁晋升（evidence / authority）、原子化单点人类决策卡（decisions）、显式锚点版本演进与黑板策展
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, "..");
const CATALOG_DIR = path.join(SKILL_ROOT, "catalog");
const PATTERNS_JSON_PATH = path.join(CATALOG_DIR, "patterns.json");

const VALID_INTENTS = new Set(["explore", "converge", "falsify", "unblock"]);
const VALID_ORACLES = new Set(["objective", "proxy", "sovereign", "delayed"]);
const ORACLE_RANK = { objective: 1, proxy: 2, sovereign: 3, delayed: 4 };
const VALID_COUPLINGS = new Set(["low", "medium", "high"]);
const VALID_COSTS = new Set(["low", "high-sunk", "irreversible"]);
const VALID_ROLE_TYPES = new Set([
  "proposal",
  "blind-divergence",
  "clean-room-audit",
  "cold-start",
  "red-team",
  "satellite",
  "integrator-commit",
  "upstream-serial",
  "blackboard-worker",
  "differential",
  "hedge",
]);
const ANCHOR_REQUIRED_ROLES = new Set([
  "clean-room-audit",
  "cold-start",
  "blind-divergence",
  "differential",
  "red-team",
  "integrator-commit",
]);
const BLIND_SIBLING_ROLES = new Set([
  "blind-divergence",
  "differential",
  "hedge",
  "clean-room-audit",
  "red-team",
]);
const TRACE_FORBIDDEN_ROLES = new Set(["clean-room-audit", "cold-start"]);
const TRACE_SUSPECT_TOKENS = [
  "trace",
  "chat",
  "reasoning",
  "self-defense",
  "orchestrator-summary",
  "intermediate-spec",
  "failed-history",
  "dispatches/",
  "dispatches\\",
];

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function sha256(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function pad3(n) {
  return String(n).padStart(3, "0");
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function loadCatalog() {
  return readJson(PATTERNS_JSON_PATH);
}

function emit(result, jsonMode, exitCode = 0) {
  if (jsonMode) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else if (typeof result._human === "string") {
    process.stdout.write(result._human.trimEnd() + "\n");
  } else {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  }
  process.exit(exitCode);
}

function fail(code, message, details = {}, jsonMode = false) {
  const payload = {
    ok: false,
    exit_code: code,
    error: message,
    ...details,
  };
  if (jsonMode) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } else {
    const label =
      code === 2
        ? "[硬门禁拦截 · Exit 2]"
        : code === 3
          ? "[防火墙阻断 · Exit 3]"
          : "[参数/执行错误 · Exit 1]";
    process.stderr.write(`${label} ${message}\n`);
    if (Array.isArray(details.violations) && details.violations.length > 0) {
      for (const v of details.violations) {
        process.stderr.write(`  - ${v}\n`);
      }
    }
    if (details.hint) {
      process.stderr.write(`  提示：${details.hint}\n`);
    }
  }
  process.exit(code);
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        if (flags[key] === undefined) {
          flags[key] = next;
        } else if (Array.isArray(flags[key])) {
          flags[key].push(next);
        } else {
          flags[key] = [flags[key], next];
        }
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function readSpecIfProvided(flags, jsonMode) {
  if (flags.spec) {
    const p = path.resolve(flags.spec);
    if (!fs.existsSync(p)) {
      fail(1, `找不到 spec 文件：${p}`, {}, jsonMode);
    }
    try {
      return readJson(p);
    } catch (e) {
      fail(1, `解析 spec JSON 失败：${e.message}`, {}, jsonMode);
    }
  }
  if (flags.stdin) {
    const raw = fs.readFileSync(0, "utf8").trim();
    if (!raw) fail(1, "指定了 --stdin 但未收到任何输入", {}, jsonMode);
    try {
      return JSON.parse(raw);
    } catch (e) {
      fail(1, `解析 stdin JSON 失败：${e.message}`, {}, jsonMode);
    }
  }
  return {};
}

function resolveWorkspace(flags, spec = {}, requireExists = true) {
  const jsonMode = Boolean(flags.json);
  let ws;
  if (flags.workspace || spec.workspace) {
    ws = path.resolve(flags.workspace || spec.workspace);
  } else if (flags.mission || spec.mission) {
    const missionId = String(flags.mission || spec.mission).trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(missionId)) {
      fail(1, `非法的 mission 标识：${missionId}（仅允许字母、数字、点、下划线、连字符）`, {}, jsonMode);
    }
    ws = path.resolve(process.cwd(), ".orchestration", missionId);
  } else {
    fail(1, "必须提供 --mission <id> 或 --workspace <path>", {}, jsonMode);
  }
  if (requireExists && !fs.existsSync(path.join(ws, "mission.json"))) {
    fail(1, `未找到已初始化的任务工作区：${ws}（请先执行 init）`, {}, jsonMode);
  }
  return ws;
}

function verifyLatestAnchor(ws, jsonMode) {
  const manifestPath = path.join(ws, "anchor", "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    fail(2, "不可变锚点清单 anchor/manifest.json 缺失，禁止继续执行。", {}, jsonMode);
  }
  const manifest = readJson(manifestPath);
  const latest = manifest.versions[manifest.versions.length - 1];
  const anchorFile = path.join(ws, "anchor", latest.file);
  if (!fs.existsSync(anchorFile)) {
    fail(2, `最新锚点文件缺失：${anchorFile}`, {}, jsonMode);
  }
  const content = fs.readFileSync(anchorFile, "utf8");
  const actualHash = sha256(content);
  if (actualHash !== latest.sha256) {
    fail(
      2,
      `不可变锚点 ${latest.file} 校验失败（疑似被静默篡改！）`,
      {
        violations: [
          `期望 SHA-256: ${latest.sha256}`,
          `实际 SHA-256: ${actualHash}`,
        ],
        hint: "锚点严禁私自改写；如人类已确认目标演进，请恢复原文件并执行 gate revise-anchor 追加新版本。",
      },
      jsonMode
    );
  }
  return { manifest, latest, filePath: anchorFile, content };
}

function parseList(val) {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val.flatMap((v) => String(v).split(",")).map((s) => s.trim()).filter(Boolean);
  }
  return String(val).split(",").map((s) => s.trim()).filter(Boolean);
}

function findPattern(catalog, ref) {
  const s = String(ref).trim().toLowerCase();
  return catalog.patterns.find(
    (p) =>
      p.id.toLowerCase() === s ||
      String(p.number) === s ||
      pad2(p.number) === s ||
      p.id.toLowerCase().startsWith(s + "-")
  );
}

function routePatterns(catalog, coords) {
  const oracles = Array.isArray(coords.oracle) ? coords.oracle : [coords.oracle];
  const extras = (coords.extra_axes || []).map((x) =>
    typeof x === "string" ? x : x.axis_id
  );

  const scored = catalog.patterns.map((p) => {
    let score = 0;
    const reasons = [];

    if (p.routing.intents.includes(coords.intent)) {
      score += 40;
      reasons.push(`匹配意图 ${coords.intent}`);
    }
    const matchedOracles = oracles.filter((o) => p.routing.oracles.includes(o));
    if (matchedOracles.length > 0) {
      score += 20;
      reasons.push(`匹配验证层 ${matchedOracles.join("+")}`);
    }
    if (p.routing.couplings.includes(coords.coupling)) {
      score += 20;
      reasons.push(`匹配耦合态 ${coords.coupling}`);
    }
    if (p.routing.costs.includes(coords.cost)) {
      score += 20;
      reasons.push(`匹配代价态 ${coords.cost}`);
    }

    // Precision structural boosts (Block 1 Mechanism 1)
    if (coords.intent === "explore" && p.id === "02-blind-divergence") {
      score += 25;
      reasons.push("扩熵探路首选主阵型");
    }
    if (coords.intent === "unblock" && p.id === "04-cold-start-escalation") {
      score += 40;
      reasons.push("破局解死结专克阵型");
    }
    if (coords.intent === "converge" && coords.coupling === "high" && p.id === "06-single-integrator-hub") {
      score += 35;
      reasons.push("强整体通感核心防缝合怪主力");
    }
    if (coords.intent === "converge" && coords.coupling === "low" && p.id === "05-contract-fork-join") {
      score += 35;
      reasons.push("低耦合可加 3→N 线性加速主力");
    }
    if (coords.intent === "falsify" && p.id === "10-clean-room-audit") {
      score += 35;
      reasons.push("洁净室独立证伪核心防线");
    }
    if (
      (coords.cost === "high-sunk" || coords.cost === "irreversible") &&
      (oracles.includes("sovereign") || oracles.includes("delayed")) &&
      p.id === "01-vertical-probe"
    ) {
      score += 25;
      reasons.push("高沉没+非机械真相源前置探针");
    }
    if ((coords.cost === "high-sunk" || coords.cost === "irreversible") && p.id === "11-multi-order-premortem") {
      score += 20;
      reasons.push("高不可逆决策前强制二三阶验尸");
    }
    if (coords.intent === "falsify" && coords.cost === "irreversible" && p.id === "12-differential-crosscheck") {
      score += 22;
      reasons.push("极低容错核心 10% 异构差分比对");
    }
    for (const ex of extras) {
      if (p.routing.extra_axes.includes(ex)) {
        score += 30;
        reasons.push(`命中扩展升维轴 ${ex}`);
      }
    }

    // Structural penalties to prevent misuse
    if (coords.coupling === "high" && p.id === "05-contract-fork-join") {
      score -= 45;
      reasons.push("警告：高耦合整体通感不适用横向切分");
    }

    return { pattern: p, score, reasons };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

// ---------------------------------------------------------------------------
// Command: init
// ---------------------------------------------------------------------------

function cmdInit(flags) {
  const jsonMode = Boolean(flags.json);
  const spec = readSpecIfProvided(flags, jsonMode);
  const ws = resolveWorkspace(flags, spec, false);

  if (fs.existsSync(path.join(ws, "mission.json")) && !flags.force) {
    fail(1, `任务工作区已存在：${ws}（如需重新初始化请更换 mission 名称或传 --force）`, {}, jsonMode);
  }

  let anchorText = "";
  if (flags["anchor-file"] || spec.anchor_file) {
    const af = path.resolve(flags["anchor-file"] || spec.anchor_file);
    if (!fs.existsSync(af)) fail(1, `找不到锚点文件：${af}`, {}, jsonMode);
    anchorText = fs.readFileSync(af, "utf8").trim();
  } else if (flags.anchor || spec.anchor) {
    anchorText = String(flags.anchor || spec.anchor).trim();
  } else {
    fail(1, "init 必须提供原始用户意图（--anchor <text> 或 --anchor-file <path> 或 spec.anchor）", {}, jsonMode);
  }
  if (!anchorText) fail(1, "原始锚点内容不能为空", {}, jsonMode);

  // Socket A: Domain Physics & Execution Environment binding
  let socketA = {
    mode: "zero-shot",
    profile_id: "inline-zero-shot",
    domain_notes: flags["domain-notes"] || spec.domain_notes || "",
    domain_physics: spec.domain_physics || null,
    execution_environment: spec.execution_environment || null,
  };

  if (flags.profile || spec.profile) {
    const profPath = path.resolve(flags.profile || spec.profile);
    if (!fs.existsSync(profPath)) fail(1, `找不到插口 A 领域挂件：${profPath}`, {}, jsonMode);
    const prof = readJson(profPath);
    socketA = {
      mode: "profile-pack",
      profile_id: prof.profile_id || path.basename(profPath, ".json"),
      profile_path: profPath,
      domain_physics: prof.domain_physics || null,
      execution_environment: prof.execution_environment || null,
    };
  }

  // Initial roster (zero permanent stereotypes — everyone starts in probation!)
  const rawWorkers = spec.roster || parseList(flags.workers || spec.workers);
  const rosterEntries = {};
  const listToInit =
    rawWorkers.length > 0
      ? rawWorkers
      : (socketA.execution_environment?.initial_roster || []);

  for (const w of listToInit) {
    const id = typeof w === "string" ? w : w.id;
    if (!id) continue;
    rosterEntries[id] = {
      id,
      kind: typeof w === "object" && w.kind ? w.kind : "agent",
      native_modalities:
        typeof w === "object" && Array.isArray(w.native_modalities)
          ? w.native_modalities
          : ["text"],
      status: "probation",
      notes: typeof w === "object" && w.notes ? w.notes : "",
      telemetry: {
        beats_participated: 0,
        stalls: 0,
        adherence_avg: null,
        falsification_avg: null,
        divergence_avg: null,
        stability_avg: null,
        history: [],
      },
    };
  }

  // Create physical 5-zone + operational directories
  for (const sub of [
    "anchor",
    "evidence",
    "proposals",
    "dispatches",
    "decisions",
    "authority",
    "beats",
    "archive",
  ]) {
    ensureDir(path.join(ws, sub));
  }

  const v1Content = [
    "# 不可变用户原始锚点（v1）",
    "",
    `- 锁定时间：${nowIso()}`,
    "- 说明：本文件为全任务唯一原始意图基线，严禁任何执行体私自修改；仅当人类明确确认方向演进后，方可经 `gate revise-anchor` 追加新版本。",
    "",
    "---",
    "",
    anchorText,
    "",
  ].join("\n");

  const v1Path = path.join(ws, "anchor", "v1.md");
  fs.writeFileSync(v1Path, v1Content, "utf8");
  const v1Hash = sha256(v1Content);

  writeJson(path.join(ws, "anchor", "manifest.json"), {
    current_version: 1,
    versions: [
      {
        version: 1,
        file: "v1.md",
        sha256: v1Hash,
        created_at: nowIso(),
        reason: "initial-anchor",
        decision_ref: null,
      },
    ],
  });

  writeJson(path.join(ws, "evidence", "index.json"), { items: [] });
  writeJson(path.join(ws, "decisions", "index.json"), { next_id: 1, items: [] });
  writeJson(path.join(ws, "authority", "index.json"), { items: [] });

  const mission = {
    mission_id: path.basename(ws),
    workspace: ws,
    created_at: nowIso(),
    current_beat: 0,
    latest_coordinates: null,
    socket_a: socketA,
    override_log: [],
  };
  writeJson(path.join(ws, "mission.json"), mission);
  writeJson(path.join(ws, "roster.json"), {
    updated_at: nowIso(),
    workers: rosterEntries,
  });

  const workerIds = Object.keys(rosterEntries);
  const human = [
    `[初始化完成] 任务工作区已建场：${ws}`,
    `  不可变锚点：anchor/v1.md (SHA-256: ${v1Hash.slice(0, 16)}...)`,
    `  物理分区：anchor / evidence / proposals / dispatches / decisions / authority / archive`,
    `  插口 A 挂载：${socketA.mode} (${socketA.profile_id})`,
    `  初始阵容（全员默认 probation，不贴永久标签）：${workerIds.length ? workerIds.join(", ") : "(尚未登记，可在 dispatch 时追加)"}`,
    `  下一步：运行 beat 标定第 1 拍问题态坐标并路由核心范式或插口 B 新范式。`,
  ].join("\n");

  emit({ ok: true, mission, anchor_v1_sha256: v1Hash, roster: workerIds, _human: human }, jsonMode);
}

// ---------------------------------------------------------------------------
// Command: pattern
// ---------------------------------------------------------------------------

function cmdPattern(positionals, flags) {
  const jsonMode = Boolean(flags.json);
  const catalog = loadCatalog();
  const sub = positionals[0] || "list";

  if (sub === "list") {
    const lines = ["=== 核心 12 范式目录（3 大类 · 100% 领域无关）==="];
    for (const p of catalog.patterns) {
      lines.push(
        `  [${pad2(p.number)}] (${p.category}类) ${p.name_zh} (${p.name_en})  -- id: ${p.id}`
      );
      lines.push(`       专克瓶颈：${p.bottleneck}`);
    }
    lines.push("\n=== 「三生万物」高频跨拍连招 ===");
    for (const c of catalog.combos) {
      lines.push(`  • ${c.name}`);
      lines.push(`    适用：${c.when}`);
      lines.push(`    连招：${c.sequence.join(" → ")}`);
    }
    emit({ ok: true, patterns: catalog.patterns, combos: catalog.combos, _human: lines.join("\n") }, jsonMode);
  }

  if (sub === "show") {
    const ref = positionals[1] || flags.id;
    if (!ref) fail(1, "请提供范式编号或 id，例如：pattern show 6 或 pattern show 06-single-integrator-hub", {}, jsonMode);
    const p = findPattern(catalog, ref);
    if (!p) fail(1, `未找到范式：${ref}`, {}, jsonMode);
    const playbookPath = path.join(SKILL_ROOT, p.playbook);
    const content = fs.readFileSync(playbookPath, "utf8");
    emit({ ok: true, pattern: p, content, _human: content }, jsonMode);
  }

  if (sub === "route") {
    const intent = flags.intent;
    const oracles = parseList(flags.oracle);
    const coupling = flags.coupling;
    const cost = flags.cost;
    const extras = parseList(flags.extra);

    if (!VALID_INTENTS.has(intent)) fail(1, `无效 intent（需为 explore/converge/falsify/unblock）`, {}, jsonMode);
    if (oracles.length === 0 || oracles.some((o) => !VALID_ORACLES.has(o)))
      fail(1, `无效 oracle（需为 objective/proxy/sovereign/delayed，可用逗号叠选）`, {}, jsonMode);
    if (!VALID_COUPLINGS.has(coupling)) fail(1, `无效 coupling（需为 low/medium/high）`, {}, jsonMode);
    if (!VALID_COSTS.has(cost)) fail(1, `无效 cost（需为 low/high-sunk/irreversible）`, {}, jsonMode);

    const ranked = routePatterns(catalog, { intent, oracle: oracles, coupling, cost, extra_axes: extras });
    const top = ranked.slice(0, 4);
    const lines = [
      `=== 坐标路由推荐（intent=${intent} · oracle=${oracles.join("+")} · coupling=${coupling} · cost=${cost}${extras.length ? " · extra=" + extras.join("+") : ""}）===`,
    ];
    for (const r of top) {
      lines.push(`  [${pad2(r.pattern.number)}] ${r.pattern.name_zh} (${r.pattern.id})  [匹配分: ${r.score}]`);
      lines.push(`       原因：${r.reasons.join("；")}`);
      lines.push(`       反噬与护栏：${r.pattern.backfire_summary.join(" | ")}`);
    }
    emit({ ok: true, recommendations: top, _human: lines.join("\n") }, jsonMode);
  }

  fail(1, `未知 pattern 子命令：${sub}（支持 list / show / route）`, {}, jsonMode);
}

// ---------------------------------------------------------------------------
// Socket B Validation (5 Elements + 4 Hard Legality Gates)
// ---------------------------------------------------------------------------

function validateSocketB(custom) {
  const violations = [];
  if (!custom || typeof custom !== "object") {
    return ["custom_pattern 必须为 JSON 对象"];
  }
  if (!custom.name || !String(custom.name).trim()) {
    violations.push("缺少新范式名称 name");
  }

  // 5 Structural Elements
  const el = custom.elements || {};
  if (!el.partition_axis || !String(el.partition_axis).trim()) {
    violations.push("[5要素缺失] elements.partition_axis（分工切分轴）不能为空");
  }
  if (!el.communication_topology || !String(el.communication_topology).trim()) {
    violations.push("[5要素缺失] elements.communication_topology（通信与状态拓扑）不能为空");
  } else {
    const topoLower = String(el.communication_topology).toLowerCase();
    if (topoLower.includes("all-to-all") || topoLower.includes("全连通") || topoLower.includes("扁平群聊")) {
      violations.push("[扩容律违规] elements.communication_topology 禁止全连通/扁平群聊（违反次二次方拓扑律）");
    }
  }
  if (!el.visibility_matrix || typeof el.visibility_matrix !== "object" || Object.keys(el.visibility_matrix).length === 0) {
    violations.push("[5要素缺失] elements.visibility_matrix（逐角色 Visible/Blind 可见性矩阵）不能为空");
  }
  if (!el.convergence_authority || !String(el.convergence_authority).trim()) {
    violations.push("[5要素缺失] elements.convergence_authority（汇聚与唯一落盘权声明）不能为空");
  }
  if (!el.temporal_dynamics || !String(el.temporal_dynamics).trim()) {
    violations.push("[5要素缺失] elements.temporal_dynamics（时间与止损动力学）不能为空");
  }

  // 4 Hard Legality Gates
  const g1 = custom.gate1_coordinate_transition || {};
  if (!g1.bottleneck || !g1.from_state || !g1.to_state || !g1.rollback_state) {
    violations.push("[门 1 不通过] gate1_coordinate_transition 必须完整声明 bottleneck / from_state / to_state / rollback_state");
  }

  const g2 = custom.gate2_invariants_binding || {};
  for (const k of [
    "oracle_alignment",
    "information_topology",
    "authority_separation",
    "human_interface",
    "bounded_exit",
  ]) {
    if (!g2[k] || !String(g2[k]).trim()) {
      violations.push(`[门 2 不通过] gate2_invariants_binding.${k} 不能为空（须全绑定 5 条底盘不变量）`);
    }
  }

  const g3 = custom.gate3_scaling_3_to_n_check || {};
  if (!g3.sub_quadratic_proof || !g3.anti_weak_link_firewall) {
    violations.push("[门 3 不通过] gate3_scaling_3_to_n_check 必须声明 sub_quadratic_proof（3→N 次二次方证明）与 anti_weak_link_firewall（防弱带偏强通道核查）");
  }

  const g4 = custom.gate4_backfire_and_guardrails || {};
  if (
    !Array.isArray(g4.second_order_backfires) ||
    g4.second_order_backfires.length === 0 ||
    !Array.isArray(g4.mandatory_guardrails) ||
    g4.mandatory_guardrails.length === 0
  ) {
    violations.push("[门 4 不通过] gate4_backfire_and_guardrails 必须预写非空的 second_order_backfires 数组与 mandatory_guardrails 数组（无二三阶风控的新范式一律禁止发车）");
  }

  return violations;
}

// ---------------------------------------------------------------------------
// Command: beat
// ---------------------------------------------------------------------------

function cmdBeat(flags) {
  const jsonMode = Boolean(flags.json);
  const spec = readSpecIfProvided(flags, jsonMode);
  const ws = resolveWorkspace(flags, spec, true);
  const anchorState = verifyLatestAnchor(ws, jsonMode);
  const catalog = loadCatalog();
  const mission = readJson(path.join(ws, "mission.json"));

  const intent = flags.intent || spec.intent;
  const oracles = parseList(flags.oracle || spec.oracle);
  const inferredHighestOracle =
    oracles.length > 0
      ? [...oracles].sort((a, b) => (ORACLE_RANK[b] || 0) - (ORACLE_RANK[a] || 0))[0]
      : undefined;
  const highestOracle = flags["highest-oracle"] || spec.highest_oracle || inferredHighestOracle;
  const coupling = flags.coupling || spec.coupling;
  const cost = flags.cost || spec.cost;
  const goalSummary = flags.goal || spec.goal || "";

  const violations = [];
  if (!VALID_INTENTS.has(intent)) violations.push(`无效 intent：${intent}（允许：explore / converge / falsify / unblock）`);
  if (oracles.length === 0 || oracles.some((o) => !VALID_ORACLES.has(o)))
    violations.push(`无效 oracle：${oracles.join(",")}（允许：objective / proxy / sovereign / delayed，可叠选）`);
  if (!VALID_ORACLES.has(highestOracle)) violations.push(`无效 highest_oracle：${highestOracle}`);
  if (!VALID_COUPLINGS.has(coupling)) violations.push(`无效 coupling：${coupling}（允许：low / medium / high）`);
  if (!VALID_COSTS.has(cost)) violations.push(`无效 cost：${cost}（允许：low / high-sunk / irreversible）`);

  // Validate optional extra_axes against Legitimate Dimension-Expansion Rule
  const extraAxes = spec.extra_axes || parseList(flags.extra).map((id) => ({ axis_id: id, builtin: true }));
  const BUILTIN_EXTRA_AXES = new Set(["latency_quota", "volatility", "privilege"]);
  for (const ax of extraAxes) {
    const id = typeof ax === "string" ? ax : ax.axis_id;
    if (!BUILTIN_EXTRA_AXES.has(id)) {
      if (!ax.independent_check || !ax.topology_impact) {
        violations.push(
          `自定义升维轴 ${id} 未通过合法升维判据：必须同时提供 independent_check（独立于基础4轴说明）与 topology_impact（如何实质改变多 Agent 拓扑）`
        );
      }
    }
  }

  if (violations.length > 0) {
    fail(2, "问题态坐标标定未通过校验", { violations }, jsonMode);
  }

  // Handle Track 1 (Core Patterns) vs Track 2 (Socket B Custom Pattern)
  let customPattern = spec.custom_pattern || null;
  if (flags["custom-pattern"]) {
    const cp = path.resolve(flags["custom-pattern"]);
    if (!fs.existsSync(cp)) fail(1, `找不到插口 B 新范式定义文件：${cp}`, {}, jsonMode);
    customPattern = readJson(cp);
  }

  let selectedPatterns = [];
  const warnings = [];
  const coords = { intent, oracle: oracles, highest_oracle: highestOracle, coupling, cost, extra_axes: extraAxes };
  const ranked = routePatterns(catalog, coords);

  if (customPattern) {
    const sbViolations = validateSocketB(customPattern);
    if (sbViolations.length > 0) {
      fail(2, "插口 B 开放范式未通过 5 要素 / 4 道准入审计门", { violations: sbViolations }, jsonMode);
    }
    customPattern.lifecycle = customPattern.lifecycle || "ad-hoc";
  }

  const explicitPatterns = parseList(flags.patterns || spec.patterns);
  if (explicitPatterns.length > 0) {
    for (const ref of explicitPatterns) {
      const p = findPattern(catalog, ref);
      if (!p) fail(1, `找不到指定的核心范式：${ref}`, {}, jsonMode);
      selectedPatterns.push(p);
    }
  } else if (!customPattern) {
    // Auto-select top routed pattern (and secondary if high score >= 95)
    selectedPatterns.push(ranked[0].pattern);
    if (ranked[1] && ranked[1].score >= 95) {
      selectedPatterns.push(ranked[1].pattern);
    }
  }

  // Structural advisories (not silent!)
  const selectedIds = new Set(selectedPatterns.map((p) => p.id));
  if (coupling === "high" && intent === "converge" && selectedIds.has("05-contract-fork-join") && !selectedIds.has("06-single-integrator-hub")) {
    warnings.push(
      "高耦合整体通感（coupling=high）下单独选用 #05 契约分片极易拼出缝合怪！除非明确仅对外围可分拆子部件分片，否则应改用 #06 单一统稿主干 + 外围正交协同。"
    );
  }
  if (
    mission.current_beat === 0 &&
    (cost === "high-sunk" || cost === "irreversible") &&
    (oracles.includes("sovereign") || oracles.includes("delayed")) &&
    !selectedIds.has("01-vertical-probe") &&
    !selectedIds.has("02-blind-divergence") &&
    !selectedIds.has("11-multi-order-premortem")
  ) {
    warnings.push(
      "第 1 拍即处于高沉没/不可逆 + 人类主权/延迟外部反馈坐标，强烈建议先打 #01 最小闭环探针 或 #02 盲态低成本方向样本过门，再铺开大规模并行。"
    );
  }

  const beatNumber = mission.current_beat + 1;
  const beatId = `beat-${pad2(beatNumber)}`;
  const beatRecord = {
    beat_number: beatNumber,
    beat_id: beatId,
    created_at: nowIso(),
    anchor_version: anchorState.latest.version,
    goal_summary: goalSummary,
    coordinates: coords,
    track: customPattern ? (selectedPatterns.length ? "hybrid-core+socket-b" : "socket-b") : "core",
    selected_patterns: selectedPatterns.map((p) => p.id),
    custom_pattern: customPattern,
    warnings,
    dispatches: [],
    observations: [],
  };

  writeJson(path.join(ws, "beats", `${beatId}.json`), beatRecord);

  // Build readable beat dossier pulling exact backfire guardrails on demand
  const dossierLines = [
    `# OODA 拍次工作简报：${beatId}`,
    "",
    `- **创建时间**：${beatRecord.created_at}`,
    `- **锁定锚点**：anchor/v${anchorState.latest.version}.md`,
    `- **本拍目标**：${goalSummary || "(见坐标与派单声明)"}`,
    `- **问题态坐标**：\`intent=${intent}\` · \`oracle=${oracles.join("+")} (最高=${highestOracle})\` · \`coupling=${coupling}\` · \`cost=${cost}\`${extraAxes.length ? ` · \`extra=${extraAxes.map((x) => x.axis_id || x).join("+")}\`` : ""}`,
    `- **编排轨道**：${beatRecord.track}`,
    "",
  ];

  if (warnings.length > 0) {
    dossierLines.push("## 结构预警", "");
    for (const w of warnings) dossierLines.push(`- [预警] ${w}`);
    dossierLines.push("");
  }

  if (selectedPatterns.length > 0) {
    dossierLines.push("## 本拍装填核心范式与强制二/三阶护栏", "");
    for (const p of selectedPatterns) {
      dossierLines.push(`### [${pad2(p.number)}] ${p.name_zh}（${p.name_en}）`);
      dossierLines.push(`- 专克瓶颈：${p.bottleneck}`);
      dossierLines.push(`- 完整实战卡：\`${path.join(SKILL_ROOT, p.playbook)}\``);
      for (const b of p.backfire_summary) dossierLines.push(`- ${b}`);
      dossierLines.push("");
    }
  }

  if (customPattern) {
    dossierLines.push(`## 本拍插口 B 合法准入新范式：${customPattern.name}（${customPattern.lifecycle}）`, "");
    dossierLines.push(`- 专克瓶颈：${customPattern.gate1_coordinate_transition.bottleneck}`);
    dossierLines.push(`- 态迁移：${customPattern.gate1_coordinate_transition.from_state} → ${customPattern.gate1_coordinate_transition.to_state}（回弹：${customPattern.gate1_coordinate_transition.rollback_state}）`);
    dossierLines.push(`- 分工切分轴：${customPattern.elements.partition_axis}`);
    dossierLines.push(`- 通信拓扑：${customPattern.elements.communication_topology}`);
    dossierLines.push(`- 二/三阶反噬：${customPattern.gate4_backfire_and_guardrails.second_order_backfires.join("；")}`);
    dossierLines.push(`- 必配护栏：${customPattern.gate4_backfire_and_guardrails.mandatory_guardrails.join("；")}`);
    dossierLines.push("");
  }

  const dossierPath = path.join(ws, "beats", `${beatId}-DOSSIER.md`);
  fs.writeFileSync(dossierPath, dossierLines.join("\n"), "utf8");

  mission.current_beat = beatNumber;
  mission.latest_coordinates = coords;
  writeJson(path.join(ws, "mission.json"), mission);

  const human = [
    `[已开启 ${beatId}] 锚点 v${anchorState.latest.version} 校验完整`,
    `  坐标：intent=${intent} · oracle=${oracles.join("+")}(最高=${highestOracle}) · coupling=${coupling} · cost=${cost}`,
    `  选定范式：${selectedPatterns.map((p) => `[${pad2(p.number)}]${p.name_zh}`).join(" + ") || "(无核心范式)"}${customPattern ? ` + [插口B]${customPattern.name}(已过4门)` : ""}`,
    ...warnings.map((w) => `  [预警] ${w}`),
    `  本拍护栏简报：${dossierPath}`,
    `  下一步：准备本拍 5 项不变量接线与逐角色派单声明，执行 dispatch 编译物理隔离派单包。`,
  ].join("\n");

  emit({ ok: true, beat: beatRecord, dossier_path: dossierPath, _human: human }, jsonMode);
}

// ---------------------------------------------------------------------------
// Command: dispatch (Compile Isolated PACKET.md + Hard Invariant Lints + Firewalls)
// ---------------------------------------------------------------------------

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function expandHomePath(p) {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) {
    return path.join(os.homedir(), p.slice(2));
  }
  return p;
}

function toWorkspaceRelative(ws, absPath) {
  const rel = path.relative(ws, absPath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.replace(/\\/g, "/");
}

function resolveVisibleEntry(ws, rawEntry, anchorState, roleId) {
  const entry = String(rawEntry ?? "").trim();
  if (!entry) {
    return { ok: false, error: `[Visible 无效项] 角色 ${roleId} 的 visible 包含空条目` };
  }

  // 1. Anchor partition tokens: anchor:latest | anchor:v<N>[.md]
  if (entry === "anchor:latest") {
    return {
      ok: true,
      kind: "path",
      raw: entry,
      label: `anchor/${anchorState.latest.file}（不可变最新锚点）`,
      path: anchorState.filePath,
      ws_rel: `anchor/${anchorState.latest.file}`,
      embed_anchor: true,
      is_latest_anchor: true,
    };
  }
  const anchorVerMatch = /^anchor:v(\d+)(?:\.md)?$/i.exec(entry);
  if (anchorVerMatch) {
    const verNum = Number(anchorVerMatch[1]);
    const rec = (anchorState.manifest.versions || []).find((v) => v.version === verNum);
    if (!rec) {
      return {
        ok: false,
        error: `[Visible 锚点不存在] 角色 ${roleId} 请求的 "${entry}" 不存在（当前锚点版本：v1..v${anchorState.latest.version}）`,
      };
    }
    const fp = path.join(ws, "anchor", rec.file);
    if (!fs.existsSync(fp)) {
      return {
        ok: false,
        error: `[Visible 锚点缺失] 锚点文件丢失：${fp}`,
      };
    }
    const actualHash = sha256(fs.readFileSync(fp, "utf8"));
    if (actualHash !== rec.sha256) {
      return {
        ok: false,
        error: `[不变量 2 · 历史锚点篡改] 锚点 ${rec.file} SHA-256 校验失败（期望 ${rec.sha256.slice(0, 16)}...，实际 ${actualHash.slice(0, 16)}...）`,
      };
    }
    const isLatest = rec.version === anchorState.latest.version;
    return {
      ok: true,
      kind: "path",
      raw: entry,
      label: isLatest
        ? `anchor/${rec.file}（不可变最新锚点）`
        : `anchor/${rec.file}（历史不可变锚点 v${rec.version}）`,
      path: fp,
      ws_rel: `anchor/${rec.file}`,
      embed_anchor: isLatest,
      is_latest_anchor: isLatest,
    };
  }
  if (/^anchor:/i.test(entry)) {
    return {
      ok: false,
      error: `[Visible 锚点语法错误] 角色 ${roleId} 的 "${entry}" 无法识别（支持 anchor:latest 或 anchor:v<编号>）`,
    };
  }

  // 2. Partition shorthand tokens: evidence:all | evidence:<rel> | authority:all | authority:<rel> | proposals:<rel>
  const zoneMatch = /^(evidence|authority|proposals):(.*)$/i.exec(entry);
  if (zoneMatch) {
    const zone = zoneMatch[1].toLowerCase();
    const sub = zoneMatch[2].trim();
    const zoneDir = path.join(ws, zone);

    if ((zone === "evidence" || zone === "authority") && sub.toLowerCase() === "all") {
      if (!fs.existsSync(zoneDir)) {
        return {
          ok: false,
          error: `[Visible 分区缺失] 角色 ${roleId} 引用的工作区分区不存在：${zoneDir}`,
        };
      }
      return {
        ok: true,
        kind: "path",
        raw: entry,
        label:
          zone === "evidence"
            ? "evidence/（已证实一手事实区）"
            : "authority/（唯一权威态区）",
        path: zoneDir,
        ws_rel: zone,
      };
    }

    if (zone === "proposals" && sub.toLowerCase() === "all") {
      return {
        ok: false,
        error: `[不变量 2 · 提案区越权] 角色 ${roleId} 禁止使用 "proposals:all"（请精确指定具体提案文件，防止未过门提案污染或盲态泄露）`,
      };
    }

    if (!sub) {
      return {
        ok: false,
        error: `[Visible 分区语法错误] 角色 ${roleId} 的 "${entry}" 缺少目标文件或子路径`,
      };
    }

    const target = path.resolve(zoneDir, sub);
    const relFromZone = path.relative(zoneDir, target);
    if (relFromZone.startsWith("..") || path.isAbsolute(relFromZone)) {
      return {
        ok: false,
        error: `[Visible 路径越界] 角色 ${roleId} 的 "${entry}" 越出 ${zone}/ 目录边界`,
      };
    }
    if (!fs.existsSync(target)) {
      return {
        ok: false,
        error: `[Visible 分区文件不存在] 角色 ${roleId} 引用的 "${entry}" 不存在（解析路径：${target}）`,
      };
    }
    const cleanRel = relFromZone.replace(/\\/g, "/");
    return {
      ok: true,
      kind: "path",
      raw: entry,
      label: `${zone}/${cleanRel}`,
      path: target,
      ws_rel: `${zone}/${cleanRel}`,
    };
  }

  // 3. Inline conceptual/external read-only scope: scope:<description>
  const scopeMatch = /^scope:(.*)$/i.exec(entry);
  if (scopeMatch) {
    const desc = scopeMatch[1].trim();
    if (!desc) {
      return {
        ok: false,
        error: `[Visible 范围为空] 角色 ${roleId} 的 "scope:" 后缺少只读范围说明`,
      };
    }
    return {
      ok: true,
      kind: "scope",
      raw: entry,
      label: desc,
    };
  }

  // 4. External read-only URL: http://... or https://...
  if (/^https?:\/\//i.test(entry)) {
    try {
      const parsed = new URL(entry);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return {
          ok: true,
          kind: "url",
          raw: entry,
          label: entry,
          url: entry,
        };
      }
    } catch {
      return {
        ok: false,
        error: `[Visible URL 无效] 角色 ${roleId} 的 "${entry}" 不是合法的 HTTP(S) URL`,
      };
    }
  }

  // 5. Reject unrecognized multi-char scheme tokens cleanly (do not confuse with Windows drive letter like C:\)
  const unknownScheme = /^([a-zA-Z][a-zA-Z0-9_-]+):/.exec(entry);
  if (unknownScheme) {
    return {
      ok: false,
      error: `[Visible 未知前缀] 角色 ${roleId} 的 "${entry}" 使用了未支持前缀 "${unknownScheme[1]}:"（支持 anchor: / evidence: / authority: / proposals: / scope: / http(s)://，或真实本地路径；非文件只读范围请放入 visible_scopes）`,
    };
  }

  // 6. Concrete local filesystem path (absolute, ~/ home-relative, or workspace-relative)
  const expanded = expandHomePath(entry);
  const abs = path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(ws, expanded);
  if (!fs.existsSync(abs)) {
    return {
      ok: false,
      error: `[Visible 路径不存在] 角色 ${roleId} 的 visible 项 "${entry}" 在磁盘上不存在（已按 ${abs} 核查）。若它属于外部/非文件只读范围（如公开文档、网页、CLI 帮助），请放入 visible_scopes（或加 "scope:" 前缀）；若它是本地文件/目录，请核对真实路径或使用 evidence:<文件> / authority:<文件> / anchor:v<编号>。`,
    };
  }

  const wsRel = toWorkspaceRelative(ws, abs);
  const isLatestAnchor = normalizeForCompare(abs) === normalizeForCompare(anchorState.filePath);
  return {
    ok: true,
    kind: "path",
    raw: entry,
    label: isLatestAnchor ? `anchor/${anchorState.latest.file}（不可变最新锚点）` : entry,
    path: abs,
    ws_rel: wsRel,
    embed_anchor: isLatestAnchor,
    is_latest_anchor: isLatestAnchor,
  };
}

function buildOutputContract(roleType) {
  const common = [
    "1. **强制双栏分立（不变量 1）**：严禁把未验证推论混进硬事实，输出必须显式分两栏：",
    "   - `## [已由外化判据证实]`（列明具体检验方式、可复核一手来源或客观观测结果）",
    "   - `## [推论、建议与待裁决]`（列明你的判断、开放假设与需要主控/人类确认的点）",
    "2. **临时妥协显式暴露**：凡因条件受限拟引入任何权宜之计或折中，必须用行内标记 `[临时妥协: 原因=... | 退出条件=...]` 单独标出，严禁包装成既定设计。",
  ];

  if (roleType === "clean-room-audit") {
    common.push(
      "3. **洁净室审计三级缺陷强制分级（范式 #10）**：每一条发现必须附带具体位置与一手证据，并严格归入以下三类之一：",
      "   - `[硬性客观缺陷]`（事实错、逻辑硬伤、违背刚性底线 —— 阻断过门）",
      "   - `[疑似锚点偏离 / 擅自增删 / 未授权妥协]`（与原始锚点不一致或私自加戏 —— 须核对人意）",
      "   - `[主观权衡建议]`（风格/品味层面可选优化 —— 仅供参考，不得阻断过门）"
    );
  } else if (roleType === "red-team") {
    common.push(
      "3. **事前验尸三阶倒推与禁止裸抛焦虑（范式 #11）**：仅列 **Top 3~5 最高致命度死因**，每条必须同时写清：",
      "   - 一阶直接死因 / 二阶传导污染 / 三阶锁死与退出代价",
      "   - `[可观测早期预警信号]` + `[最低成本前置缓解护栏或明确退出阈值]`（缺项视为无效退回）"
    );
  } else if (roleType === "satellite") {
    common.push(
      "3. **卫星轨结构化增量格式（范式 #06）**：禁止输出长篇散文点评，全部压缩为逐条增量：`[位置] | [可复核证据] | [严重级：硬伤/偏离/建议] | [聚焦修改建议]`。"
    );
  }

  return common.join("\n");
}

function cmdDispatch(flags) {
  const jsonMode = Boolean(flags.json);
  const spec = readSpecIfProvided(flags, jsonMode);
  const ws = resolveWorkspace(flags, spec, true);
  const anchorState = verifyLatestAnchor(ws, jsonMode);
  const mission = readJson(path.join(ws, "mission.json"));
  const roster = readJson(path.join(ws, "roster.json"));

  const beatNum = Number(flags.beat || spec.beat || mission.current_beat);
  if (!beatNum || beatNum < 1) {
    fail(1, "尚未开启任何 OODA 拍次，请先运行 beat", {}, jsonMode);
  }
  const beatId = `beat-${pad2(beatNum)}`;
  const beatPath = path.join(ws, "beats", `${beatId}.json`);
  if (!fs.existsSync(beatPath)) {
    fail(1, `找不到拍次记录：${beatPath}`, {}, jsonMode);
  }
  const beat = readJson(beatPath);

  const wiring = spec.wiring || {};
  const roles = spec.roles || [];
  const overrideReason = flags["override-reason"] || spec.override_reason || "";

  // --- HARD INVARIANT LINTS (Exit 2: NEVER overridable!) ---
  const hardViolations = [];

  for (const field of ["oracle_plan", "commit_owner", "human_escalation_trigger", "stop_condition"]) {
    if (!wiring[field] || !String(wiring[field]).trim()) {
      hardViolations.push(`[不变量接线缺失] wiring.${field} 为必填项（5 条不变量强制接线缺一不可）`);
    }
  }

  if (!Array.isArray(roles) || roles.length === 0) {
    hardViolations.push("roles 数组不能为空（请至少声明 1 个派单角色）");
  }

  const commitRoles = roles.filter((r) => r.role_type === "integrator-commit");
  if (commitRoles.length > 1) {
    hardViolations.push(
      `[单一落盘律硬违规] 同拍禁止出现多个 integrator-commit 角色（当前检测到 ${commitRoles.map((r) => r.role_id).join(", ")}）`
    );
  }

  const seenRoleIds = new Set();
  const resolvedByRole = new Map();

  for (const r of roles) {
    if (!r.role_id || !/^[a-zA-Z0-9._-]+$/.test(r.role_id)) {
      hardViolations.push(`非法 role_id：${r.role_id}`);
      continue;
    }
    if (seenRoleIds.has(r.role_id)) {
      hardViolations.push(`重复的 role_id：${r.role_id}`);
    }
    seenRoleIds.add(r.role_id);

    if (!r.worker_id) hardViolations.push(`角色 ${r.role_id} 缺少 worker_id`);
    if (!VALID_ROLE_TYPES.has(r.role_type)) {
      hardViolations.push(`角色 ${r.role_id} 的 role_type 无效：${r.role_type}`);
    }
    if (!r.mission || !String(r.mission).trim()) {
      hardViolations.push(`角色 ${r.role_id} 缺少明确任务指令 mission`);
    }

    if (r.visible !== undefined && !Array.isArray(r.visible)) {
      hardViolations.push(`角色 ${r.role_id} 的 visible 必须为字符串数组`);
    }
    if (r.visible_scopes !== undefined && !Array.isArray(r.visible_scopes)) {
      hardViolations.push(`角色 ${r.role_id} 的 visible_scopes 必须为字符串数组`);
    }

    const vis = Array.isArray(r.visible) ? r.visible : [];
    const rawScopes = Array.isArray(r.visible_scopes) ? r.visible_scopes : [];
    const blind = Array.isArray(r.blind) ? r.blind : [];

    if (blind.length === 0) {
      hardViolations.push(
        `[不变量 2 违规] 角色 ${r.role_id} 必须显式声明 blind（强制屏蔽清单，即使为“屏蔽同拍其余未过门提案”）`
      );
    }

    const resolvedItems = [];
    const failedRawEntries = [];
    for (const entry of vis) {
      const res = resolveVisibleEntry(ws, entry, anchorState, r.role_id);
      if (!res.ok) {
        hardViolations.push(res.error);
        const trimmed = String(entry ?? "").trim();
        if (trimmed) failedRawEntries.push(trimmed);
      } else {
        resolvedItems.push(res);
      }
    }
    for (const s of rawScopes) {
      const desc = String(s ?? "").trim();
      if (!desc) {
        hardViolations.push(`[Visible Scopes 无效项] 角色 ${r.role_id} 的 visible_scopes 包含空条目`);
      } else {
        resolvedItems.push({ ok: true, kind: "scope", raw: desc, label: desc });
      }
    }
    resolvedByRole.set(r.role_id, resolvedItems);

    const hasLatestAnchor = resolvedItems.some((item) => item.is_latest_anchor);
    if (ANCHOR_REQUIRED_ROLES.has(r.role_type) && !hasLatestAnchor) {
      hardViolations.push(
        `[不变量 2 · 原始锚点直连违规] 角色 ${r.role_id} (${r.role_type}) 的 visible 必须包含 "anchor:latest"（或指向最新锚点 anchor/v${anchorState.latest.version}.md）`
      );
    }

    // Build inspection targets per resolved item AND failed raw entries (so missing-path errors never mask isolation violations)
    const inspectionTargets = [
      ...resolvedItems.map((item) => {
        const probes = [item.raw || item.label || ""];
        if (item.ws_rel) probes.push(item.ws_rel);
        else if (item.path) probes.push(path.basename(item.path));
        return { raw: item.raw || item.label, probes };
      }),
      ...failedRawEntries.map((raw) => ({ raw, probes: [raw] })),
    ];

    // Check Clean-Room & Cold-Start trace leakage (applies to BOTH visible paths and visible_scopes)
    if (TRACE_FORBIDDEN_ROLES.has(r.role_type)) {
      for (const { raw, probes } of inspectionTargets) {
        const hitTrace = probes.some((p) => {
          const low = String(p).toLowerCase();
          return TRACE_SUSPECT_TOKENS.some((tok) => low.includes(tok));
        });
        if (hitTrace) {
          hardViolations.push(
            `[洁净室/冷启动硬隔离违规] 角色 ${r.role_id} (${r.role_type}) 严禁读取推理史/中间总结/旧派单：${raw}`
          );
        }
        const hitProposals = probes.some((p) => {
          const norm = String(p).replace(/\\/g, "/").toLowerCase();
          return (
            norm === "proposals" ||
            norm.startsWith("proposals/") ||
            norm.includes("/proposals/") ||
            norm.startsWith("proposals:")
          );
        });
        if (r.role_type === "cold-start" && hitProposals) {
          hardViolations.push(
            `[冷启动防锚定硬违规] 角色 ${r.role_id} (cold-start) 严禁读取失败提案路径 ${raw}，请只传剥离推理史后的最小客观僵局事实`
          );
        }
      }
    }

    // Check Blind Sibling Isolation (applies to BOTH visible paths and visible_scopes)
    if (BLIND_SIBLING_ROLES.has(r.role_type)) {
      const siblingPrefix = `proposals/${beatId}/`.toLowerCase();
      const siblingDir = `proposals/${beatId}`.toLowerCase();
      const siblingTokenPrefix = `proposals:${beatId}/`.toLowerCase();
      for (const { raw, probes } of inspectionTargets) {
        const hitSibling = probes.some((p) => {
          const norm = String(p).replace(/\\/g, "/").toLowerCase();
          return (
            norm === siblingDir ||
            norm.includes(siblingPrefix) ||
            norm.endsWith(`/${siblingDir}`) ||
            norm.startsWith(siblingTokenPrefix) ||
            norm === `proposals:${beatId}`.toLowerCase()
          );
        });
        if (hitSibling) {
          hardViolations.push(
            `[盲态硬隔离违规] 角色 ${r.role_id} (${r.role_type}) 严禁在 visible 中读取同拍其他分支提案：${raw}`
          );
        }
      }
    }

    // Check benched worker
    const wRec = roster.workers[r.worker_id];
    if (wRec && wRec.status === "benched") {
      hardViolations.push(
        `[退场节点禁派] 执行体 ${r.worker_id} 当前处于 benched（本轮已退场）状态，禁止继续派单`
      );
    }
  }

  if (hardViolations.length > 0) {
    fail(2, "派单未通过底盘不变量硬门禁，已拒绝编译派单包", { violations: hardViolations }, jsonMode);
  }

  // --- POLICY-LEVEL FIREWALL CHECKS (Exit 3: Fix topology OR explicit --override-reason) ---
  const firewallBlocks = [];
  for (const r of roles) {
    // Auto-register unseen worker as probation
    if (!roster.workers[r.worker_id]) {
      roster.workers[r.worker_id] = {
        id: r.worker_id,
        kind: "agent",
        native_modalities: ["text"],
        status: "probation",
        notes: "auto-registered at dispatch",
        telemetry: {
          beats_participated: 0,
          stalls: 0,
          adherence_avg: null,
          falsification_avg: null,
          divergence_avg: null,
          stability_avg: null,
          history: [],
        },
      };
    }
    const wRec = roster.workers[r.worker_id];
    if (
      (r.role_type === "integrator-commit" || r.role_type === "upstream-serial") &&
      (wRec.status === "probation" || wRec.status === "degraded")
    ) {
      firewallBlocks.push(
        `[防弱带偏强 · 防火墙 1] 执行体 ${r.worker_id} 当前状态为 ${wRec.status}（尚未经实证稳健或已降权），禁止直接担任 ${r.role_type}（唯一落盘口或无门禁串行上游）`
      );
    }
  }

  if (firewallBlocks.length > 0 && !overrideReason) {
    fail(
      3,
      "触发防「弱带偏强」防火墙阻断",
      {
        violations: firewallBlocks,
        hint: "请改派 active 稳健执行体担任落盘/串行上游，并将 probation/degraded 节点改置并行提案区/外围卫星位；若人类有意识显式授权放行，请附带 --override-reason \"<理由>\" 留痕放行。",
      },
      jsonMode
    );
  }

  if (firewallBlocks.length > 0 && overrideReason) {
    mission.override_log.push({
      at: nowIso(),
      beat_id: beatId,
      firewalls: firewallBlocks,
      reason: overrideReason,
    });
    writeJson(path.join(ws, "mission.json"), mission);
  }

  writeJson(path.join(ws, "roster.json"), {
    updated_at: nowIso(),
    workers: roster.workers,
  });

  // --- MATERIALIZE ISOLATED DISPATCH PACKETS ---
  const compiled = [];
  for (const r of roles) {
    const dispatchDir = path.join(ws, "dispatches", beatId, r.role_id);
    const proposalDir = path.join(ws, "proposals", beatId, r.role_id);
    ensureDir(dispatchDir);
    ensureDir(proposalDir);

    const packetPath = path.join(dispatchDir, "PACKET.md");
    const outputPath = path.join(proposalDir, "OUTPUT.md");

    const resolvedVisible = resolvedByRole.get(r.role_id) || [];
    const visiblePaths = resolvedVisible.filter((x) => x.kind === "path");
    const visibleUrls = resolvedVisible.filter((x) => x.kind === "url");
    const visibleScopes = resolvedVisible.filter((x) => x.kind === "scope");
    const embedAnchor = visiblePaths.some((x) => x.embed_anchor);

    const visiblePathLines =
      visiblePaths.length > 0
        ? visiblePaths.map((x) =>
            path.isAbsolute(x.label) && normalizeForCompare(x.label) === normalizeForCompare(x.path)
              ? `- \`${x.path}\``
              : `- ${x.label} → \`${x.path}\``
          )
        : ["- （无本地文件白名单）"];

    const visibleScopeSection =
      visibleUrls.length > 0 || visibleScopes.length > 0
        ? [
            "",
            "### 允许访问的外部 / 非文件只读范围（Visible Scopes）",
            ...visibleUrls.map((x) => `- [外部URL] ${x.url}`),
            ...visibleScopes.map((x) => `- [只读范围] ${x.label}`),
          ]
        : [];

    const packetLines = [
      `# 隔离派单包（${beatId} / ${r.role_id}）`,
      "",
      `- **指派执行体**：\`${r.worker_id}\``,
      `- **角色类型**：\`${r.role_type}\``,
      `- **任务工作区**：\`${ws}\``,
      `- **当前问题态坐标**：\`intent=${beat.coordinates.intent}\` · \`oracle=${beat.coordinates.oracle.join("+")}\` · \`coupling=${beat.coordinates.coupling}\` · \`cost=${beat.coordinates.cost}\``,
      `- **唯一输出落盘路径**：\`${outputPath}\``,
      "",
      "---",
      "",
      "## 一、严格信息边界（不变量 2 · 强制遵守）",
      "",
      "### 允许读取的本地材料（Visible Paths · 编译期已核验存在）",
      ...visiblePathLines,
      ...visibleScopeSection,
      "",
      "### 绝对禁止读取黑名单（Blind）",
      ...(r.blind || []).map((b) => `- [禁止] ${b}`),
      "- [禁止] 严禁读取上述 Visible（本地材料与只读范围）之外的任何其他执行体提案、聊天记录、中间总结或未授权目录。",
      "",
      "---",
      "",
      "## 二、本角色专属使命",
      "",
      r.mission,
      "",
      "---",
      "",
      "## 三、五项不变量接线与止损条件",
      "",
      `- **本拍验证与判据安排**：${wiring.oracle_plan}`,
      `- **唯一权威态落盘口**：${wiring.commit_owner}（非落盘口严禁直接写入 authority/）`,
      `- **人类升级触发条件**：${wiring.human_escalation_trigger}`,
      `- **本拍停止 / 熔断条件**：${wiring.stop_condition}${wiring.timeout_minutes ? `（软/硬时间盒：${wiring.timeout_minutes} 分钟）` : ""}`,
      "",
      "---",
      "",
      "## 四、强制输出结构契约",
      "",
      buildOutputContract(r.role_type),
      ...(r.extra_output_rules ? ["", r.extra_output_rules] : []),
      "",
    ];

    if (embedAnchor) {
      packetLines.push(
        "---",
        "",
        `## 附录：原字锁定用户锚点（anchor/v${anchorState.latest.version}.md，只读不可改写）`,
        "",
        anchorState.content.trim(),
        ""
      );
    }

    fs.writeFileSync(packetPath, packetLines.join("\n"), "utf8");

    const handoffLine = `请严格仅阅读 ${packetPath} 并严守其中 Visible/Blind 隔离边界，将结果按强制输出契约完整写入 ${outputPath}（禁止读取边界外的任何过程文件）。`;

    const dispatchMeta = {
      role_id: r.role_id,
      worker_id: r.worker_id,
      role_type: r.role_type,
      packet_path: packetPath,
      output_path: outputPath,
      visible_paths: visiblePaths.map((x) => x.path),
      visible_scopes: [...visibleUrls.map((x) => x.url), ...visibleScopes.map((x) => x.label)],
      handoff_pointer: handoffLine,
      compiled_at: nowIso(),
    };
    compiled.push(dispatchMeta);
  }

  beat.wiring = wiring;
  beat.dispatches = compiled;
  writeJson(beatPath, beat);

  const humanLines = [
    `[派单包编译通过 · ${beatId}] 5 条不变量门禁全部通过${overrideReason ? `（已留痕放行防火墙：${overrideReason}）` : ""}`,
    "",
    "=== 逐角色单行派发指针（直接投递至对应独立执行会话即可）===",
  ];
  for (const c of compiled) {
    humanLines.push(`  • [${c.role_id} → ${c.worker_id} (${c.role_type})]`);
    humanLines.push(`    ${c.handoff_pointer}`);
  }
  humanLines.push("\n待各路落盘后，运行 observe 回收查验并滚动更新动态遥测账本。");

  emit({ ok: true, beat_id: beatId, dispatches: compiled, override_used: Boolean(overrideReason), _human: humanLines.join("\n") }, jsonMode);
}

// ---------------------------------------------------------------------------
// Command: observe (Check Landed Proposals + Contract Lint + Dynamic Roster Telemetry)
// ---------------------------------------------------------------------------

function computeStatusFromTelemetry(t) {
  if (t.stalls >= 2) return "benched";
  const adh = t.adherence_avg;
  const fal = t.falsification_avg;
  const div = t.divergence_avg;
  const stb = t.stability_avg;

  if ((adh !== null && adh <= 2.0) || (stb !== null && stb <= 2.0)) {
    return t.beats_participated >= 2 ? "benched" : "degraded";
  }
  if (t.stalls >= 1 && stb !== null && stb < 3.0) return "degraded";

  if (adh !== null && adh >= 3.8 && (stb === null || stb >= 3.5)) {
    return "active";
  }
  if ((fal !== null && fal >= 4.0) || (div !== null && div >= 4.0)) {
    return "specialist";
  }
  return "probation";
}

function rollingAvg(history, key) {
  const vals = history.map((h) => h[key]).filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (vals.length === 0) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return Number((sum / vals.length).toFixed(2));
}

function cmdObserve(flags) {
  const jsonMode = Boolean(flags.json);
  const spec = readSpecIfProvided(flags, jsonMode);
  const ws = resolveWorkspace(flags, spec, true);
  verifyLatestAnchor(ws, jsonMode);
  const mission = readJson(path.join(ws, "mission.json"));
  const roster = readJson(path.join(ws, "roster.json"));

  const beatNum = Number(flags.beat || spec.beat || mission.current_beat);
  const beatId = `beat-${pad2(beatNum)}`;
  const beatPath = path.join(ws, "beats", `${beatId}.json`);
  if (!fs.existsSync(beatPath)) fail(1, `找不到拍次记录：${beatPath}`, {}, jsonMode);
  const beat = readJson(beatPath);

  const report = [];
  const circuitBreakerAlerts = [];

  for (const d of beat.dispatches || []) {
    const exists = fs.existsSync(d.output_path);
    if (!exists) {
      report.push({
        role_id: d.role_id,
        worker_id: d.worker_id,
        role_type: d.role_type,
        status: "PENDING",
        output_path: d.output_path,
      });
      continue;
    }

    const text = fs.readFileSync(d.output_path, "utf8");
    const size = Buffer.byteLength(text, "utf8");
    const hasVerifiedCol = text.includes("[已由外化判据证实]");
    const hasInferenceCol = text.includes("[推论、建议与待裁决]");
    const workarounds = text.match(/\[临时妥协[^\]]*\]/g) || [];
    const contractWarnings = [];

    if (!hasVerifiedCol || !hasInferenceCol) {
      contractWarnings.push("缺少强制双栏分立标记（[已由外化判据证实] / [推论、建议与待裁决]）");
    }
    if (d.role_type === "clean-room-audit") {
      const hasAnyTier =
        text.includes("[硬性客观缺陷]") ||
        text.includes("[疑似锚点偏离") ||
        text.includes("[主观权衡建议]");
      if (!hasAnyTier) {
        contractWarnings.push("洁净室审计输出缺少三级缺陷分类标签");
      }
    }
    if (d.role_type === "red-team") {
      if (!text.includes("预警信号") && !text.includes("退出阈值") && !text.includes("缓解")) {
        contractWarnings.push("红队事前验尸缺少可观测预警信号或缓解护栏/退出阈值（疑似裸抛焦虑）");
      }
    }
    if (workarounds.length > 0) {
      circuitBreakerAlerts.push(
        `角色 ${d.role_id} (${d.worker_id}) 披露了 ${workarounds.length} 处临时妥协：${workarounds.join(" | ")} —— 建议触发 #04 冷启动会诊或由 gate decide 交人类单点裁决！`
      );
    }

    report.push({
      role_id: d.role_id,
      worker_id: d.worker_id,
      role_type: d.role_type,
      status: "LANDED",
      bytes: size,
      output_path: d.output_path,
      workarounds,
      contract_warnings: contractWarnings,
    });
  }

  // Optional telemetry ingestion (supports array in spec.telemetry or single worker via CLI flags)
  const telemetryUpdates = [];
  const rawTelemetry = Array.isArray(spec.telemetry)
    ? spec.telemetry
    : flags.worker
      ? [
          {
            worker_id: flags.worker,
            adherence: flags.adherence !== undefined ? Number(flags.adherence) : undefined,
            falsification: flags.falsification !== undefined ? Number(flags.falsification) : undefined,
            divergence: flags.divergence !== undefined ? Number(flags.divergence) : undefined,
            stability: flags.stability !== undefined ? Number(flags.stability) : undefined,
            stall: Boolean(flags.stall),
            note: flags.note || "",
          },
        ]
      : [];

  for (const item of rawTelemetry) {
    const wid = item.worker_id;
    if (!wid) continue;
    if (!roster.workers[wid]) {
      roster.workers[wid] = {
        id: wid,
        kind: "agent",
        native_modalities: ["text"],
        status: "probation",
        notes: "",
        telemetry: {
          beats_participated: 0,
          stalls: 0,
          adherence_avg: null,
          falsification_avg: null,
          divergence_avg: null,
          stability_avg: null,
          history: [],
        },
      };
    }
    const w = roster.workers[wid];
    const t = w.telemetry;
    const prevStatus = w.status;
    t.beats_participated += 1;
    if (item.stall) t.stalls += 1;
    t.history.push({
      beat_id: beatId,
      at: nowIso(),
      adherence: item.adherence ?? null,
      falsification: item.falsification ?? null,
      divergence: item.divergence ?? null,
      stability: item.stability ?? null,
      stall: Boolean(item.stall),
      note: item.note || "",
    });
    t.adherence_avg = rollingAvg(t.history, "adherence");
    t.falsification_avg = rollingAvg(t.history, "falsification");
    t.divergence_avg = rollingAvg(t.history, "divergence");
    t.stability_avg = rollingAvg(t.history, "stability");

    w.status = item.force_status || computeStatusFromTelemetry(t);
    telemetryUpdates.push({ worker_id: wid, prev_status: prevStatus, new_status: w.status, telemetry: t });

    if (w.status === "degraded" || w.status === "benched") {
      circuitBreakerAlerts.push(
        `执行体 ${wid} 遥测状态变为 ${w.status}（stalls=${t.stalls}, adherence=${t.adherence_avg}, stability=${t.stability_avg}）—— 下一拍应降权换位或移出阵容！`
      );
    }
  }

  if (telemetryUpdates.length > 0) {
    roster.updated_at = nowIso();
    writeJson(path.join(ws, "roster.json"), roster);
  }

  beat.observations.push({
    at: nowIso(),
    summary: report,
    telemetry_updates: telemetryUpdates,
    alerts: circuitBreakerAlerts,
  });
  writeJson(beatPath, beat);

  const humanLines = [`=== 回收观测报告：${beatId} ===`];
  for (const r of report) {
    if (r.status === "PENDING") {
      humanLines.push(`  [待落盘] ${r.role_id} (${r.worker_id}) → ${r.output_path}`);
    } else {
      humanLines.push(`  [已落盘] ${r.role_id} (${r.worker_id}) · ${r.bytes} bytes → ${r.output_path}`);
      for (const cw of r.contract_warnings) humanLines.push(`           [契约预警] ${cw}`);
      for (const wa of r.workarounds) humanLines.push(`           [临时妥协暴露] ${wa}`);
    }
  }
  if (telemetryUpdates.length > 0) {
    humanLines.push("\n=== 动态遥测账本更新 ===");
    for (const u of telemetryUpdates) {
      humanLines.push(
        `  • ${u.worker_id}: ${u.prev_status} → ${u.new_status} (遵循=${u.telemetry.adherence_avg ?? "-"} / 证伪=${u.telemetry.falsification_avg ?? "-"} / 异质=${u.telemetry.divergence_avg ?? "-"} / 稳定=${u.telemetry.stability_avg ?? "-"} / 卡死=${u.telemetry.stalls})`
      );
    }
  }
  if (circuitBreakerAlerts.length > 0) {
    humanLines.push("\n=== 熔断与变阵预警 ===");
    for (const a of circuitBreakerAlerts) humanLines.push(`  [!] ${a}`);
  }

  emit({ ok: true, beat_id: beatId, report, telemetry_updates: telemetryUpdates, alerts: circuitBreakerAlerts, _human: humanLines.join("\n") }, jsonMode);
}

// ---------------------------------------------------------------------------
// Command: gate (promote / decide / resolve-decision / revise-anchor)
// ---------------------------------------------------------------------------

function cmdGate(positionals, flags) {
  const jsonMode = Boolean(flags.json);
  const sub = positionals[0];
  const spec = readSpecIfProvided(flags, jsonMode);
  const ws = resolveWorkspace(flags, spec, true);
  const anchorState = verifyLatestAnchor(ws, jsonMode);
  const mission = readJson(path.join(ws, "mission.json"));

  if (sub === "promote") {
    const fromPath = flags.from || spec.from;
    const targetZone = flags.to || spec.to;
    const targetName = flags.name || spec.name;
    const source = flags.source || spec.source || "";
    const verifiedBy = flags["verified-by"] || spec.verified_by || "";
    const overrideReason = flags["override-reason"] || spec.override_reason || "";

    if (!fromPath) fail(1, "gate promote 需要 --from <源文件路径>", {}, jsonMode);
    if (targetZone !== "evidence" && targetZone !== "authority") {
      fail(1, "gate promote 的 --to 仅允许 evidence 或 authority", {}, jsonMode);
    }
    const resolvedFrom = path.isAbsolute(fromPath) ? fromPath : path.resolve(ws, fromPath);
    if (!fs.existsSync(resolvedFrom)) fail(1, `找不到待晋升文件：${resolvedFrom}`, {}, jsonMode);

    if (targetZone === "evidence" && !source.trim()) {
      fail(2, "[不变量 1 硬拦截] 晋升至 evidence/（已证实事实区）必须提供 --source 标明一手实证来源", {}, jsonMode);
    }
    if (targetZone === "authority" && !verifiedBy.trim() && !overrideReason) {
      fail(
        3,
        "[不变量 3 门禁阻断] 晋升至 authority/（唯一权威态）必须提供 --verified-by 标明过门审计角色或外化校验依据",
        { hint: "请先完成洁净室独立证伪或确定性校验，或经人类明确同意后附 --override-reason 留痕放行。" },
        jsonMode
      );
    }

    const finalName = targetName || path.basename(resolvedFrom);
    const destPath = path.join(ws, targetZone, finalName);
    ensureDir(path.dirname(destPath));
    const content = fs.readFileSync(resolvedFrom);
    fs.writeFileSync(destPath, content);
    const hash = crypto.createHash("sha256").update(content).digest("hex");

    const indexPath = path.join(ws, targetZone, "index.json");
    const idx = readJson(indexPath);
    const rec = {
      file: finalName,
      dest_path: destPath,
      from_path: resolvedFrom,
      sha256: hash,
      beat_number: mission.current_beat,
      anchor_version: anchorState.latest.version,
      source: source || null,
      verified_by: verifiedBy || null,
      override_reason: overrideReason || null,
      promoted_at: nowIso(),
    };
    idx.items.push(rec);
    writeJson(indexPath, idx);

    emit(
      {
        ok: true,
        promotion: rec,
        _human: `[门禁晋升成功] ${resolvedFrom} → ${targetZone}/${finalName}\n  来源/校验：${source || verifiedBy || overrideReason}\n  SHA-256：${hash.slice(0, 16)}...`,
      },
      jsonMode
    );
  }

  if (sub === "decide") {
    // Enforce strict 1-issue-1-card atomicity (Invariant 4)
    if (Array.isArray(spec.decisions) || Array.isArray(spec.topics)) {
      fail(2, "[不变量 4 · 反打包硬拦截] 严禁将多个决策点打包进同一张人类决策卡！请为每个独立取舍点单独调用一次 gate decide。", {}, jsonMode);
    }

    const topic = flags.topic || spec.topic || "";
    const context = flags.context || spec.context || "";
    const verifiedFacts = spec.verified_facts || parseList(flags["verified-facts"]);
    const unverifiedForHuman = spec.unverified_for_human || parseList(flags["unverified-for-human"]);
    const options = spec.options || [];
    const nativeArtifacts = spec.native_artifacts || parseList(flags.artifacts);
    const textIsNative = Boolean(flags["text-is-native-modality"] || spec.text_is_native_modality);

    const violations = [];
    if (!topic.trim()) violations.push("缺少单一决策主题 topic");
    if (!Array.isArray(options) || options.length < 2) {
      violations.push("options 必须包含至少 2 个清晰的互斥备选方案（含各自收益与二阶代价）");
    }
    if (!Array.isArray(verifiedFacts) || verifiedFacts.length === 0) {
      violations.push("必须填写 verified_facts（[已由外化判据证实] 栏，若暂无外化证实请显式写“本项无机械外化验证，全靠人类主权裁决”）");
    }
    if (!Array.isArray(unverifiedForHuman) || unverifiedForHuman.length === 0) {
      violations.push("必须填写 unverified_for_human（[尚未证实·待人类主权裁决] 栏）");
    }

    const latestOracles = mission.latest_coordinates?.oracle || [];
    if (latestOracles.includes("sovereign") && nativeArtifacts.length === 0 && !textIsNative) {
      violations.push(
        "[不变量 4 · 同模态硬拦截] 当前坐标包含人类主权判据（oracle=sovereign），但未附带任何原生可感知对比产物（native_artifacts）！如纯文字本身即是本任务的原生裁决媒介，请显式传入 --text-is-native-modality。"
      );
    }

    if (violations.length > 0) {
      fail(2, "原子人类决策卡未通过不变量 4 硬门禁", { violations }, jsonMode);
    }

    const idxPath = path.join(ws, "decisions", "index.json");
    const idx = readJson(idxPath);
    const decisionId = `D${pad3(idx.next_id)}`;
    idx.next_id += 1;

    const cardPath = path.join(ws, "decisions", `${decisionId}.md`);
    const lines = [
      `# 原子人类决策卡：${decisionId} — ${topic}`,
      "",
      `- **所属拍次**：beat-${pad2(mission.current_beat)}`,
      `- **当前锚点**：anchor/v${anchorState.latest.version}.md`,
      `- **创建时间**：${nowIso()}`,
      `- **状态**：PENDING（待人类拍板）`,
      "",
      "---",
      "",
      "## 冲突与取舍背景（单点原子化，仅此一事）",
      "",
      context || "（见下方双栏与选项对比）",
      "",
      "## [已由外化判据证实]",
      ...verifiedFacts.map((f) => `- ${f}`),
      "",
      "## [尚未证实 · 待人类主权裁决]",
      ...unverifiedForHuman.map((u) => `- ${u}`),
      "",
      "## 原生可感知对比产物（Native Modality Artifacts）",
      ...(nativeArtifacts.length > 0
        ? nativeArtifacts.map((a) => `- \`${a}\``)
        : ["- （已显式声明：纯文字对比即本决策原生裁决媒介）"]),
      "",
      "## 备选方案与二/三阶后果对比",
      "",
      ...options.map((opt, i) => {
        if (typeof opt === "string") return `${i + 1}. ${opt}`;
        return [
          `### 选项 ${i + 1}：${opt.label}`,
          `- 核心收益：${opt.upside || "-"}`,
          `- 明确代价 / 二三阶后果：${opt.cost || "-"}`,
        ].join("\n");
      }),
      "",
      "---",
      "",
      "## 人类拍板记录（待填写）",
      "- 选择：",
      "- 理由与补充约束：",
      "",
    ];

    fs.writeFileSync(cardPath, lines.join("\n"), "utf8");
    const rec = {
      id: decisionId,
      topic,
      file: `${decisionId}.md`,
      path: cardPath,
      beat_number: mission.current_beat,
      status: "PENDING",
      created_at: nowIso(),
      resolution: null,
    };
    idx.items.push(rec);
    writeJson(idxPath, idx);

    emit(
      {
        ok: true,
        decision: rec,
        _human: `[原子决策卡已生成] ${decisionId}: ${topic}\n  文件：${cardPath}\n  请将该单点权衡卡与原生对比产物呈递人类拍板，拍板后运行 gate resolve-decision 记录裁决。`,
      },
      jsonMode
    );
  }

  if (sub === "resolve-decision") {
    const id = flags.id || spec.id;
    const choice = flags.choice || spec.choice;
    const rationale = flags.rationale || spec.rationale || "";
    if (!id || !choice) fail(1, "gate resolve-decision 需要 --id <D001> 与 --choice <选择>", {}, jsonMode);

    const idxPath = path.join(ws, "decisions", "index.json");
    const idx = readJson(idxPath);
    const item = idx.items.find((x) => x.id === id);
    if (!item) fail(1, `未找到决策卡：${id}`, {}, jsonMode);

    item.status = "RESOLVED";
    item.resolution = { choice, rationale, resolved_at: nowIso() };
    writeJson(idxPath, idx);

    const appendText = [
      "",
      `> **[已拍板 · ${item.resolution.resolved_at}]**`,
      `> - **人类选择**：${choice}`,
      `> - **补充约束/理由**：${rationale || "无"}`,
      "",
    ].join("\n");
    fs.appendFileSync(item.path, appendText, "utf8");

    emit(
      {
        ok: true,
        decision: item,
        _human: `[决策已落账] ${id} → ${choice}（如本裁决改变了原始目标，请立即执行 gate revise-anchor 刷新锚点）`,
      },
      jsonMode
    );
  }

  if (sub === "revise-anchor") {
    let newText = "";
    if (flags["anchor-file"] || spec.anchor_file) {
      const af = path.resolve(flags["anchor-file"] || spec.anchor_file);
      if (!fs.existsSync(af)) fail(1, `找不到新锚点文件：${af}`, {}, jsonMode);
      newText = fs.readFileSync(af, "utf8").trim();
    } else if (flags.anchor || spec.anchor) {
      newText = String(flags.anchor || spec.anchor).trim();
    }
    const reason = flags.reason || spec.reason || "";
    const decisionRef = flags["decision-ref"] || spec.decision_ref || null;

    if (!newText) fail(1, "gate revise-anchor 需要提供新锚点全文（--anchor 或 --anchor-file）", {}, jsonMode);
    if (!reason.trim()) fail(2, "[不变量 3 硬拦截] 演进不可变锚点必须提供 --reason 说明人类确认的变更原因", {}, jsonMode);

    const nextVer = anchorState.manifest.current_version + 1;
    const fileName = `v${nextVer}.md`;
    const filePath = path.join(ws, "anchor", fileName);
    const fullContent = [
      `# 不可变用户锚点（v${nextVer} · 经人类确认演进）`,
      "",
      `- 锁定时间：${nowIso()}`,
      `- 继承自：v${anchorState.latest.version}`,
      `- 演进原因：${reason}`,
      `- 关联决策卡：${decisionRef || "人类直接指示"}`,
      "",
      "---",
      "",
      newText,
      "",
    ].join("\n");

    fs.writeFileSync(filePath, fullContent, "utf8");
    const hash = sha256(fullContent);
    anchorState.manifest.current_version = nextVer;
    anchorState.manifest.versions.push({
      version: nextVer,
      file: fileName,
      sha256: hash,
      created_at: nowIso(),
      reason,
      decision_ref: decisionRef,
    });
    writeJson(path.join(ws, "anchor", "manifest.json"), anchorState.manifest);

    emit(
      {
        ok: true,
        anchor_version: nextVer,
        file: filePath,
        sha256: hash,
        _human: `[锚点已演进] 已追加锁定 anchor/${fileName} (SHA-256: ${hash.slice(0, 16)}...)，历史版本 v1..v${nextVer - 1} 完整保留。\n  下一拍洁净室审计将自动直连 v${nextVer}，杜绝锚点滞后误杀。`,
      },
      jsonMode
    );
  }

  fail(1, `未知 gate 子命令：${sub}（支持 promote / decide / resolve-decision / revise-anchor）`, {}, jsonMode);
}

// ---------------------------------------------------------------------------
// Command: status & curate
// ---------------------------------------------------------------------------

function cmdStatus(flags) {
  const jsonMode = Boolean(flags.json);
  const ws = resolveWorkspace(flags, {}, true);
  const anchorState = verifyLatestAnchor(ws, jsonMode);
  const mission = readJson(path.join(ws, "mission.json"));
  const roster = readJson(path.join(ws, "roster.json"));
  const evidence = readJson(path.join(ws, "evidence", "index.json"));
  const authority = readJson(path.join(ws, "authority", "index.json"));
  const decisions = readJson(path.join(ws, "decisions", "index.json"));

  const pendingDecisions = decisions.items.filter((d) => d.status === "PENDING");
  const proposalBeats = fs.existsSync(path.join(ws, "proposals"))
    ? fs.readdirSync(path.join(ws, "proposals"))
    : [];

  const lines = [
    `=== 任务全局态势：${mission.mission_id} ===`,
    `  工作区：${ws}`,
    `  不可变锚点：v${anchorState.latest.version} [SHA-256 校验完整 · INTACT]`,
    `  当前拍次：beat-${pad2(mission.current_beat)}`,
    `  最新坐标：${mission.latest_coordinates ? `intent=${mission.latest_coordinates.intent} · oracle=${mission.latest_coordinates.oracle.join("+")} · coupling=${mission.latest_coordinates.coupling} · cost=${mission.latest_coordinates.cost}` : "(尚未开启第 1 拍)"}`,
    `  插口 A 挂载：${mission.socket_a.mode} (${mission.socket_a.profile_id})`,
    `  黑板分区计数：evidence=${evidence.items.length} | authority=${authority.items.length} | proposals活跃拍数=${proposalBeats.length} | 待拍板决策=${pendingDecisions.length}`,
    `  防火墙留痕放行次数：${mission.override_log.length}`,
    "",
    "=== 异构执行体动态遥测账本（roster.json）===",
  ];
  const workerList = Object.values(roster.workers);
  if (workerList.length === 0) {
    lines.push("  (暂无登记执行体)");
  } else {
    for (const w of workerList) {
      const t = w.telemetry;
      lines.push(
        `  • ${w.id} [${w.status}] | 参战=${t.beats_participated}拍 | 卡死=${t.stalls} | 遵循=${t.adherence_avg ?? "-"} | 证伪=${t.falsification_avg ?? "-"} | 异质=${t.divergence_avg ?? "-"} | 稳定=${t.stability_avg ?? "-"}`
      );
    }
  }
  if (pendingDecisions.length > 0) {
    lines.push("\n=== 待人类拍板的原子决策卡 ===");
    for (const d of pendingDecisions) lines.push(`  • ${d.id}: ${d.topic} → ${d.path}`);
  }

  emit(
    {
      ok: true,
      mission,
      anchor: { version: anchorState.latest.version, intact: true, sha256: anchorState.latest.sha256 },
      counts: {
        evidence: evidence.items.length,
        authority: authority.items.length,
        proposal_beats: proposalBeats.length,
        pending_decisions: pendingDecisions.length,
      },
      roster: roster.workers,
      _human: lines.join("\n"),
    },
    jsonMode
  );
}

function cmdCurate(flags) {
  const jsonMode = Boolean(flags.json);
  const ws = resolveWorkspace(flags, {}, true);
  verifyLatestAnchor(ws, jsonMode);
  const mission = readJson(path.join(ws, "mission.json"));

  const beforeBeat = Number(flags["before-beat"] || mission.current_beat);
  const proposalsRoot = path.join(ws, "proposals");
  const archiveRoot = path.join(ws, "archive", `curated-${Date.now()}`);
  const moved = [];

  if (fs.existsSync(proposalsRoot)) {
    for (const entry of fs.readdirSync(proposalsRoot)) {
      const m = /^beat-(\d+)$/.exec(entry);
      if (!m) continue;
      const num = Number(m[1]);
      if (num < beforeBeat) {
        ensureDir(archiveRoot);
        const src = path.join(proposalsRoot, entry);
        const dst = path.join(archiveRoot, entry);
        fs.renameSync(src, dst);
        moved.push({ beat: entry, archived_to: dst });
      }
    }
  }

  const human =
    moved.length > 0
      ? `[黑板策展完成] 已将 beat-${pad2(beforeBeat)} 之前的 ${moved.length} 个旧提案目录归档至 ${archiveRoot}，保持 proposals/ 精简无噪。`
      : `[黑板策展完成] 没有早于 beat-${pad2(beforeBeat)} 的滞留旧提案需要归档。`;

  emit({ ok: true, archived: moved, _human: human }, jsonMode);
}

// ---------------------------------------------------------------------------
// Help & Entrypoint
// ---------------------------------------------------------------------------

function printHelp() {
  const text = `triad-orchestrate — 跨领域多 Agent / 多 Harness 编排与门禁引擎

用法：
  node scripts/orchestrate.mjs <command> [options]

核心命令（6 动词 + 范式查询）：
  init      建场锁锚（创建五分区工作区 + SHA-256 锁定 anchor/v1.md + 插口 A 挂载 + 初始化 roster）
  pattern   查询核心 12 范式库：pattern list | pattern show <编号/id> | pattern route --intent ...
  beat      开启新一拍 OODA：标定 4+N 坐标 → 路由核心范式 或 校验插口 B（5要素+4道准入审计门）
  dispatch  编译物理隔离派单包（PACKET.md）+ 5 条不变量静态硬门禁 + 防「弱带偏强」防火墙
  observe   回收校验各路提案落盘与契约合规性 + 暴露临时妥协 + 滚动更新动态遥测账本
  gate      受控状态迁移：
              gate promote          （经来源/审计校验晋升至 evidence/ 或 authority/）
              gate decide           （生成严格一卡一事 + 原生媒介 + 双栏分立的原子人类决策卡）
              gate resolve-decision （记录人类裁决）
              gate revise-anchor    （经人类确认后显式追加锁定 anchor/v(N+1).md）
  status    查看全局态势、锚点完整性校验、分区计数与执行体实时遥测表
  curate    黑板定期策展：归档旧拍未晋升提案至 archive/，防黑板膨胀

通用参数：
  --mission <id>        默认使用 <cwd>/.orchestration/<id>
  --workspace <path>    显式指定任务工作区绝对路径
  --spec <file.json>    从 JSON 文件读取复杂命令入参（Windows 下强烈推荐，避免引号转义坑）
  --stdin               从标准输入读取 JSON 入参
  --json                输出机器可读 JSON

退出码：
  0  成功
  1  参数或文件错误
  2  底盘不变量硬门禁拦截（不可绕过，必须修正拓扑或输入）
  3  策略级防火墙阻断（建议调阵，或经人类授权后附 --override-reason 留痕放行）`;
  process.stdout.write(text + "\n");
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    printHelp();
    process.exit(0);
  }
  const cmd = args[0];
  const { positionals, flags } = parseArgs(args.slice(1));

  switch (cmd) {
    case "init":
      cmdInit(flags);
      break;
    case "pattern":
      cmdPattern(positionals, flags);
      break;
    case "beat":
      cmdBeat(flags);
      break;
    case "dispatch":
      cmdDispatch(flags);
      break;
    case "observe":
      cmdObserve(flags);
      break;
    case "gate":
      cmdGate(positionals, flags);
      break;
    case "status":
      cmdStatus(flags);
      break;
    case "curate":
      cmdCurate(flags);
      break;
    default:
      fail(1, `未知命令：${cmd}（使用 --help 查看全部命令）`, {}, Boolean(flags.json));
  }
}

main();
