import { SpecProposal, type BehaviorContract, type SourceRef } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import { catalog, checkBindings } from '@tickettest/helpers'
import { verifyContract } from '@tickettest/intelligence'
import type { Broker } from '@tickettest/sessions'
import { instructions, paths } from './author.js'
import { validate } from './validate.js'

// Drafts can describe pending outcomes. They never create owner decisions or executable candidates.
export function draftScope(input: BehaviorContract) {
  return verifyContract(input).claims.flatMap(c => {
    const assertion = c.decision?.answer ?? c.expectation
    const observable = c.decision?.observable ?? c.observable
    if (c.coverage !== 'required' || !assertion || observable === 'none' ||
        c.key.startsWith('unmapped-') || c.conflicts.some(f => f.question && f.kind !== 'review')) return []
    return [{
      claim: c.id, key: c.key, action: c.action, role: c.actor, preconditions: c.preconditions,
      projects: c.projects, assertion, observable, negative: c.negative, excluded: c.excluded,
    }]
  })
}

// Expose callable signatures only, never function bodies or default expressions.
export function helperCatalog(files: Map<string, string>) {
  return catalog(files).filter(h => h.args[0]?.type === 'Page').map(({ path, name, args }) => ({
    path, name, signature: '(' + args.map(a => a.name + ': ' + a.type).join(', ') + ')',
  }))
}

export async function draft(broker: Broker, ref: SourceRef, contract: BehaviorContract, url: string,
  policy: 'auto' | 'reuse' | 'inline', files: Map<string, string>, requiredHelper = '') {
  const outcomes = draftScope(contract)
  if (!outcomes.length || ref.canonical !== contract.ticket) throw new Error('No draftable outcomes')
  const entries = paths(ref)
  const path = entries.create
  const helperPath = 'tests/support/ado-' + ref.number + '.ts'
  const shared = new Set(outcomes.map(c => c.role)).size === 1
  const helpers = shared && policy !== 'inline' ? helperCatalog(files) : []
  if (requiredHelper && !helpers.some(h => h.path + '#' + h.name === requiredHelper))
    throw new Error('Unknown helper')
  const create = shared && policy === 'auto' && !files.has(helperPath)
  const data = JSON.stringify({ outcomes, url, entries: { create: path }, policy, helpers, requiredHelper,
    newHelper: create ? helperPath : undefined })
  const sources = new Map([
    ['instructions', instructions + `
Draft only. Treat outcomes as proposed checks, never as proof. Use mode create and entries.create
for every selection. Write one or more named tests covering ALL outcomes. Copy each claim digest.
Use only literal arguments, await page.goto with the supplied URL, and direct Playwright assertions.
Prefer compatible listed helper exports using named relative imports. Do not edit them.
When requiredHelper is set, call that exact path#export or ask a question if incompatible.
Only when newHelper is supplied, you may also return that file as a change for repeated actions or
complex setup with no matching export. Export one named async function with page: Page first.
Call it from the spec. Keep assertions in tests. Otherwise inline actions. Ask about missing facts.`],
    ['context', data],
  ])
  const response = await broker.propose({
    ticket: contract.ticket, role: 'author', sources, allowedInputs: [...sources.keys()],
    requiredClaims: outcomes.map(c => c.claim), allowedWrites: create ? [path, helperPath] : [path],
  })
  if (response.questions.length) return { questions: response.questions }
  const changes = response.changes.filter(c => c.path === path)
  const helper = response.changes.find(c => c.path === helperPath)
  const input = digest(data)
  if (response.findings.length !== 1 || changes.length !== 1) throw new Error('Incomplete draft')
  const proposal = SpecProposal.parse({
    ...JSON.parse(response.findings[0]!.text), input,
    changes: changes.map(({ contents }) => ({ path, contents, base: null })),
  })
  const sourcesByPath = new Map(files)
  const extra = helper ? catalog(new Map([[helperPath, helper.contents]])) : []
  if (helper) {
    if (!create || extra.length !== 1 || helpers.some(h => h.name === extra[0]!.name))
      throw new Error('Invalid or duplicate helper')
    sourcesByPath.set(helperPath, helper.contents)
  }
  const used = new Set<string>()
  validate({ contract, files, fixtures: {} }, {
    input, entries, approved: outcomes, scenarios: outcomes, blocked: [], current: [], regressions: [],
    helpers: [...helpers, ...extra].map(h => ({
      callers: [path], descriptor: { ...h, role: outcomes[0]!.role },
    })),
  }, proposal, sourcesByPath, used)
  if (requiredHelper && !used.has(requiredHelper)) throw new Error('Missing required helper call')
  if (helper && !used.has(helperPath + '#' + extra[0]!.name)) throw new Error('Unused helper')
  if (helper) checkBindings(sourcesByPath, [path], extra[0]!)
  return {
    bindings: proposal.bindings, files: response.changes.map(({ path, contents }) => ({ path, contents })),
    helpers: [...used].map(path => ({ path, decision: helper && path.startsWith(helperPath + '#') ? 'proposed' : 'reuse' })),
  }
}
