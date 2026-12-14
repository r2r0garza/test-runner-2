import ts from 'typescript'
import type { EvidenceAnchor } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import type { inventory } from './repositories.js'

export const localLimit = 'Local call traversal truncated after four statements.'
type Inventory = ReturnType<typeof inventory>
export type Excerpt = {
  anchor: EvidenceAnchor
  node?: ts.Statement
  text: string
  code: string
  name?: string
  alias?: string
  calls: Map<string, number>
  dynamic: boolean
  test: boolean
}

function nameOf(node: ts.Statement) {
  if (ts.isFunctionDeclaration(node)) return node.name?.text
  if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.Const) {
    const [decl, ...rest] = node.declarationList.declarations
    if (decl && !rest.length && ts.isIdentifier(decl.name)) return decl.name.text
  }
}

// Parse only sanitized inventory data. Never load a checkout's configuration or execute its code.
function parse(a: EvidenceAnchor, lines: string[]) {
  const file = ts.createSourceFile(a.path, lines.join('\n'), ts.ScriptTarget.Latest, true)
  const parts: Excerpt[] = []
  for (const node of file.statements) {
    const from = node.getStart(file),
      to = node.getEnd()
    const first = file.getLineAndCharacterOfPosition(from)
    const last = file.getLineAndCharacterOfPosition(to)
    if (last.line - first.line >= 32 || to - from > 8000 || to <= from) continue
    const text = file.text.slice(from, to)
    if (Buffer.byteLength(text) > 8000) continue
    const start = first.line + 1,
      end = last.line + 1
    const columns =
      first.character || last.character !== lines[last.line]!.length
        ? { startColumn: first.character + 1, endColumn: last.character }
        : {}
    const anchor = {
      repository: a.repository,
      commit: a.commit,
      path: a.path,
      start,
      end,
      ...columns,
      digest: digest(text),
    }
    const calls = new Map<string, number>()
    const local = new Set<string>()
    function bind(name: ts.BindingName) {
      if (ts.isIdentifier(name)) local.add(name.text)
      else for (const element of name.elements) if (ts.isBindingElement(element)) bind(element.name)
    }
    let dynamic = false
    const variable = ts.isVariableStatement(node)
      ? node.declarationList.declarations[0]?.initializer
      : undefined
    const alias = variable && ts.isIdentifier(variable) && nameOf(node) ? variable.text : undefined
    const omit: [number, number][] = []
    function visit(n: ts.Node) {
      if (ts.isParameter(n) || ts.isVariableDeclaration(n)) bind(n.name)
      if (ts.isFunctionDeclaration(n) && n !== node && n.name) bind(n.name)
      if (ts.isCallExpression(n)) {
        const callee = n.expression
        if (ts.isIdentifier(callee)) calls.set(callee.text, (calls.get(callee.text) ?? 0) + 1)
        else if (!ts.isPropertyAccessExpression(callee)) dynamic = true
        for (const arg of n.arguments)
          if (ts.isStringLiteral(arg) && arg.text.startsWith('/')) calls.set(arg.text, 1)
      }
      if (ts.isStringLiteralLike(n) && /[(){}]/.test(n.text))
        omit.push([n.getStart(file) - from, n.end - from])
      if (
        (ts.isFunctionDeclaration(n) ||
          ts.isMethodDeclaration(n) ||
          ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) &&
            n !== variable &&
            !(
              ts.isCallExpression(n.parent) &&
              /^(route|test|it|describe)$/.test(n.parent.expression.getText(file))
            ))) &&
        n !== node
      ) {
        omit.push([n.getStart(file) - from, n.end - from])
        return
      }
      ts.forEachChild(n, visit)
    }
    visit(node)
    for (const name of local) if (calls.delete(name)) dynamic = true
    let code = text
    for (const [begin, finish] of omit.reverse()) code = code.slice(0, begin) + ' ' + code.slice(finish)
    code = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    const test =
      /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\./i.test(a.path) ||
      /^\s*(?:test|it|describe)\s*\(/.test(code)
    parts.push({ anchor, node, text, code, name: nameOf(node), alias, calls, dynamic, test })
  }
  return parts
}

// Only a direct return establishes the edit rule. Comparisons in logging or nested code do not.
export function viewerEditRule(part: Excerpt) {
  const fn = part.node
  if (
    part.test ||
    part.name !== 'edit' ||
    !fn ||
    !ts.isFunctionDeclaration(fn) ||
    fn.asteriskToken ||
    fn.body?.statements.length !== 1
  )
    return
  const statement = fn.body.statements[0]!
  if (!ts.isReturnStatement(statement) || !statement.expression) return
  const [viewer, record] = fn.parameters
  if (viewer?.name.getText() !== 'viewer' || viewer.dotDotDotToken) return
  const result = statement.expression.getText()
  if (result === 'true') return 'all'
  if (/^!\s*viewer$/.test(result)) return 'none'
  if (
    record?.name.getText() === 'record' &&
    !record.dotDotDotToken &&
    /^!\s*viewer\s*\|\|\s*record\.ownerId\s*===\s*viewer\.id$/.test(result)
  )
    return 'own'
}

function directCall(statement?: ts.Statement) {
  const expression =
    statement && (ts.isExpressionStatement(statement) || ts.isReturnStatement(statement))
      ? statement.expression
      : undefined
  return expression &&
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    !expression.questionDotToken
    ? expression
    : undefined
}

function literal(node?: ts.Expression) {
  if (!node) return
  if (ts.isStringLiteral(node)) return node.text
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
}

