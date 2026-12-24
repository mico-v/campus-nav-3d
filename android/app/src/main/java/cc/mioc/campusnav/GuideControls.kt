package cc.mioc.campusnav

import android.speech.tts.TextToSpeech
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.delay
import java.util.Locale

/** Explicit rehearsal, with no location permission or background service. */
@Composable
fun GuideControls(walk: Walk, cursor: Int, via: Place?, changeVia: () -> Unit, move: (Int) -> Unit) {
    val context = LocalContext.current
    var speaking by remember { mutableStateOf(false) }
    var running by remember { mutableStateOf(false) }
    var engine by remember { mutableStateOf<TextToSpeech?>(null) }
    var unavailable by remember { mutableStateOf(false) }
    val current = walk.steps.getOrNull(cursor)
    DisposableEffect(context) {
        val lifecycle = (context as? ComponentActivity)?.lifecycle
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE) {
                running = false
                speaking = false
            }
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer) }
    }
    if (speaking) {
        DisposableEffect(context) {
            var disposed = false
            val handler = android.os.Handler(android.os.Looper.getMainLooper())
            lateinit var tts: TextToSpeech
            tts = TextToSpeech(context) { result ->
                handler.post {
                    if (!disposed) {
                        val localVoice = if (result == TextToSpeech.SUCCESS) tts.voices?.firstOrNull {
                            it.locale.language == Locale.CHINESE.language && !it.isNetworkConnectionRequired
                        } else null
                        if (localVoice == null || tts.setVoice(localVoice) != TextToSpeech.SUCCESS) {
                            speaking = false
                            unavailable = true
                        } else engine = tts
                    }
                }
            }
            onDispose {
                disposed = true
                tts.stop()
                tts.shutdown()
                engine = null
            }
        }
    }
    LaunchedEffect(current, engine) {
        if (current != null) engine?.speak(current.text, TextToSpeech.QUEUE_FLUSH, null, "step-$cursor")
        else engine?.stop()
    }
    LaunchedEffect(running, cursor) {
        if (running && cursor in 0 until walk.steps.lastIndex) {
            delay(4300)
            while (engine?.isSpeaking == true) delay(250)
            move(cursor + 1)
        } else running = false
    }
    Row(Modifier.fillMaxWidth()) {
        TextButton(changeVia, Modifier.weight(1f)) {
            Text(via?.let { "经 ${it.name} ×" } ?: "＋ 途经点", maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        TextButton(onClick = {
            speaking = !speaking
            if (speaking && cursor < 0) move(0)
        }, enabled = !unavailable) { Text(if (unavailable) "缺少语音包" else if (speaking) "静音" else "语音") }
        TextButton(onClick = {
            running = !running
            if (running && (cursor < 0 || cursor == walk.steps.lastIndex)) move(0)
        }) { Text(if (running) "暂停" else "自动预览") }
    }
    LinearProgressIndicator(progress = { (cursor + 1f) / walk.steps.size }, modifier = Modifier.fillMaxWidth())
}
