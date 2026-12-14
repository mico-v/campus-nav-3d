# Repository Guidelines

## 当前方向（石湖校区）

动手前先读 [开发路线](docs/development-roadmap.md) 与 [石湖数据来源](docs/audit/shihu-reference.md)。全校室外建模、步行路网以及逐栋的教室门口导航优先；课表、考务、AR 和原生端重写暂缓。现有 `usts-tianping` 是兼容键，不是实际名称。未核验的校门、楼门、教室门和道路必须保持未知或示意，不可拿展示模型冒充导航证据。

## Project Structure & Module Organization

This repository is a layered Vite + TypeScript + Three.js system for indoor-outdoor 3D campus navigation (see `docs/architecture.md` for the full 5-layer dependency specification):

- **Authoritative Campus Packs (`packs/`)**: `packs/usts-tianping/` (`pack.json` metadata + `campus.json` outdoor geometry, road network, POIs, indoor floors/rooms/portals/connectors) is the single source of truth; `packs/demo-empty/` is the minimal empty pack template.
- **Reusable Packages (`packages/`)**: `campus-schema` (`campus-pack/2` types, JSON Schema validator, v1→v2 migration), `campus-cli` (`validate` / `import` / `bundle`), and `campus-pack-store` (`FilePackStore`, `MemoryPackStore`, and `/api/*` HTTP handlers).
- **Server & Native Shells (`apps/`)**: `apps/server/` is the zero-dependency Node self-hosted static + API server; `apps/android/` is the Kotlin + Jetpack Compose + Material 3 native shell.
- **Web Entries & Layered Frontend (`src/`)**: Four root HTML entries — `index.html` (landing page, `src/landing/`), `plan.html` (innovation-project report, sharing `src/landing/`), `demo.html` (map entry `src/map-entry.ts`; 3D `src/main.ts`, 2D `src/flat-map.ts`), and `editor.html` (2D/3D + indoor floor editor, `src/editor/main.ts`). Core modules are separated into `src/core/` & `src/deeplink/` (shared view state & URL deep links), `src/data/` (pack adapters, live `/api/campus` fallback, road topology normalization, unified outdoor + indoor validation), `src/navigation/` (multi-mode runtime A* & multi-via route aggregation), `src/scene/` (`geo.ts` coordinate projection, mesh builders, on-demand Three.js renderer), `src/ui/` (map panels, indoor level switcher, route overlay), and `src/theme/` (Material 3 CSS tokens).
- **Deployment & Verification (`deploy/`, `scripts/`, `dist/`)**: `dist/` holds built static output; `deploy/` contains systemd & Caddy templates; `.github/workflows/` runs the current GitHub verification and Pages workflows; CNB settings are historical.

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

Pure logic and DOM/API contracts have Vitest coverage: run `npm test`. Treat `npx tsc --noEmit`, `npm test`, `npm run validate:pack`, and `npm run build` as the required verification baseline (plus `npm run e2e:selfhost` and `npm run deploy:check` when touching `packages/campus-pack-store`, `apps/server`, or `deploy/`). For UI or rendering changes, also run `npm run dev` or `npm run preview` and verify camera controls, building selection, indoor floor switching, route rendering, labels, responsive layout, and both light and dark themes. For map entry, fallback or route UI changes, also run `npm run verify:shihu` against the built site. Place new tests under `tests/` or alongside the covered module in `src/**`, and document any new command in `package.json`.

## Commit & Pull Request Guidelines

Recent history uses short imperative messages and Conventional Commit prefixes (`feat:`, `fix:`, `refactor:`, `docs:`).

Pull requests should include a brief description, live verification command outputs, and screenshots or screen recordings for visual changes. Link related issues when available. For spatial data edits in `packs/usts-tianping/`, summarize the affected campus areas, landmarks, indoor floors, or road network changes and attach `npm run validate:pack` output.

## Security & Configuration Tips

Keep `vite.config.ts` using relative `base: './'` unless deployment requirements change; this supports GitHub Pages project paths. Do not commit secrets or local environment files. Large generated artifacts should be justified, especially changes under `dist/`.

## 开发与提交

- GitHub 是当前主线。维护者自己开发，可使用 Codex 在任务分支协作；默认不派 CNB NPC、不写回 CNB。旧 CNB 路径保留历史兼容，不代表当前运行流程。
- GitHub 提交使用仓库配置的 `mico-v <232133607+mico-v@users.noreply.github.com>`，不使用私人邮箱；不要改全局 Git 配置。保留既有历史。
- 不自行合入或推送 `main`，不主动触发 GitHub Pages 或操作服务器。开发分支上的提交与网站部署是两件事。
- 设计决策和当前优先级以 [开发路线](docs/development-roadmap.md) 为准；日常协作见 [协作工艺](docs/agent/pipeline.md)。写明测试结果与未验证项，分开汇报自动化和实地走查。
