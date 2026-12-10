package cc.mioc.campusnav

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import cc.mioc.campusnav.ui.CampusNavTheme
import cc.mioc.campusnav.ui.CampusSearchBar
import cc.mioc.campusnav.ui.ShellBottomBar
import cc.mioc.campusnav.web.BackPolicy
import cc.mioc.campusnav.web.SearchUrlPolicy
import cc.mioc.campusnav.web.ShellWebView
import cc.mioc.campusnav.web.UrlPolicy
import cc.mioc.campusnav.web.rememberShellThemeTokens

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            CampusNavTheme {
                CampusNavApp(onFinish = { finish() })
            }
        }
    }
}

@Composable
fun CampusNavApp(onFinish: () -> Unit) {
    var reloadToken by remember { mutableIntStateOf(0) }
    var searchUrl by remember { mutableStateOf(UrlPolicy.ENTRY_URL) }
    var webView by remember { mutableStateOf<WebView?>(null) }
    var selectedTab by remember { mutableIntStateOf(0) }
    var pageCanGoBack by remember { mutableStateOf(false) }
    var isOffline by remember { mutableStateOf(false) }
    var pageTitle by remember { mutableStateOf("天平校区 3D 校园导航") }
    val darkTheme = isSystemInDarkTheme()
    val themeTokens = rememberShellThemeTokens(darkTheme)

    val canGoBack = webView?.canGoBack() == true || pageCanGoBack
    BackHandler(enabled = canGoBack || selectedTab != 0) {
        if (selectedTab != 0) {
            selectedTab = 0
        } else {
            when (BackPolicy.onBack(canGoBack)) {
                BackPolicy.Action.WEB_VIEW_BACK -> webView?.goBack()
                BackPolicy.Action.FINISH_ACTIVITY -> onFinish()
            }
        }
    }

    Scaffold(
        topBar = {
            CampusSearchBar(
                onSearch = { keyword ->
                    SearchUrlPolicy.buildSearchUrl(keyword)?.let {
                        searchUrl = it
                        selectedTab = 0
                        reloadToken += 1
                    }
                },
                onOpenMap = { selectedTab = 0 },
            )
        },
        bottomBar = {
            ShellBottomBar(selected = selectedTab, onSelect = { selectedTab = it })
        },
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            ShellWebView(
                reloadToken = reloadToken,
                modifier = Modifier.fillMaxSize(),
                url = searchUrl,
                themeTokens = themeTokens,
                onWebViewReady = { webView = it },
                onTitleChanged = { title -> if (title.isNotBlank()) pageTitle = title },
                onBackStateChanged = { pageCanGoBack = it },
                onOfflineChange = { isOffline = it },
            )

            if (isOffline && selectedTab == 0) {
                Surface(
                    modifier = Modifier.fillMaxWidth().align(Alignment.TopCenter),
                    color = MaterialTheme.colorScheme.errorContainer,
                    contentColor = MaterialTheme.colorScheme.onErrorContainer,
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "网络连接不可用，地图主页面加载失败",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        TextButton(onClick = { reloadToken += 1 }) {
                            Text(text = "重试")
                        }
                    }
                }
            }

            if (selectedTab == 1) {
                ShellProfileSheet(
                    pageTitle = pageTitle,
                    darkTheme = darkTheme,
                    isOffline = isOffline,
                    onBackToMap = { selectedTab = 0 },
                    onReloadMap = {
                        selectedTab = 0
                        reloadToken += 1
                    },
                )
            }
        }
    }
}

@Composable
private fun ShellProfileSheet(
    pageTitle: String,
    darkTheme: Boolean,
    isOffline: Boolean,
    onBackToMap: () -> Unit,
    onReloadMap: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
        contentColor = MaterialTheme.colorScheme.onBackground,
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(text = "CampusNav 3D", style = MaterialTheme.typography.headlineSmall)
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(text = "当前校区与状态", style = MaterialTheme.typography.titleMedium)
                    Text(text = "页面：$pageTitle", style = MaterialTheme.typography.bodyMedium)
                    Text(
                        text = "网络：${if (isOffline) "离线（可返回地图重试）" else "在线"}",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Text(
                        text = "主题：跟随系统（当前为${if (darkTheme) "深色" else "浅色"}）",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Text(
                        text = "入口：${UrlPolicy.ENTRY_URL}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = onBackToMap) {
                    Text(text = "返回三维地图")
                }
                OutlinedButton(onClick = onReloadMap) {
                    Text(text = "重新加载地图")
                }
            }
        }
    }
}
