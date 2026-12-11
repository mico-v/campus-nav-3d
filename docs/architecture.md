# 系统架构与分层规范

本文档定义 `campus-nav-3d` 的整体分层、目录职责、依赖方向、坐标契约、三种部署形态以及质量门禁，作为代码演进与评审的基准说明。

## 1. 项目目标与核心边界

`campus-nav-3d` 面向「多校区可复用的室内外一体三维校园导航」设计，核心由四部分组成：

1. **通用校区数据包（`campus-pack/2`）与命令行工具**：将单个校区的元信息、室外建筑/路网/水系/场地、室内楼层/房间/门点/竖向连接收敛为独立版本化目录（如 `packs/usts-tianping/`），其他学校或园区替换数据包即可复用整套渲染、寻路与编辑管线。
2. **浏览器端多页站点（4 个 HTML 入口）**：项目首页（`index.html`）、立项计划报告（`plan.html`）、三维交互导航地图（`demo.html`）与二维/三维一体化地图编辑器（`editor.html`）。
3. **零外部运行时依赖的自托管服务（`apps/server`）**：在需要在线编辑落盘、导入导出备份与多包管理时，单进程同时提供静态站点与 `/api/*` 读写接口。
4. **Android Material 3 原生壳（`apps/android`）**：通过受控 `WebView`、域名/路径白名单、JS 桥与系统级主题令牌承载 `demo.html?shell=1`。

---

## 2. 五层架构与单向依赖规则

代码按**数据规范层 → 存储与服务层 → 领域核心层 → 渲染与交互层 → 应用入口层**单向分层，下层绝不反向引用上层应用入口：

```mermaid
flowchart TD
  subgraph L5["5. 应用入口与原生壳 (Entries & Shells)"]
    Landing["index.html + plan.html<br/>src/landing/"]
    Demo["demo.html<br/>src/main.ts"]
    Editor["editor.html<br/>src/editor/main.ts"]
    ServerApp["自托管进程<br/>apps/server/"]
    AndroidApp["Android 原生壳<br/>apps/android/"]
  end

  subgraph L4["4. 渲染与界面组件 (Rendering & UI)"]
    Scene["3D 场景与几何构建<br/>src/scene/"]
    MapUI["地图面板 / 楼层条 / 导航浮层<br/>src/ui/"]
    EditorUI["2D 画布 / 表单 / 室内平面编辑<br/>src/editor/"]
    Theme["Material 3 视觉令牌<br/>src/theme/"]
  end

  subgraph L3["3. 领域核心与数据适配 (Domain & Adapters)"]
    CoreState["视图状态与深链意图<br/>src/core/ + src/deeplink/"]
    DataAdapter["数据源适配 / 校验 / 路网归一<br/>src/data/"]
    NavEngine["多模式 A* 寻路与路线聚合<br/>src/navigation/"]
  end

  subgraph L2["2. 包存储与工具链 (Pack Store & CLI)"]
    PackStore["FilePackStore / MemoryPackStore / HTTP API<br/>packages/campus-pack-store/"]
    CampusCLI["validate / import / bundle<br/>packages/campus-cli/"]
  end

  subgraph L1["1. 数据规范与权威校区包 (Schema & Packs)"]
    Schema["campus-pack/2 JSON Schema 与迁移器<br/>packages/campus-schema/"]
    Packs["权威空间数据包<br/>packs/usts-tianping/ + packs/demo-empty/"]
  end

  Landing --> Theme
  Demo --> MapUI
  Demo --> Scene
  Demo --> CoreState
  Demo --> DataAdapter
  Demo --> NavEngine
  Editor --> EditorUI
  Editor --> Scene
  Editor --> DataAdapter
  AndroidApp -. "URL 深链 + ShellBridge + CSS 令牌" .-> Demo
  ServerApp --> PackStore
  MapUI --> Theme
  EditorUI --> Theme
  Scene --> DataAdapter
  NavEngine --> DataAdapter
  DataAdapter --> Schema
  DataAdapter --> Packs
  PackStore --> DataAdapter
  CampusCLI --> Schema
  CampusCLI --> Packs
```

### 分层红线

