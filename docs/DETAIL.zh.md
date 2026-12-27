# dsh-walkthrough 实现细节

面向维护者。用户向说明见 [README.zh.md](../README.zh.md)。

## 1. 设计约束

| 约束 | 落地方式 |
|------|----------|
| 模型不能自证 | 四个工具里没有任何一个能写 `checkOutcome` / `manualConfirm` / `waiver`。状态只在 `deriveStatus` 里由记录推导。 |
| 不引入自定义会话事件 | 只消费 `user/message`、`tool/call`、`tool/result`、`command/run`、`command/done`。重载、分叉、重放天然一致；卸载即净。 |
| 判定零 LLM | 状态推导、证据抽取、检查执行、页面渲染全是纯函数或确定性 I/O。 |
| 工件即文件 | 每个版本 `vN/index.html` + `vN/walkthrough.json`，根目录 `walkthrough.json` 为最新清单，`acceptance.json` 记录验收。 |
| 零构建、零运行时依赖 | `package.json` 无 `dependencies`、无 `scripts.build`；浏览器半区是单个 `client.js`。 |
| 任何形状都能退化 | 折叠、schema 解析、证据抽取、渲染、客户端组件都按「坏数据 → 无变化 / 空态」处理，不抛错。 |

## 2. 模块地图

| 文件 | 职责 |
|------|------|
| `index.js` | Cordis 入口：`Config` / `resolveConfig`、投影注册、4 个工具、`/walkthrough` 命令、`runRender` 编排、截图内嵌、工具/命令文案。 |
| `src/project.js` | `initState` / `applyEvent` 折叠；`createViewBuilder` 生成客户端视图（按 state 引用做 memo）。 |
| `src/items.js` | 文档结构（`title/goal/items/issued/acceptance`）、检查归一化、`applyPlan` / `applyRecord` / `applyOutcomes` / `applyDocCommand` / `applyAccept`、`statusOf`、`countStatuses`、`parseCommand`。 |
| `src/evidence.js` | `parseArguments`、`callFileOps`、`parseApplyPatch`、`extractEvidence`、`normalizeAttachment`、`pushEvidence`。 |
| `src/checks.js` | 五类检查执行器、`resolveInWorkspace`、`spawnCommand`、`isLoopbackUrl`、`runChecks`。 |
| `src/render.js` | `renderWalkthrough(view, options) → html`（含内联 CSS 与中英文案）、`renderTextSummary`。 |
| `src/store.js` | `slugFor`、`outputRoot`、`writeVersion`、`writeAcceptance`、`exportCopy`；临时文件 + rename 原子写。 |
| `src/markdown.js` | `checkLabel`、`formatCounts`、`stateLine` / `parseStateLine`、`formatRecheckText` / `parseRecheckText`、`formatStatus`。 |
| `src/schema.js` | `StateSchema` / `ViewSchema` 的手写 `parse`：越界字段截断、未知值归一。 |
| `src/text.js` | 转义、ANSI 清理、截断、密钥脱敏、`exitCodeOf`、`shortHash`、`slugify`、`detectLocale`、`formatMs`。 |
| `client.js` | `window.__ModuleLoader__.load` 浏览器半区：侧栏标签、顶部胶囊、覆盖层；纯函数导出到 `__test`。 |

## 3. 投影折叠

`applyEvent(state, event)` 对无关事件**必须返回同一个 `state` 引用**（投影服务据此跳过下游工作）。分支如下：

| 事件 | 处理 |
|------|------|
| `user/message`（`source.kind === 'user'`） | 仅在标题/目标为空时，用首条人类提示填充 `doc.title` / `doc.goal`。 |
| `tool/call` | 记录到 `pendingCalls`（上限 64）：本插件工具、shell、文件工具、`present`，以及任何带对象参数的调用（结果可能含图片）。 |
| `tool/result` | 按 `callId` 找到挂起调用并移除。本插件工具：成功时应用效果（`walk_plan` → `applyPlan`；`walk_record` → `applyRecord`；`walk_render` → 读取 `event.data.meta`：`{v, file, outcomes, note}` → `applyOutcomes` + 追加版本）。其他工具：`extractEvidence` → `pushEvidence`。失败结果不产生证据。 |
| `command/run`（`name === 'walkthrough'`） | `parseCommand(args)` 记入 `pendingCommands`。 |
| `command/done` | 仅 `kind === 'success'` 时应用：文档类动词 → `applyDocCommand`；`accept` → `applyAccept`（版本数取当时已渲染数，且要求无必需失败项）；`recheck` / `render` → `parseRecheckText(event.data.text)` → 写回 `checkOutcome` 与版本记录。 |
| 其他 | 原样返回 `state`。 |

