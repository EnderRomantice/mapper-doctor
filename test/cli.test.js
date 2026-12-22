import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { json } from '../src/config.js'

const cli = fileURLToPath(new URL('../bin/mapper-doctor.js', import.meta.url))
function fixture(t, files = {}) {
  const root = fs.mkdtempSync(path.join(import.meta.dirname, 'case-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [name, value] of Object.entries({
    'package.json': { type: 'module' },
    'tsconfig.json': {},
    ...files,
  })) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  }
  return {
    root,
    read: (name) => fs.readFileSync(path.join(root, name), 'utf8'),
    data: (name) => json(path.join(root, name)),
    run: (args, expected = 0) => {
      const result = spawnSync(process.execPath, [cli, ...args.split(' '), '--json'], {
        cwd: root,
        encoding: 'utf8',
        timeout: 60000,
      })
      assert.equal(result.status, expected, result.stdout + result.stderr)
      return JSON.parse(result.stdout)
    },
  }
}
test('JSONC migration is previewed, idempotent and reversible', (t) => {
  const f = fixture(t, {
    'package.json': {
      scripts: { typecheck: 'vue-tsc --noEmit', build: 'vue-tsc -b && vite build' },
      devDependencies: { typescript: '^6.0.0', 'vue-tsc': '3.4.4' },
    },
    'tsconfig.json':
      '{\n  // app settings\n  "compilerOptions": {},\n  "vueCompilerOptions":{"target":3.5},\n  "contentMappers":[{"package":"other"}],\n}',
  })
  const before = f.read('tsconfig.json'),
    pkg = f.read('package.json')
  assert.equal(f.run('migrate').written, false)
  assert.equal(f.read('tsconfig.json'), before)
  assert.equal(f.run('migrate --write').written, true)
  assert.match(f.read('tsconfig.json'), /app settings/)
  assert.equal(f.data('tsconfig.json').contentMappers[1].options.target, 3.5)
  assert.equal(f.data('package.json').scripts.typecheck, 'tsc --runExternalCode --noEmit')
  assert.equal(f.data('package.json').scripts.build, 'vue-tsc -b && vite build')
  assert.equal(f.run('migrate --write').files.length, 0)
  f.run('rollback')
  assert.equal(f.read('tsconfig.json'), before)
  assert.equal(f.read('package.json'), pkg)
})
test('rollback refuses to overwrite later changes', (t) => {
  const f = fixture(t)
  f.run('migrate --write')
  fs.appendFileSync(path.join(f.root, 'package.json'), ' ')
  assert.match(f.run('rollback', 2).error, /safely/)
  assert.ok(f.data('tsconfig.json').contentMappers)
})
test('blocks unsupported legacy options', (t) => {
  const f = fixture(t, { 'tsconfig.json': { vueCompilerOptions: { strictTemplates: true } } })
  assert.match(f.run('migrate --write', 2).error, /strictTemplates/)
  assert.deepEqual(f.data('tsconfig.json').vueCompilerOptions, { strictTemplates: true })
})
test('detects inherited settings, unsupported TS versions and scripts', (t) => {
  const f = fixture(t, {
    'base.json': { contentMappers: [{ package: '@vue/content-mapper' }] },
    'tsconfig.json': { extends: './base' },
    'package.json': { devDependencies: { typescript: '~6.0.2' }, scripts: { build: 'tsc -b' } },
  })
  assert.deepEqual(
    f.run('scan', 1).findings.map((d) => d.code),
    ['ts.version', 'ts.permission'],
  )
  assert.match(f.run('migrate --write', 2).error, /Inherited/)
})
test('rejects solution configs, paths outside the workspace and ambiguous flags', (t) => {
  const f = fixture(t, { 'tsconfig.json': { files: [], references: [{ path: './app' }] } })
  f.run('migrate --write', 2)
  f.run('migrate -p ../../package.json --write', 2)
  f.run('scan --write', 2)
  f.run('verify', 2)
})
test('detects shadowed entries and handles circular extends', (t) => {
  const f = fixture(t, {
    'tsconfig.base.json': { contentMappers: [{ package: 'foo' }] },
    'tsconfig.json': { extends: './tsconfig.base.json', contentMappers: [] },
    'tsconfig.cycle.json': { extends: './tsconfig.cycle.json' },
  })
  assert.deepEqual(
    f
      .run('scan --strict', 1)
      .findings.map((x) => x.code)
      .sort(),
    ['config.shadow', 'config.unresolved'],
  )
})
test('separates packages, skips dependency trees and never loads Vite code during scan', (t) => {
  const f = fixture(t, {
    'packages/web/package.json': {},
    'packages/web/tsconfig.json': { contentMappers: [{ package: 'css-modules-content-mapper' }] },
    'packages/web/vite.config.ts':
      "throw Error('do not execute'); export default defineConfig({css:{modules:{localsConvention:'camelCaseOnly'}}})",
    'packages/web/src/a.module.css': '.a {}',
    'node_modules/bogus/package.json': 'invalid',
    'src/test.vue': '',
  })
  const result = f.run('scan')
  assert.equal(result.packages.length, 2)
  assert.equal(result.findings[0].code, 'css.convention')
  assert.equal(result.packages.find((p) => p.directory === 'packages/web').styleModules, 1)
})
test('verifies real Vite CSS keys, reports drift, cleans probes', (t) => {
  const f = fixture(t, {
    'src/demo.module.css': '.buy-now { color: red; }',
    'vite.config.js': "export default {css:{modules:{localsConvention:'camelCaseOnly'}}}",
    'tsconfig.json': {
      compilerOptions: { types: [], module: 'esnext' },
      contentMappers: [{ package: 'css-modules-content-mapper' }],
    },
    'tsconfig.ok.json': {
      extends: './tsconfig.json',
      contentMappers: [
        { package: 'css-modules-content-mapper', options: { localsConvention: 'camelCaseOnly' } },
      ],
    },
  })
  const args = 'verify --trust --css src/demo.module.css'
  const fail = f.run(args, 1)
  assert.deepEqual(fail.viteKeys, ['buyNow'])
  assert.match(fail.output, /buy-now/)
  assert.equal(f.run(args + ' -p tsconfig.ok.json').ok, true)
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'src')), ['demo.module.css'])
  assert.ok(!fs.existsSync(path.join(f.root, 'dist')))
})
test('checks a migrated SFC with the real Vue mapper and catches a template mistake', (t) => {
  const f = fixture(t, {
    'src/Button.vue':
      '<script setup lang="ts">defineProps<{ price: number }>()</script>\n<template>{{ price }}</template>',
    'tsconfig.json': {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        skipLibCheck: true,
      },
      include: ['src/**/*'],
    },
  })
  f.run('migrate --write')
  assert.equal(f.run('verify --trust').ok, true)
  fs.appendFileSync(path.join(f.root, 'src/Button.vue'), '\n')
  fs.writeFileSync(
    path.join(f.root, 'src/Button.vue'),
    f.read('src/Button.vue').replace('{{ price }}', '{{ price.toUpperCase() }}'),
  )
  assert.match(f.run('verify --trust', 1).output, /toUpperCase/)
})
