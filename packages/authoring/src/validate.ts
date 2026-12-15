import { createRequire } from 'node:module'
import { join, posix } from 'node:path'
import ts from 'typescript'
import { CollectedTest, type CandidateBundle, type SpecProposal, type Matrix } from '@tickettest/contracts'
import type { context, Job } from './author.js'

type Context = Pick<ReturnType<typeof context>,
  'input' | 'entries' | 'approved' | 'scenarios' | 'blocked' | 'current' | 'regressions'> & {
  helpers: { descriptor: { path: string; name: string; role: string }; callers: string[] }[]
}
function check(ok: unknown, message = 'Unsupported spec syntax'): asserts ok {
  if (!ok) throw new Error(message)
}

export function typecheck(root: string, paths: string[]) {
  const require = createRequire(import.meta.url)
  const program = ts.createProgram(
    paths.map((path) => join(root, path)),
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      paths: {
        '@playwright/test': [join(require.resolve('@playwright/test/package.json'), '../index.d.ts')],
      },
    },
  )
  const error = ts.getPreEmitDiagnostics(program)[0]
  if (error) throw new Error('Type check failed: ' + ts.flattenDiagnosticMessageText(error.messageText, ' '))
}

function literal(node: ts.Node): boolean {
  return (
    ts.isStringLiteral(node) ||
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isArrayLiteralExpression(node) && node.elements.length > 0 && node.elements.every(literal)) ||
    (ts.isObjectLiteralExpression(node) &&
      node.properties.every(
        (p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && literal(p.initializer),
      ))
  )
}

