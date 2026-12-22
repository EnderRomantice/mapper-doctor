# Mapper Doctor

[English](README.md) · [两组实验与 23 个开源仓库的配置样本](docs/field-notes.md)

在升级 TypeScript 7.1 前检查旧工具和配置，预览 Vue 迁移，并验证 CSS Modules 的类型与 Vite 实际导出是否一致。需要 Node.js 22.13 或更高版本。

## 先扫描

在项目根目录执行。扫描无需安装目标项目依赖，也不会运行项目代码。缺少依赖时，外部 tsconfig 可能无法解析。

```sh
npx --yes --package=https://github.com/EnderRomantice/mapper-doctor/releases/download/v0.1.0/mapper-doctor-0.1.0.tgz mapper-doctor scan
```

常用命令如下。

```sh
npm install -D https://github.com/EnderRomantice/mapper-doctor/releases/download/v0.1.0/mapper-doctor-0.1.0.tgz
npx mapper-doctor scan --json --strict
npx mapper-doctor migrate -p tsconfig.app.json
```

扫描按 package.json 分组，识别旧依赖、配置继承覆盖、Vue 旧选项、类型检查脚本和静态 Vite 命名配置。隐藏目录、依赖目录和常见构建输出会被跳过。动态配置、生成的配置和自定义解析需要进一步检查。

## 迁移 Vue

先建分支，确保工作区干净。把下面的配置文件名换成实际的应用配置。仅在信任项目、编译器和插件的情况下使用 `--trust`。生成的脚本也会通过 `--runExternalCode` 执行外部代码。

```sh
npx mapper-doctor verify --legacy --trust -p tsconfig.app.json
npx mapper-doctor migrate -p tsconfig.app.json --write
git diff
npm install
npx mapper-doctor verify --trust -p tsconfig.app.json
```

Vue v4 Mapper 仍处于 alpha 阶段。工具修改选中的配置和最近的 package.json，迁移支持的 Vue 选项和简单的 vue-tsc 脚本。复杂脚本、旧插件和不明确的继承关系需要人工检查。移动的选项内部可能丢失注释。旧版 Volar 可能要求 TypeScript 低于 7，请在所有调用方迁移后再移除 vue-tsc。

`migrate` 默认只预览。写入后在同一目录运行 `npx mapper-doctor rollback` 可以还原配置和清单，后续编辑过的文件不会被覆盖。把 `.mapper-doctor/` 加入忽略列表，妥善保管其中的备份，下一次迁移前先归档。工具不会修改锁文件或安装依赖，另行安装后的锁文件需要自行恢复。

## 检查 CSS Modules

```sh
npx mapper-doctor verify --trust --css src/button.module.css
```

工具执行本地 Vite 构建配置，读取 PostCSS 返回的导出键，再用临时 TypeScript 文件双向检查默认导出的键名。严格匹配可发现 `buy-now` 和 `buyNow` 的差异。暂不覆盖 Lightning CSS、命名导出和运行时取值。插件可能有副作用。

所有命令都支持目录参数和 `--json`。退出码 0 表示通过，1 表示检查失败，2 表示输入或工具错误。默认只有扫描错误会导致失败，`--strict` 也会将警告视为失败。
