# Repository Guidelines

## 项目侧的 agent 配置

本仓的项目人格与项目记忆在 `docs/agent/`：`persona.md`（项目管家人格）、`memory.md`（台账：
里程碑、已定决策、已知坑、未决问题）、`pipeline.md`（切片模板与门禁）、`README.md`（怎么 `@` 角色）。
CNB 上的 NPC 角色定义在 `.cnb/settings.yml`，改人格就改这两处。

## Project Structure & Module Organization

This repository is a layered Vite + TypeScript + Three.js system for indoor-outdoor 3D campus navigation (see `docs/architecture.md` for the full 5-layer dependency specification):

- **Authoritative Campus Packs (`packs/`)**: `packs/usts-tianping/` (`pack.json` metadata + `campus.json` outdoor geometry, road network, POIs, indoor floors/rooms/portals/connectors) is the single source of truth; `packs/demo-empty/` is the minimal empty pack template.
- **Reusable Packages (`packages/`)**: `campus-schema` (`campus-pack/2` types, JSON Schema validator, v1→v2 migration), `campus-cli` (`validate` / `import` / `bundle`), and `campus-pack-store` (`FilePackStore`, `MemoryPackStore`, and `/api/*` HTTP handlers).
- **Server & Native Shells (`apps/`)**: `apps/server/` is the zero-dependency Node self-hosted static + API server; `apps/android/` is the Kotlin + Jetpack Compose + Material 3 native shell.
- **Web Entries & Layered Frontend (`src/`)**: Four root HTML entries — `index.html` (landing page, `src/landing/`), `plan.html` (innovation-project report, sharing `src/landing/`), `demo.html` (3D/indoor navigation map, `src/main.ts`), and `editor.html` (2D/3D + indoor floor editor, `src/editor/main.ts`). Core modules are separated into `src/core/` & `src/deeplink/` (shared view state & URL deep links), `src/data/` (pack adapters, live `/api/campus` fallback, road topology normalization, unified outdoor + indoor validation), `src/navigation/` (multi-mode runtime A* & multi-via route aggregation), `src/scene/` (`geo.ts` coordinate projection, mesh builders, on-demand Three.js renderer), `src/ui/` (map panels, indoor level switcher, route overlay), and `src/theme/` (Material 3 CSS tokens).
- **Deployment & Verification (`deploy/`, `scripts/`, `dist/`)**: `dist/` holds built static output; `deploy/` contains systemd & Caddy templates; `.github/workflows/` and `.cnb.yml` run CI/CD.

## Build, Test, and Development Commands

Install dependencies cleanly:

```bash
npm ci
```

Run the local Vite dev server (mounts `MemoryPackStore` seeded from `packs/` with zero-config local saving):

```bash
npm run dev
```

Run full type-checking, unit/regression tests, pack validation, production build, and self-hosted E2E verification:

```bash
npx tsc --noEmit
npm test
npm run validate:pack
npm run build
npm run deploy:check
npm run e2e:selfhost
```

Preview the static production build locally:

```bash
npm run preview
```

## Coding Style & Naming Conventions

Use TypeScript ES modules and keep imports explicit. Follow the existing two-space indentation, single-quoted strings in TypeScript, and semicolon-free style. Use `PascalCase` for exported interfaces and type aliases such as `CampusData`, `Building`, and `RouteSummary`; use `camelCase` for variables and functions such as `createDefaultCampusData`. Data IDs should stay stable, lowercase, and hyphenated, for example `central-core` or `place-02`.

`tsconfig.json` covers `src`, `packages`, `apps/server`, `tests`, `tools`, `vite.config.ts`, and `vite-plugin-campus-api.ts` and enforces `noUnusedLocals`, `noUnusedParameters`, and `noFallthroughCasesInSwitch`; run `npx tsc --noEmit` and `npm run build` before submitting changes.

## Testing Guidelines

Pure logic and DOM/API contracts have Vitest coverage: run `npm test`. Treat `npx tsc --noEmit`, `npm test`, `npm run validate:pack`, and `npm run build` as the required verification baseline (plus `npm run e2e:selfhost` and `npm run deploy:check` when touching `packages/campus-pack-store`, `apps/server`, or `deploy/`). For UI or rendering changes, also run `npm run dev` or `npm run preview` and verify camera controls, building selection, indoor floor switching, route rendering, labels, responsive layout, and both light and dark themes. Place new tests under `tests/` or alongside the covered module in `src/**`, and document any new command in `package.json`.

## Commit & Pull Request Guidelines

Recent history uses short imperative messages and Conventional Commit prefixes (`feat:`, `fix:`, `refactor:`, `docs:`).

Pull requests should include a brief description, live verification command outputs, and screenshots or screen recordings for visual changes. Link related issues when available. For spatial data edits in `packs/usts-tianping/`, summarize the affected campus areas, landmarks, indoor floors, or road network changes and attach `npm run validate:pack` output.

## Security & Configuration Tips

Keep `vite.config.ts` using relative `base: './'` unless deployment requirements change; this supports GitHub Pages project paths. Do not commit secrets or local environment files. Large generated artifacts should be justified, especially changes under `dist/`.

## 开发规则（硬约束，2026-11-20 定）

1. **CNB NPC 优先**：功能/UI 需求一律走 CNB issue + `work_mode` 派工给 CodeBuddy / 项目 NPC，由它拉分支、写代码、开 PR。本机只管复核、验证、记录，不抢着写。
2. **例外要留痕**：负责人当轮直接点的修补，或 NPC 不交付且负责人点头的抢修，PR 正文必须写「为什么没走 NPC」+ issue 号。
3. **提交身份固定两个**：两仓同步同一份内容，GitHub 侧用 `mico-v <232133607+mico-v@users.noreply.github.com>`，CNB 侧用 `mico-v <300VF8hf4PTB0jXk8GkciD+cnb.mico-v@noreply.cnb.cool>`；除此之外不出现第三个邮箱。
4. **放行看证据**：`npx tsc --noEmit`、`npm test`、`npm run build`、`verify:*` 的输出现场跑，不看「应该没问题」。
5. 细则见 `docs/agent/pipeline.md`（开发通道 / 提交身份 / 进度追踪 / 规划口径）。

