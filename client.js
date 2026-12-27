/**
 * dsh-walkthrough — browser half.
 *
 * Renders the walkthrough in a native right-sidebar tab and a compact status
 * chip in the session header. Review notes are composed into one user message
 * and sent back into the session; Accept / Recheck run the host `/walkthrough`
 * command through the commands remote. No polling: the projection view feeds
 * every surface.
 */
window.__ModuleLoader__.load({
  id: 'dsh-walkthrough',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'walkthrough'
    const KEY = 'walkthrough'
    const TAB_ID = 'dsh-walkthrough'
    const TAB_KIND = 'walkthrough'

    const DICT = {
      en: {
        tab: 'Walkthrough',
        tabEmpty: 'Waiting for this session’s acceptance checklist…',
        guideDescription: 'The acceptance receipt: what was promised, what proof exists, what is still unverified.',
        chipTitle: 'Open the acceptance walkthrough',
        chipEmpty: 'No acceptance items yet — ask the agent to call walk_plan.',
        planTitle: 'No acceptance items yet',
        planHint: 'Ask the agent to plan this task with walk_plan, or add one yourself: /walkthrough add <statement>.',
        collectTitle: 'Checklist recorded',
        collectHint: 'No receipt rendered yet. Run /walkthrough recheck, or ask the agent to call walk_render when it believes the task is done.',
        reviewTitle: 'Acceptance receipt',
        passed: 'passed',
        failed: 'failed',
        unverified: 'unverified',
        waived: 'waived',
        required: 'required',
        optional: 'optional',
        checks: 'Checks',
        evidence: 'Evidence',
        versions: 'Versions',
        note: 'Note',
        waiver: 'Waiver',
        confirmed: 'Confirmed by a human',
        noChecks: 'No proof declared — stays unverified until a human confirms it.',
        accepted: 'Accepted',
        acceptedNote: 'A human accepted this version.',
        acceptedStale: 'Accepted on an earlier version — this one is unreviewed.',
        acceptStale: 'Accepted an earlier version',
        sendBack: 'Send back with notes',
        sending: 'Sending…',
        sendBackDone: 'Sent back to the agent.',
        sendBackFailed: 'Could not send: ',
        sendBackNeedsText: 'Add a review note first, or wait until something fails or is unverified.',
        accept: 'Accept this version',
        accepting: 'Recording…',
        acceptedDone: 'Acceptance recorded.',
        acceptFailed: 'Could not accept: ',
        recheck: 'Recheck now',
        rechecking: 'Running checks…',
        recheckDone: 'Checks re-run; the receipt is updated.',
        recheckFailed: 'Recheck failed: ',
        commentLabel: 'Review notes',
        commentPlaceholder: 'What did you look at, and what still needs work? (sent to the agent as your next message)',
        footer: 'Status comes from recorded checks and human sign-off — never from the model’s word. Zero-LLM.',
        targetVersion: 'Reviewing v',
        latestVersion: 'latest',
        history: 'Version history',
        openInTab: 'Open the walkthrough tab',
        dismiss: 'Dismiss',
        backToReview: 'Back to review',
        acceptWithGaps: 'Unverified items will be recorded as gaps against this acceptance.',
        nothingToAccept: 'Nothing to accept yet.',
        close: 'Close',
        askAgent: 'Ask the agent to plan this task',
        askingAgent: 'Asking the agent…',
        agentAsked: 'Asked the agent. The checklist appears here after walk_plan.',
        askAgentFailed: 'Could not ask the agent: ',
        sample: 'See an example receipt',
        renderFirst: 'Run checks & render receipt',
        evidenceTitle: 'Evidence ledger',
        evidenceNone: 'No tool evidence captured yet.',
        evidenceMore: 'more — show all',
        openReceipt: 'Open receipt',
        exportReceipt: 'Export HTML',
        exporting: 'Exporting…',
        exportFailed: 'Export failed: ',
        openReceiptFailed: 'Could not open the receipt.',
        compareTitle: 'Change since the previous version',
        compareNone: 'No status changes since the previous version.',
        compareFixed: 'fixed',
        compareRegressed: 'regressed',
        compareAdded: 'added',
        compareRemoved: 'removed',
        compareChanged: 'changed',
        tailTitle: 'Delivery walkthrough ready',
        tailReview: 'Review',
        tailOpen: 'Open receipt',
        chipAccepted: 'accepted',
        chipReady: 'ready to accept',
        chipFailed: 'failed',
        chipUnverified: 'unverified',
        showDetails: 'Show details',
      },
      zh: {
        tab: '交付走查',
        tabEmpty: '正在等待这个会话的验收清单…',
        guideDescription: '验收回执：承诺了什么、有什么证据、还有什么未验证。',
        chipTitle: '打开交付走查',
        chipEmpty: '还没有验收项——让 Agent 调用 walk_plan。',
        planTitle: '还没有验收项',
        planHint: '让 Agent 用 walk_plan 规划这个任务，或自己加一条：/walkthrough add <验收标准>。',
        collectTitle: '验收清单已立',
        collectHint: '还没有生成走查页。运行 /walkthrough recheck，或等 Agent 调用 walk_render。',
        reviewTitle: '验收走查页',
        passed: '通过',
        failed: '未通过',
        unverified: '未验证',
        waived: '豁免',
        required: '必需',
        optional: '可选',
        checks: '检查',
        evidence: '证据',
        versions: '版本',
        note: '备注',
        waiver: '豁免',
        confirmed: '已由人工确认',
        noChecks: '还没有声明检查方式——在人工确认前一直是未验证。',
        accepted: '已验收',
        acceptedNote: '已由人工验收。',
        acceptedStale: '验收针对更早版本——当前版本尚未复核。',
        acceptStale: '已验收更早版本',
        sendBack: '带批注退回返工',
        sending: '发送中…',
        sendBackDone: '批注已发回给 Agent。',
        sendBackFailed: '发送失败：',
        sendBackNeedsText: '先写点批注，或等出现未通过/未验证项再退回。',
        accept: '验收通过此版本',
        accepting: '记录中…',
        acceptedDone: '验收已记录。',
        acceptFailed: '验收失败：',
        recheck: '立即重新检查',
        rechecking: '正在执行检查…',
        recheckDone: '检查已重跑，走查页已更新。',
        recheckFailed: '重新检查失败：',
        commentLabel: '审阅批注',
        commentPlaceholder: '你看了什么？哪里还需要改？（会作为你的下一条消息发给 Agent）',
        footer: '状态只来自记录在案的检查与人工确认——绝不来自模型的口头承诺。零模型。',
        targetVersion: '审阅版本 v',
        latestVersion: '最新',
        history: '版本记录',
        openInTab: '打开走查标签页',
        dismiss: '收起',
        backToReview: '回到审阅',
        acceptWithGaps: '本次验收会把未验证项作为已知缺口记录在案。',
        nothingToAccept: '暂时没有可验收的版本。',
        close: '关闭',
        askAgent: '让 Agent 规划验收清单',
        askingAgent: '已请求 Agent…',
        agentAsked: '已发给 Agent：等它用 walk_plan 立验收项，清单就会出现在这里。',
        askAgentFailed: '无法请求 Agent：',
        sample: '查看示例回执',
        renderFirst: '运行检查并生成回执',
        evidenceTitle: '证据台账',
        evidenceNone: '还没有采集到工具证据。',
        evidenceMore: '条 — 查看全部',
        openReceipt: '打开走查页',
        exportReceipt: '导出 HTML',
        exporting: '导出中…',
        exportFailed: '导出失败：',
        openReceiptFailed: '无法打开走查页。',
        compareTitle: '相对上一版的变化',
        compareNone: '相对上一版没有状态变化。',
        compareFixed: '修好',
        compareRegressed: '回归',
        compareAdded: '新增',
        compareRemoved: '移除',
        compareChanged: '变化',
        tailTitle: '交付走查已就绪',
        tailReview: '审阅',
        tailOpen: '打开回执',
        chipAccepted: '已验收',
        chipReady: '待验收',
        chipFailed: '未通过',
        chipUnverified: '未验证',
        showDetails: '展开详情',
      },
    }

    const EMPTY = {
      v: 1,
      title: '',
      goal: '',
      counts: { passed: 0, failed: 0, unverified: 0, waived: 0, total: 0 },
      items: [],
      evidence: [],
      versions: [],
      acceptance: null,
      latestVersion: 0,
      latestFile: '',
      canAccept: false,
      phase: 'plan',
      updatedAt: 0,
    }

    /* --------------------------- pure helpers --------------------------- */

    const STATUS_ICON = { passed: '✓', failed: '✕', unverified: '○', waived: '–' }

    function pct(part, total) {
      if (!(total > 0)) return 0
      return Math.max(0, Math.min(100, Math.round((part / total) * 100)))
    }

    function countsLine(counts, t) {
      const c = counts ?? EMPTY.counts
      return `${c.passed}/${c.total} ${t('passed')} · ${c.failed} ${t('failed')} · ${c.unverified} ${t('unverified')}`
    }

    /** The review message sent back into the session from the panel. */
    function buildFeedbackMessage(data, note, options = {}) {
      const translation = typeof options.t === 'function' ? options.t : (key) => key
      const version = data?.latestVersion || 0
      const items = Array.isArray(data?.items) ? data.items : []
      const lines = []
      const trimmed = String(note ?? '').trim()
      lines.push(version > 0
        ? `Walkthrough review on v${version} — please address the notes below, then call walk_render again.`
        : 'Walkthrough review — please address the notes below, keep the acceptance checklist up to date, then call walk_render.')
      let flagged = 0
      for (const item of items) {
        let reason = ''
        if (item.status === 'failed') reason = item.checkDetail ? `failed: ${item.checkDetail}` : 'failed'
        else if (item.status === 'unverified' && item.required) reason = 'unverified'
        if (reason !== '') {
          flagged += 1
          lines.push(`- ${item.id} [${reason}] ${item.statement}`)
        }
      }
      if (trimmed !== '') {
        lines.push('')
        lines.push(trimmed)
      } else if (flagged === 0) {
        return null
      }
      if (flagged > 0 && trimmed === '') {
        lines.push('')
        lines.push('Fix or prove the flagged items (or tell me why an item should be waived); do not mark them passed yourself.')
      }
      return lines.join('\n')
    }

    function acceptCommandLine(note) {
      const clean = String(note ?? '').replace(/\s+/g, ' ').trim().slice(0, 180)
      return clean === '' ? '/walkthrough accept' : `/walkthrough accept ${clean}`
    }

    /** Pull a readable text out of the commands remote result shapes. */
    function commandResultText(result) {
      if (result === null || result === undefined) return ''
      if (typeof result === 'string') return result
      if (typeof result.text === 'string') return result.text
      if (result.value !== undefined && result.value !== null) {
        if (typeof result.value === 'string') return result.value
        if (typeof result.value.text === 'string') return result.value.text
      }
      if (result.error !== undefined && result.error !== null) return String(result.error.message ?? result.error)
      return ''
    }

    function commandFailed(result) {
      if (result === null || result === undefined) return true
      if (result.ok === false) return true
      if (result.value !== undefined && result.value !== null && result.value.kind === 'error') return true
      if (typeof result.kind === 'string' && result.kind === 'error') return true
      return false
    }

    const SAMPLE_URL = 'https://yomxxx.github.io/dsh-walkthrough/demo/cart-totals.html'
    const PLAN_NUDGE = '请先用 walk_plan 为这个任务立 2–5 条可验收的条目，每项尽量带确定性检查；完成后 walk_render。'

    /** The DSH document-preview address for a workspace-relative receipt path. */
    function receiptAddress(sessionId, relPath) {
      const normalized = String(relPath ?? '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      const encoded = normalized.split('/').map((part) => encodeURIComponent(part).replace(/%3A/gi, ':')).join('/')
      return `dsh-resource://file/session/${encodeURIComponent(String(sessionId ?? ''))}/${encoded}`
    }

    function revealEvidence(id) {
      if (typeof document === 'undefined') return
      try {
        const node = document.getElementById(`dsw-ev-${id}`)
        if (node === null) return
        if ('open' in node) node.open = true
        if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
      } catch { /* evidence may not be on screen */ }
    }

    function comparisonParts(comparison, t) {
      const summary = comparison?.summary
      if (summary === null || summary === undefined) return []
      return [
        [summary.fixed, t('compareFixed')],
        [summary.regressed, t('compareRegressed')],
        [summary.added, t('compareAdded')],
        [summary.removed, t('compareRemoved')],
        [summary.changed, t('compareChanged')],
      ].filter(([n]) => Number(n) > 0).map(([n, label]) => `${n} ${label}`)
    }

    /* ------------------------------ styles ------------------------------ */

    const CSS = `
.dsw-wrap{display:flex;flex-direction:column;gap:14px;padding:14px 14px 20px;font-family:var(--dsw-font-family,system-ui,-apple-system,"PingFang SC",sans-serif);color:var(--dsw-alias-label-primary,#1c1915);font-size:13px;line-height:1.55;height:100%;overflow:auto;box-sizing:border-box}
.dsw-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));background:var(--dsw-alias-bg-layer-2,transparent);color:var(--dsw-alias-label-primary,inherit);font-size:12px;cursor:pointer;white-space:nowrap}
.dsw-chip:hover{border-color:var(--dsw-alias-brand-primary,#1f6f5c)}
.dsw-chip .n{font-variant-numeric:tabular-nums;font-weight:650}
.dsw-chip .dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#9a9285)}
.dsw-chip .dot.warn{background:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-chip .dot.bad{background:var(--dsw-alias-state-error-primary,#b42318)}
.dsw-chip .dot.ready{background:var(--dsw-alias-brand-primary,#1f6f5c)}
.dsw-chip .dot.accepted{background:var(--dsw-alias-state-success-primary,#17803d)}
.dsw-head{display:flex;flex-direction:column;gap:4px}
.dsw-title{font-family:var(--dsw-font-family-serif,"Iowan Old Style","Songti SC",Georgia,serif);font-size:19px;font-weight:620;line-height:1.25;margin:0;letter-spacing:-.005em}
.dsw-goal{margin:0;color:var(--dsw-alias-label-secondary,#6b6355);font-size:12.5px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.dsw-verdict{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));border-radius:14px;padding:12px 12px 10px;background:var(--dsw-alias-bg-layer-1,transparent);display:flex;flex-direction:column;gap:8px}
.dsw-verdict-top{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.dsw-big{font-size:26px;font-weight:680;font-variant-numeric:tabular-nums;letter-spacing:-.02em;line-height:1}
.dsw-big small{font-size:13px;font-weight:500;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-verdict .of{font-size:12px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-bar{display:flex;height:8px;border-radius:99px;overflow:hidden;background:var(--dsw-alias-border-l2,rgba(0,0,0,.08));gap:2px}
.dsw-bar span{display:block;height:100%;border-radius:99px}
.dsw-seg-passed{background:var(--dsw-alias-state-success-primary,#17803d)}
.dsw-seg-failed{background:var(--dsw-alias-state-error-primary,#b42318)}
.dsw-seg-unverified{background:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-seg-waived{background:var(--dsw-alias-state-idle-primary,#6b7280)}
.dsw-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-legend b{color:var(--dsw-alias-label-primary,#1c1915);font-weight:650;font-variant-numeric:tabular-nums}
.dsw-legend .sw{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:4px}
.dsw-banner{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:10px;font-size:12px;border:1px solid transparent}
.dsw-banner.ok{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#17803d) 12%,transparent);color:var(--dsw-alias-state-success-primary,#17803d)}
.dsw-banner.stale{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#a15c07) 12%,transparent);color:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-banner.err{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#b42318) 12%,transparent);color:var(--dsw-alias-state-error-primary,#b42318)}
.dsw-list{display:flex;flex-direction:column;gap:8px}
.dsw-item{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));border-radius:12px;padding:10px 10px 9px 13px;position:relative;background:var(--dsw-alias-bg-layer-1,transparent);overflow:hidden}
.dsw-item::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dsw-alias-border-l2,rgba(0,0,0,.12))}
.dsw-item.passed::before{background:var(--dsw-alias-state-success-primary,#17803d)}
.dsw-item.failed::before{background:var(--dsw-alias-state-error-primary,#b42318)}
.dsw-item.unverified::before{background:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-item.waived::before{background:var(--dsw-alias-state-idle-primary,#6b7280)}
.dsw-item-head{display:flex;align-items:flex-start;gap:8px}
.dsw-id{font-family:var(--dsw-font-family-mono,ui-monospace,Menlo,monospace);font-size:10.5px;color:var(--dsw-alias-label-secondary,#6b6355);padding-top:2px;flex:none}
.dsw-statement{flex:1;min-width:0;font-weight:560;overflow-wrap:anywhere}
.dsw-pill{flex:none;font-size:10.5px;font-weight:650;padding:1px 7px;border-radius:99px;white-space:nowrap}
.dsw-pill.passed{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#17803d) 14%,transparent);color:var(--dsw-alias-state-success-primary,#17803d)}
.dsw-pill.failed{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#b42318) 14%,transparent);color:var(--dsw-alias-state-error-primary,#b42318)}
.dsw-pill.unverified{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#a15c07) 14%,transparent);color:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-pill.waived{background:color-mix(in srgb,var(--dsw-alias-state-idle-primary,#6b7280) 14%,transparent);color:var(--dsw-alias-state-idle-primary,#6b7280)}
.dsw-detail{margin:4px 0 0 24px;color:var(--dsw-alias-label-secondary,#6b6355);font-size:12px;overflow-wrap:anywhere}
.dsw-checks{margin:6px 0 0 24px;padding:0;list-style:none;display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-checks code{font-family:var(--dsw-font-family-mono,ui-monospace,Menlo,monospace);font-size:11px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));padding:1px 5px;border-radius:5px;color:var(--dsw-alias-label-primary,#1c1915);overflow-wrap:anywhere}
.dsw-note{margin:6px 0 0 24px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-note b{color:var(--dsw-alias-label-primary,#1c1915);font-weight:600}
.dsw-empty{border:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.15));border-radius:12px;padding:14px;text-align:center;color:var(--dsw-alias-label-secondary,#6b6355);font-size:12px}
.dsw-empty b{display:block;color:var(--dsw-alias-label-primary,#1c1915);font-size:13px;margin-bottom:3px}
.dsw-section-label{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#6b6355);font-weight:650;margin:2px 0 0}
.dsw-compose{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));padding-top:12px;margin-top:2px}
.dsw-compose textarea{width:100%;box-sizing:border-box;min-height:70px;resize:vertical;border-radius:10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-1,transparent);color:inherit;font:inherit;font-size:12.5px;padding:8px 10px;line-height:1.5}
.dsw-compose textarea:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#1f6f5c)}
.dsw-actions{display:flex;flex-wrap:wrap;gap:6px}
.dsw-btn{appearance:none;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));background:var(--dsw-alias-bg-layer-2,transparent);color:inherit;border-radius:9px;padding:5px 10px;font:inherit;font-size:12px;font-weight:560;cursor:pointer;white-space:nowrap}
.dsw-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary,#1f6f5c)}
.dsw-btn.primary{background:var(--dsw-alias-brand-primary,#1f6f5c);border-color:var(--dsw-alias-brand-primary,#1f6f5c);color:#fff}
.dsw-btn.warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#a15c07) 45%,transparent);color:var(--dsw-alias-state-warn-primary,#a15c07)}
.dsw-btn:disabled{opacity:.5;cursor:not-allowed}
.dsw-hint{font-size:11px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-versions{display:flex;flex-wrap:wrap;gap:5px}
.dsw-ver{font-family:var(--dsw-font-family-mono,ui-monospace,Menlo,monospace);font-size:10.5px;padding:1px 7px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-ver.cur{border-color:var(--dsw-alias-brand-primary,#1f6f5c);color:var(--dsw-alias-brand-primary,#1f6f5c)}
.dsw-verbutton{background:none;cursor:pointer}
.dsw-foot{font-size:10.5px;color:var(--dsw-alias-label-secondary,#6b6355);line-height:1.45;padding-top:4px}
.dsw-tab-title{display:inline-flex;align-items:center;gap:5px;font-size:12px}
.dsw-overlay{position:fixed;inset:0;z-index:60;display:flex;justify-content:flex-end;background:rgba(0,0,0,.28)}
.dsw-overlay-card{width:min(420px,94vw);height:100%;background:var(--dsw-alias-bg-base,#fffdf8);color:var(--dsw-alias-label-primary,#1c1915);box-shadow:-12px 0 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden}
.dsw-overlay-bar{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.08));font-weight:600}
.dsw-item-toggle{appearance:none;border:0;background:none;padding:0;margin:0;color:inherit;font:inherit;text-align:left;flex:1;min-width:0;display:flex;align-items:flex-start;gap:4px;cursor:pointer}
.dsw-caret{flex:none;width:12px;color:var(--dsw-alias-label-secondary,#6b6355);font-size:10px;padding-top:3px}
.dsw-evidence{display:flex;flex-direction:column;gap:6px}
.dsw-ev{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));border-radius:9px;padding:5px 8px;font-size:11.5px}
.dsw-ev summary{cursor:pointer;display:flex;gap:6px;align-items:baseline;min-width:0}
.dsw-evkind{flex:none;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-evsum{overflow-wrap:anywhere}
.dsw-evbody{padding:6px 0 2px;display:flex;flex-direction:column;gap:4px}
.dsw-evbody pre{margin:0;max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));padding:6px;border-radius:6px;font-size:10.5px}
.dsw-evbody .dsw-note{margin:0}
.dsw-evlink{appearance:none;border:0;background:none;padding:0;color:var(--dsw-alias-brand-primary,#1f6f5c);font-size:11px;text-align:left;cursor:pointer;text-decoration:underline;overflow-wrap:anywhere}
.dsw-evlinks{display:flex;flex-direction:column;gap:2px;margin:6px 0 0 24px}
.dsw-link{appearance:none;border:0;background:none;padding:0;color:var(--dsw-alias-brand-primary,#1f6f5c);font-size:11.5px;cursor:pointer;text-align:left;text-decoration:underline}
.dsw-actionrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dsw-delta{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.1));border-left:3px solid var(--dsw-alias-brand-primary,#1f6f5c);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:5px}
.dsw-delta-title{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#6b6355);font-weight:650}
.dsw-delta-sum{font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-delta-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px;font-size:11.5px}
.dsw-delta-list li{display:flex;flex-wrap:wrap;gap:3px 6px;align-items:baseline}
.dsw-delta-id{font-family:var(--dsw-font-family-mono,ui-monospace,Menlo,monospace);font-size:10.5px;color:var(--dsw-alias-label-secondary,#6b6355)}
.dsw-tail{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-left:3px solid var(--dsw-alias-brand-primary,#1f6f5c);border-radius:12px;padding:10px 12px;font-size:12px}
.dsw-tail-title{font-weight:650}
.dsw-tail-actions{display:flex;gap:6px;margin-left:auto}
`

    /* ----------------------------- views ------------------------------ */

    function chipTone(data) {
      const counts = data.counts ?? EMPTY.counts
      if (data.items.length === 0) return 'empty'
      if (data.acceptance !== null && data.acceptance !== undefined && data.acceptance.current !== false) return 'accepted'
      if (counts.failed > 0) return 'bad'
      if (counts.unverified > 0) return 'warn'
      return 'ready'
    }

    function ChipView(props) {
      const { data, t } = props
      const counts = data.counts
      const tone = chipTone(data)
      const label = data.items.length === 0
        ? t('tab')
        : `${counts.passed}/${counts.total}`
      const suffix = data.items.length === 0
        ? null
        : tone === 'accepted' ? t('chipAccepted')
          : tone === 'bad' ? t('chipFailed')
            : tone === 'warn' ? t('chipUnverified')
              : t('chipReady')
      return h('button', {
        type: 'button',
        className: 'dsw-chip',
        title: data.items.length === 0 ? t('chipEmpty') : t('chipTitle'),
        onClick: props.onOpen,
      },
        h('span', { className: `dot ${tone === 'empty' ? 'empty' : tone}`, 'aria-hidden': true }),
        h('span', { className: 'n' }, label),
        suffix !== null ? h('span', null, suffix) : null,
      )
    }

    function evidenceSummary(entry) {
      if (entry === null || typeof entry !== 'object') return ''
      if (entry.kind === 'terminal') return `$ ${entry.command ?? entry.summary ?? ''}`
      return entry.summary ?? entry.path ?? entry.id ?? ''
    }

    function EvidenceEntry({ entry }) {
      const meta = [
        entry.id,
        typeof entry.exitCode === 'number' ? `exit ${entry.exitCode}` : '',
        entry.path,
      ].filter(Boolean).join(' · ')
      return h('details', { className: 'dsw-ev', id: `dsw-ev-${entry.id}` },
        h('summary', null,
          h('span', { className: 'dsw-evkind' }, entry.kind),
          h('span', { className: 'dsw-evsum' }, evidenceSummary(entry)),
        ),
        h('div', { className: 'dsw-evbody' },
          meta !== '' ? h('div', { className: 'dsw-note' }, meta) : null,
          typeof entry.excerpt === 'string' && entry.excerpt !== '' ? h('pre', null, entry.excerpt) : null,
        ),
      )
    }

    function EvidenceList({ evidence, t }) {
      const list = Array.isArray(evidence) ? evidence : []
      const [showAll, setShowAll] = React.useState(false)
      if (list.length === 0) {
        return h('div', { className: 'dsw-evidence' },
          h('div', { className: 'dsw-section-label' }, t('evidenceTitle')),
          h('div', { className: 'dsw-hint' }, t('evidenceNone')),
        )
      }
      const newestFirst = list.slice().reverse()
      const shown = showAll ? newestFirst : newestFirst.slice(0, 12)
      return h('div', { className: 'dsw-evidence' },
        h('div', { className: 'dsw-section-label' }, `${t('evidenceTitle')} (${list.length})`),
        shown.map((entry) => h(EvidenceEntry, { key: entry.id, entry })),
        !showAll && list.length > 12
          ? h('button', { type: 'button', className: 'dsw-link', onClick: () => setShowAll(true) }, `${list.length - 12} ${t('evidenceMore')}`)
          : null,
      )
    }

    function ItemRow({ item, t, evidenceById }) {
      const [open, setOpen] = React.useState(false)
      const showChecks = open || item.status === 'failed'
      const linked = Array.isArray(item.evidence)
        ? item.evidence.map((id) => evidenceById?.get?.(id)).filter(Boolean).slice(0, 6)
        : []
      return h('div', { className: `dsw-item ${item.status}` },
        h('div', { className: 'dsw-item-head' },
          h('span', { className: 'dsw-id' }, item.id),
          h('button', {
            type: 'button',
            className: 'dsw-item-toggle',
            'aria-expanded': showChecks,
            title: t('showDetails'),
            onClick: () => setOpen((value) => !value),
          },
            h('span', { className: 'dsw-caret', 'aria-hidden': true }, showChecks ? '▾' : '▸'),
            h('span', { className: 'dsw-statement' }, item.statement),
          ),
          h('span', { className: `dsw-pill ${item.status}` }, `${STATUS_ICON[item.status] ?? ''} ${t(item.status)}`),
        ),
        item.detail ? h('div', { className: 'dsw-detail' }, item.detail) : null,
        showChecks && Array.isArray(item.checks) && item.checks.length > 0
          ? h('ul', { className: 'dsw-checks' }, item.checks.map((check, index) => h('li', { key: index }, h('code', null, checkLabel(check, item)))))
          : null,
        showChecks && item.checkDetail ? h('div', { className: 'dsw-note' }, h('b', null, '· '), item.checkDetail) : null,
        item.manualConfirm
          ? h('div', { className: 'dsw-note' }, h('b', null, t('confirmed')), item.manualConfirm.note ? ` — ${item.manualConfirm.note}` : '')
          : null,
        item.waiver
          ? h('div', { className: 'dsw-note' }, h('b', null, `${t('waiver')}：`), item.waiver.reason)
          : null,
        Array.isArray(item.notes) && item.notes.length > 0
          ? item.notes.slice(-1).map((note, index) => h('div', { key: index, className: 'dsw-note' }, h('b', null, `${t('note')}：`), note.text))
          : null,
        item.required === false ? h('div', { className: 'dsw-note' }, t('optional')) : null,
        linked.length > 0
          ? h('div', { className: 'dsw-evlinks' },
            linked.map((entry) => h('button', {
              key: entry.id,
              type: 'button',
              className: 'dsw-evlink',
              onClick: () => revealEvidence(entry.id),
            }, `${entry.id} · ${evidenceSummary(entry)}`)),
          )
          : null,
      )
    }

    function checkLabel(check, item) {
      if (check === null || typeof check !== 'object') return 'check'
      if (check.kind === 'command') return `$ ${check.run}`
      if (check.kind === 'file-exists') return `file exists: ${check.path}`
      if (check.kind === 'file-contains') return `file ${check.path} ~ /${check.pattern}/`
      if (check.kind === 'http') return `GET ${check.url} → ${check.expectStatus ?? 200}`
      return check.instructions ? `manual: ${check.instructions}` : 'manual'
    }

    function ComparisonBlock({ comparison, t, items }) {
      if (comparison === null || comparison === undefined) return null
      const statements = new Map((items ?? []).map((item) => [item.id, item.statement]))
      const changes = Array.isArray(comparison.changes) ? comparison.changes : []
      const parts = comparisonParts(comparison, t)
      return h('div', { className: 'dsw-delta' },
        h('div', { className: 'dsw-delta-title' }, `${t('compareTitle')} · v${comparison.from} → v${comparison.to}`),
        h('div', { className: 'dsw-delta-sum' }, parts.length > 0 ? parts.join(' · ') : t('compareNone')),
        changes.length > 0
          ? h('ul', { className: 'dsw-delta-list' },
            changes.map((change) => h('li', { key: change.id },
              h('span', { className: 'dsw-delta-id' }, change.id),
              h('span', null, `${change.from ? t(change.from) : '—'} → ${change.to ? t(change.to) : '—'}`),
              h('span', null, statements.get(change.id) ?? ''),
            )),
          )
          : null,
      )
    }

    /**
     * The full review panel. Props: data (projection view), t, sessionId,
     * onSendBack(message), onCommand(line) -> Promise<{ok, text}>.
     */
    function PanelView(props) {
      const { data, t, sessionId, onSendBack, onCommand, onNudge, onOpenReceipt } = props
      const [note, setNote] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [message, setMessage] = React.useState(null)
      const counts = data.counts ?? EMPTY.counts
      const version = data.latestVersion || 0
      const accepted = data.acceptance
      const acceptedCurrent = accepted !== null && accepted !== undefined && accepted.current !== false
      const evidenceById = new Map((data.evidence ?? []).map((entry) => [entry.id, entry]))
      const failureKeys = {
        send: 'sendBackFailed',
        accept: 'acceptFailed',
        recheck: 'recheckFailed',
        export: 'exportFailed',
        nudge: 'askAgentFailed',
      }

      const run = async (kind, fn) => {
        if (busy !== '') return
        setBusy(kind)
        setMessage(null)
        try {
          await fn()
        } catch (error) {
          setMessage({ tone: 'err', text: `${t(failureKeys[kind] ?? 'recheckFailed')}${String(error?.message ?? error)}` })
        } finally {
          setBusy('')
        }
      }

      const sendBack = () => run('send', async () => {
        const text = buildFeedbackMessage(data, note, { t })
        if (text === null) {
          setMessage({ tone: 'err', text: t('sendBackNeedsText') })
          return
        }
        const result = await onSendBack(text)
        if (result?.ok === false) {
          setMessage({ tone: 'err', text: `${t('sendBackFailed')}${result.error ?? ''}` })
          return
        }
        setNote('')
        setMessage({ tone: 'ok', text: t('sendBackDone') })
      })

      const accept = () => run('accept', async () => {
        if (!data.canAccept || version === 0) {
          setMessage({ tone: 'err', text: t('nothingToAccept') })
          return
        }
        const result = await onCommand(acceptCommandLine(note))
        if (result.ok === false) {
          setMessage({ tone: 'err', text: `${t('acceptFailed')}${result.text ?? ''}` })
          return
        }
        setMessage({ tone: 'ok', text: t('acceptedDone') })
      })

      const recheck = () => run('recheck', async () => {
        const result = await onCommand('/walkthrough recheck')
        if (result.ok === false) {
          setMessage({ tone: 'err', text: `${t('recheckFailed')}${result.text ?? ''}` })
          return
        }
        setMessage({ tone: 'ok', text: t('recheckDone') })
      })

      const askAgent = () => run('nudge', async () => {
        if (typeof onNudge !== 'function') {
          setMessage({ tone: 'err', text: t('askAgentFailed') })
          return
        }
        const result = await onNudge(PLAN_NUDGE)
        if (result?.ok === false) {
          setMessage({ tone: 'err', text: `${t('askAgentFailed')}${result.error ?? ''}` })
          return
        }
        setMessage({ tone: 'ok', text: t('agentAsked') })
      })

      const exportReceipt = () => run('export', async () => {
        const result = await onCommand('/walkthrough export')
        if (result.ok === false) {
          setMessage({ tone: 'err', text: `${t('exportFailed')}${result.text ?? ''}` })
          return
        }
        setMessage({ tone: 'ok', text: result.text || t('exportReceipt') })
      })

      const openReceipt = (file) => {
        if (typeof onOpenReceipt !== 'function' || typeof file !== 'string' || file === '') {
          setMessage({ tone: 'err', text: t('openReceiptFailed') })
          return
        }
        try {
          const opened = onOpenReceipt(file)
          if (opened === false) setMessage({ tone: 'err', text: t('openReceiptFailed') })
        } catch (error) {
          setMessage({ tone: 'err', text: `${t('openReceiptFailed')} ${String(error?.message ?? error)}` })
        }
      }

      if (data.items.length === 0) {
        return h('div', { className: 'dsw-wrap' },
          h('div', { className: 'dsw-head' },
            h('h2', { className: 'dsw-title' }, t('reviewTitle')),
          ),
          h('div', { className: 'dsw-empty' }, h('b', null, t('planTitle')), t('planHint')),
          h('div', { className: 'dsw-actionrow' },
            h('button', {
              type: 'button',
              className: 'dsw-btn primary',
              disabled: busy !== '',
              onClick: askAgent,
            }, busy === 'nudge' ? t('askingAgent') : t('askAgent')),
            h('a', { className: 'dsw-link', href: SAMPLE_URL, target: '_blank', rel: 'noopener noreferrer' }, t('sample')),
          ),
          message !== null ? h('div', { className: `dsw-banner ${message.tone}` }, h('span', { 'aria-hidden': true }, message.tone === 'ok' ? '✓' : '!'), h('span', null, message.text)) : null,
          h('div', { className: 'dsw-foot' }, t('footer')),
        )
      }

      const segments = [
        ['passed', counts.passed], ['failed', counts.failed], ['unverified', counts.unverified], ['waived', counts.waived],
      ].filter(([, n]) => n > 0)

      return h('div', { className: 'dsw-wrap' },
        h('div', { className: 'dsw-head' },
          h('h2', { className: 'dsw-title' }, data.title || t('reviewTitle')),
          data.goal ? h('p', { className: 'dsw-goal' }, data.goal) : null,
        ),
        version > 0 ? h('div', { className: 'dsw-actionrow' },
          h('button', { type: 'button', className: 'dsw-btn', onClick: () => openReceipt(data.latestFile) }, t('openReceipt')),
          h('button', { type: 'button', className: 'dsw-btn', disabled: busy !== '', onClick: exportReceipt }, busy === 'export' ? t('exporting') : t('exportReceipt')),
        ) : null,
        h('div', { className: 'dsw-verdict' },
          h('div', { className: 'dsw-verdict-top' },
            h('span', { className: 'dsw-big' }, `${counts.passed}`, h('small', null, ` / ${counts.total}`)),
            h('span', { className: 'of' }, `${t('passed')}${version > 0 ? ` · v${version}` : ''}`),
          ),
          h('div', { className: 'dsw-bar', role: 'img', 'aria-label': countsLine(counts, t) },
            segments.map(([name, n]) => h('span', { key: name, className: `dsw-seg-${name}`, style: { width: `${pct(n, Math.max(1, counts.total))}%` } })),
          ),
          h('div', { className: 'dsw-legend' },
            h('span', null, h('i', { className: 'sw dsw-seg-passed' }), h('b', null, counts.passed), ` ${t('passed')}`),
            h('span', null, h('i', { className: 'sw dsw-seg-failed' }), h('b', null, counts.failed), ` ${t('failed')}`),
            h('span', null, h('i', { className: 'sw dsw-seg-unverified' }), h('b', null, counts.unverified), ` ${t('unverified')}`),
            counts.waived > 0 ? h('span', null, h('i', { className: 'sw dsw-seg-waived' }), h('b', null, counts.waived), ` ${t('waived')}`) : null,
          ),
          accepted
            ? h('div', { className: `dsw-banner ${acceptedCurrent ? 'ok' : 'stale'}` },
              h('span', { 'aria-hidden': true }, acceptedCurrent ? '✓' : '!'),
              h('span', null, acceptedCurrent
                ? `${t('accepted')} · v${accepted.version} · ${t('acceptedNote')}${accepted.note ? ` — ${accepted.note}` : ''}`
                : `${t('acceptedStale')} (v${accepted.version})`),
            )
            : null,
        ),
        h(ComparisonBlock, { comparison: data.comparison ?? null, t, items: data.items }),
        version === 0 ? h('div', { className: 'dsw-banner stale' }, h('span', { 'aria-hidden': true }, '!'), h('span', null, t('collectHint'))) : null,
        message !== null ? h('div', { className: `dsw-banner ${message.tone}` }, h('span', { 'aria-hidden': true }, message.tone === 'ok' ? '✓' : '!'), h('span', null, message.text)) : null,
        h('div', { className: 'dsw-list' }, data.items.map((item) => h(ItemRow, { key: item.id, item, t, evidenceById }))),
        h(EvidenceList, { evidence: data.evidence, t }),
        Array.isArray(data.versions) && data.versions.length > 1
          ? h('div', null,
            h('div', { className: 'dsw-section-label' }, `${t('history')} (${data.versions.length})`),
            h('div', { className: 'dsw-versions' }, data.versions.slice(-8).map((entry) => (
              typeof entry.file === 'string' && entry.file !== ''
                ? h('button', {
                  key: entry.v,
                  type: 'button',
                  className: `dsw-ver dsw-verbutton ${entry.v === version ? 'cur' : ''}`,
                  title: t('openReceipt'),
                  onClick: () => openReceipt(entry.file),
                }, `v${entry.v} · ${entry.counts?.passed ?? 0}/${entry.counts?.total ?? 0}`)
                : h('span', { key: entry.v, className: `dsw-ver ${entry.v === version ? 'cur' : ''}` }, `v${entry.v} · ${entry.counts?.passed ?? 0}/${entry.counts?.total ?? 0}`)
            ))),
          )
          : null,
        h('div', { className: 'dsw-compose' },
          h('label', { className: 'dsw-section-label', htmlFor: `dsw-note-${sessionId ?? 'x'}` }, t('commentLabel')),
          h('textarea', {
            id: `dsw-note-${sessionId ?? 'x'}`,
            value: note,
            placeholder: t('commentPlaceholder'),
            onChange: (event) => setNote(event.target.value),
            disabled: busy !== '',
          }),
          h('div', { className: 'dsw-actions' },
            h('button', { type: 'button', className: 'dsw-btn warn', disabled: busy !== '', onClick: sendBack }, busy === 'send' ? t('sending') : t('sendBack')),
            h('button', { type: 'button', className: 'dsw-btn primary', disabled: busy !== '' || !data.canAccept || acceptedCurrent || version === 0, onClick: accept }, busy === 'accept' ? t('accepting') : t('accept')),
            h('button', { type: 'button', className: `dsw-btn${data.phase === 'collect' ? ' primary' : ''}`, disabled: busy !== '', onClick: recheck }, busy === 'recheck' ? t('rechecking') : (data.phase === 'collect' ? t('renderFirst') : t('recheck'))),
          ),
          counts.unverified > 0 && data.canAccept
            ? h('div', { className: 'dsw-hint' }, t('acceptWithGaps'))
            : null,
        ),
        h('div', { className: 'dsw-foot' }, t('footer')),
      )
    }

    /* -------------------------- runtime wiring -------------------------- */

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        get: () => state,
        set: (patch) => { state = { ...state, ...patch }; for (const listener of listeners) { try { listener() } catch { /* ignore */ } } },
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
      }
    }

    function Guarded(Component, fallback) {
      class Boundary extends React.Component {
        constructor(props) { super(props); this.state = { failed: false } }
        static getDerivedStateFromError() { return { failed: true } }
        componentDidCatch(error) { try { console.error('dsh-walkthrough: render failed', error) } catch { /* ignore */ } }
        render() {
          if (this.state.failed) return typeof fallback === 'function' ? fallback() : null
          return h(Component, this.props)
        }
      }
      Boundary.displayName = `Guarded(${Component.name || 'Component'})`
      return Boundary
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'remote', 'remote:commands'],
      apply(ctx) {
        const NS_LOCAL = NS
        const DICT_REF = DICT
        ctx.effect(() => ctx.locale.register(NS_LOCAL, DICT_REF), 'dsh-walkthrough: dictionaries')
        const translate = (key, options) => {
          try {
            const bound = ctx.locale.bind(NS)
            const value = bound(key, options)
            if (typeof value === 'string' && value !== '' && value !== key) return value
          } catch { /* fall through */ }
          return DICT.en[key] ?? key
        }
        const store = createStore({ open: false, native: false, opener: null, openReceipt: null })

        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.setAttribute('data-plugin-css', JSON.stringify(NS))
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => { tag.remove() }
        }, 'dsh-walkthrough: styles')

        const openPanel = () => {
          const current = store.get()
          if (typeof current.opener === 'function') {
            try { current.opener(); return } catch { /* fall through */ }
          }
          store.set({ open: true })
        }

        const callCommand = async (sessionId, line) => {
          try {
            const result = await ctx.remote.commands.execute(sessionId, line, [])
            return { ok: !commandFailed(result), text: commandResultText(result) }
          } catch (error) {
            return { ok: false, text: String(error?.message ?? error) }
          }
        }

        const sendPrompt = async (sessionId, text) => {
          try {
            const binding = ctx.sessions.binding(sessionId)
            if (binding === undefined || binding === null) return { ok: false, error: 'unknown session' }
            const result = await binding.session.prompt([{ type: 'text', text }], 'queue')
            if (result !== null && result !== undefined && result.ok === false) {
              return { ok: false, error: String(result.error?.message ?? 'prompt rejected') }
            }
            return { ok: true }
          } catch (error) {
            return { ok: false, error: String(error?.message ?? error) }
          }
        }

        const renderPanel = (props) => {
          const data = props.data ?? EMPTY
          const t = props.t ?? translate
          const sessionId = props.sessionId ?? ''
          return h(PanelView, {
            data,
            t,
            sessionId,
            onSendBack: (text) => sendPrompt(sessionId, text),
            onCommand: (line) => callCommand(sessionId, line),
            onNudge: (text) => sendPrompt(sessionId, text),
            onOpenReceipt: (file) => {
              const opener = store.get().openReceipt
              if (typeof opener !== 'function') return false
              try {
                opener(sessionId, file)
                return true
              } catch {
                return false
              }
            },
          })
        }

        /* Native right-sidebar tab (preferred surface). */
        ctx.inject(['sidebarRight', 'sidebarRightTabs'], (scope) => {
          scope.effect(() => scope.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            priority: 'extension',
            title: () => translate('tab'),
            guide: [{
              id: 'walkthrough',
              order: 40,
              title: () => translate('tab'),
              description: () => translate('guideDescription'),
            }],
          }), 'dsh-walkthrough: sidebar type')

          const TabBody = Guarded(function WalkthroughTab(props) {
            const projected = typeof props.useProjection === 'function' ? props.useProjection(KEY, (value) => value) : undefined
            if (projected === undefined || projected === null) {
              return h('div', { className: 'dsw-wrap' }, h('div', { className: 'dsw-empty' }, props.t ? props.t('tabEmpty') : translate('tabEmpty')))
            }
            return renderPanel({ data: projected, t: props.t ?? translate, sessionId: props.sessionId })
          }, () => h('div', { className: 'dsw-wrap' }, h('div', { className: 'dsw-empty' }, translate('tabEmpty'))))
          scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
            locale: NS,
          }, TabBody)), 'dsh-walkthrough: native sidebar body')

          const TabTitle = function WalkthroughTabTitle() {
            return h('span', { className: 'dsw-tab-title' }, '✓', translate('tab'))
          }
          scope.effect(() => scope.slots.inject('sidebar.right.pane.tab.title', () => scope.slots.register({
            name: 'sidebar.right.pane.tab.title',
            key: TAB_ID,
          }, TabTitle)), 'dsh-walkthrough: native sidebar title')

          scope.effect(() => {
            const canOpen = typeof scope.sidebarRight.openResource === 'function'
            store.set({
              native: true,
              opener: () => scope.sidebarRight.openTab(TAB_KIND),
              openReceipt: canOpen ? (sessionId, file) => scope.sidebarRight.openResource(receiptAddress(sessionId, file)) : null,
            })
            return () => store.set({ native: false, opener: null, openReceipt: null })
          }, 'dsh-walkthrough: native sidebar availability')
        })

        /* Header chip + overlay fallback. */
        const Chip = Guarded(function WalkthroughChip(props) {
          const projected = typeof props.useProjection === 'function' ? props.useProjection(KEY, (value) => value) : undefined
          if (projected === undefined || projected === null) return null
          const t = props.t ?? translate
          return h(ChipView, { data: projected, t, native: store.get().native, onOpen: openPanel })
        }, () => null)
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'dsh-walkthrough',
          order: 0,
          locale: NS,
        }, Chip))

        const Overlay = Guarded(function WalkthroughOverlay(props) {
          const [open, setOpen] = React.useState(store.get().open)
          React.useEffect(() => store.subscribe(() => setOpen(store.get().open)), [])
          const projected = typeof props.useProjection === 'function' ? props.useProjection(KEY, (value) => value) : undefined
          if (!open || projected === undefined || projected === null) return null
          const t = props.t ?? translate
          return h('div', {
            className: 'dsw-overlay',
            role: 'dialog',
            'aria-label': t('tab'),
            onClick: (event) => { if (event.target === event.currentTarget) store.set({ open: false }) },
          },
            h('div', { className: 'dsw-overlay-card' },
              h('div', { className: 'dsw-overlay-bar' },
                h('span', null, t('tab')),
                h('button', { type: 'button', className: 'dsw-btn', onClick: () => store.set({ open: false }) }, t('close')),
              ),
              renderPanel({ data: projected, t, sessionId: props.sessionId }),
            ),
          )
        }, () => null)
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-walkthrough-panel',
          order: 58,
          locale: NS,
        }, Overlay))

        /* A small "walkthrough ready" card after the turn that rendered one. */
        const TurnTail = Guarded(function WalkthroughTurnTail(props) {
          const projected = typeof props.useProjection === 'function' ? props.useProjection(KEY, (value) => value) : undefined
          if (projected === undefined || projected === null || !(projected.latestVersion > 0)) return null
          const accepted = projected.acceptance
          if (accepted !== null && accepted !== undefined && accepted.current !== false) return null
          const latest = Array.isArray(projected.versions) ? projected.versions[projected.versions.length - 1] : undefined
          const latestSeq = typeof latest?.seq === 'number' ? latest.seq : null
          const startSeq = typeof props.turn?.start?.seq === 'number' ? props.turn.start.seq : null
          const endSeq = typeof props.seq === 'number' ? props.seq : null
          if (latestSeq === null || endSeq === null || latestSeq > endSeq || (startSeq !== null && latestSeq < startSeq)) return null
          const t = props.t ?? translate
          const counts = projected.counts ?? EMPTY.counts
          return h('div', { className: 'dsw-tail' },
            h('span', { className: 'dsw-tail-title' }, `${t('tailTitle')} · v${projected.latestVersion}`),
            h('span', null, `${counts.passed}/${counts.total} ${t('passed')}`),
            h('div', { className: 'dsw-tail-actions' },
              h('button', { type: 'button', className: 'dsw-btn', onClick: openPanel }, t('tailReview')),
              typeof props.openFile === 'function' && typeof projected.latestFile === 'string' && projected.latestFile !== ''
                ? h('button', { type: 'button', className: 'dsw-btn', onClick: () => props.openFile(projected.latestFile) }, t('tailOpen'))
                : null,
            ),
          )
        }, () => null)
        ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail',
          id: 'dsh-walkthrough',
          order: 40,
          locale: NS,
        }, TurnTail))
      },
      /** Pure helpers and views exported for unit tests and the static preview. */
      __test: {
        DICT,
        EMPTY,
        CSS,
        buildFeedbackMessage,
        acceptCommandLine,
        commandResultText,
        commandFailed,
        countsLine,
        checkLabel,
        pct,
        PanelView,
        ChipView,
        ItemRow,
        comparisonParts,
        chipTone,
        receiptAddress,
        evidenceSummary,
        EvidenceList,
        ComparisonBlock,
      },
    }
  },
})