1. **单一真值数据源**：`packs/<packId>/pack.json`（元信息）与 `packs/<packId>/campus.json`（空间几何与室内结构）是唯一静态数据源。应用层（`src/main.ts`、`src/editor/main.ts`）必须经由 `src/data/` 适配层或 `/api/campus` 读取数据，禁止在页面入口直接硬编码或绕过适配层读取包内 JSON。
2. **前后端共用同一套校验闸门**：室外结构校验（`src/data/campusValidation.ts`）与室内房间/门点/竖向交通校验（`src/data/indoorValidation.ts`）在编辑器前端（「校验 / 保存 / 导出」）与后端存储层（`FilePackStore` / `MemoryPackStore` / `tools/campus-store.ts`）共用同一套判定规则，任何 error 级问题在落盘前统一阻断。
3. **纯逻辑与 DOM/WebGL 解耦**：寻路（`src/navigation/`）、路网拓扑生成（`src/data/roadNetwork.ts`）、深链解析（`src/deeplink/`）、坐标映射（`src/scene/geo.ts`）保持无 DOM 依赖，可在 Node 环境直接单测。
4. **按需渲染**：`demo.html` 与 `editor.html` 均不设常驻 `requestAnimationFrame` 空转循环；仅在相机交互、数据变更、选中切换或窗口尺寸变化时调度单帧重绘。

---

## 3. 目录与模块职责矩阵

| 路径 | 所属层级 | 职责说明 |
| --- | --- | --- |
| `packs/usts-tianping/` | 数据规范层 | 苏州科技大学天平校区权威数据包（`pack.json` 元信息 + `campus.json` 建筑/路网/水系/POI/室内楼层） |
| `packs/demo-empty/` | 数据规范层 | 最小合法空校区包样板，用于 Schema 校验与新校区初始化对照 |
| `packages/campus-schema/` | 数据规范层 | `campus-pack/2` TypeScript 类型、JSON Schema 校验器与 v1→v2 迁移函数 |
| `packages/campus-cli/` | 包存储与工具链 | `campus-validate`（几何/拓扑/命名/Schema 检查）、`import`（OSM GeoJSON 导入）、`bundle`（打包清单与哈希） |
| `packages/campus-pack-store/` | 包存储与工具链 | 零外部依赖的 `FilePackStore`、`MemoryPackStore` 及 `/api/{health,packs,campus,export,import}` HTTP 路由处理器 |
| `apps/server/` | 应用入口层 | 自托管 Node HTTP 服务：组合 `campus-pack-store` API 与 `dist/` 静态资源托管、缓存策略、构建版本探针 |
| `apps/android/` | 应用入口层 | Kotlin + Jetpack Compose + Material 3 原生壳：搜索深链、底部栏、离线重试横幅、JS 桥与颜色令牌守卫 |
| `src/core/` | 领域核心层 | 跨 2D/3D 共享的 `ViewState`（图层开关、选中态）与深链意图回落模型 |
| `src/deeplink/` | 领域核心层 | 统一 URL 解析器：同时支持 `?q=`、`?building=&level=`、`?from=&to=&mode=` 与 `/go?...` |
| `src/data/` | 领域核心层 | 数据类型、`campus-pack/2` 适配器、在线 `/api/campus` 探测与回落、路网拓扑生成与归一化、室内外校验 |
| `src/navigation/` | 领域核心层 | 多出行方式（步行/骑行/车行）运行时 A*、任意坐标吸附接入、多途经点路线聚合与摘要格式化 |
| `src/scene/` | 渲染与界面层 | `geo.ts` 坐标映射、克制建筑白模与日夜双主题（`theme.ts` / `buildingModel.ts`）、**同场景 3D 室内剖切建模**（`indoorModel.ts`：楼板、内缩 3D 房间体块、阶梯楼梯/玻璃电梯井、门户标牌、占位房间自动排布）、`CampusScene` 平滑相机飞行（`flyTo`）、8m 深层缩放与水平地面滑动、三级防碰撞屋顶/房间铭牌与按需渲染 |
| `src/ui/` | 渲染与界面层 | 地图页顶栏导航、**归一化跨楼层检索引擎**（`find.ts`：中文数字归一、口语简称扩展、3D 教室与店面检索）、**3D 姿态罗盘球与视角控制器**（`camera-hud.ts`）、7 栋样板建筑快捷导览、浮层详情卡（含独立 3D 室内空间卡片）、室内楼层与空间切换条、路线导航面板、比例尺、WebGL 兜底页 |
| `src/editor/` | 渲染与界面层 | 2D Canvas 几何与路网拓扑编辑器、右侧属性表单、室内平面（楼层/房间多边形/一键自动排布占位房间/门点/竖向连接）编辑器、撤销栈 |
| `src/landing/` | 应用入口层 | `index.html` 与 `plan.html` 共用的交互脚本与打印/目录高亮样式 |
| `src/theme/` | 渲染与界面层 | 全站共用的 Material 3 深浅色 CSS 变量令牌表（`tokens.css`） |
| `tools/` | 包存储与工具链 | 本地数据包文件读写辅助（`campus-store.ts`）与项目里程碑追踪脚本（`project-status.mjs`） |
| `scripts/` | 运维与验收 | 构建信息注入、自动备份、自托管端到端验收（`e2e-selfhost.mjs`）、部署预检与 Playwright 界面走查脚本 |
| `deploy/` | 运维与验收 | `systemd` 服务单元、Caddy 反向代理片段与环境变量模板 |

