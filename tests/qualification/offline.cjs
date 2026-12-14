// Tripwire for the trusted standalone Node replay and its Playwright workers.
const { appendFileSync } = require('node:fs')
const { basename } = require('node:path')
const { Socket } = require('node:net')
const { ChildProcess } = require('node:child_process')
const log = (event) => appendFileSync(process.env.REPLAY_LOG, event + '\n')
log('loaded')
function deny() {
  log('denied')
  throw Error('External replay access denied')
}
const connect = Socket.prototype.connect
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0]
  const host = typeof options === 'object' ? options.host : args[1]
  if (host && typeof host === 'string' && !['127.0.0.1', 'localhost', '::1'].includes(host)) deny()
  return connect.apply(this, args)
}
const spawn = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (options) {
  if (/^(codex|claude|copilot|gh|az)(\.exe|\.cmd|\.js)?$/i.test(basename(options.file))) deny()
  return spawn.call(this, options)
}
