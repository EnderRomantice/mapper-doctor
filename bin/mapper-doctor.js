#!/usr/bin/env node
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { scan } from '../src/scan.js'
import { migrate, rollback } from '../src/migrate.js'
import { verify } from '../src/verify.js'

const help = `mapper-doctor — TypeScript content mapper migration checks

  scan [directory] [--strict]                   Read configs without running project code
  migrate [directory] [-p tsconfig.json]         Preview a Vue migration
  migrate [directory] [-p tsconfig.json] --write Apply it and save a local backup
  rollback [directory]                          Restore the last unchanged migration
  verify [directory] [-p tsconfig.json] --trust Run local tsc with external mappers
      --legacy                                  Run local vue-tsc instead
      --css path/to/file.module.css             Compare Vite keys with TypeScript

Paths are relative to directory. Add --json for machine-readable reports.
Use --trust only if you trust project plugins, compilers and build configuration.`

function render(r) {
  if (r.packages)
    return [
      'Mapper Doctor · ' + r.packages.length + ' package(s) · ' + r.findings.length + ' finding(s)',
      ...r.packages.map(
        (p) =>
          p.directory +
          '  ' +
          p.configs +
          ' config(s), ' +
          p.vueFiles +
          ' Vue, ' +
          p.styleModules +
          ' style module(s), ' +
          p.declarations +
          ' declaration(s)' +
          (p.mappers.length ? ' · ' + p.mappers.join(', ') : ''),
      ),
      ...r.findings.map((f) => '[' + f.severity + '] ' + f.file + '  ' + f.code + '  ' + f.message),
    ].join('\n')
  if (r.restored) return 'Restored ' + r.restored.join(', ')
  if (r.actions)
    return [
      r.written
        ? 'Updated ' + r.files.join(', ')
        : r.files.length
          ? 'Preview only · ' + r.files.join(', ')
          : 'No changes.',
      ...r.actions.map((a) => '  + ' + a),
      ...r.warnings.map((w) => '  ! ' + w),
      r.written ? 'Backup saved in .mapper-doctor/last.json. Keep it private.' : '',
    ]
      .filter(Boolean)
      .join('\n')
  return [
    r.css ? 'Vite keys: ' + JSON.stringify(r.viteKeys) : r.compiler + ' · ' + r.project,
    ...(r.hints ?? []),
    r.output,
    r.ok ? 'Check passed.' : 'Check failed.',
  ]
    .filter(Boolean)
    .join('\n')
}
try {
  const bool = { type: 'boolean' }
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: 'string', short: 'p' },
      css: { type: 'string' },
      trust: bool,
      write: bool,
      legacy: bool,
      json: bool,
      strict: bool,
      help: { ...bool, short: 'h' },
      version: { ...bool, short: 'v' },
    },
  })
  if (values.help) console.log(help)
  else if (values.version)
    console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version)
  else {
    const [command = 'scan', dir = '.'] = positionals
    const allowed = new Map([
      ['scan', ['strict']],
      ['migrate', ['project', 'write']],
      ['verify', ['project', 'trust', 'legacy', 'css']],
      ['rollback', []],
    ])
    if (!allowed.has(command) || positionals.length > 2) throw Error(help)
    for (const key of Object.keys(values))
      if (key !== 'json' && !allowed.get(command).includes(key))
        throw Error('Unexpected --' + key + ' for ' + command)
    const root = fs.realpathSync(dir)
    const project = values.project ?? 'tsconfig.json'
    const result =
      command === 'scan'
        ? scan(root)
        : command === 'migrate'
          ? migrate(root, project, values.write)
          : command === 'rollback'
            ? rollback(root)
            : await verify(root, project, values)
    console.log(values.json ? JSON.stringify(result, null, 2) : render(result))
    if (
      result.ok === false ||
      result.findings?.some(
        (f) => f.severity === 'error' || (values.strict && f.severity === 'warning'),
      )
    )
      process.exitCode = 1
  }
} catch (e) {
  if (process.argv.includes('--json')) console.log(JSON.stringify({ error: e.message }))
  else console.error('mapper-doctor: ' + e.message)
  process.exitCode = 2
}