---

## 4. 坐标系、同场景 3D 室内剖切与相机控制契约

系统内部严格区分**包内平面坐标**与**运行时三维坐标**，禁止混用轴序，并采用**同场景 3D 室内剖切（Same-Scene 3D Cutaway）**统一承载室外与室内空间：

1. **包内平面坐标（`campus-pack/2`）**：
   - `crs: "local-meters"`，单位为米，`pack.json` 的 `origin` 记录地理锚点经纬度，`bounds` 记录 `{ min: [minX, minZ], max: [maxX, maxZ] }` 世界坐标范围。
   - `campus.json` 中的 `buildings[].position`、`buildings[].footprint`、`zones[].polygon`、`roads[].points`、`roadNetwork.nodes[].at`、`pois[].at`、`trees[].at`、`floors[].rooms[].polygon`、`floors[].portals[].at` 均为同一 `local-meters` 世界平面坐标 `[x, z]`，读写落盘时**不做** `bounds.min` 二次平移。
2. **运行时三维坐标（Three.js 与 `PoiMarker.position`）**：
   - Three.js 场景采用 `X`（东西向）、`Y`（高程/楼层高度，向上为正）、`Z`（南北向）。
   - `PoiMarker.position` 固定为三维元组 `[x, y, z]`，其中 `x = at[0]`、`y = elevation`（默认贴地为 `0`，二层及以上按 `elevation` 或 `level * 4` 米计）、`z = at[1]`。
   - 3D 图钉渲染（`buildPois`）在绘制球头与针杆时使用 `pinY = Math.max(poi.position[1], 7.2)` 抬升视觉高度，保证贴地 POI 针杆完整立于地面之上，同时绝不原地修改 `poi.position` 数据。
   - 所有平面多边形拉伸为 Three.js `Shape` / `ExtrudeGeometry` 时统一经过 `src/scene/geo.ts`，避免 `rotateX(-π/2)` 引起 `Z` 轴镜像翻转。
3. **同场景 3D 室内剖切架构（借鉴 `NJUPT-CS-StuDev/studev`）**：
   - **不拆第二页面或独立 2D 子画布**：切入某栋建筑的楼层（`setIndoorView(buildingIndex, level, pickedRoomId)`）时，直接在同一个世界坐标场景中隐藏该楼完整外立面、保留下层半透明基座并铺开当前层建筑楼板（`plate`），同时将周边所有背景建筑在 `420ms` 内平滑压低至 `22%` 高度（`flatten`），彻底消除邻近高楼对室内视线的遮挡。
   - **高辨识度室内构件**：每个房间多边形向质心内缩 `0.95`（留出走廊与隔墙缝隙）并按功能类别（教室/自习阅览/实验室/餐饮/商铺/服务/办公/洗手间）拉伸为 `1.15–1.55m` 剖切矮墙体块，叠加阶梯式楼梯核、半透明玻璃电梯井与出入口门户标牌；所有 3D 房间网格在射线拾取（`pickEntity`）中享有最高命中优先级。
   - **相机控制与姿态球**：解锁 `8m` 室内级深层放大（`controls.minDistance = 8`）与光标指向缩放（`zoomToCursor = true`），开启水平地面平移（`screenSpacePanning = false` + `target.y >= 0` 钳制）杜绝拖拽钻入地下；聚焦建筑、楼层或房间时自动沿建筑主轴法向对齐方位角并执行三次缓动飞行（`flyTo`，用户按下或滚轮可随时打断），配合左上角 3D 姿态罗盘球（`camera-hud.ts`）支持拖拽无级旋转俯仰与 `2D 正北俯视 ↔ 3D 轴测` 一键切换。

