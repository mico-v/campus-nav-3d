# CampusNav 3D

目前优先把苏州科技大学石湖校区做成可从校门走到教室门口的地图；保留多校区复用能力。项目基于 **Vite + TypeScript + Three.js** 构建，配套 `campus-pack/2` 空间数据规范、校验/导入/打包 CLI、零外部依赖的 Node 自托管读写服务以及 [Android 离线客户端](android/README.md)。

- 线上站点：`https://map.mioc.cc/`（GitHub Pages 镜像：`https://mico-v.github.io/campus-nav-3d/`）
- [石湖实景取材与拍照说明](docs/shihu-survey.md) · [打开手机取景器](https://map.mioc.cc/capture.html) · [C5 二楼补拍](https://map.mioc.cc/capture.html?station=B17)
- [两校区建模、路网和语音预览](docs/campus-preview.md)
- [校园建模操作手册](docs/campus-modeling.md) · [天平校区采集清单与接入步骤](docs/tianping-handoff.md) · [切换到天平校区](https://map.mioc.cc/demo.html?campus=tianping&view=3d)（室外初版） · [西门到 16 舍步行示意](https://map.mioc.cc/demo.html?campus=tianping&view=2d&from=tp-west-gate&to=tp-dorm-16)
- 当前开发顺序和 Codex 接手：[石湖校区开发路线](docs/development-roadmap.md)
- 架构与分层规范：[docs/architecture.md](docs/architecture.md)
- 总体设计说明：[docs/design-overview-v2.md](docs/design-overview-v2.md)
- 自托管部署手册：[docs/deploy-selfhost.md](docs/deploy-selfhost.md)

---

## 站点与客户端入口

| 入口 | 路径 | 说明 |
| --- | --- | --- |
| 项目首页 | `index.html` | 项目定位、核心能力、五层技术路线、已有原型指标与六阶段路线图 |
| 计划报告 | `plan.html` | 创新训练项目立项依据、研究内容、进度安排、经费预算与合规说明（支持直接打印） |
| 校园地图 | `demo.html` / `demo.html?view=2d` | 三维浏览、室内样板、二维搜索与步行路线预览；目前仅导到建筑附近 |
| 石湖图书馆 | `structure.html?floor=3` | 按馆内导览图转绘 1–11 层，可分层旋转、俯视、点击和检索。阶梯教室、围合庭院为独立示例。 |
| 地图编辑器 | `editor.html` | 2D/3D 建筑与路网拓扑编辑、室内平面（楼层/房间多边形/门点/竖向交通）建模、统一校验与导出 |
| [Android 试用版](https://github.com/mico-v/campus-nav-3d/releases) | `android/` | Kotlin + Jetpack Compose，离线二维地图、步行路线、收藏及本地三维模型 |

---

### 图书馆离线演示

运行 `npm run export:structure` 可生成单文件 `artifacts/structure/library.html`，下载后用浏览器打开。支持 WebGL 的设备可以旋转和缩放，其他设备显示二维楼层图。运行 `npm run build` 后用 `npm run verify:structure` 验证地图入口和分层操作。设置 `STANDALONE` 为离线文件路径可同时验证导出结果。

## 当前工程基线（石湖校区数据包 `packs/usts-tianping/`）

历史目录名与 ID `usts-tianping` 暂保留，仅为兼容旧编辑器存档、链接与部署路径；实际校区为石湖。当前坐标为历史示意场景坐标，未完成与 WGS84 的地理配准，不用于 GPS 或实测距离。

默认校区空间数据以 [`ZDaneel/usts-navigation-graph`](https://github.com/ZDaneel/usts-navigation-graph) 的点位与连通关系为基准，融合 OpenStreetMap 在 `31.251704, 120.572537` 周边的公开建筑轮廓与校内分层样板数据：

- **室外要素与日夜 3D 场景**：**88** 栋克制石材白模建筑（按可用楼层信息或估算高度生成水平窗带与基座，支持深色模式下夜间暖光透窗与地形光照同步切换）、**7** 个功能分区、**2** 处主水系、**5** 片运动场地、**63** 个包内 POI（含室内店面派生共 **65** 个运行时点位）。
- **示意步行路网**：**27** 条编辑道路中心线，自动切分生成 **207** 个路网拓扑节点与 **210** 条可寻路道路段（含宽度、路面材质、步行/骑行/车行权限、单双向与速度属性）。
- **同场景 3D 室内剖切样板（7 栋核心楼宇 / 22+ 楼层 / 70+ 空间）**：覆盖图书馆（`1F–11F`，门点和垂直交通待核验）、C4 教学楼（`1F–4F`，含 `C4-302` 等智慧教室）、二食堂（`1F–2F`）、教学 2 楼（`1F–3F`）、院士楼（`1F–3F`）、C5 教学楼（`1F–3F`）与音乐厅（`1F–2F`）；切层时自动移开屋顶、平滑压低周边遮挡建筑、渲染 3D 内缩房间隔墙与楼梯/电梯核，并支持 **8 米深层放大**、水平地面滑动、3D 姿态罗盘球与跨楼层归一化检索（如搜 `教二`、`C4302`、`期刊阅览室`、`肯德基` 直接飞入对应楼层房间）。
- **质量与分包**：构建、Vitest、数据包校验以及 `verify:shihu` 校验手机和三维降级；生产构建按职责拆分为页面入口、`three-vendor`、`campus-data` 与 `scene` 四个独立缓存层。

---

## 仓库目录结构

```text
campus-nav-3d/
├── index.html / plan.html / demo.html / editor.html   # 四个前端页面入口
├── packs/
│   ├── usts-tianping/          # 权威校区数据包（pack.json 元信息 + campus.json 空间与室内数据）
│   └── demo-empty/             # 最小合法空校区包样板
├── packages/
│   ├── campus-schema/          # campus-pack/2 类型定义、JSON Schema 校验与数据迁移
│   ├── campus-cli/             # 命令行工具：validate / import / bundle
│   └── campus-pack-store/      # FilePackStore / MemoryPackStore 与 /api/* HTTP 路由处理器
├── apps/
│   └── server/                 # 自托管 Node 服务（静态站点 + 在线读写与导入导出 API）
├── android/                    # Android 离线导航客户端
├── src/
│   ├── core/                   # 跨 2D/3D 共享视图状态与深链意图模型
│   ├── deeplink/               # URL 深链解析（?q= / ?building=&level= / ?from=&to=&mode= / /go）
│   ├── data/                   # 数据源适配、在线 API 探测回落、路网拓扑生成、室内外统一校验
│   ├── navigation/             # 多出行模式运行时 A* 寻路与多途经点路线聚合
│   ├── scene/                  # geo.ts 坐标映射、Three.js 几何构建与按需渲染场景
│   ├── ui/                     # 地图页导航栏、别名搜索、详情浮层、室内楼层条、路线面板
│   ├── editor/                 # 2D 画布、3D 检查器、属性表单、室内平面编辑器与撤销栈
│   ├── landing/                # 首页与计划报告共用脚本与样式
│   └── theme/                  # 全站 Material 3 深浅色设计令牌
├── deploy/                     # systemd 单元、Caddy 反代配置片段与环境变量模板
├── scripts/                    # 构建信息注入、备份、部署检查与自托管端到端验收脚本
└── docs/                       # 架构文档、设计契约、部署手册与项目记忆台账
```

完整分层依赖方向、坐标契约（`[x, z]` 平面坐标与 `[x, y, z]` 三维坐标）及模块边界见 [docs/architecture.md](docs/architecture.md)。

---

## 快速开始

### 1. 本地开发（支持编辑器免令牌实时保存与预览）

```bash
npm ci
npm run dev
```

启动后访问 `http://localhost:5173/`：
- `/demo.html`：3D 校园导航地图
- `/editor.html`：地图编辑器（开发态默认挂载预热后的内存存储，点击「保存」后刷新 `/demo.html` 即可看到最新改动；若在环境变量中设置了 `API_TOKEN`，则自动切换为强制令牌鉴权）

### 2. 纯静态生产构建（适用于 GitHub Pages / 静态 CDN）

```bash
npm run build
npm run preview
```

`vite.config.ts` 采用相对路径 `base: './'`，可直接发布到任意子路径静态托管。纯静态环境下，`demo.html` 自动识别无后端响应头，不发起任何 `/api/*` 请求（控制台零 404），`editor.html` 自动进入只读模式并保留本地校验与导出 JSON 能力。

### 3. 自托管读写部署（在线编辑落盘 + 导入导出备份）

需要在服务器上持久化保存在线编辑结果时，构建前端产物后启动 `apps/server`：

```bash
npm ci && npm run build
DATA_DIR=/var/lib/campus-nav/data API_TOKEN=$(openssl rand -hex 24) PORT=8080 npm run start
```

单进程同时托管静态页面与 `/api/{health,packs,campus,export,import}`：
- 首次启动会自动从 `packs/` 将种子包复制到 `DATA_DIR`（已有落盘数据绝不覆盖）。
- 打开 `/editor.html` → 点击工具栏「写权限令牌」填入 `API_TOKEN`（仅保存在本机 `localStorage`）即可在线保存；保存后打开 `/demo.html` 自动加载最新落盘地图。
- 完整的 `systemd` 守护、Caddy/Nginx 反代、定时备份与回滚方案见 [docs/deploy-selfhost.md](docs/deploy-selfhost.md)。

---

## 数据包命令行工具（`campus-cli`）

`packages/campus-cli` 提供三个面向校区数据包的子命令：

```bash
# 1. 校验校区包（几何闭合、路网拓扑连通、ID 命名规范与 campus-pack/2 Schema）
npm run validate:pack
# 或指定任意包目录：
node --experimental-strip-types packages/campus-cli/src/main.ts validate packs/usts-tianping

# 2. 从 OpenStreetMap GeoJSON 导入生成标准校区包草稿
node --experimental-strip-types packages/campus-cli/src/main.ts import <input.geojson> --out packs/<campus-id> --id <campus-id> --name "<校区名称>"

# 3. 校验并打包输出带 SHA-256 清单的发布目录
node --experimental-strip-types packages/campus-cli/src/main.ts bundle packs/usts-tianping --out dist-pack
```

---

## 石湖地图的二维模式

打开 `demo.html?view=2d`。两种地图使用同一份模型和室外路网；二维支持搜索、选点、缩放、折线与分步预览。若三维无法获取 WebGL，将自动降级到二维。估算路网仅服务浏览与路线预览：既不表示实时定位，也不保证房间门口可达。[来源、校区标识和精度说明](docs/audit/shihu-reference.md)。

`npm run build && npm run verify:shihu` 可验证移动端与 WebGL 降级；默认需要 Playwright Chromium（`npx playwright install chromium`），也可以通过 `CAMPUS_CHROME_EXECUTABLE` 指定本机浏览器。

手机三维地图点选建筑后显示地点摘要，点“看楼层”可切换楼层或选择房间。关闭摘要后，点底栏的地点名即可恢复。构建后运行 `npm run verify:mobile-map` 检查点选、收起、横竖屏与小屏布局。可用 `CAMPUS_SCREENSHOTS=artifacts/phone` 保存截图。

## 交互式编辑器与导航契约

### 编辑器核心工作流

1. **室外 2D / 3D 协同编辑**：支持 `选择`、`平移`、`加道路/节点`、`重塑`、`道路拓扑选择`（拆分道路、合并相邻道路/节点）与 `区域优先选择`；绘制与拖拽优先吸附路网节点、交叉口与建筑锚点，再吸附网格；支持 `Ctrl/Cmd+Z` 撤销与重做。
2. **室内分层平面建模**：切换到右侧「室内平面」标签页（或点工具栏「室内平面」），可按建筑维护楼层（`floors`）、绘制与拖拽房间多边形（`rooms`）、布置门点（`portals`：门/闸机/入口/出口）以及配置跨层竖向交通（`connectors`：楼梯/电梯/坡道）。
3. **统一校验闸门**：点击「校验」「保存」或「导出 JSON」时，前端与后端存储层共用同一套室外 + 室内红线规则（重复 ID、非法多边形、越出楼板轮廓、悬空楼层连接等均直接拦截并支持点击定位）。

### 寻路与深链约定

- **运行时寻路**：静态数据包只存储空间几何与 `roadNetwork` 拓扑，不写死演示路线。`findShortestPath` 与 `planRouteWithVia` 支持步行（`pedestrian`）、骑行（`bicycle`）、车行（`vehicle`）三种通行约束及最多 5 个途经点顺序规划。
- **URL 深链**：`demo.html` 统一支持查询参数组合而互不覆盖：
  - 搜索预填：`demo.html?q=图书馆`（同时匹配名称、ID 与 `aliases` 别名，如 `一食堂`、`肯德基`）
  - 建筑与室内楼层直达：`demo.html?building=place-14&level=0`
  - 路线直达：`demo.html?from=place-02&to=place-14&mode=pedestrian`

---

## 验证与质量门禁

```bash
npx tsc --noEmit          # 全仓 TypeScript 严格类型检查（含 src / packages / apps/server / tests / tools）
npm test                  # 运行 Vitest 全量单测与回归套件
npm run validate:pack     # 校验 packs/usts-tianping 数据包
npm run build             # 类型检查并生成 dist/ 生产产物与 build-info.json
npm run deploy:check      # 校验 deploy/ 部署模板与脚本一致性
npm run e2e:selfhost      # 启动真实自托管服务验证鉴权、落盘、重启持久化与导出
```

性能方面，地图页与编辑器均采用按需渲染，开发环境可在浏览器控制台调用 `__campusRenderMetrics()` 与 `__campusRenderBudget({ minFps: 55, maxAverageFrameMs: 20, maxFrameMs: 50 })` 检查帧耗时与 draw calls。

---

## 许可证与署名

- **源代码**：**AGPL-3.0-only**，全文见 [`LICENSE`](./LICENSE)。衍生作品须以同一许可证开放；再分发须保留版权声明与许可全文；修改文件须标注修改记录；对外提供网络服务时须向使用者提供对应源码。
- **校园空间数据（`packs/**`）**：**CC BY-SA 4.0**。
- **第三方来源与署名**：OpenStreetMap 派生轮廓（ODbL）、外部导航图基准与三维模型素材的署名及许可要求逐项列于 [`NOTICE.md`](./NOTICE.md)，分发时请一并保留。
