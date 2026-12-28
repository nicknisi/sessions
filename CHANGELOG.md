# Changelog

## [1.36.0](https://github.com/nicknisi/sessions/compare/v1.35.2...v1.36.0) (2026-12-28)


### Features

* **blood:** full native Blood rewrite and 5-target release cutover ([#137](https://github.com/nicknisi/sessions/issues/137)) ([cb70771](https://github.com/nicknisi/sessions/commit/cb7077112ab2ae97bfd5cd95a119730b371d3e81))
* **site:** add og.png social card and workshops link in footer ([#134](https://github.com/nicknisi/sessions/issues/134)) ([d41ac4b](https://github.com/nicknisi/sessions/commit/d41ac4b868205a914efd8187d69c473cbcfaec4c))

## [1.35.2](https://github.com/nicknisi/sessions/compare/v1.35.1...v1.35.2) (2026-12-02)


### Bug Fixes

* **report:** include archived sessions in report and wrapped ([#130](https://github.com/nicknisi/sessions/issues/130)) ([ad24d77](https://github.com/nicknisi/sessions/commit/ad24d7797fec03a62a950288af5022e024caeb40))

## [1.35.1](https://github.com/nicknisi/sessions/compare/v1.35.0...v1.35.1) (2026-12-01)


### Performance Improvements

* **index:** collect garbage after each transcript over 64 MB ([#122](https://github.com/nicknisi/sessions/issues/122)) ([240b708](https://github.com/nicknisi/sessions/commit/240b708555a2d7cdd9b8f197f3fa9ab669cb7672))

## [1.35.0](https://github.com/nicknisi/sessions/compare/v1.34.1...v1.35.0) (2026-12-01)


### Features

* **index:** `SESSIONS_REFRESH=external` and a refresh-only `sessions index` ([#123](https://github.com/nicknisi/sessions/issues/123)) ([b2fe473](https://github.com/nicknisi/sessions/commit/b2fe473ad5320b13fb4b678103802f7643845ee6))
* **wrapped:** npx entry, unhinged AI roasts, deeper local signals, and 5 share card styles ([#127](https://github.com/nicknisi/sessions/issues/127)) ([4e1b13a](https://github.com/nicknisi/sessions/commit/4e1b13a5b57a6faebbc582b8181be70599f3d41a))


### Bug Fixes

* **pi:** read oh-my-pi titles and its line-2 session header ([#121](https://github.com/nicknisi/sessions/issues/121)) ([8d53d46](https://github.com/nicknisi/sessions/commit/8d53d46881f056e69c9451dfaf9eb76b94cd8a37))
* **report:** skip Pi faux test provider and refine share card cost label ([#125](https://github.com/nicknisi/sessions/issues/125)) ([81120bb](https://github.com/nicknisi/sessions/commit/81120bb2347b383c03df5eb64fd10bdf4a33c066))

## [1.34.1](https://github.com/nicknisi/sessions/compare/v1.34.0...v1.34.1) (2026-11-16)


### Bug Fixes

* **deps:** bump MCP SDK to 1.32.2 and zod to 4.6.7 ([#119](https://github.com/nicknisi/sessions/issues/119)) ([eabf424](https://github.com/nicknisi/sessions/commit/eabf424c0f2c174e5903e22b273659409b1f6e1f))

## [1.34.0](https://github.com/nicknisi/sessions/compare/v1.33.0...v1.34.0) (2026-11-16)


### Features

* **opencode:** index session_v2 / session_message rows ([#114](https://github.com/nicknisi/sessions/issues/114)) ([a0d5bda](https://github.com/nicknisi/sessions/commit/a0d5bda27a034a202d0faf997bc2ea41e1c8c131))
* **vault:** archive Claude Code subagent transcripts alongside their parent ([#112](https://github.com/nicknisi/sessions/issues/112)) ([3ccb3b2](https://github.com/nicknisi/sessions/commit/3ccb3b2047c82ec6511586712ab9d8759ec78f9b)), closes [#110](https://github.com/nicknisi/sessions/issues/110)


### Bug Fixes

* **opencode:** accept renamed `path` tool-input key for read/edit/write ([#116](https://github.com/nicknisi/sessions/issues/116)) ([6464208](https://github.com/nicknisi/sessions/commit/6464208bd34d6c8e98d71c5dfcc921a903ae389b))
* skip non-directory entries in session roots ([#117](https://github.com/nicknisi/sessions/issues/117)) ([4ab9ede](https://github.com/nicknisi/sessions/commit/4ab9edeb7ad53a83069f8a24ab76348a00ea7211))

## [1.33.0](https://github.com/nicknisi/sessions/compare/v1.32.0...v1.33.0) (2026-10-23)


### Features

* continue sessions in any agent against today's code, plus direct Pi/Codex resume and fork ([#108](https://github.com/nicknisi/sessions/issues/108)) ([019c6d2](https://github.com/nicknisi/sessions/commit/019c6d22168ea0821ea4d0f11b89abf60c7d7714))
* **search:** find Korean, Japanese and Chinese text in the lexical index ([#106](https://github.com/nicknisi/sessions/issues/106)) ([ef1fa60](https://github.com/nicknisi/sessions/commit/ef1fa6008ddbf44ee09f6f070a62a2cbbab4158a))
* **semantic:** add opt-in OpenAI-compatible and TEI embedding endpoints ([#107](https://github.com/nicknisi/sessions/issues/107)) ([01bb6ea](https://github.com/nicknisi/sessions/commit/01bb6ea9d3bd3d0b49f69e5590cacbd05a1fd50c))

## [1.32.0](https://github.com/nicknisi/sessions/compare/v1.31.0...v1.32.0) (2026-10-20)


### Features

* **wrapped:** shareable short reel, per-slide images, and a no-install curl one-liner ([#104](https://github.com/nicknisi/sessions/issues/104)) ([8b13b30](https://github.com/nicknisi/sessions/commit/8b13b3066166e79c2051a0c3dbc3901f7339c16f))

## [1.31.0](https://github.com/nicknisi/sessions/compare/v1.30.0...v1.31.0) (2026-10-09)


### Features

* index extra Pi session folders and scope worktree sessions to their repo ([#102](https://github.com/nicknisi/sessions/issues/102)) ([47b16ab](https://github.com/nicknisi/sessions/commit/47b16abd9542b52d373bb3f6f4ce39c1181b3ab1))

## [1.30.0](https://github.com/nicknisi/sessions/compare/v1.29.2...v1.30.0) (2026-09-14)


### Features

* bundle sessions-backed reflection skill ([#100](https://github.com/nicknisi/sessions/issues/100)) ([97357e8](https://github.com/nicknisi/sessions/commit/97357e8d9641b06d8bf777a20010b260f49e0a2a))

## [1.29.2](https://github.com/nicknisi/sessions/compare/v1.29.1...v1.29.2) (2026-09-01)


### Bug Fixes

* **report:** correct usage and cost accounting ([#98](https://github.com/nicknisi/sessions/issues/98)) ([0be0fe7](https://github.com/nicknisi/sessions/commit/0be0fe7b0ae49c007e6415fb6d51e2d431566562))

## [1.29.1](https://github.com/nicknisi/sessions/compare/v1.29.0...v1.29.1) (2026-08-24)


### Bug Fixes

* **setup:** install skills for pi, list them dynamically ([#95](https://github.com/nicknisi/sessions/issues/95)) ([f1240c9](https://github.com/nicknisi/sessions/commit/f1240c94fe805bfa8e1a78620bfa686a1459ae86))

## [1.29.0](https://github.com/nicknisi/sessions/compare/v1.28.0...v1.29.0) (2026-08-24)


### Features

* **why:** surface unlanded attempts and label merges ([#93](https://github.com/nicknisi/sessions/issues/93)) ([b4ceec2](https://github.com/nicknisi/sessions/commit/b4ceec2fc061d9c5455b8af37164b4325a74dff8))

## [1.28.0](https://github.com/nicknisi/sessions/compare/v1.27.0...v1.28.0) (2026-08-24)


### Features

* durable recall — transcript vault, sessions why, semantic recall ([#91](https://github.com/nicknisi/sessions/issues/91)) ([f91a3a2](https://github.com/nicknisi/sessions/commit/f91a3a27b3bf6f1d2e77b0734b5fedf44524db6b))

## [1.27.0](https://github.com/nicknisi/sessions/compare/v1.26.1...v1.27.0) (2026-08-21)


### Features

* **memory:** recurrence report for the memory subsystem ([#88](https://github.com/nicknisi/sessions/issues/88)) ([847da10](https://github.com/nicknisi/sessions/commit/847da10a28903ced2b56e42c727c2e89ad58f9ca))

## [1.26.1](https://github.com/nicknisi/sessions/compare/v1.26.0...v1.26.1) (2026-08-21)


### Bug Fixes

* **release:** publish Linux ARM64 binaries ([#85](https://github.com/nicknisi/sessions/issues/85)) ([aa41d5d](https://github.com/nicknisi/sessions/commit/aa41d5d3778009b15a9572c7e9d0dda528326a9c))
* **release:** update Homebrew for Linux ARM64 ([#87](https://github.com/nicknisi/sessions/issues/87)) ([98ed828](https://github.com/nicknisi/sessions/commit/98ed828669f76b7021622392148304fa1747e817))

## [1.26.0](https://github.com/nicknisi/sessions/compare/v1.25.0...v1.26.0) (2026-08-08)


### Features

* gate search ranking with a golden eval fixture ([#82](https://github.com/nicknisi/sessions/issues/82)) ([952ad40](https://github.com/nicknisi/sessions/commit/952ad4058462da9cb536809d8da8aef8cd5c0eda))

## [1.25.0](https://github.com/nicknisi/sessions/compare/v1.24.0...v1.25.0) (2026-08-06)


### Features

* content-scan the memory pipeline and budget the always-on set ([#77](https://github.com/nicknisi/sessions/issues/77)) ([1c7cd83](https://github.com/nicknisi/sessions/commit/1c7cd83c165fff109d20e2b42253bfcb8800501e))
* read and import other agents' memory stores ([#79](https://github.com/nicknisi/sessions/issues/79)) ([a319bd9](https://github.com/nicknisi/sessions/commit/a319bd93096cd977a514ab76d5558a730e9b6601))
* **site:** cover the features shipped since the site launched ([#80](https://github.com/nicknisi/sessions/issues/80)) ([b8057db](https://github.com/nicknisi/sessions/commit/b8057db32bcd557c479d90e8cc289975748abbe0))


### Bug Fixes

* preview pane shows bun parse errors instead of session content ([#81](https://github.com/nicknisi/sessions/issues/81)) ([2f6db92](https://github.com/nicknisi/sessions/commit/2f6db9283f05ab8c19dafeb1e6bd35ce3f89b92f))

## [1.24.0](https://github.com/nicknisi/sessions/compare/v1.23.0...v1.24.0) (2026-08-05)


### Features

* preview session content in the CLI selector ([#75](https://github.com/nicknisi/sessions/issues/75)) ([190126e](https://github.com/nicknisi/sessions/commit/190126ec55f3278afc79c05e6756fab58cca7291))

## [1.23.0](https://github.com/nicknisi/sessions/compare/v1.22.1...v1.23.0) (2026-08-04)


### Features

* first-class pi session tree/fork support ([#73](https://github.com/nicknisi/sessions/issues/73)) ([fa2e5c8](https://github.com/nicknisi/sessions/commit/fa2e5c841bfb38d428b7784a0e4dcfa3fca8a695))

## [1.22.1](https://github.com/nicknisi/sessions/compare/v1.22.0...v1.22.1) (2026-08-01)


### Bug Fixes

* correct Pi usage tracking (dedup forks, compactions, subagents, pricing fallbacks) ([#70](https://github.com/nicknisi/sessions/issues/70)) ([deeef97](https://github.com/nicknisi/sessions/commit/deeef975c5fd6528ba278749eb1c481966aaf29d))

## [1.22.0](https://github.com/nicknisi/sessions/compare/v1.21.0...v1.22.0) (2026-07-31)


### Features

* add sessions.engineering, and print it on the report and wrapped ([#68](https://github.com/nicknisi/sessions/issues/68)) ([5f6f3c9](https://github.com/nicknisi/sessions/commit/5f6f3c9449faa1a3bbf1c73d84245ee29f8076d1))

## [1.21.0](https://github.com/nicknisi/sessions/compare/v1.20.0...v1.21.0) (2026-07-31)


### Features

* add a shareable image to wrapped, and retire the War & Peace analogy ([#66](https://github.com/nicknisi/sessions/issues/66)) ([bf4ed96](https://github.com/nicknisi/sessions/commit/bf4ed96ba6c9a28a218b9ad949c9baa25915d44c))

## [1.20.0](https://github.com/nicknisi/sessions/compare/v1.19.1...v1.20.0) (2026-07-31)


### Features

* **report:** redesign the HTML usage report as a card deck ([#64](https://github.com/nicknisi/sessions/issues/64)) ([d2b7fa4](https://github.com/nicknisi/sessions/commit/d2b7fa49a64500f9b2c85e11f32ee9a30d56b769))

## [1.19.1](https://github.com/nicknisi/sessions/compare/v1.19.0...v1.19.1) (2026-07-31)


### Bug Fixes

* restore changelog coverage for [#61](https://github.com/nicknisi/sessions/issues/61) and guard against unparseable commit messages ([#62](https://github.com/nicknisi/sessions/issues/62)) ([aaefcd8](https://github.com/nicknisi/sessions/commit/aaefcd8f9b1805e7761f04214f15e4d735e973ed))

## [1.19.0](https://github.com/nicknisi/sessions/compare/v1.18.0...v1.19.0) (2026-07-30)


### Features

* **report:** drop the branch breakdown, add pace, trend, mix, and spread ([#59](https://github.com/nicknisi/sessions/issues/59)) ([686dfec](https://github.com/nicknisi/sessions/commit/686dfec88e0d3b74f204134fc463b6d601bb2cdb))

## [1.18.0](https://github.com/nicknisi/sessions/compare/v1.17.0...v1.18.0) (2026-07-30)


### Features

* **report:** subagent attribution, cache and branch facets, and a parse cache ([#57](https://github.com/nicknisi/sessions/issues/57)) ([2a24ed6](https://github.com/nicknisi/sessions/commit/2a24ed63a7aa16d06293955c7028e34c32e5bcc2))

## [1.17.0](https://github.com/nicknisi/sessions/compare/v1.16.1...v1.17.0) (2026-07-30)


### Features

* **memory:** store the fact, serve it unconditionally, stop repeating CLAUDE.md ([#55](https://github.com/nicknisi/sessions/issues/55)) ([a507f60](https://github.com/nicknisi/sessions/commit/a507f6080911467b900e03d54d0414e3ade6f9ba))

## [1.16.1](https://github.com/nicknisi/sessions/compare/v1.16.0...v1.16.1) (2026-07-30)


### Bug Fixes

* four defects found reviewing the memory and MCP surfaces ([#53](https://github.com/nicknisi/sessions/issues/53)) ([93c6251](https://github.com/nicknisi/sessions/commit/93c6251e97417868a579c79d1d2dee5e207a1922))

## [1.16.0](https://github.com/nicknisi/sessions/compare/v1.15.3...v1.16.0) (2026-07-30)


### Features

* **mcp:** bound the search payload, modernize the tool surface, add resources and prompts ([#51](https://github.com/nicknisi/sessions/issues/51)) ([e4d47c3](https://github.com/nicknisi/sessions/commit/e4d47c3bd4c2328804aaf41ac7dbb7b2fc8331a6))

## [1.15.3](https://github.com/nicknisi/sessions/compare/v1.15.2...v1.15.3) (2026-07-24)


### Performance Improvements

* reduce MCP indexing overhead ([#46](https://github.com/nicknisi/sessions/issues/46)) ([4590e01](https://github.com/nicknisi/sessions/commit/4590e013e17f6274237e523b76f4af9bf9cf2848))

## [1.15.2](https://github.com/nicknisi/sessions/compare/v1.15.1...v1.15.2) (2026-07-23)


### Bug Fixes

* stop --stdout hanging forever when piped ([#44](https://github.com/nicknisi/sessions/issues/44)) ([2938ff4](https://github.com/nicknisi/sessions/commit/2938ff4665dec49371b2d1762b16bef2192f2eb3))

## [1.15.1](https://github.com/nicknisi/sessions/compare/v1.15.0...v1.15.1) (2026-07-20)


### Bug Fixes

* **release:** version plugin manifests with the CLI; add --version flag ([#42](https://github.com/nicknisi/sessions/issues/42)) ([bd523dd](https://github.com/nicknisi/sessions/commit/bd523dd37689c0d2888a14e8846e2f1a184230c9))

## [1.15.0](https://github.com/nicknisi/sessions/compare/v1.14.2...v1.15.0) (2026-07-19)


### Features

* **wrapped:** add "the loop" — longest unsupervised run ([#40](https://github.com/nicknisi/sessions/issues/40)) ([9852a2a](https://github.com/nicknisi/sessions/commit/9852a2a1d7a7386d66c3bf17929c7038a12264bc))

## [1.14.2](https://github.com/nicknisi/sessions/compare/v1.14.1...v1.14.2) (2026-07-18)


### Bug Fixes

* **mcp:** exit on stdin close to avoid orphaned servers busy-looping CPU ([#38](https://github.com/nicknisi/sessions/issues/38)) ([7d656f9](https://github.com/nicknisi/sessions/commit/7d656f9cc741b4e1495d3dc9fc3ac4d715e153dd))

## [1.14.1](https://github.com/nicknisi/sessions/compare/v1.14.0...v1.14.1) (2026-07-17)


### Bug Fixes

* **wrapped:** base stats on real user activity, not automated noise ([#36](https://github.com/nicknisi/sessions/issues/36)) ([60c07cd](https://github.com/nicknisi/sessions/commit/60c07cd9ae1228e97cf552e53ff1114016f375a8))

## [1.14.0](https://github.com/nicknisi/sessions/compare/v1.13.0...v1.14.0) (2026-07-16)


### Features

* Add opencode support. ([#29](https://github.com/nicknisi/sessions/issues/29)) ([12b289a](https://github.com/nicknisi/sessions/commit/12b289ad7f86d80225e8115c646847ffe1196971))
* **discoverability:** teach agents when to reach for session history ([#33](https://github.com/nicknisi/sessions/issues/33)) ([e0b59d1](https://github.com/nicknisi/sessions/commit/e0b59d1106c791cafb6c81d4173fe59048c12eaf))
* **mcp:** add grep_sessions and include_tools for exhaustive recall ([#35](https://github.com/nicknisi/sessions/issues/35)) ([82804a9](https://github.com/nicknisi/sessions/commit/82804a9cc1e2e5f9313a3215cc78efa1e7586208))
* **wrapped:** adaptive roast slide type and a new round of unhinged stats ([#32](https://github.com/nicknisi/sessions/issues/32)) ([68d7435](https://github.com/nicknisi/sessions/commit/68d74359cf5a84a1f8360f261a6c9fa9c9ea9d03))

## [1.13.0](https://github.com/nicknisi/sessions/compare/v1.12.0...v1.13.0) (2026-07-13)


### Features

* add `sessions wrapped` (Spotify-style year in review) ([#30](https://github.com/nicknisi/sessions/issues/30)) ([4c92b02](https://github.com/nicknisi/sessions/commit/4c92b02364c30fcc83ddd18971263ba79a3d1627))

## [1.12.0](https://github.com/nicknisi/sessions/compare/v1.11.0...v1.12.0) (2026-07-10)


### Features

* **recall:** message-granularity search, session digest, and files filter ([#27](https://github.com/nicknisi/sessions/issues/27)) ([f431024](https://github.com/nicknisi/sessions/commit/f431024d4c85bbc0e7ec03b218e06e74e4b0a8cf))

## [1.11.0](https://github.com/nicknisi/sessions/compare/v1.10.0...v1.11.0) (2026-06-29)


### Features

* **search:** richer FTS index, weighted ranking, and CLI/MCP parity ([#24](https://github.com/nicknisi/sessions/issues/24)) ([5ef686e](https://github.com/nicknisi/sessions/commit/5ef686e90c9c3cbfcd94bd46fbf9d4fae20c691a))

## [1.10.0](https://github.com/nicknisi/sessions/compare/v1.9.0...v1.10.0) (2026-06-25)


### Features

* **search:** rank by relevance, add stemming, OR recall, and index assistant text ([#22](https://github.com/nicknisi/sessions/issues/22)) ([5ea4705](https://github.com/nicknisi/sessions/commit/5ea4705b5a1252caaf6bc656b0d04de9c32fcd59))

## [1.9.0](https://github.com/nicknisi/sessions/compare/v1.8.0...v1.9.0) (2026-06-25)


### Features

* **context:** repo-scoped context primer via MCP tool, CLI, and skill ([#19](https://github.com/nicknisi/sessions/issues/19)) ([1a2e69b](https://github.com/nicknisi/sessions/commit/1a2e69b468e6ca8c2b4e1f4d2a1547bfd1272e85))
* **report:** accurate LiteLLM-based cost pricing (matches ccusage within ~1%) ([#21](https://github.com/nicknisi/sessions/issues/21)) ([a2f156b](https://github.com/nicknisi/sessions/commit/a2f156bc2d07731953aaf9b053f6ea1fc8a55491))

## [1.8.0](https://github.com/nicknisi/sessions/compare/v1.7.0...v1.8.0) (2026-06-11)


### Features

* **report:** open HTML dashboard from a temp dir by default ([#17](https://github.com/nicknisi/sessions/issues/17)) ([ac658ca](https://github.com/nicknisi/sessions/commit/ac658ca0d830bde42e5443ea80c1bca740ef5159))

## [1.7.0](https://github.com/nicknisi/sessions/compare/v1.6.0...v1.7.0) (2026-06-10)


### Features

* add --here flag to scope `sessions report` to the current project ([#14](https://github.com/nicknisi/sessions/issues/14)) ([e337552](https://github.com/nicknisi/sessions/commit/e3375526d5c4dce8970cbfc0cda78fb9ee13ad8b))
* **report:** redesign HTML dashboard with themes and accent switcher ([#16](https://github.com/nicknisi/sessions/issues/16)) ([eb9b098](https://github.com/nicknisi/sessions/commit/eb9b0982d3409fda3ed14c1a01c5fe60ce4cd824))

## [1.6.0](https://github.com/nicknisi/sessions/compare/v1.5.1...v1.6.0) (2026-06-08)


### Features

* add `sessions report` (usage report — JSON + HTML dashboard) ([#12](https://github.com/nicknisi/sessions/issues/12)) ([f6ecb58](https://github.com/nicknisi/sessions/commit/f6ecb5859948b0cf8aef1570e73a8f6a77662c73))

## [1.5.1](https://github.com/nicknisi/sessions/compare/v1.5.0...v1.5.1) (2026-05-15)


### Bug Fixes

* embed plugin files in compiled binary ([#10](https://github.com/nicknisi/sessions/issues/10)) ([29907eb](https://github.com/nicknisi/sessions/commit/29907eb46f4492ba57da17882b2e9b16079d03d2))

## [1.5.0](https://github.com/nicknisi/sessions/compare/v1.4.0...v1.5.0) (2026-05-15)


### Features

* compact activity digest and session metrics ([#7](https://github.com/nicknisi/sessions/issues/7)) ([e5de75d](https://github.com/nicknisi/sessions/commit/e5de75dddc111caffe5a6614d11a9caedff2cba4))
* plugin with skills and `sessions setup` command ([#9](https://github.com/nicknisi/sessions/issues/9)) ([065c249](https://github.com/nicknisi/sessions/commit/065c2496d561da655e7c61ce550cd0f104f259a4))

## [1.4.0](https://github.com/nicknisi/sessions/compare/v1.3.0...v1.4.0) (2026-05-15)


### Features

* add custom titles, message counts, and subagent indexing ([#4](https://github.com/nicknisi/sessions/issues/4)) ([a499950](https://github.com/nicknisi/sessions/commit/a499950dff9c9bdae7d3ed1cb84c65b90745b1da))
* add get_activity_digest MCP tool ([#6](https://github.com/nicknisi/sessions/issues/6)) ([9a4982e](https://github.com/nicknisi/sessions/commit/9a4982e6df847d60b8cec84dc9d3116f009cb254))

## [1.3.0](https://github.com/nicknisi/sessions/compare/v1.2.0...v1.3.0) (2026-05-12)


### Features

* add MCP server with SQLite-indexed search ([f0163cf](https://github.com/nicknisi/sessions/commit/f0163cf7ecbcf5919e936352bf265fe2c75dcc9a))

## [1.2.0](https://github.com/nicknisi/sessions/compare/v1.1.0...v1.2.0) (2026-05-09)


### Features

* add oxlint and oxfmt for linting and formatting ([ca3d96b](https://github.com/nicknisi/sessions/commit/ca3d96b7f08c82becc0e9482a4cb15878a6b5ba7))


### Bug Fixes

* lowercase search query for case-insensitive matching ([144a31c](https://github.com/nicknisi/sessions/commit/144a31c1b30868815937d9846033a42a2ef8c669))

## [1.1.0](https://github.com/nicknisi/sessions/compare/v1.0.0...v1.1.0) (2026-05-09)


### Features

* rewrite sessions CLI in Bun TypeScript ([c069eb2](https://github.com/nicknisi/sessions/commit/c069eb26d351053c71edd581d3c621d41fbf17f2))
