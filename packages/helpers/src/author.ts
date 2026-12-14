import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import ts from 'typescript'
import { CapabilityRequest, HelperDescriptor, HelperProposal, LocatorCandidate } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import type { Broker, Request } from '@tickettest/sessions'
import { catalog, compatible } from './catalog.js'
import { affected, checkBindings, type Suite } from './graph.js'

const prompt = readFileSync(new URL('../prompts/helper.md', import.meta.url), 'utf8')
export interface Job {
  request: CapabilityRequest
  path: string
  locators: { locator: LocatorCandidate; operation: 'click' | 'fill' }[]
  routes: string[]
}

function base(root: string, path: string) {
  const file = workspacePath(root, path)
  return existsSync(file) ? digest(readFileSync(file)) : null
}

function shared(input: CapabilityRequest) {
  const request = CapabilityRequest.parse(input)
  request.callers = [...new Set(request.callers)]
  if (!request.complexSetup && request.callers.length < 2) throw new Error('Keep single use inline')
  return request
}

export async function author(root: string, broker: Broker, ticket: string, job: Job) {
  const request = shared(job.request)
  const path = HelperProposal.shape.path.parse(job.path)
  const before = base(root, path)
  const sources = new Map([
    ['instructions', prompt],
    ['capability', JSON.stringify(request)],
    [
      'observations',
      JSON.stringify({
        locators: job.locators.map(({ locator, operation }) => ({
          locator: LocatorCandidate.parse(locator),
          operation,
        })),
        routes: job.routes,
      }),
    ],
    ['base', before ?? 'new'],
  ])
  const input: Request = {
    ticket,
    role: 'helper-author',
    sources,
    allowedInputs: [...sources.keys()],
    allowedWrites: [path],
  }
  const result = await broker.propose(input)
  if (result.questions.length || result.changes.length !== 1 || result.findings.length !== 1)
    throw new Error('Incomplete helper proposal')
  return HelperProposal.parse({
    ...JSON.parse(result.findings[0]!.text),
    path,
    base: before,
    contents: result.changes[0]!.contents,
  })
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unsupported helper patch')
}

