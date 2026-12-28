# 校园导航 Android 客户端

## 0.2.1 石湖西区

一至五组团的宿管大厅和西区看台可单独设为目的地。搜“西区菜鸟驿站”定位至一组团宿舍一楼。二食堂点选任一厅都能查看同一地点，虚线框为二楼连廊，地面可规划穿行。楼号和桥位待实地校对。

## 0.2.0 步行预览

规划起终点后可添加一个途经点，点途经点按钮移除。点「自动预览」按顺序切换步骤，点「语音」启用系统本地中文语音。离开前台时停止自动播放和语音。灰色为已预览路段。预览进度不代表 GPS 定位。见 [建模与步行图说明](../docs/campus-preview.md)。

[试用包与校验文件](https://github.com/mico-v/campus-nav-3d/releases) · Android 7.0 及以上。安装 CampusNav.apk 后直接进入二维导航。支持双指缩放、双击放大、点选建筑和全图。左上角切换石湖和天平，系统返回键逐级退出。校区偏好、最近访问与收藏保存在本机。

## 地图和路线

- Kotlin 与 Jetpack Compose Canvas 绘制二维地图。输入“一教”或“C4-302”定位所属楼，点“去这里”再选起点。也可点“步行路线”依次选择起终点。分享按钮交给系统发送对应的网页版链接。
- 通过 `tools/maps.mjs` 将两校区的轮廓、道路、房间别名和现有步行寻路结果写入 `app/src/main/assets/`。每个起点一个 JSON，按终点读取折线和转弯提示。无可用路线时保留提示。地图未做定位配准，路线仅示意到楼附近，不提供实时 GPS 导航。石湖轮廓参考 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，天平参考 [易制地图及学校官网](../docs/tianping-handoff.md)。
- 点 3D 进入本地 WebView。通过 WebViewAssetLoader 加载随包的 Three.js 场景及 GLB，系统 WebView 需要支持 WebGL。无联网权限。三维中的临时操作不改写二维起终点。室内图与现场可能不同。

## 从仓库根目录构建

使用 Node 22、JDK 17、Gradle 8.14.3 和 Android SDK 35。先生成三维资源，随后可用 Android Studio 打开 android 目录。生成的 map 子目录不入库，二维 JSON 由仓库保存。数据修改时重新执行生成命令并检查差异。

```sh
npm ci
npm run build
node android/tools/maps.mjs
bash android/tools/assert-theme-tokens.sh
gradle -p android :app:testReleaseUnitTest :app:assembleDebug
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

飞行模式验收建议依次检查石湖二号门至 C4、切换天平、西门至 16 舍、下一步和返回、收藏、旋转屏幕、3D 模型以及重启后的校区和收藏。

## 发布预览版本

修改 app/build.gradle.kts 的 versionName、递增 versionCode。将已验证的提交推至主分支，创建对应标签，例如 `git tag android-v0.1.0` 后执行 `git push origin android-v0.1.0`。不要复用已发布的标签。

[Android 工作流](../.github/workflows/android.yml) 重新打包地图、运行单测、编译 Release、签名并校验 APK，检查关键资源。仅 android-v 开头的标签触发 GitHub 预发布，附件包括 CampusNav.apk 与 SHA256SUMS。下载后在同一目录执行 `sha256sum -c SHA256SUMS`。

默认使用构建机生成的一次性试用签名。不同签名无法直接覆盖安装，卸载会清除本机收藏。稳定发布前请在 GitHub Actions Secrets 配置 ANDROID_KEYSTORE_BASE64（仅含一个私钥的 keystore 的 Base64）及 ANDROID_STORE_PASSWORD（库和私钥使用相同口令）。私钥另行离线备份，禁止提交到 Git。
