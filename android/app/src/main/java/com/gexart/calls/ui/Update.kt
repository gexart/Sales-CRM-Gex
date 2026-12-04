package com.gexart.calls.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.gexart.calls.Updater
import kotlinx.coroutines.launch

/** Looks for a new version each time the app comes to the front (at most every half hour). */
@Composable
fun WatchForUpdates() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LifecycleResumeEffect(Unit) {
        val job = scope.launch { runCatching { Updater.check(context) } }
        onPauseOrDispose { job.cancel() }
    }
}

@Composable
private fun rememberInstall(): () -> Unit {
    val context = LocalContext.current
    val action = rememberAction()
    return {
        val release = Updater.available.value
        if (release != null) {
            if (!Updater.mayInstall(context)) {
                toast(context, "Switch on \"Allow from this source\", then come back and tap Update")
                Updater.askToAllow(context)
            } else {
                action.run { Updater.install(context, release) }
            }
        }
    }
}

/** A strip under the header whenever a newer version is waiting. */
@Composable
fun UpdateBanner() {
    val release = Updater.available.value ?: return
    val install = rememberInstall()
    val status = Updater.status.value
    Surface(color = MaterialTheme.colorScheme.primaryContainer) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 10.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("New version ${release.version}", fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onPrimaryContainer)
                if (status.isNotBlank()) Text(status, fontSize = 12.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
            Button(onClick = install, enabled = !Updater.busy.value) { Text(if (Updater.busy.value) "Working..." else "Update") }
        }
    }
}

/** Version, a manual check and the automatic switch, shown under More. */
@Composable
fun UpdatePanel() {
    val context = LocalContext.current
    val action = rememberAction()
    var automatic by remember { mutableStateOf(Updater.automatic(context)) }
    val install = rememberInstall()
    val release = Updater.available.value
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Update automatically", fontWeight = FontWeight.SemiBold)
                Text("Gexart One ${Updater.installed(context)}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Switch(automatic, {
                automatic = it
                Updater.setAutomatic(context, it)
                if (it && !Updater.mayInstall(context)) Updater.askToAllow(context)
            })
        }
        if (release == null) {
            TextButton(onClick = { action.run { if (Updater.check(context, force = true) == null) toast(context, "You have the latest version") } }, enabled = !action.busy) {
                Text(if (action.busy) "Checking..." else "Check for updates")
            }
        } else {
            Button(onClick = install, enabled = !Updater.busy.value) { Text("Update to ${release.version}") }
            if (Updater.status.value.isNotBlank()) Text(Updater.status.value, fontSize = 12.sp)
        }
    }
}
