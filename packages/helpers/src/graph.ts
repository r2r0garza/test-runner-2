import { posix } from 'node:path'
import { isBuiltin } from 'node:module'
import ts from 'typescript'

export interface Suite {
  files: ReadonlyMap<string, string>
  specs: string[]
  // Reviewed fixture edges in addition to source imports.
  fixtures?: { caller: string; dependency: string }[]
}

export function dependencies(suite: Suite) {
  const reverse = new Map<string, Set<string>>()
  let all = false
  function edge(caller: string, dependency: string) {
    if (!suite.files.has(dependency) || !suite.files.has(caller)) all = true
    if (!reverse.has(dependency)) reverse.set(dependency, new Set())
    reverse.get(dependency)!.add(caller)
  }
  for (const { caller, dependency } of suite.fixtures ?? []) edge(caller, dependency)
  for (const [path, contents] of suite.files) {
    const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true)
    function link(node?: ts.Expression) {
      if (!node || !ts.isStringLiteralLike(node)) {
        all = true
        return
      }
      const id = node.text
      if (isBuiltin(id) || id === '@playwright/test') return
      const resolved = ts.resolveModuleName(
        id,
        '/' + path,
        {
          moduleResolution: ts.ModuleResolutionKind.Node10,
          allowJs: true,
        },
        {
          fileExists: (name) => suite.files.has(name.slice(1)),
          readFile: (name) => suite.files.get(name.slice(1)),
        },
      ).resolvedModule
      if (!resolved) all = true
      else edge(path, posix.relative('/', resolved.resolvedFileName))
    }
    function visit(node: ts.Node) {
      if (ts.isImportDeclaration(node)) link(node.moduleSpecifier)
      if (ts.isExportDeclaration(node) && node.moduleSpecifier) link(node.moduleSpecifier)
      if (ts.isExternalModuleReference(node)) link(node.expression)
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      )
        link(node.arguments[0])
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return {
    all,
    callers(changed: string) {
      const seen = new Set([changed])
      for (const file of seen) for (const caller of reverse.get(file) ?? []) seen.add(caller)
      return suite.specs.filter((path) => seen.has(path))
    },
  }
}

export function affected(suite: Suite, changed: string) {
  const { all, callers } = dependencies(suite)
  return { all, specs: all ? suite.specs : callers(changed) }
}

// Widening the test set says nothing about whether a caller uses the winning export.
export function checkBindings(
  files: Suite['files'],
  callers: string[],
  entry: { path: string; name: string },
) {
  const program = ts.createProgram(
    callers,
    {
      noLib: true,
      types: [],
      allowJs: true,
      moduleResolution: ts.ModuleResolutionKind.Node10,
    },
    {
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getDefaultLibFileName: () => '',
      getNewLine: () => '\n',
      writeFile: () => {},
      fileExists: (name) => files.has(name.replace(/^\//, '')),
      readFile: (name) => files.get(name.replace(/^\//, '')),
      getSourceFile(name) {
        const text = this.readFile(name)
        return text === undefined ? undefined : ts.createSourceFile(name, text, ts.ScriptTarget.Latest)
      },
    },
  )
  const checker = program.getTypeChecker()
  const helper = program.getSourceFile(entry.path)
  function calls(node: ts.Node): true | undefined {
    if (ts.isCallExpression(node)) {
      const fn = checker.getResolvedSignature(node)?.declaration
      if (fn && ts.isFunctionDeclaration(fn) && fn.getSourceFile() === helper && fn.name?.text === entry.name)
        return true
    }
    return ts.forEachChild(node, calls)
  }
  for (const caller of callers) {
    const source = program.getSourceFile(caller)
    if (!source || !calls(source)) throw new Error('Missing caller binding in ' + caller)
  }
}
