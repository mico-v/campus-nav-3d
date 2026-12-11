# 项目记忆台账

最后校准：2026-12-10。改这一份就是改项目的「记忆」，写法见文末规则。

## 一句话定位

把单校三维导航原型改造成「多校可复用 campus pack」体系：数据规范与三件 CLI 做通用层，
UI 各校自持；差异化压在室内精度、地点级 UGC、深链三件事上。

## 技术基线（可直接引用的数字）

- 技术栈：Vite + TypeScript + Three.js；四个 HTML 入口 `index.html`（落地页）、`plan.html`（计划报告）、
  `demo.html`（3D 原型）、`editor.html`（地图编辑器）；`vite.config.ts` 的 `rolldownOptions.input` 必须四个都列，构建拆出 `three-vendor`、`campus-data`、`scene` 三个共享缓存块。
- 数据：`packs/usts-tianping/`（`pack.json` + `campus.json`）为唯一静态真值 —— **88** 建筑 / **7** 分区 / **2** 主水体 / **5** 场地 /
  **27** 条编辑道路（`roadNetwork` **207** 节点、**210** 段）/ **63** 条包内 POI（含室内店面派生共 **65** 条运行时 POI）；默认 3D 室内剖切样板覆盖 **7** 栋核心建筑（二食堂、图书馆、C4 教学楼、教学 2 楼、院士楼、C5 教学楼、音乐厅，共 **22+** 层、**70+** 处 3D 房间与完整楼梯/电梯竖向连接）。
- 测试：`npm test`（vitest）**98** 文件 **844** 项全绿；`npx tsc --noEmit`（覆盖 `src` / `packages` / `apps/server` / `tests` / `tools` / Vite 配置）、`npm run validate:pack`、`npm run build`、`npm run deploy:check`、`npm run e2e:selfhost` 均通过。
- 线上：GitHub Pages 绑 `https://map.mioc.cc/`；`mico-v.github.io/campus-nav-3d/` 会 301 过去；需要在线改图落盘时由 `apps/server` 自托管单进程同时托管静态页与 `/api/*`。
- CI：GitHub Actions（`.github/workflows/deploy.yml` 部署、`android.yml` 原生壳检查）；CNB 云原生构建（`.cnb.yml`，push/PR 跑
  install + build + test，4 核约 25s）。
- 许可：代码 AGPL-3.0-only（`LICENSE` + `NOTICE.md` 四条硬要求）；数据 CC BY-SA 4.0；OSM 派生数据 ODbL 署名；
  模型在 `packs/<campus>/assets/registry.json` 里标 `license` / `attribution`。

## 里程碑

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M1 | 通用化底座：JSON Schema + `campus-import` / `campus-validate` / `campus-bundle` 三 CLI，数据迁入 `packs/usts-tianping/` | 已完成：S1–S5 全部合入（PR #8/#10/#11/#13/#12），三子命令可用 |
| M2 | 双模与室内：3D/2D 共享 `ViewState`；同场景 3D 室内剖切、7 栋多层样板、楼层条与编辑器室内平面 | 已完成：同场景 3D 室内剖切（移顶 + 邻楼压平 + 3D 房间/楼梯电梯核 + 房间射线拾取）、7 栋样板楼宇、编辑器自动排布占位房间与统一保存校验均已落地 |
| M3 | 信息与活动：地点级 post/event（必须锚 `placeId`、带 `expiresAt`） | 待开工（前期已完成二食堂等点位去重与别名归一） |
| M4 | 客户端与开放：原生壳、深链 `/go?...` 与短链、开放数据 | 原生壳骨架（PR #9）、搜索/JS 桥/离线重试/我的页（PR #14 及后续收敛）与统一深链解析器已落地 |
| M5 / M6 | 详情面板、多途经点多模式导航、数据源适配与自托管读写部署 | 已完成：建筑与 3D 室内房间详情、步行/骑行/车行 + 途经点导航、`apps/server` 自托管落盘/导入导出与在线自动探测回落均已完整验证 |

