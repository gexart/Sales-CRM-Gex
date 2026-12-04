package com.gexart.calls

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gexart.calls.ui.Bad
import com.gexart.calls.ui.Dot
import com.gexart.calls.ui.Field
import com.gexart.calls.ui.GexartTheme
import com.gexart.calls.ui.Good
import com.gexart.calls.ui.Page
import com.gexart.calls.ui.Panel
import com.gexart.calls.ui.Warn
import com.gexart.calls.ui.toast
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Call recording setup on this phone: CRM address and device token, recordings folder, permissions, activity. */
class RecorderActivity : ComponentActivity() {
    /** Bumped whenever the screen comes back, so permissions and the activity list are read again. */
    private val seen = mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#0B1120")
        window.navigationBarColor = Color.parseColor("#0B1120")
        val prefs = Prefs(this)
        setContent { GexartTheme { RecorderScreen(prefs, seen.intValue) { finish() } } }
        if (prefs.configured) CallSyncWorker.schedulePeriodic(this)
    }

    override fun onResume() {
        super.onResume()
        seen.intValue++
    }
}

private fun hasCallLog(context: Context) = context.checkSelfPermission(Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

@Composable
private fun RecorderScreen(prefs: Prefs, seen: Int, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var changed by remember { mutableIntStateOf(0) }
    var url by remember { mutableStateOf(prefs.baseUrl) }
    var token by remember { mutableStateOf(prefs.token) }
    var testing by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<Pair<String, Boolean>?>(null) } // message, success
    var onlyKnown by remember { mutableStateOf(prefs.onlyKnownNumbers) }

    // Reading these two counters makes the lines below refresh after a folder, permission or sync.
    val callLog = remember(seen, changed) { hasCallLog(context) }
    val connected = remember(seen, changed) { prefs.configured }
    val folder = remember(seen, changed) { prefs.recordingsTree.let { if (it.isBlank()) "" else Uri.parse(it).lastPathSegment.orEmpty().substringAfter(':') } }
    val log = remember(seen, changed) { prefs.logLines() }

    val pickFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            prefs.recordingsTree = uri.toString()
            changed++
        }
    }
    val askPermissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { changed++ }

    Page("Call recording", onBack) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Panel {
                Text("Recordings of your client calls are uploaded to the CRM, matched to the contact, transcribed and summarised.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(10.dp))
                State("CRM connection", if (connected) "Set up" else "Not set up", connected)
                State("Call-log permission", if (callLog) "Allowed" else "Needed", callLog)
                State("Recordings folder", folder.ifBlank { "Not chosen" }, folder.isNotBlank())
            }

            Step("1. Connect to the CRM") {
                Field("CRM address", url, { url = it }, keyboard = KeyboardType.Uri)
                OutlinedTextField(
                    token, { token = it }, Modifier.fillMaxWidth(), label = { Text("Device token (starts with gxd_)") }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    shape = MaterialTheme.shapes.small,
                )
                Hint("Get the token on the website: Settings, then Phone app.")
                Button(onClick = {
                    prefs.baseUrl = url
                    prefs.token = token
                    changed++
                    if (!prefs.configured) {
                        result = "Use an https:// address and a token starting with gxd_" to false
                        return@Button
                    }
                    testing = true
                    result = null
                    scope.launch {
                        val ping = withContext(Dispatchers.IO) { runCatching { CrmClient(prefs.baseUrl, prefs.token).ping() } }
                        ping.onSuccess { name ->
                            if (prefs.syncFrom == 0L) prefs.syncFrom = System.currentTimeMillis()
                            CallSyncWorker.schedulePeriodic(context.applicationContext)
                            result = "Connected as $name. Calls from now on will sync." to true
                        }.onFailure { result = "Could not connect: ${it.message}" to false }
                        testing = false
                    }
                }, enabled = !testing, modifier = Modifier.fillMaxWidth()) { Text(if (testing) "Testing..." else "Save and test connection") }
                result?.let { (message, ok) -> Text(message, fontSize = 13.sp, color = if (ok) Good else Bad) }
            }

            Step("2. Choose the recordings folder") {
                Hint("First turn on call recording in your phone's dialer (Phone, Settings, Record calls). Then pick the folder it saves to, for example Recordings/Call.")
                Text(if (folder.isBlank()) "No folder chosen. Calls will be logged without audio." else folder, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = if (folder.isBlank()) Warn else Good)
                OutlinedButton(onClick = { pickFolder.launch(null) }, modifier = Modifier.fillMaxWidth()) { Text(if (folder.isBlank()) "Choose folder" else "Change folder") }
            }

            Step("3. Permissions") {
                Hint("Needed to see who was called, when and for how long.")
                OutlinedButton(onClick = {
                    val wanted = mutableListOf(Manifest.permission.READ_CALL_LOG, Manifest.permission.READ_PHONE_STATE)
                    if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
                    askPermissions.launch(wanted.toTypedArray())
                }, modifier = Modifier.fillMaxWidth()) { Text(if (callLog) "Check permissions again" else "Allow call log and phone") }
            }

            Step("Privacy") {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Only upload calls with numbers in the CRM", Modifier.weight(1f))
                    Spacer(Modifier.width(10.dp))
                    Switch(onlyKnown, { onlyKnown = it; prefs.onlyKnownNumbers = it })
                }
                Hint("Personal calls are skipped when this is on. Tell the people you call that the call is recorded.")
            }

            Step("Activity") {
                OutlinedButton(onClick = {
                    CallSyncWorker.syncSoon(context.applicationContext, 0)
                    toast(context, "Sync started")
                    changed++
                }, modifier = Modifier.fillMaxWidth()) { Text("Sync now") }
                if (log.isEmpty()) Hint("No uploads yet.")
                else log.forEach { Text(it, fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun Step(title: String, content: @Composable () -> Unit) {
    Panel {
        Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            content()
        }
    }
}

@Composable
private fun Hint(text: String) = Text(text, fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun State(name: String, value: String, ok: Boolean) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Dot(if (ok) Good else Warn)
        Spacer(Modifier.width(10.dp))
        Text(name, Modifier.weight(1f), fontSize = 13.5.sp)
        Text(value, fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}
