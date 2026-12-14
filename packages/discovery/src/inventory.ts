import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import ts from 'typescript'
import { workspacePath } from '@tickettest/platform'
import { resolveURL } from '@tickettest/targets'
import type { TargetConfig } from '@tickettest/contracts'
import { hash } from './map.js'

export interface Binding {
  suite: string
  app: string
  role: string
}
export interface Source extends Binding {
  root: string
  paths: string[]
  seeds?: {
    file: string
    helper: string
    state: string
    view: string[]
    edit: string[]
    locks: string[]
    cleanup: string
  }[]
}
const matches = (a: Binding, b: Binding) => a.app === b.app && a.suite === b.suite && a.role === b.role
const identifier = /^[a-zA-Z_][\w-]{0,63}$/

export function inventory(binding: Binding, target: TargetConfig, sources: Source[] = []) {
  const files: {
    source: number
    path: string
    status: 'available' | 'absent' | 'inaccessible' | 'unsupported'
  }[] = []
  const requests: {
    source: number
    path: string
    line: number
    digest: string
    method: string
    route: string
    params: string[]
  }[] = []
  const fixtures: { source: number; path: string; name: string }[] = []
  const seeds: NonNullable<Source['seeds']> = []
  const conventions = new Set<string>()
  const routes = new Set<string>()
  const actions: {
    journey: string
    route: string
    role: string
    name: string
    operation: 'fill' | 'click'
    path: string
    line: number
  }[] = []
  for (const [source, input] of sources.entries()) {
    if (!matches(binding, input)) continue
    for (const path of input.paths) {
      const anchor = { source, path }
      let text: string
      try {
        const file = workspacePath(input.root, path)
        const stat = statSync(file)
        if (!stat.isFile() || stat.size > 1_000_000 || !/\.(bru|json|[cm]?[jt]sx?)$/i.test(path)) {
          files.push({ ...anchor, status: 'unsupported' })
          continue
        }
        text = readFileSync(file, 'utf8')
      } catch (e) {
        files.push({
          ...anchor,
          status: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'inaccessible',
        })
        continue
      }
      const digest = hash(text)
      const start = requests.length
      function add(method: string, raw: string, line: number, names: string[] = []) {
        method = method.toUpperCase()
        if (!/^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method)) return
        const [base, query] = raw.split('?')
        const template = base!.replace(/^\{\{base_?url\}\}(?=\/)/i, '').replace(/\{\{?(\w+)\}?\}/g, ':$1')
        if (!/^(?:https?:\/\/[^/]+)?\/(?!\/)[\w/:.-]*$/.test(template) || template.includes('..')) return
        let url: URL
        try {
          url = new URL(resolveURL(target, template).url)
        } catch {
          return
        }
        const route =
          (url.origin === new URL(target.baseURL).origin ? '' : url.origin) +
          url.pathname.replace(/\/(?:\d+|[\da-f-]{16,})(?=\/|$)/gi, '/:id')
        const params = [
          ...new Set(
            [
              ...names,
              ...new URLSearchParams(query).keys(),
              ...Array.from(route.matchAll(/\/:([\w-]+)/g), (m) => m[1]!),
            ].filter((n) => identifier.test(n)),
          ),
        ]
        requests.push({ ...anchor, line, digest, method, route, params })
      }
      const ext = extname(path)
      if (ext === '.bru') {
        // Only a top-level request block. Ignore environments, headers, bodies and scripts.
        const block = /^(get|post|put|patch|delete|head)\s*\{([^{}]*(?:\{\{\w+\}\}[^{}]*)*)\}/im.exec(
          text.split(/^script:/im)[0]!,
        )
        const url = block?.[2]?.match(/^\s*url:\s*(\S+)/m)?.[1]
        if (block && url) add(block[1]!, url, text.slice(0, block.index).split('\n').length)
      } else if (ext === '.json') {
        try {
          const spec = JSON.parse(text)
          if (spec.openapi && !spec.servers?.length) {
            for (const [route, item] of Object.entries<any>(spec.paths))
              for (const [method, op] of Object.entries<any>(item))
                if (!item.servers && !op.servers)
                  add(
                    method,
                    route,
                    text.slice(0, text.indexOf(JSON.stringify(route))).split('\n').length,
                    (op.parameters ?? [])
                      .map((p: any) => p.name)
                      .filter((n: unknown) => typeof n === 'string'),
                  )
          }
        } catch {
          requests.splice(start)
        }
      } else {
        const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
        // shortcut: only infer straight-line Playwright actions following a literal goto.
        function visit(node: ts.Node) {
          if (ts.isBlock(node)) {
            let journey = ''
            let route: string | undefined
            for (const statement of node.statements) {
              if (!ts.isExpressionStatement(statement) || !ts.isAwaitExpression(statement.expression)) {
                route = undefined
                continue
              }
              const call = statement.expression.expression
              if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) {
                route = undefined
                continue
              }
              const method = call.expression.name.text
              const receiver = call.expression.expression
              const arg = call.arguments[0]
              if (method === 'goto' && receiver.getText(file) === 'page' && arg && ts.isStringLiteral(arg)) {
                journey = hash([source, path, statement.pos])
                try {
                  route = resolveURL(target, arg.text).url
                } catch {
                  route = undefined
                }
                continue
              }
              if (
                !route ||
                (method !== 'fill' && method !== 'click') ||
                !ts.isCallExpression(receiver) ||
                receiver.expression.getText(file) !== 'page.getByRole'
              ) {
                route = undefined
                continue
              }
              const [role, options] = receiver.arguments
              const name =
                options &&
                ts.isObjectLiteralExpression(options) &&
                options.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(file) === 'name')
              if (
                !role ||
                !ts.isStringLiteral(role) ||
                !name ||
                !ts.isPropertyAssignment(name) ||
                !ts.isStringLiteral(name.initializer)
              ) {
                route = undefined
                continue
              }
              actions.push({
                journey,
                route,
                role: role.text,
                name: name.initializer.text,
                operation: method,
                path,
                line: file.getLineAndCharacterOfPosition(statement.getStart(file)).line + 1,
              })
            }
          }
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const name = node.expression.name.text
            const arg = node.arguments[0]
            if (/^(getByRole|getByLabel|getByTestId|frameLocator|extend|describe|goto)$/.test(name))
              conventions.add(name)
            if (arg && ts.isStringLiteral(arg)) {
              if (name === 'goto') {
                try {
                  routes.add(resolveURL(target, arg.text).url)
                } catch {
                  /* foreign route */
                }
              } else if (/^(?:page\.)?(request|app|router)$/.test(node.expression.expression.getText(file)))
                add(name, arg.text, file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1)
            }
          }
          ts.forEachChild(node, visit)
        }
        visit(file)
        for (const stmt of file.statements) {
          if (
            !ts.canHaveModifiers(stmt) ||
            !ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
          )
            continue
          const declarations = ts.isVariableStatement(stmt)
            ? stmt.declarationList.declarations
            : ts.isFunctionDeclaration(stmt)
              ? [stmt]
              : []
          for (const d of declarations) {
            if (!d.name || !ts.isIdentifier(d.name)) continue
            const name = d.name.text
            fixtures.push({ ...anchor, name })
            for (const seed of input.seeds ?? [])
              if (seed.file === path && seed.helper === name && target.capabilities.includes(name))
                seeds.push(seed)
          }
        }
      }
      files.push({
        ...anchor,
        status: requests.length === start && ['.bru', '.json'].includes(ext) ? 'unsupported' : 'available',
      })
    }
  }
  return { binding: { suite: binding.suite, app: binding.app, role: binding.role }, files, requests, fixtures, seeds, actions, routes: [...routes], conventions: [...conventions] }
}
