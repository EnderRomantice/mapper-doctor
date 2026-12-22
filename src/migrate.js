import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import semver from 'semver'
import { config, edit, json, local, nearest, read, rel, supported, vue } from './config.js'

const hash = (s) => createHash('sha256').update(s).digest('hex')
const backup = '.mapper-doctor/last.json'
function save(root, changes) {
  const dir = path.join(root, '.mapper-doctor')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 })
  local(root, dir)
  if (fs.existsSync(path.join(root, backup)))
    throw Error(
      'Backup already exists. Roll back or archive .mapper-doctor/last.json before another write.',
    )
  const data = changes.map(({ file, before, after }) => ({ file, before, expected: hash(after) }))
  fs.writeFileSync(path.join(root, backup), JSON.stringify(data), { flag: 'wx', mode: 0o600 })
  const done = []
  try {
    for (const item of changes) {
      const file = local(root, item.file)
      if (read(file) !== item.before) throw Error('File changed during migration: ' + item.file)
      done.push(item)
      fs.writeFileSync(file, item.after)
    }
  } catch (error) {
    for (const item of done) fs.writeFileSync(local(root, item.file), item.before)
    fs.unlinkSync(path.join(root, backup))
    throw error
  }
}
export function rollback(root) {
  const record = local(root, backup)
  const changes = JSON.parse(read(record))
  for (const item of changes) {
    if (
      !/^(package\.json|tsconfig(?:\..+)?\.jsonc?)$/.test(path.basename(item.file)) ||
      typeof item.before !== 'string' ||
      hash(read(local(root, item.file))) !== item.expected
    )
      throw Error('Cannot safely restore ' + item.file + '. Check your edits and the backup.')
  }
  for (const item of changes) fs.writeFileSync(local(root, item.file), item.before)
  fs.unlinkSync(record)
  return { restored: changes.map((c) => c.file) }
}
export function migrate(root, project, write = false) {
  const file = local(root, project)
  if (!/^tsconfig(?:\..+)?\.jsonc?$/.test(path.basename(file)))
    throw Error('Select a tsconfig*.json or tsconfig*.jsonc file.')
  const manifest = nearest(root, file)
  if (!manifest) throw Error('No package.json in this workspace.')
  const pkg = json(manifest)
  const { own, inherited, effective } = config(file)
  const entries = effective.contentMappers ?? []
  const warnings = [],
    changes = []
  const actions = []
  if (own.references?.length && !own.files?.length && !own.include)
    throw Error('Select the application tsconfig with --project, not the solution config.')
  if (inherited.vueCompilerOptions || (!own.contentMappers && inherited.contentMappers))
    throw Error('Inherited mapper settings need manual review. Edit the declaring config first.')
  const opts = own.vueCompilerOptions ?? {}
  if (typeof opts !== 'object' || Array.isArray(opts) || own.vueCompilerOptions === null)
    throw Error('Invalid vueCompilerOptions object.')
  if (own.contentMappers && inherited.contentMappers?.length)
    warnings.push('This config replaces inherited mappers. Check the resulting list.')
  const manual = Object.keys(opts).filter((k) => !supported.has(k))
  if (manual.length)
    throw Error(
      'Review these Vue options before migrating: ' + manual.join(', ') + '. No files changed.',
    )
  const found = entries.filter((e) => e.package === vue)
  if (found.length && own.vueCompilerOptions)
    throw Error('Merge existing Vue mapper options manually.')
  if (found.length && !found.some((e) => (e.extensions ?? ['.vue']).includes('.vue')))
    throw Error('No .vue entry on the existing Vue mapper. Review formats manually.')
  if (!found.length && entries.some((e) => e.extensions?.includes('.vue')))
    throw Error('Another mapper handles .vue already.')
  let ts = read(file),
    pack = read(manifest)
  if (!found.length) {
    const entry = { package: vue, extensions: ['.vue'] }
    if (Object.keys(opts).length) entry.options = opts
    if (own.vueCompilerOptions) ts = edit(ts, ['vueCompilerOptions'], undefined)
    ts = own.contentMappers
      ? edit(ts, ['contentMappers', -1], entry)
      : edit(ts, ['contentMappers'], [entry])
    actions.push(
      'Register @vue/content-mapper for .vue' +
        (Object.keys(opts).length ? ' and move ' + Object.keys(opts).join(', ') : ''),
    )
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  for (const [dep, version] of [
    ['typescript', '^7.1.2'],
    [vue, '4.0.0-alpha.16'],
  ]) {
    if (dep === vue && deps[dep]) continue
    if (dep === 'typescript' && deps[dep]) {
      const min = semver.validRange(deps[dep]) && semver.minVersion(deps[dep])
      if (!min) throw Error('Resolve the TypeScript dependency range manually: ' + deps[dep])
      if (semver.gte(min, '7.1.0')) continue
      if (pkg.dependencies?.typescript)
        throw Error('TypeScript is a production dependency. Upgrade it manually first.')
    }
    pack = edit(pack, ['devDependencies', dep], version)
    actions.push('Set devDependency ' + dep + '@' + version)
  }
  const dir = path.dirname(manifest)
  for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
    if (typeof cmd !== 'string' || !/\bvue-tsc\b/.test(cmd)) continue
    const match = cmd.match(
      /^vue-tsc((?:\s+(?:--noEmit|--pretty|--skipLibCheck|(?:-p|--project)\s+[\w./-]+))*)$/,
    )
    const target = cmd.match(/(?:-p|--project)\s+([\w./-]+)/)?.[1] ?? 'tsconfig.json'
    if (!match || path.resolve(dir, target) !== file) {
      warnings.push(
        'Review script ' +
          name +
          ' manually. Only simple vue-tsc commands for the selected config are rewritten.',
      )
      continue
    }
    const updated = 'tsc --runExternalCode' + match[1]
    pack = edit(pack, ['scripts', name], updated)
    actions.push(name + ' → ' + updated)
  }
  for (const [target, after] of [
    [file, ts],
    [manifest, pack],
  ]) {
    const before = read(target)
    if (before !== after) changes.push({ file: rel(root, target), before, after })
  }
  if (changes.length) {
    warnings.push(
      'Vue mapper is alpha. Review the diff, install dependencies separately and only run trusted mappers.',
    )
    if (deps['vue-tsc'])
      warnings.push(
        'vue-tsc is retained. Older Volar peers may require TS <7. Save a baseline first and remove vue-tsc once all its callers have migrated.',
      )
  }
  if (write && changes.length) save(root, changes)
  return {
    written: write && !!changes.length,
    files: changes.map((c) => c.file),
    actions,
    warnings,
  }
}
