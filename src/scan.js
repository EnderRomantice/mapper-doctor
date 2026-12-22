import fs from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { parse } from '@babel/parser'
import { config, files, json, read, rel, supported, vue, css } from './config.js'

function convention(file) {
  const ast = parse(read(file), { sourceType: 'module', plugins: ['typescript', 'jsx'] })
  let obj = ast.program.body.find((s) => s.type === 'ExportDefaultDeclaration')?.declaration
  if (obj?.type === 'CallExpression' && obj.callee.name === 'defineConfig') obj = obj.arguments[0]
  for (const key of ['css', 'modules', 'localsConvention']) {
    if (
      obj?.type !== 'ObjectExpression' ||
      obj.properties.some((p) => p.computed || p.type !== 'ObjectProperty')
    )
      return null
    obj = obj.properties.findLast((p) => (p.key.name ?? p.key.value) === key)?.value
    if (!obj) return 'none'
  }
  return obj.type === 'StringLiteral' ? obj.value : null
}
const legacy = {
  'vue-tsc': 'Test @vue/content-mapper alongside your current Vue checks.',
  'typescript-plugin-css-modules': 'Compare css-modules-content-mapper with your bundler.',
  'typed-css-modules': 'Check CSS exports before retiring generated declarations.',
  'typed-scss-modules': 'Evaluate sass-content-mapper before removing generated declarations.',
  '@graphql-codegen/cli': 'Check for runtime generation before switching to a GraphQL mapper.',
}
export function scan(root) {
  const packages = new Map(),
    findings = []
  const add = (file, severity, code, message) =>
    findings.push({ file: rel(root, file), severity, code, message })
  for (const file of files(root)) {
    const name = path.basename(file)
    if (
      !/^(package\.json|tsconfig(?:\..+)?\.jsonc?|vite\.config\.[cm]?[jt]s)$/.test(name) &&
      !/\.(vue|module\.(css|s[ac]ss|less)(\.d\.ts)?|d\.vue\.ts|vue\.d\.ts)$/.test(name)
    )
      continue
    let dir = path.dirname(file)
    while (dir !== root && !packages.has(dir) && !fs.existsSync(path.join(dir, 'package.json')))
      dir = path.dirname(dir)
    if (!packages.has(dir))
      packages.set(dir, { configs: [], vites: [], vue: 0, css: 0, generated: 0 })
    const group = packages.get(dir)
    if (name === 'package.json') group.manifest = file
    else if (name.startsWith('tsconfig')) group.configs.push(file)
    else if (name.startsWith('vite.config.')) group.vites.push(file)
    else if (name.endsWith('.vue')) group.vue++
    else if (name.endsWith('.ts')) group.generated++
    else group.css++
  }
  const summary = []
  for (const [dir, p] of packages) {
    let pkg = {}
    try {
      if (p.manifest) pkg = json(p.manifest)
    } catch (e) {
      add(p.manifest, 'error', 'json.invalid', e.message)
    }
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    const mappers = new Set()
    for (const file of p.configs) {
      try {
        const { own, inherited, effective } = config(file)
        const entries = effective.contentMappers ?? []
        if (
          own.contentMappers &&
          inherited.contentMappers?.some((m) => !entries.some((x) => x.package === m.package))
        )
          add(
            file,
            'warning',
            'config.shadow',
            'Local contentMappers replaces inherited entries. Check omitted packages.',
          )
        if (
          own.compilerOptions?.plugins?.some(
            (plugin) => plugin.name === 'typescript-plugin-css-modules',
          )
        )
          add(
            file,
            'info',
            'css.plugin',
            'TypeScript 7 cannot load the legacy CSS language service plugin. Compare CSS mapper exports.',
          )
        if (own.vueCompilerOptions) {
          const manual = Object.keys(own.vueCompilerOptions).filter((k) => !supported.has(k))
          add(
            file,
            'warning',
            'vue.options',
            'Move vueCompilerOptions to the Vue mapper.' +
              (manual.length ? ' Review manually: ' + manual.join(', ') : ''),
          )
        }
        for (const entry of entries) {
          if (typeof entry?.package !== 'string') throw Error('Invalid mapper entry')
          mappers.add(entry.package)
          if (entry.package === vue && effective.compilerOptions.declaration)
            add(
              file,
              'info',
              'vue.declarations',
              'Check direct .vue imports against emitted .d.vue.ts files (TS6263).',
            )
          if (entry.package !== css) continue
          for (const vite of p.vites) {
            const runtime = convention(vite),
              typed = entry.options?.localsConvention ?? 'none'
            if (runtime === null)
              add(
                vite,
                'info',
                'css.dynamic',
                'Dynamic Vite config. Use verify --css for a real export check.',
              )
            else if (typed !== runtime)
              add(
                file,
                'warning',
                'css.convention',
                'Mapper localsConvention=' +
                  typed +
                  ', ' +
                  path.basename(vite) +
                  '=' +
                  runtime +
                  '. Check actual exports with verify --css.',
              )
          }
        }
      } catch (e) {
        add(file, 'warning', 'config.unresolved', e.message)
      }
    }
    if (p.manifest) {
      for (const [name, tip] of Object.entries(legacy))
        if (deps[name]) add(p.manifest, 'info', 'legacy.dependency', name + ': ' + tip)
      if (
        mappers.size &&
        semver.validRange(deps.typescript ?? 'invalid') &&
        !semver.intersects(deps.typescript, '>=7.1.0')
      )
        add(
          p.manifest,
          'error',
          'ts.version',
          'Declared TypeScript range excludes 7.1+. Check your compiler or alias.',
        )
      for (const [key, cmd] of Object.entries(pkg.scripts ?? {})) {
        if (mappers.size && /(^|\s)tsc(\s|$)/.test(cmd) && !cmd.includes('--runExternalCode'))
          add(
            p.manifest,
            'warning',
            'ts.permission',
            key + ': check whether this tsc invocation needs --runExternalCode.',
          )
      }
    }
    summary.push({
      directory: rel(root, dir),
      configs: p.configs.length,
      vueFiles: p.vue,
      styleModules: p.css,
      declarations: p.generated,
      mappers: [...mappers].sort(),
    })
  }
  return { packages: summary, findings }
}
