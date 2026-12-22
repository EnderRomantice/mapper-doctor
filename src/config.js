import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { parse, modify, applyEdits, printParseErrorCode } from 'jsonc-parser'

export const vue = '@vue/content-mapper'
export const css = 'css-modules-content-mapper'
export const supported = new Set([
  'target',
  'strictCssModules',
  'lib',
  'vapor',
  'jsxSlots',
  'dataAttributes',
  'resolveStyleClassNames',
])
export const read = (file) => fs.readFileSync(file, 'utf8')
export const rel = (root, file) => path.relative(root, file).split(path.sep).join('/') || '.'
export function local(root, name) {
  const file = path.resolve(root, name)
  const relative = path.relative(root, file)
  if (
    !relative ||
    relative.split(path.sep)[0] === '..' ||
    path.isAbsolute(relative) ||
    fs.realpathSync(file) !== file
  ) {
    throw Error('Expected a file inside the workspace without symlinks: ' + name)
  }
  return file
}
export function json(file) {
  const errors = []
  const obj = parse(read(file).replace(/^\uFEFF/, ' '), errors, { allowTrailingComma: true })
  if (errors.length || !obj || Array.isArray(obj) || typeof obj !== 'object')
    throw Error(
      'Invalid JSON in ' +
        path.basename(file) +
        (errors.length ? ' (' + printParseErrorCode(errors[0].error) + ')' : ''),
    )
  return obj
}
export function edit(text, key, value) {
  const indent = text.match(/^([ \t]+)"/m)?.[1] ?? '  '
  const formattingOptions = {
    insertSpaces: !indent.includes('\t'),
    tabSize: indent.length,
    eol: text.includes('\r\n') ? '\r\n' : '\n',
  }
  return applyEdits(text, modify(text, key, value, { formattingOptions }))
}
export function nearest(root, file, name = 'package.json') {
  let dir = path.dirname(file)
  while (true) {
    const candidate = path.join(dir, name)
    if (fs.existsSync(candidate)) return local(root, candidate)
    if (dir === root || dir === path.dirname(dir)) return
    dir = path.dirname(dir)
  }
}
export function config(file, seen = new Set()) {
  if (seen.has(file)) throw Error('Circular tsconfig extends')
  const own = json(file)
  const parents = []
  for (const ref of [own.extends ?? []].flat()) {
    const base = path.resolve(path.dirname(file), ref)
    let parent = [base, base + '.json', path.join(base, 'tsconfig.json')].find((p) =>
      fs.statSync(p, { throwIfNoEntry: false })?.isFile(),
    )
    if (!parent) {
      try {
        parent = createRequire(file).resolve(ref)
      } catch {
        throw Error(
          'Cannot resolve extends ' +
            ref +
            '. Install dependencies or inspect this config manually.',
        )
      }
    }
    parents.push(config(fs.realpathSync(parent), new Set([...seen, file])).effective)
  }
  const inherited = Object.assign({}, ...parents)
  const effective = {
    ...inherited,
    ...own,
    compilerOptions: Object.assign(
      {},
      ...parents.map((p) => p.compilerOptions),
      own.compilerOptions,
    ),
  }
  if (effective.contentMappers !== undefined && !Array.isArray(effective.contentMappers))
    throw Error('contentMappers must be an array')
  return { own, inherited, effective }
}
export function* files(dir) {
  const ignore = new Set(['node_modules', 'dist', 'build', 'coverage', 'vendor', 'out', 'target'])
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name.startsWith('.') || ignore.has(item.name)) continue
    const file = path.join(dir, item.name)
    if (item.isDirectory()) yield* files(file)
    else if (item.isFile()) yield file
  }
}
