import { readFileSync } from 'node:fs'
import type { Browser, BrowserContextOptions, Locator, Page } from '@playwright/test'
import {
  DiscoveryScope,
  LocatorCandidate,
  ScoutAction,
  type AppMapEntry,
  type BehaviorContract,
  type ImpactFinding,
  type Observation,
  type TargetLease,
} from '@tickettest/contracts'
import { verifyContract, type resolveEvidence } from '@tickettest/intelligence'
import type { Broker } from '@tickettest/sessions'
import { ApplicationTarget, resolveURL } from '@tickettest/targets'
import { inventory, type Binding, type Source } from './inventory.js'
import { hash, lookup, save } from './map.js'

const prompt = readFileSync(new URL('../prompts/scout.md', import.meta.url), 'utf8')
type Control = LocatorCandidate & { click?: boolean; fill?: string }
type RequestPlan = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  route: string
  attempts?: number
  until?: number
}
export interface Plan extends Binding {
  claim: string
  project: string
  routes: string[]
  controls: Control[]
  goal?: LocatorCandidate
  handles?: ReadonlyMap<string, string>
  recording?: unknown[]
  record?: string
  write?: { method: Exclude<RequestPlan['method'], 'GET'>; route: string }
  request?: RequestPlan
}
export interface Discovery {
  root: string
  target: ApplicationTarget
  browser: Browser
  contract: BehaviorContract
  plans: Plan[]
  sources?: Source[]
  verification?: Awaited<ReturnType<typeof resolveEvidence>>['verification']
  findings?: ImpactFinding[]
  scout?: Broker
  budget?: number
  locale?: string
  viewport?: { width: number; height: number }
}

class Gap extends Error {}
function requireStep(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Gap(reason)
}

function locate(page: Page, candidate: LocatorCandidate) {
  let root: Page | Locator | ReturnType<Locator['contentFrame']> = page
  for (const title of candidate.frame) root = root.getByTitle(title, { exact: true }).contentFrame()
  const scope = candidate.scope
  const parent = scope ? root.getByRole(scope.role, { name: scope.name, exact: true }) : root
  return parent.getByRole(candidate.role, { name: candidate.name, exact: true })
}

interface Boundary {
  network: { route: string; method: string; status: number }[]
  blocked: string
}

async function guard(
  page: Page,
  plan: Plan,
  target: ApplicationTarget,
  issued: TargetLease,
  boundary: Boundary,
) {
  const context = page.context()
  const { config, records } = target.activeSession(issued)
  const owned = records[0]
  function endpoint(path: string) {
    if (path.split('/').includes(':record')) requireStep(owned, 'Owned fixture record required')
    requireStep(
      /^(?:https?:\/\/[^/]+)?\/(?!\/)[\w/:.-]*$/.test(path) && !path.includes('..'),
      'Unsupported route pattern',
    )
    const url = resolveURL(config, path.replace(/\/:record(?=\/|$)/g, '/' + owned)).url
    if (path.split('/').includes(':record'))
      requireStep(new URL(url).pathname.split('/').includes(owned!), 'Invalid record route')
    return url
  }
  const routes = new Map(plan.routes.map((route) => [route, endpoint(route)]))
  let writeAllowed = false
  async function identity() {
    try {
      await target.verifySession(issued, await context.storageState())
    } catch {
      throw new Gap('Role, tenant or account changed or expired')
    }
  }
  function permitted(method: string, url: string) {
    target.activeSession(issued)
    if (method === 'GET') return [...routes.values()].includes(url)
    const write = plan.write
    return (
      !!owned &&
      config.mode === 'isolated-writes' &&
      write?.method === method &&
      write.route.split('/').includes(':record') &&
      endpoint(write.route) === url
    )
  }
  context.on('page', (popup) => {
    boundary.blocked = 'Unexpected window'
    void popup.close()
  })
  page.on('download', (download) => {
    boundary.blocked = 'Download blocked'
    void download.cancel()
  })
  await context.routeWebSocket(/.*/, (socket) => {
    boundary.blocked = 'WebSocket blocked'
    void socket.close()
  })
  await context.route('**/*', async (route) => {
    try {
      const req = route.request()
      requireStep(
        !boundary.blocked && (req.method() === 'GET' || writeAllowed) && permitted(req.method(), req.url()),
        'Unapproved destination or method',
      )
      if (req.method() !== 'GET') {
        writeAllowed = false
        await identity()
      }
      const response = await route.fetch({ maxRedirects: 0, timeout: 3000 })
      try {
        requireStep(response.status() < 300 || response.status() >= 400, 'Redirect blocked')
        requireStep(!/attachment/i.test(response.headers()['content-disposition'] ?? ''), 'Download blocked')
        if (['xhr', 'fetch'].includes(req.resourceType())) {
          const pattern = [...routes].find(([, url]) => url === req.url())?.[0] ?? plan.write!.route
          boundary.network.push({ route: pattern, method: req.method(), status: response.status() })
        }
        await route.fulfill({ response })
      } finally {
        await response.dispose()
      }
    } catch (error) {
      boundary.blocked ||= error instanceof Gap ? error.message : 'Request unavailable'
      await route.abort().catch(() => {})
    }
  })
  async function click(loc: Locator) {
    writeAllowed = !!plan.write
    try {
      await loc.click()
    } finally {
      writeAllowed = false
    }
  }
  return { routes, endpoint, permitted, identity, click }
}