---

## 5. 三种运行与部署形态

同一套前端构建产物（`dist/`）兼容三种部署拓扑，构建分包固定拆出 `three-vendor`、`campus-data`、`scene` 三个独立缓存块：

| 运行形态 | 启动方式 | `/api/*` 状态 | `editor.html` 行为 | `demo.html` 数据来源 |
| --- | --- | --- | --- | --- |
| **本地开发** | `npm run dev` | Vite 插件挂载 `MemoryPackStore`（从 `packs/` 预热） | 默认免令牌可写（设 `API_TOKEN` 后则强制验签） | 直接拉取同源 `/api/campus`，编辑器保存后刷新即同步 |
| **纯静态托管** | GitHub Pages / `npm run preview` | 无后端接口 | 自动降级为只读模式，仍可校验并导出 `campus.json` | 同源 `HEAD` 无 `x-campus-api` 响应头，零 `/api/*` 请求（零 404 报错），直接使用构建内置包 |
| **自托管读写服务** | `npm run build && npm run start`（配 `DATA_DIR` + `API_TOKEN`） | `apps/server` 挂载 `FilePackStore` 原子落盘 | 展开「写权限令牌」填入 `API_TOKEN` 后可在线保存、导入导出 | 同源 `HEAD` 检出 `x-campus-api: 1`，自动拉取 `/api/campus` 最新落盘数据，异常时静默回落静态包 |

### API 安全边界

- 生产环境未配置 `API_TOKEN` 时，所有写接口（`PUT/POST /api/campus`、`POST /api/import`）固定返回 `503`，绝不裸奔开放写权限。
- 配置 `PUBLIC_READ=0` 时，所有读接口（`GET /api/packs`、`GET /api/campus`、`GET /api/export`）同样强制校验令牌（未配令牌回 `503`，令牌错误回 `401`），且响应携带 `Vary: Authorization, X-Api-Token` 防止代理缓存串号。
- 令牌比对统一采用 `crypto.timingSafeEqual` 定长时间比较。

---

## 6. 验证与放行门禁

提交或发布前必须按顺序现场执行以下检查：

| 检查项 | 命令 | 覆盖范围 |
| --- | --- | --- |
| 全仓类型检查 | `npx tsc --noEmit` | `src/`、`packages/`、`apps/server/`、`tests/`、`tools/`、`vite.config.ts`、`vite-plugin-campus-api.ts` |
| 单元测试与回归套件 | `npm test` | Schema、CLI、PackStore、API 鉴权、路网与 A*、室内建模、UI 组件与深链契约 |
| 校区数据包校验 | `npm run validate:pack` | `packs/usts-tianping` 几何闭合性、路网连通性、ID 命名规范与 Schema 合规性 |
| 生产构建与分包 | `npm run build` | 4 个 HTML 入口构建、`build-info.json` 注入、分包产物生成 |
| 部署配置一致性 | `npm run deploy:check` | `deploy/` 下 systemd、Caddy 片段与环境变量模板交叉校验 |
| 自托管端到端验收 | `npm run e2e:selfhost` | 真实子进程起 `apps/server`：探活、写鉴权、保存落盘、进程重启持久化、导出备份与静态回落 |
| Android 主题令牌守卫 | `bash apps/android/tools/assert-theme-tokens.sh` | 确保除 `CampusNavTheme.kt` 外无任何硬编码 ARGB 十六进制色值 |