## 已定决策（带日期）

- 2026-11-11：主线从「单校三维导航」扩到「AI 情境推荐 + XR 现场发现 + 地点级社区」，落地页 6 锚点、技术栈五层、路线图六阶段。
- 2026-11-17：许可证定为 AGPL-3.0-only；数据 CC BY-SA 4.0；OSM 派生 ODbL 署名。
- 2026-11-18：方案 v2.1 定稿，执行分三层——本机只编辑与单测，重活走 Codespaces 或 CNB 云原生构建，
  GitHub Actions 只做对外可验证的兜底。
- 2026-11-18：CNB 流水线跑通（`.cnb.yml` 分支键用 `main` + `$`，YAML 锚点复用），一次完整 check 约 25s。
- 2026-11-18：项目人格与台账落在 `docs/agent/`（`persona` / `memory` / `pipeline`），NPC 增第四个角色「项目管家」，专职追踪与协同。
- 2026-11-18：原生壳立项为 Android 原生，Kotlin + Jetpack Compose + Material 3（动态取色，低版本回落品牌种子色），不走 Capacitor；构建放 GitHub Actions，web 侧仍走 CNB。
- 2026-11-18：开发通道定为 issue 驱动 —— 需求先落切片 issue，再在 CNB 云原生开发环境或分支里实现，项目管家负责确认与统筹进度；范围放开到全仓，门禁三色与人审保留。
- 2026-11-18：`core/`、数据 schema、寻路算法、渲染主循环、部署与许可仍是红区，改动要写清理由并全量评审。
- 2026-11-18：开发通道改到 **cnb.cool**：切片落 CNB issue，派工时 `work_mode: true` 并 @CodeBuddy（或项目 NPC）直接写代码、开分支与 PR；GitHub 侧只留 PR 评审与 Pages 部署。
- 2026-11-18：M1-S1（PR #8）与 M4-N1（PR #9）由项目管家在「放开干」授权下自查后合并：181 项单测全绿、build 通过、Android CI 2m2s 绿。
- 2026-11-18：M1-S2（PR #10）与 M1-S3（PR #11）由 CNB NPC 实现、项目管家复核合并；单测从 181 升到 211 项，`campus-validate packs/usts-tianping` 零错误。
- 2026-11-18：`campus-validate` 的路网重复边按**有向**判定（同向重复才算错，反向边合法），因为真实路网里存在双向边。
- 2026-11-18：M1 整阶段完成——`campus-validate` 现有 `validate` / `import` / `bundle` 三个子命令，`packs/usts-tianping` 与 `packs/demo-empty` 均零错误，232 项单测全绿。
- 2026-11-18：新增 `tools/project-status.mjs`（`npm run status`）作为唯一追踪入口：里程碑、在飞 PR、派工 issue、停滞提醒四段；WIP 上限 3。
- 2026-11-18：M4-N2 合入（PR #14）：壳内 Material 3 搜索栏、底部两格导航、白名单 JS 桥、主题变量注入；Android 侧单测 13 项在 GitHub Actions 上绿。
- 2026-12-10：全仓架构与稳定性收敛（负责人直派，PR #65）：确立五层单向架构规范（`docs/architecture.md`），统一 POI 三维坐标契约 `[x, elevation, z]`，移除 `PackStore` 误加的 `bounds.min` 二次偏移并补齐 `roadNetwork` 与 `schema` 字段保持，前后端统一室内外保存校验闸门，加固 `PUBLIC_READ=0` 读鉴权与定长令牌比对，借助 `x-campus-api: 1` 头实现自托管 `/demo` 在线数据自动同步与静态 Pages 零 404 回落，补齐 Android 壳搜索跳转/离线横幅/我的页。
- 2026-12-10：借鉴 `NJUPT-CS-StuDev/studev` 升级同场景 3D 室内剖切、相机与建筑白模体系（负责人直派，#66）：采用同场景移顶剖切 + 周边建筑平滑压低（`0.22`）+ 开放式 3D 房间隔墙/楼梯电梯核，补齐 7 栋多层室内样板楼宇；解锁 `8m` 深层缩放、`zoomToCursor`、水平地面滑动（`screenSpacePanning = false`）与三次缓动相机飞行（`flyTo`），新增 3D 姿态罗盘球控制器、日夜双主题 3D 场景、三级防碰撞建筑/房间铭牌与 `plainName` 归一化跨楼层检索，全仓单测升至 98 文件 844 项全绿。