**为什么命令要等 `command/done`**：处理函数在执行前读投影做校验；若在 `command/run` 就应用，处理函数会看到已被自己改过的状态。`command/run` 只做解析，`command/done` 成功后才折叠，与工具「call → result」对称。

**为什么 `walk_plan` 在 `tool/result` 成功时才应用**：参数先记录在 `pendingCalls`，成功结果才触发 `applyPlan`；失败调用（schema 校验失败、异常）不留痕迹。`walk_plan` 的处理函数在返回前用同一 `applyPlan` 预演得到编号并写进文案，折叠时用同一纯函数、同一状态基线重算，结果一致（工具声明 `isConcurrencySafe: () => false`，不会与同批调用交错）。

**版本与状态的持久化分工**：
- `walk_render` 的检查结果放在 `output.presentationMeta`，由宿主持久化到 `tool/result.meta`，折叠直接读 —— 不依赖磁盘，也不重新执行检查。
- `/walkthrough recheck` 的结果无法带 meta，因此把结果写成人可读的输出，并在末尾附一行 `state: w1=passed,w2=failed,w3=unverified`；`markdown.js` 写与读由同一模块保证格式不漂移。`version:` / `file:` 行同样约定。

**发行号单调**：文档带 `issued` 计数；`issueItemId(doc)` 取 `max(issued, 现有最大编号) + 1`。删除最后一项不会让新项复用旧编号，`waive w2` 之类的陈引用不会误伤新项。`mode: 'replace'` 清空 `items` 但保留 `issued`。

## 4. 状态推导

```
waived       ← item.waiver 非空
failed       ← 否则 checkOutcome === 'failed'
passed       ← 否则 checkOutcome === 'passed' 或 manualConfirm 非空
unverified   ← 其余
```

- 失败优先于人工确认：检查失败的项不能靠「确认」变绿，只能修好、重新渲染，或带理由豁免。
- 一个验收项声明多个自动检查时，全部通过才算通过；任一失败即失败，`checkDetail` 记第一条失败原因。
- 只有 `manual` 检查、或完全没有检查的项不产生自动 outcome（`runChecks` 跳过它们），状态由人工确认、豁免或保持未验证决定。
- `canAccept = 最新版本存在 && 没有 required 项为 failed`。

## 5. 证据抽取

| 来源 | 证据 | 记录字段 |
|------|------|----------|
| `bash` / `pwsh` 成功结果 | `terminal` | `command`、`exitCode`（无尾部标记时按 0）、`excerpt`（去掉 `[exit code: N]`，≤ 520 字符） |
| `edit` / `write` / `apply_patch` / `str_replace_editor` / `notebook_edit` | `diff` | `path`、`op`、`paths[]`（`apply_patch` 解析 Add/Update/Delete/Move） |
| `present` | `file` | `paths[]`，`op: 'deliver'` |
| 结果内容含 `type: 'image'` 块 | `screenshot` | 仅保留 `attachmentId / mediaType / bytes / width / height / name`，其余字段丢弃 |
| 其他 | 无 | — |

非目标工具只保留在 `pendingCalls` 里以便检查是否返回图片，不产生 diff/终端证据。证据 id 为 `ev-<result 事件 seq>`，天然去重；上限 160 条。

**脱敏时机**：折叠保存原文摘录；`createViewBuilder(mask)` 在生成客户端视图时套用 `redact`；`render.js` 只渲染已脱敏的视图。`preparePageView` 在渲染前按配置去掉摘录（`includeExcerpts: false`）并尝试内嵌截图（每页最多 8 张；读取失败或超限则保留占位信息）。

## 6. 检查执行器

- `resolveInWorkspace(cwd, declared)`：先 `path.resolve`，再验证结果仍在根内；越界一律返回 `{path: null, reason}`，不触碰文件系统。
- `spawnCommand`：`spawn(command, {shell: '/bin/sh' | true})`，注入超时计时器（`SIGKILL`）与 `AbortSignal`；stdout+stderr 合并，累计超过 64 KB 截断；`error` 与 `close` 只结算一次。
- `http`：先校验 `isLoopbackUrl`（协议 + 主机名）再 `fetch`，`redirect: 'manual'`；超时通过局部 `AbortController`，并桥接外部 signal。
- `runChecks(doc, {cwd, signal, fetch})`：逐项、逐检查顺序执行；`onItem` 回调保留给测试/未来进度展示；返回 `rows`（每项一行）与 `outcomes`（仅含自动项）。
- 超时细节：声明的 `timeoutMs` 在归一化时夹到 `[500, 120000]`（http 为 `[500, 60000]`）；未声明时 `command` 用配置 `commandTimeoutMs`（默认 30000），`http` 用 10000。

## 7. 渲染器

`renderWalkthrough(view, opts)` 输入视图与 `{version, generatedAt, lang, projectName, sessionId, pkgVersion}`，输出完整 HTML：

