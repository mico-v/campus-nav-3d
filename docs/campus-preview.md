# 两校区建模与步行预览

## 参考与取舍

[StuDev 的地图说明](https://github.com/NJUPT-CS-StuDev/studev#readme) 描述了 Blender、QGIS、Twinview 和 Rust Wayfind 在数字校园中的分工。本轮采用同样的分工思路，将模型、步行图、导航状态分开维护。保留项目自己的 Three.js 场景、TypeScript 寻路和 Kotlin 二维地图，复用已建立的楼层剖切、静态 Pages 和 APK 构建流程。没有引入南邮的建筑、课表、代码或定位数据。

## 看建筑

- [天平 12 舍](https://map.mioc.cc/demo.html?campus=tianping&view=3d&building=tp-dorm-12) 可检查坡屋顶、屋脊、分格、阳台和栏板。先判断四边形的相邻边是否垂直，再取长墙方向作为屋脊方向。非矩形楼按实际外墙生成平顶女儿墙。屋顶设备只在候选点通过支撑检查时生成。
- [石湖三维](https://map.mioc.cc/demo.html?campus=shihu&view=3d) 的 [C4 至 C6 合院](campus-modeling.md) 由三对教学楼和一条东侧连廊组成。西侧敞开。其余楼由 [architecture.ts](../src/scene/architecture.ts) 沿每段外墙的法向与切向布置遮阳板、竖梃和屋面构件。每栋楼附加一批实例。相机离开近景或切入室内时，细节跟随楼体隐藏。
- 道路旁的种植池、长椅和灯具见 [shihu-landscape.ts](../src/scene/shihu-landscape.ts)。两个校区共用同一算法，按路宽退让，避开岔路、运动场、建筑和水域。每个场景分三批绘制。装饰不写入地点库。外观和层数分格属于示意，后续校正应以楼体照片、楼层平面及门牌资料为准。

## 石湖西区的图纸校对

按石湖总图 B5 至 E8 的手绘反馈修订。网格和方向沿用总图，左为西。网页静态版和 Android 离线包读取 [西区平面](../src/data/shihuWest.ts)。已有编辑器后端的地图仍使用服务端保存的数据。三维构件见 [西区建筑](../src/scene/westArchitecture.ts)。

- 一、二、三组团从东到西并列，四、五组团在二食堂以南。每组四幢，首层连廊中间是宿管大厅。一组团暂用西侧连廊，其他组团用东侧。调整楼号时按北到南编辑 `clusters` 的 `numbers`。保留原有对象 ID，避免已有收藏失效。西区菜鸟驿站放在一组团宿舍首层，具体哪一幢尚待核实，当前暂用南端 1 号楼。
- [二食堂](https://map.mioc.cc/demo.html?campus=shihu&view=3d&building=place-14) 两厅共用地点 ID。地面轮廓由 `groundRings` 提供，东厅单列，二楼连廊仅在上层出现。可试走[三组团到五组团](https://map.mioc.cc/demo.html?campus=shihu&view=2d&from=west-hall-3&to=west-hall-5)。食堂西侧建筑的名称、层高、用途均待核。
- 西区宿舍河从一、二组团之间经过，两岸步道分开。北侧和二食堂北路的横向过河位置均为示意。调整水系时同步检查 `campusEnhancements.ts`、`westRoads`、`westWalks` 和各建筑的 `approach`。接入点仅用于步行路线，不代表已核验的门。
- [带顶看台](https://map.mioc.cc/demo.html?campus=shihu&view=3d&building=west-stand) 沿田径场西侧直道和两端弯道延伸。排数、顶棚高度和收尾角度均为示意。运行 `npx vitest run tests/shihu-west.test.ts` 检查连廊、楼下净空、看台覆盖和道路边缘。

## 走路线

[石湖二号门经 C4 到图书馆](https://map.mioc.cc/demo.html?view=3d&campus=shihu&from=place-02&via=place-03&to=place-05) · [天平西门至 16 舍](https://map.mioc.cc/demo.html?view=2d&campus=tianping&from=tp-west-gate&to=tp-dorm-16)

1. [石湖步行线](../src/data/shihu-walks.ts) 对静态底图中穿过建筑的线段进行校形，补入 14 条步行连接和 4 条西区道路。部署了编辑器服务且返回实时地图时，以服务端保存的路网为准，避免覆盖编辑。闭合环路与其他道路的交点会成为可换向的节点。编辑器修改闭合路段后需要同步重建拓扑。
2. 步行端点优先投影到允许行人的中心线。转弯提示依据场景平面和附近地标生成，途经点按实际经过的顶点记录，支持折返。在手机上可点下一步、自动预览、暂停或返回概览。三维朝向取下一段中心线方向，已过路段变灰。切换二维与三维时通过链接保留步骤。
3. 网页语音需要浏览器语音合成功能，是否使用网络由设备和浏览器决定。Android 二维地图仅选用本机中文语音。没有语音包时仍可查看文字。预览按固定节奏切换，不能判断用户实际走到哪个位置。
4. 两校区尚未完成 GPS 配准。桥位、开放时段、通行条件以及室内门点需要实地走查。路线可计算只说明图上连通。禁止用视觉上的雨棚、桥面或楼体中心推定真实入口。

## 修改后的验证

在仓库根目录执行以下命令。浏览器验收使用已构建的 dist。本机 Chromium 可通过 CAMPUS_CHROME_EXECUTABLE 指定。

```sh
npm test
npm run validate:pack
npm run validate:tianping
npm run build
npm run verify:shihu
npm run verify:campuses
npm run verify:mobile-map
node android/tools/maps.mjs
gradle -p android :app:testReleaseUnitTest :app:assembleRelease
```

GitHub Actions 中手动运行 Verify 会在全量测试后执行三组浏览器验收，截图保存在 map-checks 中，保留七天。在使用软件渲染的浏览器中，地图会关闭阴影并限制三维画布像素数。文字和控件保持原分辨率。

提交 APK 内的二维数据时同时提交生成器。三维地图在构建时自动复制。Android 签名及预发布见 [Android 说明](../android/README.md)。