## 已知坑

- `.cnb.yml` 的分支键只认精确名、glob 和 `$` 兜底；写错（例如 `(**)`）不会报语法错，只是流水线永远不触发。
- 本机 1.6G 内存跑不动大构建；vitest 全量在本机约 44s，在 CNB 4 核约 3.5s。
- 本机无完整 chromium，e2e 与 WebGL 截图不可用；需要时在 CNB 节点上跑。
- CNB NPC 的分支常基于旧 `main`：直接看 diff 会把它未包含的后续提交当作「删除」，复核时必须 `git merge` 对齐，不能直接覆盖。
- CNB NPC 会顺手改 `docs/agent/*` 这类非切片文件，复核时一律丢弃；派工时要在 Issue 里写清「不做什么」。
- NPC 常漏「接线」：模块写完但没接进 CLI（S4/S5 都是这样），验收里必须写「能被 CLI 调用 + 一条 CLI 层测试」。
- Android 侧本机无法编译，NPC 的 Kotlin 代码错误只能由 GitHub Actions 暴露；合 Android 片前必须先看该 PR 的 Android check。
- Android 单元测试跑在 JVM 上，`android.jar` 里的 `org.json` 是桩：需要 `testImplementation("org.json:json:…")` 才能测桥接解析。
- Kotlin 里构造参数名与成员方法同名（`onTitle`）会互相遮蔽，`onTitle(title)` 会递归调自身；回调属性要另起名（`titleListener`）。
- 纯静态 Pages 下浏览器若请求不存在的 `/api/*` 会记一条控制台 404 错误并触发 Playwright 验收红灯；在线数据探测必须先对当前页发同源 `HEAD` 检查 `x-campus-api: 1` 响应头。
- Three.js `OrbitControls` 默认 `screenSpacePanning = true` 会在俯视斜角下把相机焦点拖向地下或高空，且按楼高锁 `minDistance` 会阻止滚轮放大进室内；校园地图应固定 `screenSpacePanning = false`、`target.y >= 0`、`minDistance = 8`。

## 进行中的人与事

- 角色分工：负责人（本人）、数据建模、前端可视化、测试文档、指导老师。公开文档只写角色，不写姓名。
- 当前动作：M1、M2 同场景 3D 室内剖切（7 栋样板楼）、M5 详情与导航、自托管部署及全仓架构与视觉交互升级均已落地；下一步推进 M3 地点级活动/信息模块与室内跨层导航折线接入。

## 未决问题

- UGC 首发范围：只给社团，还是同时开匿名失物。
- 通用化止于「数据规范 + CLI」，还是做到「换皮即用」的 UI。
- `plan.html` 的预算与六阶段日期仍是草案，页面已标「初步方案」。

## 更新规则

1. 每个合并的 PR 追加一行到「已定决策」或「进行中的人与事」，格式：`日期：结论（PR #编号）`。
2. 踩过的坑进「已知坑」，写清现象与规避办法，一条一行，不复述代码。
3. 计划中的事只进「未决问题」，不进「已定决策」；决策落地后从「未决」删掉并补一行决策。
4. 不覆盖历史，不做大段改写；超过 120 行时把已完结的段落归档到 `docs/agent/archive/`。