// Restrict generated checks to direct actions and assertions on observable page state.
function inspect(path: string, source: string, ctx: Context, fixtures: Job['fixtures'], used?: Set<string>) {
  check(!/@ts-|<reference|eslint-disable/.test(source))
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const imports = new Set<string>()
  const actions = new Map<string, string>()
  const tests = new Map<string, Map<string, ts.Statement>>()
  for (const stmt of file.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const names = stmt.importClause?.namedBindings
      check(
        ts.isStringLiteral(stmt.moduleSpecifier) &&
          names &&
          ts.isNamedImports(names) &&
          names.elements.length > 0 &&
          !stmt.importClause?.name &&
          !stmt.attributes,
        'Invalid import',
      )
      const id = stmt.moduleSpecifier.text
      const dependency = posix.join(posix.dirname(path), id.replace(/\.(js|ts)$/, '') + '.ts')
      for (const item of names.elements) {
        const name = item.name.text
        check(!item.propertyName && !imports.has(name) && name !== 'page' && name !== 'URL')
        if (id === '@playwright/test') check(['test', 'expect'].includes(name))
        else {
          check(/^\.\.?\//.test(id) && !id.includes('\\') && !dependency.startsWith('../'), 'Invalid import')
          if (name === 'test' || name === 'expect')
            check(Object.hasOwn(fixtures, dependency), 'Invalid fixture')
          else {
            check(
              ctx.helpers.some(
                (h) =>
                  h.descriptor.path === dependency && h.descriptor.name === name && h.callers.includes(path),
              ),
              'Unbound helper',
            )
            actions.set(name, dependency)
          }
        }
        imports.add(name)
      }
      continue
    }
    check(
      imports.has('test') &&
        imports.has('expect') &&
        ts.isExpressionStatement(stmt) &&
        ts.isCallExpression(stmt.expression) &&
        stmt.expression.expression.getText() === 'test' &&
        !stmt.expression.questionDotToken &&
        stmt.expression.arguments.length === 2,
    )
    const [title, fn] = stmt.expression.arguments
    check(title && ts.isStringLiteral(title) && !tests.has(title.text), 'Missing or duplicate title')
    check(
      fn &&
        ts.isArrowFunction(fn) &&
        ts.isBlock(fn.body) &&
        fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) &&
        fn.parameters.length === 1 &&
        /^\{\s*(page|request)\s*\}$/.test(fn.parameters[0]!.getText()),
    )
    const assertions = new Map<string, ts.Statement>()
    const api = fn.parameters[0]!.getText().includes('request')
    const locals = new Set(api ? [] : ['page'])
    function observed(node: ts.Expression): boolean {
      if (ts.isIdentifier(node)) return locals.has(node.text)
      if (ts.isNewExpression(node))
        return (
          node.expression.getText() === 'URL' &&
          node.arguments?.length === 1 &&
          node.arguments[0]!.getText() === 'page.url()'
        )
      if (ts.isPropertyAccessExpression(node))
        return (
          !node.questionDotToken &&
          ['searchParams', 'href'].includes(node.name.text) &&
          observed(node.expression)
        )
      return (
        ts.isCallExpression(node) &&
        !node.questionDotToken &&
        ts.isPropertyAccessExpression(node.expression) &&
        !node.expression.questionDotToken &&
        observed(node.expression.expression) &&
        [
          'getByRole',
          'getByLabel',
          'getByText',
          'getByTitle',
          'getByTestId',
          'contentFrame',
          'url',
          'get',
        ].includes(node.expression.name.text) &&
        node.arguments.every(literal)
      )
    }
    for (const line of fn.body.statements) {
      if (api) {
        // Only read a relative route and check its response status.
        check(
          ts.isExpressionStatement(line) &&
            /^expect\(\(await request\.get\((['"])\/(?!\/)[\w/-]*\1\)\)\.status\(\)\)\.toBe\([1-5]\d\d\)$/.test(
              line.expression.getText(),
            ),
          'Unsupported request assertion',
        )
        const expression = line.expression.getText()
        check(!assertions.has(expression), 'Ambiguous assertion')
        assertions.set(expression, line)
        continue
      }
      if (ts.isVariableStatement(line)) {
        const [v] = line.declarationList.declarations
        check(
          line.declarationList.flags & ts.NodeFlags.Const &&
            !line.modifiers &&
            line.declarationList.declarations.length === 1 &&
            v &&
            ts.isIdentifier(v.name) &&
            !imports.has(v.name.text) &&
            v.name.text !== 'URL' &&
            v.initializer &&
            observed(v.initializer),
        )
        locals.add(v.name.text)
        continue
      }
      check(ts.isExpressionStatement(line))
      const awaited = ts.isAwaitExpression(line.expression)
      const call = ts.isAwaitExpression(line.expression) ? line.expression.expression : line.expression
      check(ts.isCallExpression(call) && !call.questionDotToken)
      const method = call.expression
      if (ts.isIdentifier(method)) {
        check(
          awaited &&
            actions.has(method.text) &&
            call.arguments[0]?.getText() === 'page' &&
            call.arguments.slice(1).every(literal),
        )
        used?.add(actions.get(method.text) + '#' + method.text)
        continue
      }
      check(ts.isPropertyAccessExpression(method) && !method.questionDotToken)
      const receiver = method.expression
      if (ts.isCallExpression(receiver) && receiver.expression.getText() === 'expect') {
        const [actual, message] = receiver.arguments
        check(
          !receiver.questionDotToken &&
            actual &&
            observed(actual) &&
            (receiver.arguments.length === 1 ||
              (receiver.arguments.length === 2 && message && ts.isStringLiteral(message))),
        )
        const matcher = method.name.text
        if (matcher === 'toContainText') {
          const value = call.arguments[0]
          check(value && ts.isStringLiteral(value) && value.text.trim(), 'Empty substring')
        }
        if (matcher === 'toBe' || matcher === 'toEqual')
          check(
            ts.isCallExpression(actual) &&
              ts.isPropertyAccessExpression(actual.expression) &&
              ['get', 'url'].includes(actual.expression.name.text),
          )
        else
          check(
            awaited &&
              [
                'toHaveText',
                'toContainText',
                'toHaveValue',
                'toHaveURL',
                'toHaveTitle',
                'toHaveCount',
                'toBeVisible',
                'toBeHidden',
                'toBeDisabled',
                'toBeEnabled',
                'toBeChecked',
              ].includes(matcher),
          )
        check(
          matcher.startsWith('toBe') && matcher !== 'toBe'
            ? !call.arguments.length
            : call.arguments.length === 1 && literal(call.arguments[0]!),
        )
        const expression = line.expression.getText()
        check(!assertions.has(expression), 'Ambiguous assertion')
        assertions.set(expression, line)
      } else {
        check(
          awaited &&
            observed(receiver) &&
            ['click', 'goto', 'reload', 'fill', 'press', 'check', 'uncheck'].includes(method.name.text) &&
            call.arguments.every((a) => literal(a) || observed(a)),
        )
      }
    }
    check(assertions.size, 'Missing assertion')
    tests.set(title.text, assertions)
  }
  return tests
}

export function validate(job: Pick<Job, 'contract' | 'files' | 'fixtures'>, ctx: Context,
  proposal: SpecProposal, files: Map<string, string>, used?: Set<string>) {
  const { selections, bindings, changes } = proposal
  const sites: NonNullable<CandidateBundle['sites']> = []
  const paths = [...new Set(selections.map((s) => s.path))]
  const projects = [...new Set(ctx.scenarios.flatMap((c) => c.projects))]
  check(ctx.scenarios.length && proposal.input === ctx.input, 'Stale or empty proposal')
  check(
    changes.length === paths.filter((p) => selections.some((s) => s.path === p && s.mode !== 'reuse')).length,
    'Unexpected edits',
  )
  const key = (s: { path: string; title: string }) => JSON.stringify([s.path, s.title])
  const selected = new Set(selections.map(key))
  check(
    selected.size === selections.length && bindings.every((b) => selected.has(key(b))),
    'Invalid selection',
  )
  for (const c of ctx.approved)
    check(
      bindings.some((b) => !b.impact && b.claim === c.claim),
      'Uncovered claim',
    )
  for (const regression of ctx.regressions)
    check(
      bindings.some(
        (b) => b.claim === regression.claim && JSON.stringify(b.impact) === JSON.stringify(regression.impact),
      ),
      'Missing targeted regression',
    )
  for (const path of paths) {
    const choices = selections.filter((s) => s.path === path)
    const change = changes.find((c) => c.path === path)
    const original = ctx.current.find((c) => c.path === path)
    for (const { mode } of choices) {
      if (mode === 'reuse' || mode === 'extend') check(original, 'Undeclared spec')
      else check(path === ctx.entries[mode] && !job.files.has(path), 'Invalid new path')
    }
    check(Boolean(change) === choices.some((s) => s.mode !== 'reuse'), 'Missing or unrelated change')
    if (change) {
      check(change.base === (original?.base ?? null), 'Stale base')
      files.set(path, change.contents)
    }
    const source = files.get(path)!
    const tests = inspect(path, source, ctx, job.fixtures, used)
    const before = original && inspect(path, original.contents, ctx, job.fixtures)
    const additions: ts.Statement[] = []
    for (const choice of choices) {
      const assertions = tests.get(choice.title)
      const refs = bindings.filter((b) => key(b) === key(choice))
      check(assertions && refs.length, 'Missing test or binding')
      const states = new Set<string>()
      const required = refs.filter((r) => !r.impact)
      check(
        new Set(required.map((r) => r.assertion)).size === required.length,
        'Duplicate required assertion',
      )
      for (const ref of refs) {
        const claim = ctx.scenarios.find((c) => c.claim === ref.claim)
        const line = assertions.get(ref.assertion)
        check(claim && line, 'Missing claim or assertion')
        const approved = ctx.approved.find((c) => c.claim === ref.claim)
        const api = ref.assertion.startsWith('expect((await request.get(')
        if (api) check(approved?.observable === 'request', 'Unapproved request')
        sites[bindings.indexOf(ref)] = {
          start: line.getStart(),
          end: line.end,
          role: claim.role,
          api,
          ac: approved?.key ?? job.contract.claims.find((c) => c.id === ref.claim)!.key,
          expected:
            approved?.assertion ?? ctx.regressions.find((r) => r.claim === ref.claim)!.inferred!.expectation,
        }
        states.add(JSON.stringify([claim.role, claim.preconditions]))
        if (ctx.blocked.includes(ref.claim))
          check(ref.impact && choice.mode === 'temporary', 'Inferred check must stay temporary')
        if (ref.impact)
          check(
            ctx.regressions.some(
              (r) => r.claim === ref.claim && JSON.stringify(r.impact) === JSON.stringify(ref.impact),
            ),
            'Unapproved regression',
          )
        if (choice.mode === 'extend' && !before?.get(choice.title)?.has(ref.assertion)) additions.push(line)
      }
      for (const h of ctx.helpers.filter((h) => h.callers.includes(path)))
        check(
          refs.every((r) => ctx.scenarios.find((c) => c.claim === r.claim)?.role === h.descriptor.role),
          'Wrong helper role',
        )
      check(states.size === 1, 'Incompatible setup')
      if (choice.mode === 'extend')
        check(
          before?.has(choice.title) && refs.some((r) => !before.get(choice.title)!.has(r.assertion)),
          'No extension',
        )
    }
    if (original && change) {
      let restored = source
      for (const line of [...new Set(additions)].sort((a, b) => b.pos - a.pos))
        restored = restored.slice(0, line.pos) + restored.slice(line.end)
      check(restored === original.contents, 'Unrelated edit or lost coverage')
    }
    check(tests.size === choices.length, 'Unaccounted test')
  }
  return { paths, projects, sites }
}

export function inventory(matrix: Matrix, proposal: SpecProposal, collected: CollectedTest[]) {
  const expected = CollectedTest.array().parse(collected)
  const missing = new Set(
    proposal.selections.flatMap((s) =>
      matrix.projects.map((project) => JSON.stringify([s.path, s.title, project])),
    ),
  )
  const ids = new Set<string>()
  for (const { path, title, project, id } of expected) {
    check(
      !ids.has(id) && missing.delete(JSON.stringify([path, title, project])),
      'Duplicate or unexpected test',
    )
    ids.add(id)
  }
  check(!missing.size, 'Incomplete inventory')
  return expected
}
