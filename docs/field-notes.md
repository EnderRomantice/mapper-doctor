# What survives a content mapper migration?

December 22, 2026 · [Mapper Doctor](https://github.com/EnderRomantice/mapper-doctor)

A passing type check can still ship an undefined class name. Here is the case that motivated the CSS check in Mapper Doctor.

## A production build with a missing key

The stylesheet defines `.buy-now { color: teal }`. The application reads `styles['buy-now']`. Vite has `css.modules.localsConvention: 'camelCaseOnly'` and the mapper uses its defaults.

| Check | Observed result |
| --- | --- |
| TypeScript 7.1.2 with css-modules-content-mapper 1.0.1 | Passed |
| Vite 8.4.5 production build | Passed |
| Keys of the built module | `['buyNow']` |
| Reading `styles['buy-now']` | `undefined` |
| Mapper also configured with `camelCaseOnly` | TS2551 on the stale access |
| Reading `styles.buyNow` with matching settings | Scoped class name |

The tools followed their respective configurations. A mapper author can use the [integration test](../test/cli.test.js) as a regression fixture. The CLI collects Vite's PostCSS export keys, generates a temporary type assertion in each direction, and asks the project's own compiler to check it. This covers key equality for the selected file. It cannot prove runtime values, named exports, or other bundler modes.

## A Vue component library

A separate experiment emitted declarations from the same Vue 3.5.48 component. With vue-tsc 3.4.4 and TS 6.0.3 we got `BuyButton.vue.d.ts`. With @vue/content-mapper 4.0.0-alpha.16 and TS 7.1.2 we got `BuyButton.d.vue.ts`. A TS 7.1.2 consumer using bundler resolution could import either through the index. A direct relative import of the new component path produced TS6263 until we enabled `allowArbitraryExtensions`. This experiment isolated declaration resolution. Test the actual package exports of your library separately.

## How often do the old tools appear?

For a smoke test we took the root package.json, tsconfig files and Vite configs available at the commits below. Of 23 deliberately selected Vue repositories, 11 declared vue-tsc in root dependencies or devDependencies. The 34 root tsconfigs included two with top-level vueCompilerOptions. Three configs relied on generated or external bases missing from the samples. A dash means no rule fired on the available files. These are neither full repository audits nor estimates of Vue adoption. We did not install or execute any code from these repositories.

| Repository snapshot | Root TS configs | Signals |
| --- | ---: | --- |
| [akryum/vue-virtual-scroller](https://github.com/akryum/vue-virtual-scroller/tree/cea59032ae45ef8f282e22c5bf47c89e436c49b6) | 1 | vue-tsc |
| [antfu/vitesse](https://github.com/antfu/vitesse/tree/a8785264f83c2ebe1b3cf689296775a4949957c8) | 1 | vue.options, vue-tsc |
| [antfu/vitesse-lite](https://github.com/antfu/vitesse-lite/tree/0b352977755e1f7f6399698e308777760409ca71) | 1 | vue-tsc |
| [dcloudio/uni-app](https://github.com/dcloudio/uni-app/tree/3b7001f114333a4a9ba3eeb2ef33e57fcfd77cf3) | 0 | — |
| [element-plus/element-plus](https://github.com/element-plus/element-plus/tree/2d4feb2952e68bc07a2a109fdda0ab3f2ff47b07) | 7 | vue-tsc |
| [logaretm/vee-validate](https://github.com/logaretm/vee-validate/tree/1f7b46c90f2a55d5b40ad74b6c6023f61e59d0f1) | 1 | — |
| [nuxt/ui](https://github.com/nuxt/ui/tree/b6de27093c111135b033608978029c48cb240080) | 1 | config.unresolved, vue-tsc |
| [primefaces/primevue](https://github.com/primefaces/primevue/tree/9e17144e9e37bcdb8343f4b25d6a2bb521e64165) | 0 | — |
| [tusen-ai/naive-ui](https://github.com/tusen-ai/naive-ui/tree/ce8dc4d8b8b394fbbc7d9f00c2a02c77d8124ecc) | 5 | vue-tsc |
| [unovue/reka-ui](https://github.com/unovue/reka-ui/tree/6348af090853282bd4303572b8aee15a358404ce) | 0 | — |
| [varletjs/varlet](https://github.com/varletjs/varlet/tree/ab9b1169fbcc4fc732bdf723b5434fbfad86d216) | 1 | — |
| [vueComponent/ant-design-vue](https://github.com/vueComponent/ant-design-vue/tree/7483836f0adac76516e527df893c3d84a7cd4005) | 1 | vue-tsc |
| [vueform/multiselect](https://github.com/vueform/multiselect/tree/e07dad60cf924a711902c0220243578c67ffed35) | 0 | — |
| [vuejs/core](https://github.com/vuejs/core/tree/132459294e814399d3e9e9f8f0fb8cc5bd30a4e2) | 2 | — |
| [vuejs/create-vue](https://github.com/vuejs/create-vue/tree/14981daa1b520840c8b40e513efe50fce3bb7edb) | 1 | config.unresolved |
| [vuejs/devtools](https://github.com/vuejs/devtools/tree/17fe24015907892a14dac4d13756f2f304d7b504) | 1 | vue-tsc |
| [vuejs/pinia](https://github.com/vuejs/pinia/tree/f2077c78fa8825cb8a6e2e433c25783aedb91395) | 1 | — |
| [vuejs/router](https://github.com/vuejs/router/tree/a15926043a286ea001243802a5333c44badc3da7) | 0 | — |
| [vuejs/vitepress](https://github.com/vuejs/vitepress/tree/9ef5c7c7c58a90a8de7db6a799c9e8b8e06c257f) | 5 | vue-tsc |
| [vuetifyjs/vuetify](https://github.com/vuetifyjs/vuetify/tree/eeb745cbfe9430a6456e522764e2cb412d89e7ae) | 2 | vue.options, vue-tsc |
| [vueuse/motion](https://github.com/vueuse/motion/tree/c0efec2b20d546752763919def979f194d41a99b) | 1 | config.unresolved |
| [vueuse/vueuse](https://github.com/vueuse/vueuse/tree/84d6a53b046ba8867e5ae4d4f79d3ede5bb8c29a) | 1 | vue-tsc |
| [youzan/vant](https://github.com/youzan/vant/tree/6deb2e944d956243729e56f895712a7f629ccf80) | 1 | — |

For background, see the [TypeScript mapper protocol](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html), [Vue migration notes](https://github.com/vuejs/language-tools/pull/6170) and [CSS mapper options](https://github.com/remcohaszing/css-modules-content-mapper/tree/main/packages/css-modules-content-mapper).
