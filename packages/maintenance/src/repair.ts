import { globSync, mkdirSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual as equal } from 'node:util'
import ts from 'typescript'
import { FailureGroup, RepairProposal, ProofPlan } from '@tickettest/contracts'
import { Artifacts, digest } from '@tickettest/core'
import { affected, type Suite } from '@tickettest/helpers'
import { workspacePath } from '@tickettest/platform'
import { pinLocal } from '@tickettest/runner'
import { context, stage, type Host, type Job } from '@tickettest/authoring'
import { qualify, type ProofHost } from '@tickettest/verification'

// Only replace a unique literal in getByRole(role, { name, exact: true }).
function rename(source: string, { path, role, from, to }: RepairProposal) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const matches: ts.StringLiteral[] = []
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'getByRole'
    ) {
      const [kind, options] = node.arguments
      if (
        kind &&
        ts.isStringLiteral(kind) &&
        kind.text === role &&
        options &&
        ts.isObjectLiteralExpression(options) &&
        options.properties.length === 2 &&
        options.properties.some(
          (p) =>
            ts.isPropertyAssignment(p) &&
            p.name.getText() === 'exact' &&
            p.initializer.kind === ts.SyntaxKind.TrueKeyword,
        )
      ) {
        for (const p of options.properties)
          if (
            ts.isPropertyAssignment(p) &&
            p.name.getText() === 'name' &&
            ts.isStringLiteral(p.initializer) &&
            p.initializer.text === from
          )
            matches.push(p.initializer)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  const [match] = matches
  if (!match || matches.length !== 1) throw new Error('Missing or ambiguous locator')
  return source.slice(0, match.getStart()) + JSON.stringify(to) + source.slice(match.end)
}

export async function repair(
  store: Artifacts,
  original: Job,
  input: RepairProposal,
  approved: ProofPlan,
  host: Host &
    ProofHost & {
      identify(change: RepairProposal, project: string): Promise<{ count: number; sameElement: boolean }>
    },
  fixtures?: Suite['fixtures'],
) {
  const plan = ProofPlan.parse(approved)
  const change = RepairProposal.parse(input)
  const { path, base, incident } = change
  const group = FailureGroup.parse(JSON.parse(store.read(incident).toString()))
  const first = group.incidents[0]!.first
  store.read(first.evidence)
  const job = structuredClone(original)
  const source = job.files.get(path)
  const helper = job.helpers.find((h) => h.descriptor.path === path)
  const bindings = plan.checks.map(({ ac, source, expected, channel, prerequisites, ...b }) => b)
  if (
    group.cause !== 'locator' ||
    first.failure?.category !== 'locator' ||
    group.incidents.length !== 1 ||
    first.ticket !== job.contract.ticket ||
    change.contract !== job.contract.digest ||
    first.bundle !== pinLocal(job.root).digest ||
    !equal(first.deployment, plan.deployment) ||
    job.target.build !== plan.deployment.build ||
    job.target.url !== plan.deployment.url ||
    plan.source !== job.contract.revision ||
    !bindings.some((b, i) => equal(b, first.binding) && plan.checks[i]!.expected === first.expected) ||
    !source ||
    digest(source) !== base ||
    !helper ||
    helper.descriptor.digest !== base ||
    job.helpers.some((h) => h.patch || h.decision !== 'reuse')
  )
    throw new Error('Expected frozen locator incident and approved sources. Route behavior changes to 006')
  const specs = globSync('tests/**/*.spec.ts', { cwd: job.root }).map((p) => p.replaceAll('\\', '/'))
  if (specs.some((p) => !job.files.has(p))) throw new Error('Incomplete suite inventory')
  const affectedPaths = affected({ files: job.files, specs, fixtures }, path).specs
  const selections = Array.from(
    new Map(
      bindings.map(({ path, title }) => [
        JSON.stringify([path, title]),
        { path, title, mode: 'reuse' as const, rationale: 'Frozen repair check' },
      ]),
    ).values(),
  )
  if (
    !helper.callers.includes(first.binding.path) ||
    !affectedPaths.includes(first.binding.path) ||
    affectedPaths.some((p) => !selections.some((s) => s.path === p))
  )
    throw new Error('Missing affected caller')
  const contents = rename(source, change)
  helper.decision = 'staged'
  helper.descriptor.digest = digest(contents)
  helper.patch = {
    path,
    base,
    contents,
    example: first.binding.title,
    positive: change.to,
    failure: change.from,
  }
  const ctx = context(job)
  const projects = new Set(ctx.scenarios.flatMap((c) => c.projects))
  if (!projects.has(first.project)) throw new Error('Missing incident project')
  mkdirSync(workspacePath(job.root, '.tickettest/repairs'), { recursive: true, mode: 0o700 })
  writeFileSync(
    workspacePath(job.root, '.tickettest/repairs/' + first.evidence.digest),
    JSON.stringify(change),
    { flag: 'wx', mode: 0o600 },
  )
  for (const project of projects) {
    const result = await host.identify(structuredClone(change), project)
    if (result.count !== 1 || result.sameElement !== true) throw new Error('Unverified element identity')
  }
  const candidate = await stage(job, { input: ctx.input, changes: [], selections, bindings }, host)
  const proof = await qualify(candidate, { ...plan, candidate: candidate.digest }, host, store)
  return { job, candidate, proof, incident, reviewRequired: true }
}
