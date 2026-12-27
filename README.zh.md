# dsh-walkthrough

**Diff 告诉你改了什么，走查页证明它做完了。**

一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件，把一次编码任务变成**可审的验收走查**：动手前先立验收项，由宿主确定性采集证据，每个版本产出一页自包含的 HTML 走查页，审阅批注一键回流成 Agent 的下一条消息。

[![npm](https://img.shields.io/npm/v/dsh-walkthrough?color=1f6f5c&style=flat-square)](https://www.npmjs.com/package/dsh-walkthrough)
[![tests](https://img.shields.io/badge/tests-84%20passing-17803d?style=flat-square)](#开发)
[![zero-LLM](https://img.shields.io/badge/判定-zero--LLM-1f6f5c?style=flat-square)](#规则)
[![license](https://img.shields.io/badge/license-MIT-7a7160?style=flat-square)](LICENSE)

![dsh-walkthrough 预览](https://raw.githubusercontent.com/YOMXXX/dsh-walkthrough/main/docs/preview.svg)

▶ **[打开一页真实走查页](https://yomxxx.github.io/dsh-walkthrough/demo/cart-totals.html)** —— 由插件自己的渲染器基于合成会话生成（不含任何真实数据）。浅色/深色自适应、打印友好、单文件。源码：[`docs/demo/cart-totals.html`](docs/demo/cart-totals.html)。

[项目主页](https://yomxxx.github.io/dsh-walkthrough/) · [实现细节](docs/DETAIL.zh.md) · [更新日志](CHANGELOG.md)

---

## 为什么要有它

DSH 已经自带**改动文件评审**（逐轮 diff）。整个生态里没人占的那一层，是它上面的**验收层**：*我们承诺了什么？有什么证据？还有什么未验证？谁签了字？*

每个主流 Agent 工具都有自己的答案——

| 工具 | 它管这个叫什么 |
|------|----------------|
| Antigravity | Artifacts：任务清单、实现计划、带浏览器验证的 **Walkthrough** |
| OpenDesign | Artifact-first：每次精修都是一份可预览、可导出的真实文件 |
| Claude Code | Plan review、checkpoint、`/review` |
| Codex | PR 评审意见 |
| OpenCode / Pi | 分享链接、自包含 HTML 会话导出 |

——但没有一个让**模型自己拿证据证明**。`dsh-walkthrough` 就是 DSH 里的这一层：零构建、零依赖、Host + Web 双半区。

**它做什么**

- `walk_plan` —— Agent 写定验收项；能确定性验证的，每项自带 `check`。
- **证据台账** —— 宿主把已提交的工具结果（终端执行、文件改动、截图、交付文件）折叠成有界的证据记录。全程不请模型做总结。
- **真的会跑的检查** —— `command`、`file-exists`、`file-contains`、`http`（仅回环地址）、`manual`。由插件执行，模型碰不到结果。
- **一页敢发出去的走查页** —— `.dsh/walkthroughs/<slug>/vN/index.html`：自包含、CSP 锁死（`default-src 'none'`）、无脚本、无网络、内联 CSS、打印样式、浅色/深色自适应、按正文自动选中英文或中文排版。
- **原生右侧栏标签页** —— 实时验收清单、状态胶囊、证据关联、版本记录、**带批注退回返工**（把审阅意见拼成一条消息发回会话）、**验收通过**、**重新检查**。
- **不会撒谎的版本** —— 每次渲染都是磁盘上的 `vN`；`/walkthrough accept` 绑定到具体版本，之后再渲染新版本，原验收会明显标成**已过期**。

**它绝不做什么**

- 绝不问模型「这项过了吗」。
- 绝不让「人工确认」把检查失败的项洗成通过 —— 要么修，要么写理由豁免。
- 绝不对非回环地址做网络检查，绝不内嵌远程资源，绝不外联。
- 绝不拦截回合。它只负责报告；门禁留给专门的门禁插件。

## 安装

```sh
dsh plugin --profile web add dsh-walkthrough
```

要求 DSH `0.3.0` 系列 `0.3.0-rc.2` 及以上，或 `0.4.0` 系列 `0.4.0-rc.1` 及以上。纯 ESM、无构建、零运行时依赖、无安装脚本。Headless 同样可用：工具、检查、走查页都不需要浏览器。

插件设置（Config）在插件页可改，默认值即安全值：

| 配置项 | 默认值 | 含义 |
|--------|--------|------|
| `enabled` | `true` | 总开关。 |
| `autoPrompt` | `true` | 在系统提示里放一段简短的 walkthrough 使用指引：可验收的任务先 `walk_plan`，收尾前 `walk_render`。设为 `false` 则保持沉默。 |
| `outputDir` | `.dsh/walkthroughs` | 走查页输出目录（工作区相对路径，越界即报错）。 |
| `includeExcerpts` | `true` | 证据台账中附带截断后的命令输出摘录。 |
| `includeScreenshots` | `true` | 附件服务能读到截图时，以 data URI 内嵌到页面。 |
| `maxScreenshotKb` | `600` | 超过该大小的截图降级为带尺寸说明的占位卡。 |
| `redactSecrets` | `true` | 在客户端视图与页面中屏蔽密钥、Token、邮箱、密码形态。 |
| `defaultLang` | `auto` | `auto` 按正文 CJK 比例选文案语言；`en` / `zh` 强制。 |
| `commandTimeoutMs` | `30000` | 未自带超时的自动检查的上限。 |

## 快速上手

1. **先要计划，再要结果。** 任意会话里说：

   > 动手前先调用 `walk_plan`，写出这次任务的验收项，每项尽量带一个确定性检查；做完后调用 `walk_render`。

   这句提示可以不说 —— 工具描述本身已经告诉模型何时该用 `walk_plan`、`walk_record`、`walk_render`。

2. **让它渲染。** `walk_render` 跑完全部检查并写出：

   ```
   .dsh/walkthroughs/cart-totals-tax-display-6c0ffee0/
   ├── v1/index.html           ← 自包含走查页
   ├── v1/walkthrough.json     ← 机器可读快照
   ├── v2/index.html + .json
   └── v3/index.html + .json   ← 最新版（根目录的 walkthrough.json 是最新清单）
   ```

   侧栏的**交付走查**标签页可从走查页卡片、顶部状态胶囊或指南入口打开。

3. **像一个成年人那样审阅。**

   ```text
   /walkthrough                   状态：验收项、推导状态、版本
   /walkthrough recheck           重跑全部检查并生成新版本
   /walkthrough confirm w3 …      人工确认（可带备注），让 manual 项通过
   /walkthrough waive w6 <理由>  带理由豁免——记录在案
   /walkthrough accept [备注]     验收最新版本（写 acceptance.json）
   /walkthrough export            把最新走查页复制到 ./walkthrough-<slug>.html
   /walkthrough add <验收标准>    自己加一项（来源 human）
   /walkthrough remove <id>       移除验收项
   /walkthrough on | off          本进程内临时开关
   ```

   或者留在侧栏：写批注 → 点**带批注退回返工**。所有未通过、未验证的项会和批注一起被引用进同一条消息，Agent 收到一条完整的返工任务。

### 规则

| 验收项状态 | 怎么来的 |
|------------|----------|
| `passed` 通过 | 声明的自动检查全部真实跑过且通过，**或**人工确认。 |
| `failed` 未通过 | 最近一次自动检查失败。检查失败的项不能被人工确认洗白；只能修好或带理由豁免。 |
| `unverified` 未验证 | 还没有任何证据证明它。每个新验收项的默认状态。 |
| `waived` 豁免 | 人工以至少 3 个字符的理由豁免。豁免会同时出现在页面和「未验证与风险」区块。 |

只要还有**必需**项处于 `failed`，`/walkthrough accept` 会被拒绝。带 `unverified` 项验收是允许的，但缺口会写进验收记录，并在命令结果里明说。验收绑定 `vN`：渲染出 `vN+1` 后，原验收横幅立刻变为**已过期**，需要重新验收。

## 工具

| 工具 | 模型能做什么 | 模型不能做什么 |
|------|--------------|----------------|
| `walk_plan` | 设标题/目标、新增验收项、按 `id` 更新、整表替换、附带检查声明 | 标记任何项通过；超过 40 项或每项 6 个检查 |
| `walk_record` | 给某项加备注、关联证据编号（`ev-<seq>`） | 改变任何状态 |
| `walk_render` | 跑检查、推导状态、写出下一版本、读回计数与路径 | 指定结果、改证据、写出工作区 |
| `walk_status` | 读验收项、状态、证据数、版本 | 改动任何东西 |

### 检查类型

| 类型 | 字段 | 通过条件 |
|------|------|----------|
| `command` | `run`，可选 `expectExit`（0）、`timeoutMs`（30000） | 退出码等于 `expectExit`；超时强杀并判失败 |
| `file-exists` | `path`，可选 `contains` | 工作区内文件存在；带 `contains` 时还需包含该字面子串 |
| `file-contains` | `path`、`pattern`（JS 正则） | 正则命中文件文本（≤ 4 MB） |
| `http` | `url`，可选 `expectStatus`（200）、`timeoutMs` | **仅回环地址**（`localhost`、`127.0.0.1`、`::1`）；其他主机直接判失败 |
| `manual` | `instructions` | 永不自动执行；只由 `/walkthrough confirm` 放行 |

文件路径一律相对工作区解析；`..` 越界与工作区外的绝对路径会被拒绝而不是去探测。检查默认共享 30 秒上限（`commandTimeoutMs`），各自也带独立超时。单条命令输出捕获上限 64 KB。

## 走查页

每个版本都是一份 HTML 文件：没有脚本、不需要拉取字体、没有任何外链 —— CSP meta 为 `default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`。

- **裁决条** —— 大号 `n / 总数`、分段比例条、四态图例，以及验收横幅（当前 / 已过期）。
- **01 验收清单** —— 每项的推导状态、声明的检查、最近结果、备注、人工确认、豁免理由、关联证据标签。
- **02 证据台账** —— 终端执行（退出码 + 可折叠输出）、改动文件、截图（宿主能读附件时内嵌 data URI，否则显示带尺寸的占位卡）、交付文件；并明确写出这些由宿主确定性收集。
- **03 未验证与遗留风险** —— 未通过 / 未验证 / 已豁免直说，不留给读者猜。
- **04 如何复验** —— 原样可用的命令，以及版本记录表。

所有动态文本全部转义；输出摘录在进入客户端视图与页面前会按常见密钥形态脱敏；超过 `maxScreenshotKb` 的截图跳过；`render.js` 无任何 I/O，是纯字符串函数。

## 侧栏与顶部胶囊

- 原生右侧栏标签页 `walkthrough`（以扩展标签类型注册，并带指南条目）、顶部状态胶囊，以及右侧栏不可用时的全屏覆盖层兜底。
- **自动开场**：默认 `autoPrompt: true` 让模型在可验收的任务里先 `walk_plan`、收尾前 `walk_render`；只讨论或改错别字不会被打扰。空态还有「让 Agent 规划验收清单」按钮，一点即可。
- **证据看得见**：通过项现在可以展开看检查、结果与关联证据；侧栏有证据台账（终端执行 / 文件改动 / 截图）与展开后的输出摘录。`walk_status verbose` 也会列出 ev 序号，`walk_record` 终于可以直接引用。
- **一键打开 / 导出 / 回溯**：`打开走查页` 在 DSH 文档预览里打开当前回执，`导出 HTML` 调用 `/walkthrough export`；版本历史可点开旧版。
- **第二轮审阅**：v2 页面和侧栏都会显示相对 v1 的 `修好 / 回归 / 新增 / 移除` 变化。
- 回合尾会在有回执且尚未验收时出现「交付走查已就绪」卡片；胶囊区分空 / 未通过 / 未验证 / 待验收 / 已验收 五态。
- 只读 `walkthrough` 投影（`useProjection`），标签页由已提交事件驱动更新 —— 数据不走轮询、不走额外 RPC。
- **退回返工** → 通过会话服务调用 `session.prompt([...], 'queue')`；**验收通过** / **重新检查** → 通过 commands remote 执行 `/walkthrough …`。
- 每个界面都有错误边界：单个组件出错只退化成一条空状态提示，不会拖垮会话界面。

## 工作原理

```
Host（index.js + src/*.js）                                 浏览器（client.js）
────────────────────────────                               ───────────────────
session events ──► walkthrough 投影（纯函数折叠） ───────►  useProjection('walkthrough')
    │                 doc：验收项 · 版本 · 验收记录              清单 · 状态胶囊 · 版本
    │                 evidence：tool/call + tool/result      
    │                                                        退回返工 / 验收 / 重检
tools：walk_plan · walk_record · walk_render · walk_status       │
command：/walkthrough …                                          ▼
    │                                                    sessions.prompt / remote.commands
    ▼
checks（checks.js）→ render（render.js）→ .dsh/walkthroughs/<slug>/vN/*.html,*.json
```

不追加任何自定义会话事件。客户端与折叠所知的一切都来自会话本来就记录的事件：`user/message`、`tool/call`、`tool/result` 以及 `command/run` / `command/done`。所以投影在重载、分叉、重放后结果不变，卸载插件也不留任何残留。

更深入的实现说明见 [`docs/DETAIL.zh.md`](docs/DETAIL.zh.md)。

## 存储布局

```
<workspace>/
├── .dsh/walkthroughs/<slug>/
│   ├── v1/index.html              渲染出的走查页（自包含）
│   ├── v1/walkthrough.json        快照：验收项、证据、版本
│   ├── v2/…  v3/…
│   ├── walkthrough.json           最新清单
│   └── acceptance.json            /walkthrough accept 写入
└── walkthrough-<slug>.html        /walkthrough export 写入
```

`<slug>` 为 `<标题短横线形式>-<会话 id 前 8 位哈希>`，会话期间保持稳定。

## 隐私与安全

- 插件自身零网络请求；唯一可能的请求来自你显式声明的 `http` 检查，且仅限 `localhost` / `127.0.0.1` / `::1`。
- 无遥测、无账号、无安装脚本、无运行时依赖。
- 命令输出摘录进入客户端视图与走查页前会按密钥形态脱敏（`redactSecrets`）。
- 走查页带严格 CSP、不含 JavaScript，本地打开或直接外发都安全。
- 所有落盘都在工作区内经「临时文件 + 重命名」完成；`outputDir` 越界直接抛错。

## 有意为之的限制

- **截图依赖附件服务。** 宿主能读到图片字节时内嵌为 data URI（每页最多 8 张，受 `maxScreenshotKb` 限制）；读不到时显示带尺寸说明的占位卡。v1 不做录屏 / 视频走查。
- **检查结果只新到最近一次运行。** 状态来自最近一次 `walk_render` / `/walkthrough recheck`，验收前请重新跑一遍。
- **manual 项需要真人。** 没人确认就会一直是 `unverified` —— 这是设计。
- **HTTP 检查仅限回环地址。** 为了保持插件零外联。
- **不做云端发布。** `export` 只产出单文件，怎么发由你决定。

## 开发

```sh
npm test                # 84 个单测，node:test，零依赖
npm run pack:check      # 校验 npm 打包白名单
node scripts/build-demo.mjs   # 重新生成 docs/demo/cart-totals.html
```

结构：`index.js`（Cordis 接线、工具、命令）· `src/project.js`（投影折叠 + 视图）· `src/items.js`（文档与状态规则）· `src/evidence.js` · `src/checks.js` · `src/render.js` · `src/store.js` · `src/markdown.js` · `src/schema.js` · `src/text.js` · `client.js` · `test-support/` 为 `@deepseek-ai/schemastery` 与 `@deepseek-ai/dsh-tools` 的测试垫片。

兼容性：基于 DSH `0.3.0` / `0.4.0` 插件 API 编写（`defineTool`、投影 `register`、`commands.register`、客户端 `slots` / `locale` / `sessions` / `remote:commands`、右侧栏标签注册）。声明范围覆盖 DSH `0.4.0-rc.1`。

## 路线图

- 证据新鲜度（digest）：渲染后被改动的文件自动标为「证据已失效」。
- 带上下文的 diff 摘录与更细的 LSP 诊断证据形态。
- PR 评论回写适配器，作为独立插件发布。
- 更多页面语言。

## 许可

MIT © liguanchen
