import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter'
import { appendFileSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { workspacePath } from '@tickettest/platform'

const local = (file: string, root = process.cwd()) => relative(root, file).split(sep).join('/')
const message = (error: TestError) => error.message || error.value || error.stack || 'Unknown worker error'
function identity(test: TestCase) {
  const project = test.parent.project()!
  const use = project.use as { browserName?: string, channel?: string }
  return {
    path: local(test.location.file), project: project.name, id: test.id,
    browser: use.channel || use.browserName || 'chromium',
  }
}

function emit(event: unknown) {
  appendFileSync(process.env.TICKETTEST_REPORT!, JSON.stringify(event) + '\n', { mode: 0o600 })
}

function attachment({ name, contentType, path, body }: TestResult['attachments'][number]) {
  if (path) {
    const root = dirname(process.env.TICKETTEST_REPORT!)
    const file = workspacePath(root, local(path, root))
    if (!statSync(file).isFile()) throw new Error('Invalid attachment')
    body = readFileSync(file)
  }
  if (!body) throw new Error('Missing attachment')
  return { name, contentType, digest: createHash('sha256').update(body).digest('hex'), bytes: body.length }
}

export default class EvidenceReporter implements Reporter {
  onBegin(config: FullConfig, suite: Suite) {
    emit({ begin: suite.allTests().map(identity) })
    if (!config.forbidOnly || suite.allTests().some(test => test.retries !== 0))
      emit({ error: 'Invalid qualification settings' })
  }

  onError(error: TestError) {
    emit({ error: message(error) })
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const failed = (steps: TestStep[]): TestStep | undefined => {
      for (const step of steps) {
        if (step.category === 'expect' && step.error) return step
        const inner = failed(step.steps)
        if (inner) return inner
      }
    }
    const assertion = result.status === 'failed' ? failed(result.steps) : undefined
    // Playwright may append a locator to the step title. The error retains the custom message.
    const firstLine = result.error?.message?.split('\n')[0]?.replace(/^Error: /, '').trim()
    const label = firstLine && assertion?.title.startsWith(firstLine) ? firstLine : assertion?.title
    const location = assertion?.location ?? result.error?.location ?? test.location
    const steps = []
    function* assertions(items: TestStep[]): Generator<TestStep> {
      for (const step of items) {
        if (step.category === 'expect' && step.location) yield step
        yield* assertions(step.steps)
      }
    }
    for (const step of assertions(result.steps)) {
      const startMs = step.startTime.getTime() - result.startTime.getTime()
      steps.push({ location: { ...step.location!, file: local(step.location!.file) },
        failed: !!step.error, startMs, endMs: startMs + step.duration })
    }
    const videos = []
    const attachments = []
    for (const item of result.attachments) {
      try {
        const ref = attachment(item)
        attachments.push(ref)
        if (item.contentType === 'video/webm' && item.path)
          videos.push({ path: local(item.path, dirname(process.env.TICKETTEST_REPORT!)), digest: ref.digest })
      }
      catch { emit({ error: 'Unsafe or unavailable attachment' }) }
    }
    const pages = test.annotations.filter(a => a.type === 'recording-start')
      .map(a => Number(a.description) - result.startTime.getTime())
    emit({ videos, attempt: { title: test.title, steps, pages,
      ...identity(test), status: result.status, expectedStatus: test.expectedStatus,
      retry: result.retry, started: result.startTime.toISOString(), durationMs: result.duration,
      errors: result.errors.map(message), assertion: label,
      location: { ...location, file: local(location.file) }, attachments,
    } })
  }

  onEnd(result: FullResult) {
    emit({ end: result.status })
  }

  printsToStdio() { return false }
}
