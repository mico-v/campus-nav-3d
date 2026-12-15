# 石湖校区：来源与精度边界

实际目标是苏州科技大学石湖校区（学府路 99 号）。在代码和 UI 中显示石湖；数据包旧目录和 ID `usts-tianping` 保留，避免破坏已有的链接和部署路径。删除元数据中误指向天平的旧 origin，而不是把地图浏览器的中心点伪装成精确坐标原点。这一版不根据手机位置投影到校园图上。

| 来源 | 用法 | 不用来做什么 |
| --- | --- | --- |
| [易制地图 · 苏科大石湖校区](https://www.makeamap.cn/map_share.html?id=9352b679-8ea2-40c4-aae9-28ae74c4e749&share=true&darkmode=1) | 人工交叉核对校门名称、科锐路分隔、C4–C6、图书馆与东/西区功能；参考图不是测量底图 | 不分发原图，不描摹未获得许可的整幅几何，不猜教室门点 |
| [ZDaneel/usts-navigation-graph](https://github.com/ZDaneel/usts-navigation-graph) | 47 个历史地点及其连通关系；作者注明绘制于 2021-12、来源腾讯地图、距离存在偏差 | 不把历史邻接矩阵当当前可通行路网或新的测量结果 |
| [OpenStreetMap · 石湖附近](https://www.openstreetmap.org/#map=15/31.25196/120.57283) | 以已有 OSM way ID 复核，更新 35 栋可匹配建筑的公开轮廓；每栋记录 `footprintSource`。轮廓以历史图中心为锚，不改道路、出入口或楼层 | 不将已有场景坐标视为 WGS84 或已现场校准；不手猜高度、真实门和过街点 |
| [苏州市政府采购公开资料](https://czju.suzhou.gov.cn/zfcg/html/project/4c4238337f6f4b9981017a596798743c.shtml) | 石湖分东/西片区，确认 1–4 号校门名称与道路关系 | 不从文字地址推算门点坐标或实际开放状态 |

数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 ODbL 提供；易制地图只作为人工对照。可复现的来源是官方 OSM API `/api/0.6/map.json?bbox=120.565,31.243,120.585,31.258`（2026-12-14 获取），本库 `scripts/refresh-shihu-footprints.py` 只读该下载文件并更新已有、通过形状检查的建筑。规模、朝向和锚点不同的建筑保留原样，等进一步核验。

2D 路线仅显示已有室外网络的预览和附近终点。不能从这三份参考推断教室门、楼梯落点和每个楼门。现场走查前不宣称“到门”或“实时位置”。后续仍需：带来源、日期和通行条件的独立路段/门点；至少三处非共线空间控制点和独立误差检查；临时或限制通行单列。

## 2026-12-15 公开资料复核与示意外观

- 复查[苏州科技大学校园地图](https://www.usts.edu.cn/xxgk/xydt.htm)的[石湖校区图](https://www.usts.edu.cn/images/shxy/20260907101655_8_78.jpg)，人工核对二号门、范公桥、学知楼 C4、学思楼 C5、学行楼 C6 的名称和相对布局。校图还标出学成路附近三号门。未获取四号门可用坐标，也未核实各门开放时间、校区间通道或桥的现场状况。校图不随项目分发。
- 重新下载 [OpenStreetMap 范围数据](https://api.openstreetmap.org/api/0.6/map.json?bbox=120.565,31.243,120.585,31.258)。二号门至西教学区参照 way 356627218、1017326417、1017326416、1015813287 的相对道路走向。示意路线仍使用旧图既有可步行中心线。二号门和 C4–C6 西侧接入点只是道路投影，不能代表门点或过街许可。
- OSM 具名轮廓 [C4](https://www.openstreetmap.org/way/920093706)、[C5](https://www.openstreetmap.org/way/920093707)、[C6](https://www.openstreetmap.org/way/920093709)、[图书馆](https://www.openstreetmap.org/way/920093687) 用于外观。原数据包 35 个来源标识保持不变。另存四个外形到 `src/data/shihu-exteriors.json`，维持原场景中心、按原包围框等比缩放，用户编辑轮廓后自动停用。室内楼板仍沿用各自示意平面。旧估算矩形 add-m1-01 占据范公桥北侧路面，浏览时只保留地点，不绘制实体楼。编辑器仍可修正原图。
- 数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，轮廓数据按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。建筑外墙、门架、窗格、灯具和台阶由代码示意生成，未做实景测绘。
- 将已有 35 个来源明确的建筑按 ID 排序，每五个留出一个，另 28 个拟合相似变换。7 个独立留出点的平面差值为 5.2、5.5、8.5、9.1、14.6、21.8、31.6 米，均方根误差约 16.5 米。对比的是旧图中心与 OSM 包围框中心，不能代替现场测量。未写入 GPS 原点，未迁移旧存档。

复查命令如下，最后两条会重新生成外观数据和六个近景细节模型。

```sh
curl -fL 'https://api.openstreetmap.org/api/0.6/map.json?bbox=120.565,31.243,120.585,31.258' -o /tmp/shihu-map.json
python3 scripts/shihu-survey.py /tmp/shihu-map.json
python3 scripts/shihu-survey.py /tmp/shihu-map.json --write
node scripts/shihu-models.mjs
```

## 推测室内数据的修改方法

按项目负责人要求开放室内推测预览，标记为 `indoorSource: 'draft'`。不回写校区存档，也不把室外路段与楼门之间未核实的缺口用直线补齐。编辑器已保存的楼层优先。

- C4、C5 的样板房间和楼层连接在 `src/data/m5aDemoFields.ts`，C6 的四层 24 间教室在 `src/data/shihu.ts`。三栋的西门、走廊轴和楼梯假设在同文件的 `corridors`。层号从 0 起，校正楼梯时同步调整连接记录。没有逐层楼梯、走廊穿过房间或正式数据替换草稿时，停止生成推测路线。
- 首次现场走查建议从二号门内人行口记录朝向、范公桥两端和桥后路口，接着核对 C4 西侧是否有可用入口、门厅接路、1F 至 3F 楼梯落点以及 C4-302 门牌与朝向。若西门不存在，先撤掉西门草稿，再按实测重画。C5、C6 同样需核实楼层数量、编号、通行规则和无障碍设施。
- 反馈时请记录楼栋、楼层、当前显示、实际情况、采集日期及可公开的来源。照片与室内平面原图只在获得许可后公开。