// shortcut: compare a single guarded call with literal test arguments. Leave computed setup for execution.
export function paymentPath(parts: Excerpt[], tests: Excerpt[], effect: string) {
  const [path, other] = new Set(parts.filter((p) => p.calls.has(effect)))
  const fn = path?.node
  if (other || !fn || !ts.isFunctionDeclaration(fn) || !fn.name || fn.asteriskToken) return 'unknown'
  const first = fn.body?.statements[0]
  if (!first) return 'unknown'
  if (directCall(first)?.expression.getText() === effect) return 'unconditional'
  if (!ts.isIfStatement(first)) return 'unknown'
  const branch = first.thenStatement
  const call = directCall(ts.isBlock(branch) ? branch.statements[0] : branch)
  if (call?.expression.getText() !== effect || tests.length !== 1) return 'unknown'
  const assertion = tests[0]!
  if (assertion.anchor.repository !== path.anchor.repository || assertion.calls.get(fn.name.text) !== 1)
    return 'unknown'
  const test = directCall(assertion.node)
  const callback = test?.arguments[1]
  if (
    !test ||
    !/^(test|it)$/.test(test.expression.getText()) ||
    !callback ||
    !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) ||
    !ts.isBlock(callback.body) ||
    callback.body.statements.length !== 2 ||
    !ts.isExpressionStatement(callback.body.statements[0]!) ||
    !/^expect\s*\(/.test(callback.body.statements[1]!.getText())
  )
    return 'unknown'
  const invocation = directCall(callback.body.statements[0])
  if (
    !invocation ||
    invocation.expression.getText() !== fn.name.text ||
    invocation.arguments.some(ts.isSpreadElement) ||
    callback.parameters.length
  )
    return 'unknown'
  const conditions = [first.expression]
  for (const condition of conditions) {
    if (!ts.isBinaryExpression(condition)) return 'unknown'
    if (condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      conditions.push(condition.left, condition.right)
      continue
    }
    if (
      condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      !ts.isIdentifier(condition.left)
    )
      return 'unknown'
    const index = fn.parameters.findIndex(
      (p) => !p.dotDotDotToken && p.name.getText() === condition.left.getText(),
    )
    const expected = literal(condition.right)
    const actual = literal(invocation.arguments[index])
    if (expected === undefined || actual === undefined) return 'unknown'
    if (expected !== actual) return 'mismatch'
  }
  return 'matches'
}

export function sourceReader(source: Inventory) {
  const cache = new Map<string, Excerpt[]>()
  function parts(a: EvidenceAnchor, base = false) {
    const repo = source.results.find((r) => r.revision.repository === a.repository)
    const lines = repo?.files.find((f) => f.path === a.path)?.lines
    if (base && (!lines || !repo?.revision.base || repo.revision.selected !== repo.revision.base)) return []
    if (
      !repo ||
      !lines ||
      (!base &&
        (repo.revision.selected !== a.commit ||
          digest(lines.slice(a.start - 1, a.end).join('\n')) !== a.digest))
    )
      throw new Error('Stale impact')
    const key = JSON.stringify([a.repository, a.path])
    if (!cache.has(key)) {
      try {
        cache.set(key, parse({ ...a, commit: repo.revision.selected! }, lines))
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        cache.set(key, [])
      }
    }
    return cache.get(key)!
  }
  return {
    select(a: EvidenceAnchor, via: string, gaps: Set<string>, parent: Excerpt[]) {
      if (!/\.[cm]?[jt]sx?$/i.test(a.path)) {
        const repo = source.results.find((r) => r.revision.repository === a.repository)
        const text = repo?.files
          .find((f) => f.path === a.path)
          ?.lines.slice(a.start - 1, a.end)
          .join('\n')
        if (!text || repo?.revision.selected !== a.commit || digest(text) !== a.digest)
          throw new Error('Stale impact')
        gaps.add('Source language has no verified call trace.')
        return [{ anchor: a, text, code: '', calls: new Map<string, number>(), dynamic: false, test: false }]
      }
      const all = parts(a)
      const window = all.filter((p) => p.anchor.end >= a.start && p.anchor.start <= a.end)
      const entry = parent.length
        ? window.find((p) =>
            parent.some(
              (c) =>
                !c.test &&
                ((p.test && c.anchor.repository === p.anchor.repository && c.name && p.calls.has(c.name)) ||
                  (p.name && c.calls.has(p.name)) ||
                  [...p.calls.keys()].some(
                    (route) => (route.startsWith('/') || p.test) && c.calls.has(route),
                  )),
            ),
          )
        : (window.find((p) => p.name === via) ??
          window.find((p) => p.code.toLowerCase().includes(via.toLowerCase())))
      if (!entry) {
        gaps.add('No bounded statement matched the source reference.')
        return []
      }
      const selected = new Set([entry])
      for (const part of selected) {
        if (part.test) continue
        if (part.dynamic) gaps.add('Runtime-selected call target is unverified.')
        for (const name of part.alias ? [part.alias] : part.calls.keys()) {
          const matches = all.filter((p) => p.name === name)
          if (matches.length > 1) gaps.add('Multiple local declarations match a call.')
          if (matches.length !== 1 || selected.has(matches[0]!)) continue
          if (selected.size >= 4) {
            gaps.add(localLimit)
            break
          }
          selected.add(matches[0]!)
        }
      }
      return [...selected]
    },
    previous(part: Excerpt) {
      if (!part.name || !/\.[cm]?[jt]sx?$/i.test(part.anchor.path)) return []
      const matches = parts(part.anchor, true).filter((p) => p.name === part.name)
      return matches.length === 1 && matches[0]!.text !== part.text ? matches : []
    },
  }
}