- `<head>`：charset、viewport、CSP meta、generator meta、`dsh-walkthrough` 版本 meta、标题、内联 `<style>`。
- 区块：封面 → 裁决卡（分数、比例条、图例、验收横幅）→ 01 验收清单 → 02 证据台账（终端 / 改动文件 / 截图 / 其余）→ 03 未验证与风险 → 04 复验方式与版本表 → 页脚。
- 文案：内置 `COPY.en` / `COPY.zh`；`lang` 由 `pickLang` 决定（显式 `lang` 参数 > `defaultLang` > 标题/目标/验收项的 CJK 比例 ≥ 0.3）。
- 安全：所有动态字符串经 `escapeHtml`；数字经 `String()`/`Math.round`；截图 data URI 仅接受 `data:image/` 前缀；页面无 `<script>`、无外链资源；CSS 中颜色全部用 `color-mix()` + CSS 变量，`prefers-color-scheme: dark` 一套深色变量，`@media print` 一套打印规则。
- 不做入场动画，避免打印/截图/低性能设备上出现半透明未完成状态。
- 空态：无验收项、无证据、全部通过各有一句明确的文案。

## 8. 落盘

`writeVersion` 依次写 `vN/index.html`、`vN/walkthrough.json`、根 `walkthrough.json`（内含 `html: 'vN/index.html'`）。`writeAcceptance` 写根 `acceptance.json`（版本、ISO 时间、备注、计数）。`exportCopy` 写 `<workspace>/walkthrough-<slug>.html`。全部走 `atomicWrite`（同目录临时文件 + rename）。

`slugFor(doc, sessionId)` = `slugify(title || 'walkthrough')`（≤ 40 字符） + `-` + `shortHash(sessionId)` 前 8 位。标题为空或纯中文时回退为 `walkthrough-<hash>`。

## 9. 客户端接线

- 模块格式：`window.__ModuleLoader__.load({ id, factory(require) })`，`react` 由宿主提供；返回 `{ inject, apply, __test }`。
- `inject: ['slots', 'locale', 'sessions', 'remote', 'remote.commands']`。
- 注册：
  - `ctx.locale.register('walkthrough', DICT)` + 样式注入（`data-plugin-css`）。
  - `ctx.inject(['sidebarRight', 'sidebarRightTabs'])` → `sidebarRightTabs.register({ id, kind, priority: 'extension', title, guide })`；`sidebar.right.pane.tab` / `.title` 两个带 key 的插槽；`store.set({native, opener})` 让胶囊点击优先打开原生标签。
  - `conversation.session.header.utilities`：状态胶囊（`passed/total` + 红/琥珀/绿点）。
  - `shell.overlay`：右侧栏不可用时的覆盖层兜底。
- 数据：`props.useProjection('walkthrough', v => v)`；`props.sessionId` 来自会话作用域插槽。
- 动作：`ctx.sessions.binding(sessionId).session.prompt([{type:'text', text}], 'queue')`；命令走 `ctx.remote.commands.execute(sessionId, line, [])`。返回结构做了宽容解析（字符串 / `{value:{text}}` / `{value:'…'}` / `{error}`）。
- 每个组件包一层 `Guarded` 错误边界；`PanelView` 在 `items.length === 0` 时渲染引导空态。

## 10. 失败模式与降级

| 场景 | 行为 |
|------|------|
| 没有 `sessionProjections` 服务 | 记一条 warn；工具/命令报明确错误；插件不崩宿主。 |
| 投影注册失败 | warn + 返回 null 句柄；工具调用得到明确错误。 |
| 工具无活动会话 | 抛 `walkthrough: no live session for this call`（成为普通工具错误结果）。 |
| 检查命令超时 / 被杀 | `failed`，`checkDetail` 写明 `timed out after …` / `cancelled`。 |
| 附件服务读不到截图 | 占位卡（显示尺寸与字节数）。 |
| `outputDir` 越界 | `walkthrough: outputDir "…" escapes the workspace`。 |
| 客户端插槽数据缺失 / 组件抛错 | 空态文案或 `null`，其余界面继续工作。 |

## 11. 兼容性

- `engines.dsh: ^0.3.0-rc.2 || ^0.4.0-rc.1`。本机实测运行时为 `0.3.0-rc.5` 与 `0.4.0-rc.1`。
- 使用的宿主 API：`defineTool`（含 `output.render` / `output.presentationMeta` / `isConcurrencySafe`）、`sessionProjections.register`、`commands.register({recordInput 默认})`、`workingDirectory.get(session)`、`attachments.readImage(ref)`（可选）、客户端 `locale / slots / sessions / remote:commands / sidebarRightTabs`（0.4 的关联服务键迁移）。
- 不依赖 `appendPluginRecord`（官方限定仓库内 experimental 包使用），也不追加自定义事件。