// Accept only observed action chains. No general consumer code runs in this process.
function validate(job: Job, patch: HelperProposal) {
  const { path, contents } = patch
  const { args } = job.request
  requireValid(path === job.path && args[0]?.type === 'Page')
  const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true)
  requireValid(!ts.transpileModule(contents, { fileName: path, reportDiagnostics: true }).diagnostics?.length)
  const [imp, fn] = file.statements
  requireValid(
    file.statements.length === 2 &&
      imp &&
      ts.isImportDeclaration(imp) &&
      /^import\s+type\s*\{\s*Page\s*\}\s*from\s*(['"])@playwright\/test\1;?$/.test(imp.getText(file)),
  )
  requireValid(
    fn &&
      ts.isFunctionDeclaration(fn) &&
      fn.body &&
      fn.name &&
      !fn.asteriskToken &&
      !fn.typeParameters &&
      fn.type?.getText(file) === 'Promise<void>' &&
      fn.modifiers?.length === 2 &&
      fn.modifiers[0]?.kind === ts.SyntaxKind.ExportKeyword &&
      fn.modifiers[1]?.kind === ts.SyntaxKind.AsyncKeyword &&
      fn.parameters.length === args.length,
  )
  for (const [i, p] of fn.parameters.entries()) {
    requireValid(
      !p.initializer &&
        !p.modifiers &&
        !p.questionToken &&
        !p.dotDotDotToken &&
        p.name.getText(file) === args[i]!.name &&
        p.type?.getText(file) === args[i]!.type &&
        ['Page', 'string', 'boolean', 'number'].includes(args[i]!.type),
    )
  }
  function chain(node: ts.Expression): string[] {
    if (ts.isIdentifier(node) && node.text === args[0]!.name) return []
    requireValid(
      ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        !node.questionDotToken &&
        !node.expression.questionDotToken,
    )
    const method = node.expression.name.text
    const prefix = chain(node.expression.expression)
    const [first, options] = node.arguments
    if (method === 'contentFrame' && !node.arguments.length) return [...prefix, method]
    requireValid(
      first &&
        ts.isStringLiteral(first) &&
        options &&
        ts.isObjectLiteralExpression(options) &&
        node.arguments.length === 2,
    )
    const props = new Map<string, string | boolean>()
    for (const prop of options.properties) {
      requireValid(
        ts.isPropertyAssignment(prop) &&
          ts.isIdentifier(prop.name) &&
          (ts.isStringLiteral(prop.initializer) || prop.initializer.kind === ts.SyntaxKind.TrueKeyword),
      )
      props.set(prop.name.text, ts.isStringLiteral(prop.initializer) ? prop.initializer.text : true)
    }
    requireValid(props.size === options.properties.length && props.get('exact') === true)
    if (method === 'getByTitle' && props.size === 1) return [...prefix, method, first.text]
    const name = props.get('name')
    requireValid(method === 'getByRole' && props.size === 2 && typeof name === 'string')
    return [...prefix, method, first.text, name]
  }
  const controls = job.locators.map(({ locator, operation }) => {
    const l = LocatorCandidate.parse(locator)
    return JSON.stringify([
      operation,
      ...l.frame.flatMap((f) => ['getByTitle', f, 'contentFrame']),
      ...(l.scope ? ['getByRole', l.scope.role, l.scope.name] : []),
      'getByRole',
      l.role,
      l.name,
    ])
  })
  requireValid(fn.body.statements.length)
  for (const stmt of fn.body.statements) {
    requireValid(ts.isExpressionStatement(stmt) && ts.isAwaitExpression(stmt.expression))
    const call = stmt.expression.expression
    requireValid(
      ts.isCallExpression(call) &&
        ts.isPropertyAccessExpression(call.expression) &&
        !call.questionDotToken &&
        !call.expression.questionDotToken,
    )
    const receiver = chain(call.expression.expression)
    const arg = call.arguments[0]
    const method = call.expression.name.text
    if (method === 'goto') {
      requireValid(
        !receiver.length &&
          call.arguments.length === 1 &&
          arg &&
          ts.isStringLiteral(arg) &&
          /^\/(?!\/)[\w/.-]*$/.test(arg.text) &&
          !arg.text.includes('..') &&
          job.routes.includes(arg.text),
      )
    } else {
      requireValid(
        controls.includes(JSON.stringify([method, ...receiver])) &&
          ((method === 'click' && !arg) ||
            (method === 'fill' &&
              call.arguments.length === 1 &&
              arg &&
              ts.isIdentifier(arg) &&
              args.some((a) => a.type === 'string' && a.name === arg.text))),
      )
    }
  }
  return catalog(new Map([[path, contents]]))[0]!
}

export type Check = { kind: 'positive' | 'failure' } | { kind: 'spec'; path: string }
export interface Workshop extends Job {
  root: string
  suite: Suite
  // Trusted host binds generated callers and runs each snapshot in a fresh isolated environment.
  bind: (entry: ReturnType<typeof catalog>[number], caller: string, source: string) => string
  run: (check: Check, files: ReadonlyMap<string, string>, patch: HelperProposal) => Promise<boolean>
}

const dir = '.tickettest/helpers'

// SQLite releases the exclusive writer reservation even on abrupt process exit.
async function reserve(root: string, key: string) {
  const db = new DatabaseSync(workspacePath(root, dir + '/' + digest(key) + '.sqlite'))
  const deadline = Date.now() + 90000
  try {
    for (;;) {
      try {
        db.exec('BEGIN IMMEDIATE')
        return db
      } catch (error) {
        if ((error as { errcode?: number }).errcode !== 5 || Date.now() >= deadline) throw error
        await delay(25)
      }
    }
  } catch (error) {
    db.close()
    throw error
  }
}

function canonicalPath(root: string, request: CapabilityRequest, proposed: HelperProposal) {
  // An explicit edit must stay on its approved base.
  if (proposed.base !== null) return proposed.path
  for (const name of readdirSync(workspacePath(root, dir))) {
    if (!/^[a-f0-9]{64}-new\.json$/.test(name)) continue
    const draft = JSON.parse(readFileSync(workspacePath(root, dir + '/' + name), 'utf8'))
    const helper = HelperDescriptor.parse(draft.descriptor)
    if (compatible(request, helper)) continue
    const path = HelperProposal.shape.path.parse(helper.path)
    if (name === digest(path.toLowerCase()) + '-new.json' && base(root, path) === null) return path
  }
  return proposed.path
}

export async function stage(input: Workshop, proposal: HelperProposal) {
  const { root, suite, bind, run } = input
  const request = shared(input.request)
  const callers = request.callers
  const proposed = HelperProposal.parse(proposal)
  requireValid(proposed.path === input.path)
  mkdirSync(workspacePath(root, dir), { recursive: true, mode: 0o700 })
  const { suite: scope, app, role, action: label } = request
  const capability = await reserve(root, JSON.stringify([scope, app, role, label]))
  let lock: DatabaseSync | undefined
  try {
    const path = canonicalPath(root, request, proposed)
    lock = await reserve(root, path.toLowerCase())
    const saved = workspacePath(
      root,
      dir + '/' + digest(path.toLowerCase()) + '-' + (proposed.base ?? 'new') + '.json',
    )
    if (base(root, path) !== proposed.base || (path !== proposed.path && base(root, proposed.path) !== null))
      throw new Error('Stale helper base')
    if (proposed.base !== null) {
      const existing = readFileSync(workspacePath(root, path), 'utf8')
      const previous = ts.createSourceFile(path, existing, ts.ScriptTarget.Latest, true)
      requireValid(
        previous.statements.filter((s) => !ts.isImportDeclaration(s) || !s.importClause?.isTypeOnly)
          .length === 1 && catalog(new Map([[path, existing]])).length === 1,
      )
    }
    const winner = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : undefined
    const patch = winner ? HelperProposal.parse(winner.patch) : proposed
    requireValid(patch.base === proposed.base)
    const prior = winner ? HelperDescriptor.parse(winner.descriptor) : undefined
    if (prior) {
      const mismatch = compatible(request, prior)
      if (mismatch) throw new Error(mismatch)
    }
    const entry = validate(
      { ...input, request: prior ? { ...request, args: prior.args } : request, path },
      patch,
    )
    if (prior && (prior.path !== entry.path || prior.digest !== entry.digest || prior.name !== entry.name))
      throw new Error('Stale draft')
    const files = new Map(suite.files)
    for (const spec of suite.specs) {
      workspacePath(root, spec)
      requireValid(files.has(spec) && spec !== path)
    }
    files.set(path, patch.contents)
    for (const caller of callers) {
      requireValid(suite.specs.includes(caller))
      files.set(caller, bind(entry, caller, files.get(caller)!))
    }
    checkBindings(files, callers, entry)
    const selection = affected({ ...suite, files }, path)
    const specs = [...new Set(selection.specs)]
    if (callers.some((c) => !specs.includes(c))) throw new Error('Incomplete caller selection')
    const checks: Check[] = [
      { kind: 'positive' },
      { kind: 'failure' },
      ...specs.map((path) => ({ kind: 'spec' as const, path })),
    ]
    for (const check of checks) {
      if ((await run(check, new Map(files), structuredClone(patch))) !== true)
        throw new Error('Failed helper check ' + (check.kind === 'spec' ? check.path : check.kind))
    }
    if (base(root, path) !== proposed.base) throw new Error('Stale helper base')
    const { callers: _, complexSetup, ...action } = request
    const descriptor = prior ?? HelperDescriptor.parse({ ...action, ...entry, observed: patch.positive })
    if (!winner) atomicWrite(saved, JSON.stringify({ patch, descriptor }))
    return { decision: winner ? 'reuse' : 'staged', descriptor, files, specs, all: selection.all, patch }
  } finally {
    lock?.close()
    capability.close()
  }
}
