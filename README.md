# Mapper Doctor

[![CI](https://github.com/EnderRomantice/mapper-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/EnderRomantice/mapper-doctor/actions/workflows/ci.yml) · [简体中文](README.zh-CN.md) · [Experiments and 23 repository snapshots](docs/field-notes.md)

Audit TypeScript 7.1 content mapper setups, preview a Vue migration, and test CSS Module keys against Vite.

**Both tsc and Vite can pass while `styles['buy-now']` is undefined.** If the mapper keeps the original name but Vite emits only `buyNow`, the CSS check catches it.

```console
$ mapper-doctor verify --trust --css src/button.module.css
Vite keys: ["buyNow"]
Vite exports keys missing from the types.
Types allow keys missing from Vite.
Check localsConvention on both sides and any wildcard declarations.
...
Check failed.
```

## Try it

Requires Node.js 22.13 or newer. Run this from a project or monorepo root.

```sh
npx --yes --package=https://github.com/EnderRomantice/mapper-doctor/releases/download/v0.1.0/mapper-doctor-0.1.0.tgz mapper-doctor scan
```

For repeated use, install the [release tarball](https://github.com/EnderRomantice/mapper-doctor/releases/latest) locally.

```sh
npm install -D https://github.com/EnderRomantice/mapper-doctor/releases/download/v0.1.0/mapper-doctor-0.1.0.tgz
npx mapper-doctor scan --strict --json
```

**Scan and preview do not execute project code.** Scanning groups files by the nearest package manifest. It reads JSONC configs, follows common local and installed package bases, and inspects literal Vite settings. It flags legacy dependencies, overwritten mapper lists, Vue options, incompatible TS ranges, missing script permissions and CSS naming differences. Hidden folders, dependency trees, symlinks and common build outputs are skipped during discovery. Complex inheritance, generated configs, custom resolvers and dynamic Vite configs can require human review.

## Migrate a Vue project

Start on a clean branch. Run the legacy baseline with the old toolchain still installed. Use an application config, such as `tsconfig.app.json`, for projects with references.

```sh
npx mapper-doctor verify --legacy --trust -p tsconfig.app.json
npx mapper-doctor migrate -p tsconfig.app.json
npx mapper-doctor migrate -p tsconfig.app.json --write
git diff
npm install
npx mapper-doctor verify --trust -p tsconfig.app.json
```

The migration targets [Vue Language Tools v4 alpha](https://github.com/vuejs/language-tools/pull/6170). It edits one selected config and the nearest package.json. It adds a Vue mapper entry, moves supported options, updates TypeScript dev dependencies when needed, and rewrites simple vue-tsc scripts that target the selected config. It preserves complex scripts and existing packages. Review their callers and CI workflows yourself. Legacy Volar dependencies may require TS below 7. Save a baseline and retire vue-tsc once all callers have migrated.

- Preview is the default. The CLI never installs dependencies, deletes declarations or changes a lockfile.
- Unsupported options such as `strictTemplates`, old plugins, inherited mapper settings and ambiguous targets require review. Comments inside moved options may be lost.
- A write saves one private backup in `.mapper-doctor/last.json`. Exclude that directory from version control. Run `npx mapper-doctor rollback` from the same directory to restore unchanged files. It refuses to overwrite subsequent edits. Restore lockfiles separately if you installed packages. Archive the backup before another migration.
- **Only use --trust in trusted projects.** Verification runs the project's local compiler and external mapper code. CSS checks also execute Vite configuration and plugins. Generated scripts with `--runExternalCode` have the same trust requirement.

## Test a mapper against Vite

```sh
npx mapper-doctor verify --trust --css src/button.module.css -p tsconfig.json
```

Requires local TypeScript 7.1+, a configured mapper and Vite's PostCSS CSS Modules pipeline. The checker asks Vite for the selected file's build keys without writing the bundle, then checks them in both directions against `keyof typeof styles` using temporary files beside the CSS and tsconfig. Broad index signatures fail the exact key check. The probe excludes unrelated app sources. Run the ordinary verify command too. Plugin side effects are possible. Lightning CSS, named exports and value equality are outside this check.

## CLI conventions

All commands accept an optional directory and `--json`. Paths are relative to that directory. Use `mapper-doctor --help` for flags. Exit 0 means success, 1 means a failed check or scan error, and 2 means invalid input or a tool failure. Scan warnings become failures with `--strict`. An empty scan does not prove compatibility.

## Development

Run `npm ci --ignore-scripts` and `npm test`. Tests include real Vue and Vite builds. To report a mismatch, [open an issue](https://github.com/EnderRomantice/mapper-doctor/issues/new) with versions, a minimal config and expected versus observed exports. Remove private paths and secrets.

MIT · Inspired by [Colin McDonnell's essay](https://colinhacks.com/essays/typescript-content-mappers) and the [TypeScript 7.1 release](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/).
