package cc.mioc.campusnav

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cc.mioc.campusnav.ui.CampusNavTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            CampusNavTheme {
                val prefs = remember { getSharedPreferences("navigation", Context.MODE_PRIVATE) }
                var campus by rememberSaveable { mutableStateOf(prefs.getString("campus","shihu")!!) }
                Surface(Modifier.fillMaxSize()) {
                    key(campus) {
                        val data by produceState<Campus?>(null, campus) {
                            value = withContext(Dispatchers.IO) { parseCampus(readAsset("$campus.json")) }
                        }
                        val ready = data
                        if (ready == null) Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
                        else Navigation(campus, ready) {
                            campus = if (campus == "shihu") "tianping" else "shihu"
                            prefs.edit().putString("campus",campus).apply()
                        }
                    }
                }
            }
        }
    }
}

private fun Context.readAsset(path: String) = assets.open(path).bufferedReader().use { it.readText() }

@Composable
private fun Navigation(key: String, data: Campus, switch: () -> Unit) {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences(key,Context.MODE_PRIVATE) }
    var favorites by remember { mutableStateOf(prefs.getStringSet("favorites", emptySet())!!.toSet()) }
    var recent by remember { mutableStateOf(prefs.getString("recent","")!!.split(",").filter(String::isNotBlank)) }
    var fromId by rememberSaveable { mutableStateOf("") }
    var viaId by rememberSaveable { mutableStateOf("") }
    var toId by rememberSaveable { mutableStateOf("") }
    var selectedId by rememberSaveable { mutableStateOf("") }
    var panel by rememberSaveable { mutableStateOf("") }
    var cursor by rememberSaveable { mutableIntStateOf(-1) }
    var overview by remember { mutableIntStateOf(0) }
    var show3D by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    val from = data.places.find { it.id == fromId }
    val via = data.places.find { it.id == viaId }
    val extra = if (via != null) "&via=$viaId" else ""
    val to = data.places.find { it.id == toId }
    val place = data.places.find { it.id == selectedId }
    val planning = from != null && to != null
    val walk by key(fromId, viaId, toId) {
        produceState<Walk?>(null) {
            if (planning) value = withContext(Dispatchers.IO) {
                val start = ctx.readAsset("$key/$fromId.json")
                if (via == null) parseWalk(start, toId)
                else viaWalk(parseWalk(start, via.id), parseWalk(ctx.readAsset("$key/${via.id}.json"), toId), via)
            }
        }
    }
    val route = walk
    fun clear() {
        selectedId = ""
        viaId = ""
        fromId = ""
        toId = ""
        cursor = -1
        overview++
    }
    fun open(mode: String) { query = ""; panel = mode }
    fun choose(b: Place) {
        recent = (listOf(b.id) + recent).distinct().take(8)
        prefs.edit().putString("recent",recent.joinToString(",")).apply()
        when (panel) {
            "起点" -> {
                fromId = b.id
                selectedId = ""
                cursor = -1
                if (toId.isEmpty()) {
                    open("终点")
                    return
                }
            }
            "途经点" -> { viaId = b.id; cursor = -1 }
            "终点" -> { toId = b.id; selectedId = ""; cursor = -1 }
            else -> { clear(); selectedId = b.id }
        }
        panel = ""
    }
    BackHandler(show3D || panel.isNotEmpty() || place != null || from != null || to != null) {
        when {
            show3D -> show3D = false
            panel.isNotEmpty() -> panel = ""
            cursor >= 0 -> cursor = -1
            else -> clear()
        }
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        if (show3D) {
            TextButton(onClick = { show3D = false }) { Text("‹  返回二维导航") }
            OfflineScene(key, selectedId, fromId, toId, extra + if (cursor >= 0) "&step=$cursor" else "")
            return@Column
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = switch) { Text(if (key == "shihu") "石湖 ⇄" else "天平 ⇄") }
            Surface(onClick = { open("搜索") }, modifier = Modifier.weight(1f),
                color = MaterialTheme.colorScheme.surfaceContainerHigh, shape = RoundedCornerShape(24.dp)) {
                Text("搜索楼名、教室", Modifier.padding(14.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            TextButton(onClick = { show3D = true }) { Text("3D") }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            CampusMap(data,place,route,route?.steps?.getOrNull(cursor),overview,Modifier.fillMaxSize(),::choose)
            FilledTonalButton(onClick = ::clear, modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp)) {
                Text(if (planning) "退出路线" else "全图")
            }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp)) {
            when {
                place != null -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(place.name,Modifier.weight(1f),style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        TextButton(onClick = {
                            favorites = if (place.id in favorites) favorites - place.id else favorites + place.id
                            prefs.edit().putStringSet("favorites",favorites).apply()
                        }) { Text(if (place.id in favorites) "★ 已收藏" else "☆ 收藏") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(onClick = { fromId = place.id; selectedId = ""; open("终点") }, Modifier.weight(1f)) { Text("从这里出发") }
                        Button(onClick = { toId = place.id; selectedId = ""; open("起点") }, Modifier.weight(1f)) { Text("去这里") }
                    }
                }
                from != null || to != null -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = { open("起点") }, Modifier.weight(1f)) { Text(from?.name ?: "选起点",maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        TextButton(onClick = { val old = fromId; fromId = toId; toId = old; cursor = -1 }) { Text("⇄") }
                        TextButton(onClick = { open("终点") },Modifier.weight(1f)) { Text(to?.name ?: "选终点",maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                    if (planning && route == null) {
                        if (via != null) TextButton(onClick = { viaId = ""; cursor = -1 }) { Text("移除途经点 · ${via.name}") }
                        else Text(if (fromId == toId) "请选不同地点" else "暂无可用步行路线")
                    }
                    if (route != null) {
                        if (panel.isEmpty()) key(route) {
                            GuideControls(route, cursor, via, {
                                cursor = -1
                                if (via == null) open("途经点") else viaId = ""
                            }) { cursor = it }
                        }
                        Text(route.steps.getOrNull(cursor)?.let { "${cursor+1}/${route.steps.size}  ${it.text}" } ?: "步行示意 · 共 ${route.steps.size} 步，终点在建筑附近",maxLines = 2)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = {
                                val share = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_TEXT,"https://map.mioc.cc/demo.html?campus=$key&view=2d&from=$fromId&to=$toId$extra")
                                }
                                ctx.startActivity(Intent.createChooser(share,"分享步行路线"))
                            }) { Text("分享") }
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = { cursor-- }, enabled = cursor >= 0) { Text(if (cursor == 0) "概览" else "上一步") }
                            Button(onClick = { if (cursor == route.steps.lastIndex) clear() else cursor++ }) {
                                Text(if (cursor < 0) "预览路线" else if (cursor == route.steps.lastIndex) "结束" else "下一步")
                            }
                        }
                    }
                }
                else -> Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { open("收藏") }) { Text("☆ 收藏") }
                    TextButton(onClick = { open("最近") }) { Text("最近") }
                    Spacer(Modifier.weight(1f))
                    Button(onClick = { open("起点") }) { Text("步行路线") }
                }
            }
            Text("离线示意 · 未校准 GPS  ·  " + if (key=="shihu") "© OpenStreetMap 贡献者" else "参考易制地图 · 苏科大天平校区",
                style = MaterialTheme.typography.labelSmall,color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (panel.isNotEmpty()) {
        AlertDialog(onDismissRequest = { panel = "" },
            title = { Text(if (panel in listOf("起点","终点")) "选择$panel" else panel) },
            text = {
                Column {
                    OutlinedTextField(query,{ query = it },singleLine = true,placeholder = { Text("输入名称或房号") })
                    val list = when(panel) {
                        "途经点" -> data.places.filter { it != from && it != to }
                        "起点", "终点" -> data.places.filter { it != via }
                        "最近" -> recent.mapNotNull { id -> data.places.find { it.id == id } }
                        "收藏" -> data.places.filter { it.id in favorites }
                        else -> data.places
                    }.filter { it.match(query) != null }
                    if (list.isEmpty()) Text("未找到地点", Modifier.padding(16.dp))
                    LazyColumn(Modifier.heightIn(max = 340.dp)) {
                        items(list, key = { it.id }) { b ->
                            ListItem(headlineContent = { Text(b.name) }, supportingContent = {
                                b.match(query)?.takeIf { it != b.name }?.let { Text(it) }
                            },modifier = Modifier.clickable { choose(b) })
                        }
                    }
                }
            },confirmButton = { TextButton(onClick = { panel = "" }) { Text("关闭") } })
    }
}
