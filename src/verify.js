import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { config, json, local, nearest, rel } from './config.js'

function compiler(project, legacy) {
  const name = legacy ? 'vue-tsc' : 'typescript'
  const manifest = createRequire(project).resolve(name + '/package.json')
  const bin = json(manifest).bin[legacy ? 'vue-tsc' : 'tsc']
  return path.resolve(path.dirname(manifest), bin)
}
function check(project, legacy = false) {
  const args = [
    compiler(project, legacy),
    '-p',
    project,
    '--pretty',
    'false',
    '--noEmit',
    '--emitDeclarationOnly',
    'false',
  ]
  if (!legacy) args.push('--runExternalCode')
  const proc = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    cwd: path.dirname(project),
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (proc.error) throw proc.error
  const output = (proc.stdout + '\n' + proc.stderr).trim()
  if (proc.status !== 0 && !output) throw Error('Compiler exited without diagnostics')
  return { ok: proc.status === 0, output }
}
async function cssCheck(root, project, input) {
  const source = local(root, input)
  if (!source.endsWith('.module.css')) throw Error('Select a .module.css file.')
  if (!config(project).effective.contentMappers?.length)
    throw Error('No contentMappers configured for this project.')
  const manifest = nearest(root, project)
  if (!manifest) throw Error('No package.json found')
  const vitePath = createRequire(project).resolve('vite')
  const vite = await import(pathToFileURL(vitePath))
  let keys
  await vite.build({
    root: path.dirname(manifest),
    logLevel: 'silent',
    css: {
      modules: {
        getJSON(file, data) {
          if (path.resolve(file) === source) keys = Object.keys(data).sort()
        },
      },
    },
    build: {
      write: false,
      emptyOutDir: false,
      copyPublicDir: false,
      lib: false,
      rollupOptions: { input: source },
    },
  })
  if (!keys)
    throw Error(
      'Vite did not return CSS Modules exports. Use the PostCSS transformer and check your Vite plugins.',
    )
  const id = 'mapper-doctor-' + randomUUID()
  const probe = path.join(path.dirname(source), id + '.ts')
  const tsconfig = path.join(path.dirname(project), id + '.json')
  const expected = keys.map((k) => JSON.stringify(k)).join(' | ') || 'never'
  const code = [
    'import styles from ' + JSON.stringify('./' + path.basename(source)),
    'type Runtime = ' + expected,
    'type Typed = keyof typeof styles',
    'type AssertNever<T extends never> = T',
    'export type MissingFromTypes = AssertNever<Exclude<Runtime, Typed>>',
    'export type MissingFromVite = AssertNever<Exclude<Typed, Runtime>>',
  ].join('\n')
  const options = {
    extends: './' + path.basename(project),
    compilerOptions: { incremental: false, composite: false },
    include: [],
    files: ['./' + rel(path.dirname(project), probe)],
  }
  const created = []
  try {
    for (const [file, data] of [
      [probe, code],
      [tsconfig, JSON.stringify(options)],
    ]) {
      fs.writeFileSync(file, data, { flag: 'wx' })
      created.push(file)
    }
    const result = check(tsconfig)
    const output = result.output.replaceAll(id, 'mapper-doctor-probe')
    const hints = []
    if (output.includes('mapper-doctor-probe.ts(5,'))
      hints.push('Vite exports keys missing from the types.')
    if (output.includes('mapper-doctor-probe.ts(6,'))
      hints.push('Types allow keys missing from Vite.')
    if (hints.length)
      hints.push('Check localsConvention on both sides and any wildcard declarations.')
    return { ...result, css: rel(root, source), viteKeys: keys, output, hints }
  } finally {
    for (const file of created) fs.unlinkSync(file)
  }
}
export async function verify(root, project, flags) {
  if (!flags.trust)
    throw Error('Verification executes project tools. Use --trust only in a trusted checkout.')
  const file = local(root, project)
  if (flags.css) {
    if (flags.legacy) throw Error('Use --legacy only for a Vue baseline.')
    return cssCheck(root, file, flags.css)
  }
  return {
    project: rel(root, file),
    compiler: flags.legacy ? 'vue-tsc' : 'tsc',
    ...check(file, flags.legacy),
  }
}