async function inspect(page: Page, plan: Plan, routes: Map<string, string>) {
  const controls = plan.controls.map(({ click, fill, ...candidate }, i) => ({
    id: 'e' + i,
    click,
    fill,
    locator: LocatorCandidate.parse(candidate),
  }))

  const route = [...routes].find(([, url]) => url === page.url())?.[0]
  requireStep(route, 'Unknown route')
  const elements = []
  for (const control of controls) {
    const loc = locate(page, control.locator)
    const count = await loc.count()
    if (!count) continue
    const unique = count === 1
    if (unique && !(await loc.isVisible())) continue
    elements.push({
      ...control,
      unique,
      enabled: unique && (await loc.isEnabled()),
      editable: unique && !!control.fill && (await loc.isEditable()),
      checked: unique && ['checkbox', 'radio'].includes(control.locator.role) && (await loc.isChecked()),
    })
  }
  const goal = plan.goal && locate(page, plan.goal)
  const count = goal ? await goal.count() : 0
  requireStep(count <= 1, 'Ambiguous goal requires scope')
  const reached = !!goal && count === 1 && (await goal.isVisible())
  const canvas = (await page.locator('canvas:visible').count()) > 0
  return { route, elements, reached, canvas }
}

export async function discover(options: Discovery) {
  const contract = verifyContract(options.contract)
  const { root, target, plans } = options
  let remaining = options.budget ?? 40
  requireStep(Number.isSafeInteger(remaining) && remaining > 0, 'Invalid discovery budget')
  const results = []
  for (const plan of plans) {
    const claim = contract.claims.find((c) => c.id === plan.claim && c.status === 'approved')
    requireStep(
      claim?.decision && claim.actor === plan.role && claim.projects.includes(plan.project),
      'Approved claim, role and project required',
    )
    const verification =
      options.verification?.filter((v) =>
        v.claims.some((c) => c.id === claim.id && c.scope === claim.scope),
      ) ?? []
    const findings = options.findings?.filter((f) => f.claim === claim.id) ?? []
    const result = { claim: claim.id, assertion: claim.decision.answer, verification, findings }
    const role = plan.role === 'public' ? undefined : plan.role
    const data = { role, projects: [plan.project], records: plan.record ? [plan.record] : [] }
    let lease: TargetLease | undefined
    try {
      requireStep(remaining > 0, 'Ticket action budget exhausted')
      requireStep(target.app === plan.app, 'Foreign application')
      const policy = await target.verify(data).catch(() => {
        throw new Gap('Target build, role or project unavailable')
      })
      const issued = target.lease(contract.ticket, 0, 1, role)
      await target.provision(data, issued).catch((error) => {
        if (error instanceof Error && error.message.startsWith('Cleanup incomplete')) throw error
        throw new Gap('Fixture or verified identity unavailable')
      })
      lease = issued
      const { config, state } = target.activeSession(lease)
      requireStep(!role || (state && typeof state === 'object'), 'Playwright storage state required')
      const hints = inventory(plan, config, options.sources)
      const scope = DiscoveryScope.parse({
        suite: plan.suite,
        app: target.app,
        target: hash([lease.target, config]),
        build: policy.build,
        role: plan.role,
        project: plan.project,
        locale: options.locale ?? 'en-US',
        viewport: options.viewport ?? { width: 1280, height: 720 },
        precondition: hash([claim.preconditions, plan.record]),
        goal: hash([claim.action, plan.controls, plan.routes, plan.goal, plan.write, plan.request]),
      })
      const entry: AppMapEntry = { scope, actions: [], observations: [], gap: null }
      const cached = lookup(root, scope)
      const context = await options.browser.newContext({
        locale: scope.locale,
        viewport: scope.viewport,
        serviceWorkers: 'block',
        acceptDownloads: false,
        storageState: state as BrowserContextOptions['storageState'],
      })
      const boundary: Boundary = { network: [], blocked: '' }
      try {
        context.setDefaultTimeout(3000)
        const page = await context.newPage()
        const { routes, endpoint, permitted, identity, click } = await guard(
          page,
          plan,
          target,
          issued,
          boundary,
        )
        function check() {
          requireStep(!boundary.blocked, boundary.blocked)
          target.activeSession(issued)
          requireStep(remaining > 0, 'Ticket action budget exhausted')
        }
        function observe(
          route: string,
          locator: LocatorCandidate | null,
          before: string,
          after: string,
          request?: Observation['request'],
        ) {
          const fact = { ...scope, route, frame: locator?.frame ?? [], locator, before, after, request }
          entry.observations.push({ ...fact, evidence: hash(fact) })
        }
        if (claim.decision.observable === 'ui' || plan.goal) {
          requireStep(plan.goal, 'Missing observable UI goal')
          const first = [...routes].find(([, url]) => hints.routes.includes(url)) ?? [...routes][0]
          requireStep(first, 'Missing approved route')
          const queue: unknown[] = cached && !cached.gap && !plan.write ? [...cached.actions] : []
          const recording = [...(plan.recording ?? [])]
          const candidates = hints.actions.filter((a) => a.route === first[1])
          const suggested = new Set(candidates.map((a) => a.journey)).size === 1 ? candidates : []
          let current: Awaited<ReturnType<typeof inspect>> | undefined
          const seen = new Set<string>()
          const filled = new Set<string>()
          while (!current?.reached) {
            check()
            await identity()
            let raw = queue.shift()
            if (!raw && !current) raw = { op: 'navigate', route: first[0] }
            if (!raw && current) {
              requireStep(!current.canvas || current.elements.length, 'Unsupported canvas UI')
              requireStep(
                current.elements.some((e) => e.unique) || !current.elements.length,
                'Ambiguous controls require scope',
              )
              raw = recording.shift()
              if (!raw && !plan.write && !cached && current.route === first[0]) {
                const step = suggested.shift()
                const matches = current.elements.filter(
                  (e) =>
                    e.unique &&
                    e.enabled &&
                    !e.locator.frame.length &&
                    !e.locator.scope &&
                    e.locator.role === step?.role &&
                    e.locator.name === step.name,
                )
                const match = matches.length === 1 && matches[0]
                if (match && step?.operation === 'click' && match.click)
                  raw = { op: 'click', element: match.id }
                if (match && step?.operation === 'fill' && match.fill && match.editable)
                  raw = { op: 'fill-from-handle', element: match.id, handle: match.fill }
                if (!raw) suggested.length = 0
              }
              if (!raw) {
                requireStep(options.scout, 'Missing scout or recording')
                const sources = new Map([
                  ['rules', prompt],
                  [
                    'state',
                    JSON.stringify({
                      action: claim.action,
                      role: plan.role,
                      goal: plan.goal,
                      routes: plan.routes,
                      current,
                      remaining,
                      hints: verification.map((v) => ({ hints: v.hints, gaps: v.gaps })),
                      findings: findings.map((f) => f.rationale),
                    }),
                  ],
                ])
                const proposal = await options.scout
                  .propose({
                    ticket: contract.ticket,
                    role: 'scout',
                    allowedInputs: [...sources.keys()],
                    sources,
                    beforeDispatch: check,
                  })
                  .catch(() => {
                    throw new Gap('Scout unavailable')
                  })
                await identity()
                requireStep(
                  !proposal.questions.length && proposal.findings.length === 1,
                  'One scout action required',
                )
                try {
                  raw = JSON.parse(proposal.findings[0]!.text)
                } catch {
                  throw new Gap('Invalid scout action')
                }
              }
            }
            const parsed = ScoutAction.safeParse(raw)
            requireStep(parsed.success, 'Invalid scout action')
            const action = parsed.data
            check()
            remaining--
            const before = hash([current, ...filled])
            let locator = null
            if (action.op === 'navigate') {
              const url = routes.get(action.route)
              requireStep(url, 'Unapproved navigation')
              const response = await page.goto(url).catch(() => {
                throw new Gap('Navigation failed')
              })
              requireStep(response?.ok(), 'Route unavailable')
            } else if (action.op === 'click' || action.op === 'fill-from-handle') {
              const element = current?.elements.find((e) => e.id === action.element)
              requireStep(element?.unique && element.enabled, 'Missing, ambiguous or disabled control')
              locator = element.locator
              const loc = locate(page, locator)
              if (action.op === 'click') {
                requireStep(
                  element.click && (await loc.getAttribute('download')) === null,
                  'Click or download denied',
                )
                await click(loc)
              } else {
                const value = plan.handles?.get(action.handle)
                requireStep(
                  element.editable && element.fill === action.handle && value !== undefined,
                  'Unavailable fill handle',
                )
                await loc.fill(value)
                requireStep((await loc.inputValue()) === value, 'Fixture value was not accepted')
                filled.add(element.id)
              }
            } else if (action.op === 'stop') throw new Gap('Scout stopped before goal')
            requireStep(!boundary.blocked, boundary.blocked)
            if (action.op === 'click') {
              try {
                await locate(page, plan.goal).waitFor({ state: 'visible', timeout: 1000 })
              } catch (error) {
                if (!(error instanceof Error && error.name === 'TimeoutError'))
                  throw new Gap('Goal locator unavailable or ambiguous')
              }
            }
            current = await inspect(page, plan, routes)
            const after = hash([current, ...filled])
            if (queue.length && cached?.observations[entry.actions.length]?.after !== after) queue.length = 0
            entry.actions.push(action)
            observe(current.route, locator, before, after)
            requireStep(!seen.has(after), 'Repeated state without progress')
            seen.add(after)
          }
          observe(current.route, plan.goal, hash(current), hash(current))
        }
        if (claim.decision.observable === 'request' || plan.request) {
          const api = plan.request
          requireStep(api, 'Missing authorized request fixture')
          const url = endpoint(api.route)
          const attempts = api.method === 'GET' ? (api.attempts ?? 1) : 1
          requireStep(Number.isSafeInteger(attempts) && attempts > 0, 'Invalid request budget')
          for (let i = 0; i < attempts; i++) {
            check()
            await identity()
            remaining--
            requireStep(
              api.method === 'GET' || permitted(api.method, url),
              'Write requires an approved owned record',
            )
            const response = await context.request
              .fetch(url, { method: api.method, maxRedirects: 0, timeout: 3000 })
              .catch(() => {
                throw new Gap('Request fixture unavailable')
              })
            const status = response.status()
            const attachment = response.headers()['content-disposition']
            await response.dispose()
            requireStep(status < 300 || status >= 400, 'Redirect blocked')
            requireStep(!/attachment/i.test(attachment ?? ''), 'Download blocked')
            observe(api.route, null, hash(api.method), hash(status), { method: api.method, status })
            if (!api.until || api.until === status) break
            requireStep(i + 1 < attempts, 'Status unconfirmed within budget')
          }
        }
        await identity()
        requireStep(!boundary.blocked, boundary.blocked)
      } catch (error) {
        entry.gap =
          boundary.blocked || (error instanceof Gap ? error.message : 'Browser, fixture or scout unavailable')
      } finally {
        await context.close()
      }
      save(root, entry)
      results.push({ ...result, hints, network: boundary.network, entry, gap: entry.gap })
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Cleanup incomplete')) throw error
      results.push({
        ...result,
        gap: error instanceof Gap ? error.message : 'Target or discovery unavailable',
      })
    } finally {
      if (lease && !(await target.release(lease)).clean) throw new Error('Cleanup incomplete for ' + lease.id)
    }
  }
  return results
}
