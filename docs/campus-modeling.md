# 从校园总平图到可导航的三维建筑

如果你准备提供资料，先看 [石湖拍摄取材计划](shihu-survey.md) 或 [天平校区采集清单](tianping-handoff.md)。只想运行项目，在仓库根目录用 Node.js 22 或 24 执行 `npm ci` 和 `npm run dev`，打开终端打印的地址加 `/demo.html?campus=shihu&view=3d`。已提交的模型可直接加载，只有重新生成精细立面时需要 Blender。

## 1. 先确定要改哪一层

以石湖 C6 为例。打开地图先显示可点选的 Three.js 简模。走近后，Blender 整栋模型加载成功，显示和拾取一起切换。点「看楼层」时，程序隐藏整楼，读取所选楼层的平面并单独绘制房间。导航另外读取路网和门点。改雨棚大小不影响路线。

| 看到的问题 | 从哪里改 | 容易混淆的地方 |
| --- | --- | --- |
| 建筑位置、方向、道路或水体不对 | 校区的 `campus.json`，见下方数据表 | 不要直接平移 GLB 去补偿底图偏移 |
| 普通楼过于平整 | [buildingModel.ts](../src/scene/buildingModel.ts) 的 `addFacadeDetail`、`addEntrance`、`addRoof` | 通用改动会影响多栋楼 |
| 石湖二号门至 C 组团 | [合院尺寸](../src/data/teaching-courts.json) 与 [合院细节](../scripts/shihu-courts.py) | C5 一层车库，楼上以阶梯教室为主。东侧有楼间低廊，南北台阶分开 |
| 图书馆及旧底图立面和设备 | [Blender 生成脚本](../scripts/shihu-architecture.py) 和 [细节加载器](../src/scene/shihu-detail.ts) | 校门细节单独用 [Node 脚本](../scripts/shihu-models.mjs) 生成 |
| 石湖画面太空或地标不突出 | [shihu-landscape.ts](../src/scene/shihu-landscape.ts) 的树阵、铺地、展示高度 | 展示高度不用于计算楼层标高 |
| 初始视角、全图或楼名 | [CampusScene.ts](../src/scene/CampusScene.ts) 的 `setHomeCamera`、`setOverviewCamera`、`focusBuilding`、`updateLabels` 与 [map-labels.ts](../src/ui/map-labels.ts) | 楼名根据屋顶投影和屏幕可见高度缩放，远处缩写，近处补充层数 |
| 室内结构或路线 | `buildings[].floors`、`entrance`、`connectors`、`roads` | 立面上画了门，不代表该门可以通行 |

## 2. 把总平图画成数据

| 校区 | 网址参数 | 数据目录 |
| --- | --- | --- |
| 石湖 | `campus=shihu`，旧链接省略此参数 | [packs/usts-tianping](../packs/usts-tianping) 是历史兼容目录 |
| 天平 | `campus=tianping` | [packs/usts-tianping-campus](../packs/usts-tianping-campus) 存放天平室外地图，另有 [三栋重点楼的 Blender 脚本](../scripts/tianping-models.py) |

1. **校正底图。** 保留原图、出处、许可、日期和指北针。扫描图先纠正透视。在 QGIS 中可用地理配准器对齐已知控制点，选用适当的米制投影。控制点分布在校园四周和中部，另留几个点检查误差。只有示意图时，以明确标出的点为局部原点，记录比例假设，省略 `pack.json` 中的 `origin`。不要把经纬度直接当米。
2. **统一方向。** 新图约定平面点为 `[x,z]`，向东 x 增大，向南 z 增大，竖向 y 向上。米制东、北坐标转换为 `[E-E0, N0-N]`。已校正且正北朝上的图片可用 `[(u-u0)*s, (v-v0)*s]`，其中 s 为每像素米数。旧石湖底图仍有示意偏差。三维几何经 [geo.ts](../src/scene/geo.ts) 创建，避免重复翻转。
3. **按图层描线。** 先校界、河湖、操场，再描各楼外墙和可步行的道路中心线。用平行、垂直约束校正矩形楼翼。保留确实存在的斜墙、凹角与内院。跑道按直线与半圆相切的结构绘制，见 [石湖操场示例](../src/data/shihuSports.ts)。运动场线条只用于展示。
4. **写入数据。** `pack.json` 放包 ID、名称、坐标、边界、许可和署名。地图内容放入 `campus.json`。每个对象用稳定的小写 ID，楼名变动时保留原 ID 并补 `aliases`。计算 `position` 与 `size`，使其与轮廓包围框一致。楼体中心和实际入口分别存放。
5. **核实通行。** 道路的折点按行走顺序写入 `points`。真正相通的岔路使用一致的交点，结合 [路网构建](../src/data/roadNetwork.ts) 检查生成的节点和边。桥下、围墙、门禁或跨层结构要单独检查，避免画面上相交就自动导通。门点未确认时，止于建筑附近。