## 12. 测试地图

| 文件 | 覆盖 |
|------|------|
| `test/items.test.mjs` | 检查归一化、`applyPlan` 增改替换与上限、编号单调、状态优先级、`applyOutcomes` 清除、`applyRecord`、人类动词、`parseCommand`。 |
| `test/evidence.test.mjs` | 参数解析、终端/文件/patch/交付/图片证据、失败结果不进证据、附件裁剪、去重与上限。 |
| `test/checks.test.mjs` | 路径越界、文件检查、命令退出码/超时/输出上限、回环 URL、注入 fetch 的 HTTP、`runChecks` 汇总。 |
| `test/markdown.test.mjs` | 检查标签、`state:` 行与 recheck 文本往返、状态输出、计数行、验收行。 |
| `test/project.test.mjs` | 首条提示种子、`walk_plan` 仅成功生效、证据折叠、`walk_render` meta 与版本、命令成功/失败折叠、验收与过期、视图 memo。 |
| `test/render.test.mjs` | 自包含与 CSP、无脚本/外链、转义、区块数据、中英文案、验收横幅、空态与全绿态、文本摘要。 |
| `test/store.test.mjs` | slug 稳定、目录越界拒绝、版本/清单/验收/导出落盘。 |
| `test/plugin.test.mjs` | 假宿主全链路：注册、四工具、命令、端到端（计划→证据→渲染→记录→状态→确认→验收→重检过期→导出）、禁用开关、无会话报错、配置夹取。 |
| `test/client.test.mjs` | 模块身份、词典键对齐、退回消息拼装、命令结果宽容解析、计数、面板渲染树（空态与满态）、CSS 主题变量、无打包依赖。 |

## 13. 已知取舍

- `walk_render` 的 outcome 来自 `tool/result.meta`；如果未来宿主不再持久化 `meta`，需要改用与 `/walkthrough recheck` 相同的文本状态行方案。
- 版本的 `counts` 在折叠时由当前文档重新推导，而不是信 meta；两者理论上一致，推导保证更稳。
- 截图内嵌只在 `walk_render` / `/walkthrough recheck` 的宿主进程内进行，`/walkthrough export` 只是复制已渲染文件。
- 关闭 `enabled` 后已注册的工具仍出现在工具表中，调用会得到明确的 disabled 错误；不会热移除注册。

## 14. v0.2.0：默认触发、证据可见、版本对比

- **autoPrompt**：Config `autoPrompt` 默认 `true`，用可选的 `ctx.get('systemPrompt').section({ name: 'dsh-walkthrough:usage', text: () => enabled() ? WALKTHROUGH_PROMPT : '' })` 注册一段简短使用指引；缺 service 时 warn 并跳过，关闭后不注入。
- **版本快照**：`state.versions[i].statuses` 是每次 render/recheck 后的派生状态表（`snapshotStatuses`）；projection `stateVersion` 升为 2。`src/compare.js` 的 `compareVersions(prev, current)` 纯函数计算 `fixed / regressed / added / removed / changed`，wire view 带 `comparison`，回执 JSON 也增加可选 `comparison`。缺快照返回 `null`；旧快照语义是当时的最终状态，后续 confirm / waiver 不改写历史。
- **证据自动绑定**：`bindEvidenceByExactMatch(doc, seq, record)` 只对 command 文本完全相同的 terminal 证据、或 path 完全相同的 file/diff 证据追加 `evidenceSeqs`；不做模糊匹配。`walk_status(verbose)` 末尾列最近 20 条 `ev-N` 摘要，`walk_record` 的 evidence 参数可用。
- **客户端**：空态 CTA（`onNudge` → `session.prompt(queue)`）；passed 项可展开 checks / 详情 / linked evidence；`data.evidence` 渲染为可展开的 EvidenceList；Open receipt 用 `sidebarRight.openResource(receiptAddress(sessionId, latestFile))` 走 DSH 文档预览，Export 走 `/walkthrough export`；版本 chip 可点开旧版；`conversation.chat.turnTail` 在有回执且未验收时显示卡片（用 `props.openFile`）；chip 区分 empty / bad / warn / ready / accepted；`data.comparison` 在侧栏展示。
- **文案**：中文裁决条从「通过验收」改为「项已通过」，验收态只由 acceptance ribbon / 胶囊表达；英文去掉与实际 total 不符的 required。
- **测试**：新增 `test/compare.test.mjs`，plugin 覆盖 autoPrompt、自动绑定、verbose 证据、v1→v2→v3 对比；client 覆盖 chip 五态、receiptAddress、证据与对比渲染、CTA 与可展开行。共 84 个测试。
