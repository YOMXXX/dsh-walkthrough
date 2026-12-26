/** Synthetic session events for the fold tests; no real session data is used. */
export const SESSION_ID = 'session-11111111-2222-3333-4444-555555555555'

export function header(overrides = {}) {
  return {
    version: 4,
    id: SESSION_ID,
    createdAt: 1_000_000,
    cwd: '/work/project',
    isSeeded: false,
    ...overrides,
  }
}

export function ev(type, data, seq, time = 1_000_000 + seq * 1000) {
  return { type, seq, time, data }
}

export function user(text, seq, source = { kind: 'user' }) {
  return ev('user/message', { role: 'user', id: `m-${seq}`, content: [{ type: 'text', text }], source }, seq)
}

export function call(name, args, turn, seq, callId = `call-${seq}`) {
  return ev('tool/call', { turn, step: 1, callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }, seq)
}

export function result(callId, text, turn, seq, options = {}) {
  const content = options.content ?? [{ type: 'text', text }]
  return ev('tool/result', {
    turn,
    step: 1,
    message: {
      role: 'tool',
      id: `r-${seq}`,
      toolCallId: callId,
      isError: options.isError === true,
      content,
    },
    ...(options.error === undefined ? {} : { error: options.error }),
    ...(options.meta === undefined ? {} : { meta: options.meta }),
  }, seq)
}

export function command(commandId, name, args, seq) {
  return ev('command/run', { commandId, name, args, source: { kind: 'user' } }, seq)
}

export function commandDone(commandId, seq, kind = 'success', text = '') {
  return ev('command/done', { commandId, kind, text }, seq)
}