下例只演示数据格式，坐标和名称均为虚构。将建筑对象放在 `buildings` 数组中就能得到基础体块。已知楼高为 12 米，外墙宽 20 米、深 10 米，中心位于 (10, 5)。

```json
{
  "id": "tp-example",
  "name": "示例楼",
  "category": "academic",
  "position": [10, 5],
  "size": [20, 10],
  "height": 12,
  "footprint": [[0, 0], [20, 0], [20, 10], [0, 10]]
}
```

[校区测试](../tests/campuses.test.ts) 在内存中将这个例子与一段道路加载，检查生成的路段和校园隔离。测试数据不会放进公开地图。

## 3. 石湖二号门至 C 组团

[楼群鸟瞰](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=ABC) · [C6 院口](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=A07) · [C5 院口](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=B11) · [楼间低廊](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=B04) · [北侧台阶](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=C01)

[南北平台](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=DECK) · [一层车库](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=C5G) · [二层花池](https://map.mioc.cc/demo.html?campus=shihu&view=3d&shot=C5F) · [阶梯教室剖面](https://map.mioc.cc/demo.html?campus=shihu&view=3d&building=place-32&level=1)

按 [A、B、C 取材记录](shihu-survey.md) 分开处理三种连接。下表是示意图的建模约定。楼间能否实际通行仍需现场核对。

| 结构 | 平面与高度 | 修改位置 |
| --- | --- | --- |
| C5、C6 院口短廊 | 西侧退进，首层敞开，上层在同一栋的南北两排之间横跨。C4 保留开口 | [尺寸](../src/data/teaching-courts.json) 的 `blocks[].link` 为东西边界，缺少证据时填 `null` |
| C4–C6 楼间低廊 | 只跨东端两段楼间空隙。按下层架空、上层带盖、顶面设栏杆建模 | `east`、`endDepth` 和 `sharedLevels`，后者表示顶板相对首层的层高倍数 |
| 两端台阶与横廊 | 南北平台各自止于栏杆，中央为院落。C5 侧画一段独立横廊，具体走向暂估 | `landings`、`landingWidth` 与 `crossing`。在 Blender 隐藏 `Deck` 集合可单看各楼 |
| C5 | 首层柱网车库，二楼两排内廊间有长花池，两端留空，门厅挑空 | `lecture.garden` 控制花池两端，`lecture.bays` 同时生成网页楼层和 Blender 阶梯教室 |

1. [平面和楼层](../src/data/teachingCourts.ts) 以 `axis` 为院落中心线，X 向东、Z 向南。Blender 使用 `(X, -Z, 高度)`。坐标来自示意图，不能当作实测米数。C6 中轴与 `road-9` 一致。改动时同步检查 [步道路口](../src/data/shihu-walks.ts)。
2. C4、C6 保留室内预览。C5 的室外步行路线止于楼外，车库、台阶与楼间横廊均不进入路径规划。C5 房号、分间和车位仅示意。`bays` 的 `row` 为 -1 时表示北排，1 表示南排。`west`、`east` 使用原样板坐标，程序把整排投影到新楼翼。`lower` 为二楼房号，`upper` 为三楼房号。后者为 `null` 时三楼在此处开洞，可俯看下方阶梯教室。修改后同时检查网页三个楼层和 Blender 模型。
3. `frontages` 存放 C1–C3、C7 和校门的模型原点，`landmarks` 存放独立平台组与石桥原点。Blender 场景按构件分组，网页副本按材质合批。[细节加载器](../src/scene/shihu-detail.ts) 在加载成功前保留简模，远景恢复简模。石桥只替换栏杆，桥面由道路生成。原校区包、编辑器与服务端数据保持独立。
4. 在 Blender 4.3 下从根目录执行以下命令。首条会同时更新 `public/models/shihu/courts/` 中的十个 GLB，保存可编辑场景并渲染指定机位。只更新 GLB 时省略 `--` 及其后全部参数。生成中文标牌需要系统安装 `fonts-noto-cjk`，导出的标牌已转换为几何体。普通构建直接使用已提交的模型。

```sh
blender -b -t 2 --python-exit-code 1 -P scripts/shihu-courts.py -- --study artifacts/abc-study --render overview split garage garden lecture
npx vitest run tests/teaching-courts.test.ts tests/architecture.test.ts
node android/tools/maps.mjs
npm run build
npm run preview
```

在 Blender 的「复核机位」集合中选择相机，按 Ctrl + 小键盘 0 切换。场地集合只用于对照照片，正式地图仍使用原有道路、水系和绿化。手工修改场景后另存文件，重新运行脚本会覆盖输出目录里的同名文件。要保留修改，可将对应尺寸和构件回填脚本。

### 旧底图与图书馆的立面生成

旧底图的四栋重点楼使用 [OSM 参考轮廓](../src/data/shihu-exteriors.json)。[shihu-survey.py](../scripts/shihu-survey.py) 将 OSM 轮廓居中、旋转并等比适配原场景，保留原包轮廓 `reference` 和局部偏移 `offsets`。如果编辑器改了轮廓，[exterior()](../src/data/shihu.ts) 会放弃旧的参考外形，防止壳与细节错位。来源、署名和复核方法见 [石湖资料审计](audit/shihu-reference.md)。

在 `scripts/shihu-architecture.py` 查找 `place-03`。它的配置为 `('c4', 4, 'ad5436', [6,0], [(-9,-15,34,11),(-36,12,22,8)])`。

| 项 | 含义 |
| --- | --- |
| `c4` / `4` | 输出文件名与立面的楼层分格数 |
| `ad5436` | 砖红色强调材质的十六进制色码 |
| `[6,0]` | 从 0 开始编号的两条重点立面边。边 i 从点 i 连到下一个点，末边回到首点 |
| 每组 `(x,z,w,d)` | 屋顶设备相对楼心的横纵坐标、宽、深。检查四角是否落在屋面，避开中庭 |

`facade()` 沿墙边生成竖向柱、分层横线、雨棚和台阶，`letters()` 生成楼号，`roof()` 放置设备。相同材质的零件合并为网格，窗格等重复物体也会在 Three.js 侧复用。脚本采用名义高度 40，局部顶点映射为 Blender 的 `(x,-z,y)`，导出 Y 向上的 GLB。加载器按外壳展示高度除以 40 进行纵向缩放。自制模型须统一原点、朝向和高度约定，避免把完整建筑和通用外壳叠画两遍。

在仓库根目录执行需要的命令。Blender 4.3 脚本一次更新四个文件，运行前保留需要的本地修改。

```sh
blender -b -t 2 --python-exit-code 1 -P scripts/shihu-architecture.py
node scripts/shihu-models.mjs
git diff --stat -- public/models/shihu/
```

用 `demo.html?campus=shihu&view=3d&building=place-03` 检查四面与屋顶。近景距离小于 620 个场景单位时请求 GLB，中景保留常规窗格和装饰，拉远至 1250 及以上隐藏细节。先看网络面板有没有加载 `models/shihu/courts/c4.glb`（旧底图为 `models/shihu/c4.glb`），再检查墙面朝向、穿插和悬空。GLB 加载失败仍应能点击基础楼体。新校区先做通用外壳，后续按校区单独注册近景模型与来源记录。

## 4. 逐层建模和贯通空间

每层单独保存 `level`、`name`、`height`、`footprint`、`rooms`、`openings` 和已核实的 `portals`。内部楼层号从 0 起，1F 对应 0，B1 对应 -1。所有多边形使用同一校区坐标。不同楼层先对齐同一组楼梯、电梯或外墙转角，再描房间。室内推测数据在建筑上标记 `indoorSource: "draft"`。

- **图书馆**的 [libraryPlan.ts](../src/data/libraryPlan.ts) 把九幅导览图转成 11 层。原图东朝上，先归一化到 380 × 230，再把像素偏移变换为平面坐标。8、9 层与 10、11 层分别共用底稿，各层房间仍有独立 ID。当前按示意在 5–7 层留一处中庭、8–11 层留两处，范围和上下对应关系待核实。
- **庭院**在贯通的每层楼板写入相应的 `openings`。如果首层有地面，首层保留地面。**阶梯教室**在入口所在层保存房间，上层只在实际挑空区域开洞。洞口不产生可通行边，现有楼板开洞也不会自动生成坡形座席或外部屋面天井。
- **连廊、楼梯和电梯**按 [连接定义](../src/data/pack-schema.ts) 记录不同建筑和楼层的端点，区分方向。当前连接类型为楼梯、电梯、坡道。普通水平连廊需独立核验与建路，避免套用楼梯类型。能看到开洞或跨层关系，仍需单独验收导航。

## 5. 交付前检查

运行 [接入与验收步骤](tianping-handoff.md#接入与验收)。自动测试覆盖结构、渲染与交互，现场走查另行记录。从已知校门到一栋楼，核对每次转弯、过街、实际入口，再从入口到指定房间。记录走不通的路段、门禁时段和照片编号，保留未核实项目。
