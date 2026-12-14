import ts from 'typescript'
import { CapabilityRequest, HelperDescriptor } from '@tickettest/contracts'
import { digest } from '@tickettest/core'

export function catalog(files: ReadonlyMap<string, string>) {
  const exports = []
  for (const [path, contents] of files) {
    const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true)
    for (const stmt of file.statements) {
      if (
        !ts.canHaveModifiers(stmt) ||
        !ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ||
        ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      )
        continue
      const declarations = ts.isVariableStatement(stmt)
        ? stmt.declarationList.declarations
        : ts.isFunctionDeclaration(stmt)
          ? [stmt]
          : []
      for (const decl of declarations) {
        const fn = ts.isFunctionDeclaration(decl) ? decl : decl.initializer
        if (
          !decl.name ||
          !ts.isIdentifier(decl.name) ||
          !fn ||
          !(ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ||
          !fn.body
        )
          continue
        const args = fn.parameters.map((p) => ({
          name: p.name.getText(file),
          type: p.type?.getText(file) ?? '',
        }))
        const signature =
          '(' +
          fn.parameters.map((p) => p.getText(file)).join(', ') +
          ')' +
          (fn.type ? ': ' + fn.type.getText(file) : '')
        exports.push({ path, name: decl.name.text, signature, args, digest: digest(contents) })
      }
    }
  }
  return exports
}

export function compatible(request: CapabilityRequest, helper: HelperDescriptor) {
  for (const key of ['suite', 'app', 'role', 'build', 'action', 'cleanup'] as const)
    if (request[key] !== helper[key]) return key + ' mismatch'
  if (
    request.args.length !== helper.args.length ||
    request.args.some((arg, i) => arg.type !== helper.args[i]?.type)
  )
    return 'signature mismatch'
  if (helper.preconditions.some((p) => !request.preconditions.includes(p))) return 'missing precondition'
  if (helper.effects.some((e) => !request.effects.includes(e))) return 'unapproved effect'
}

export async function resolveCapability(
  input: CapabilityRequest,
  files: ReadonlyMap<string, string>,
  verified: HelperDescriptor[],
  focus: (candidate: HelperDescriptor) => Promise<boolean>,
) {
  const request = CapabilityRequest.parse(input)
  const index = catalog(files)
  const reasons: string[] = []
  for (const record of verified) {
    const candidate = HelperDescriptor.parse(record)
    const entry = index.find((e) => e.path === candidate.path && e.name === candidate.name)
    const stale =
      !entry ||
      entry.digest !== candidate.digest ||
      entry.signature !== candidate.signature ||
      JSON.stringify(entry.args) !== JSON.stringify(candidate.args)
    const reason = compatible(request, candidate) ?? (stale ? 'stale export' : undefined)
    if (!reason && (await focus(candidate)) === true)
      return {
        decision: 'reuse' as const,
        candidate,
        reasons: [...reasons, 'Compatible verified action passed focused call'],
      }
    reasons.push(candidate.path + '#' + candidate.name + ' ' + (reason ?? 'failed focused call'))
  }
  const extract = request.complexSetup || new Set(request.callers).size > 1
  reasons.push(extract ? 'No verified match for shared action or complex setup' : 'Single caller')
  return { decision: extract ? ('author' as const) : ('inline' as const), reasons }
}
