package com.gexart.calls.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gexart.calls.core.Api
import com.gexart.calls.core.day
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

fun toast(context: Context, text: String) = Toast.makeText(context, text, Toast.LENGTH_LONG).show()

/** Opens the dialer, WhatsApp, email or a website in its own app. */
fun openUri(context: Context, uri: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
        toast(context, "No app found to open this")
    }
}

fun dial(context: Context, phone: String) = openUri(context, "tel:" + Uri.encode(phone))

fun whatsApp(context: Context, phone: String, text: String = "") {
    var digits = phone.filter { it.isDigit() }
    if (digits.length == 10) digits = "91$digits"
    openUri(context, "https://wa.me/$digits" + if (text.isBlank()) "" else "?text=" + Uri.encode(text))
}

/** Something being loaded from the server. */
class Remote(val data: JSONObject?, val error: String?, val loading: Boolean, val reload: () -> Unit)

/** Loads an address, showing the last answer at once while it refreshes. `wait` delays typing searches. */
@Composable
fun rememberRemote(path: String?, wait: Long = 0): Remote {
    var tick by remember { mutableIntStateOf(0) }
    var data by remember(path) { mutableStateOf(path?.let { Api.cached(it) }) }
    var error by remember(path) { mutableStateOf<String?>(null) }
    var loading by remember(path) { mutableStateOf(path != null) }
    LaunchedEffect(path, tick) {
        if (path == null) return@LaunchedEffect
        loading = true
        if (wait > 0) delay(wait)
        try {
            data = Api.get(path)
            error = null
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message
        }
        loading = false
    }
    return Remote(data, error, loading) { tick++ }
}

/** Runs one save at a time and shows what went wrong. */
class Action(val busy: Boolean, val run: (suspend () -> Unit) -> Unit)

@Composable
fun rememberAction(): Action {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var busy by remember { mutableStateOf(false) }
    return Action(busy) { block ->
        if (!busy) {
            busy = true
            scope.launch {
                try {
                    block()
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    toast(context, e.message ?: "Something went wrong")
                }
                busy = false
            }
        }
    }
}

/** A screen with a title and a back arrow. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Page(title: String, onBack: (() -> Unit)?, actions: @Composable () -> Unit = {}, bottom: @Composable () -> Unit = {}, fab: @Composable () -> Unit = {}, content: @Composable (PaddingValues) -> Unit) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold) },
                navigationIcon = { if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { actions() },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface),
            )
        },
        bottomBar = bottom,
        floatingActionButton = fab,
        content = content,
    )
}

/** The scrolling body of a screen: progress line, error with retry, then the content. */
@Composable
fun Feed(remote: Remote, modifier: Modifier = Modifier, header: @Composable () -> Unit = {}, content: LazyListScope.(JSONObject) -> Unit) {
    Column(modifier.fillMaxSize()) {
        header()
        Box(Modifier.fillMaxWidth().height(2.dp)) { if (remote.loading && remote.data != null) LinearProgressIndicator(Modifier.fillMaxSize()) }
        val data = remote.data
        when {
            data != null -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (remote.error != null) item { Notice(remote.error, "Retry", remote.reload) }
                content(data)
            }
            remote.error != null -> Notice(remote.error, "Try again", remote.reload)
            else -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
        }
    }
}

@Composable
fun Notice(text: String, action: String? = null, onAction: () -> Unit = {}) {
    Column(Modifier.fillMaxWidth().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (action != null) TextButton(onClick = onAction) { Text(action) }
    }
}

@Composable
fun Panel(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
        shape = MaterialTheme.shapes.medium,
    ) { Column(Modifier.padding(14.dp), content = content) }
}

/** One record in a list: who, details, and a figure or status on the right. */
@Composable
fun ItemRow(title: String, subtitle: String = "", end: String = "", status: String = "", onClick: (() -> Unit)? = null, trailing: @Composable (() -> Unit)? = null) {
    Panel(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitle.isNotBlank()) Text(subtitle, fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (end.isNotBlank() || status.isNotBlank()) {
                Spacer(Modifier.width(10.dp))
                Column(horizontalAlignment = Alignment.End) {
                    if (end.isNotBlank()) Text(end, fontWeight = FontWeight.SemiBold)
                    if (status.isNotBlank()) Chip(status)
                }
            }
            trailing?.invoke()
        }
    }
}

@Composable
fun Chip(status: String) {
    val color = when (status.uppercase()) {
        "PAID", "CLOSED_WON", "COMPLETED", "ACTIVE_CUSTOMER", "QUALIFIED" -> Good
        "UNPAID", "OVERDUE", "CANCELLED", "CLOSED_LOST", "URGENT", "HIGH" -> Bad
        "PARTIALLY_PAID", "IN_PROGRESS", "NEGOTIATION", "PROPOSAL_SENT" -> Warn
        else -> MaterialTheme.colorScheme.secondary
    }
    val text = status.replace('_', ' ').lowercase().replaceFirstChar { it.uppercase() }
    Text(text, color = color, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 3.dp).background(color.copy(alpha = 0.13f), RoundedCornerShape(6.dp)).padding(horizontal = 7.dp, vertical = 2.dp))
}

@Composable
fun Section(title: String) {
    Text(title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 10.dp, start = 2.dp))
}

@Composable
fun Stat(title: String, value: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    Panel(modifier, onClick) {
        Text(title, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        Text(value, fontSize = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

data class Tile(val title: String, val icon: ImageVector, val show: Boolean = true, val onClick: () -> Unit)

/** Large thumb-sized shortcuts, four to a row. */
@Composable
fun TileGrid(tiles: List<Tile>) {
    Panel {
        tiles.filter { it.show }.chunked(4).forEach { row ->
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                row.forEach { t ->
                    Column(Modifier.weight(1f).clickable(onClick = t.onClick).padding(vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(Modifier.size(48.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(14.dp)), Alignment.Center) { Icon(t.icon, null, tint = MaterialTheme.colorScheme.onPrimaryContainer) }
                        Spacer(Modifier.height(6.dp))
                        Text(t.title, fontSize = 11.5.sp, textAlign = TextAlign.Center, lineHeight = 14.sp, maxLines = 2)
                    }
                }
                repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
fun MenuRow(title: String, icon: ImageVector, hint: String = "", onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 6.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Medium)
            if (hint.isNotBlank()) Text(hint, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Icon(Icons.Filled.ChevronRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun SearchBox(value: String, onChange: (String) -> Unit, hint: String) {
    OutlinedTextField(
        value, onChange, Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp), singleLine = true,
        leadingIcon = { Icon(Icons.Filled.Search, null) }, placeholder = { Text(hint) }, shape = MaterialTheme.shapes.medium,
    )
}

@Composable
fun Chips(options: List<Pair<String, String>>, selected: String, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { (value, text) -> FilterChip(selected == value, { onSelect(value) }, { Text(text) }) }
    }
}

@Composable
fun Field(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, keyboard: KeyboardType = KeyboardType.Text, lines: Int = 1, caps: Boolean = false) {
    OutlinedTextField(
        value, onChange, modifier.fillMaxWidth(), label = { Text(label) }, singleLine = lines == 1, minLines = lines,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, capitalization = if (caps) KeyboardCapitalization.Characters else if (keyboard == KeyboardType.Text) KeyboardCapitalization.Sentences else KeyboardCapitalization.None),
        shape = MaterialTheme.shapes.small,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }, modifier = modifier.fillMaxWidth().height(58.dp), shape = MaterialTheme.shapes.small, contentPadding = PaddingValues(horizontal = 12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(label, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(if (value.isBlank()) "Not set" else day(value), color = MaterialTheme.colorScheme.onSurface)
        }
        Icon(Icons.Filled.CalendarMonth, null, Modifier.size(18.dp))
    }
    if (open) {
        val state = rememberDatePickerState(initialSelectedDateMillis = (com.gexart.calls.core.parseDay(value) ?: LocalDate.now()).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli())
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
                    open = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
        ) { DatePicker(state) }
    }
}

/** A short form in a pop-up. */
@Composable
fun FormDialog(title: String, confirm: String, busy: Boolean, enabled: Boolean = true, onDismiss: () -> Unit, onConfirm: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp), content = content) },
        confirmButton = { Button(onClick = onConfirm, enabled = enabled && !busy) { Text(if (busy) "Saving..." else confirm) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

@Composable
fun Divider() = HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

@Composable
fun KeyValue(key: String, value: String, strong: Boolean = false, color: Color = Color.Unspecified) {
    if (value.isBlank()) return
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Text(key, Modifier.weight(1f), color = if (strong) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal)
        Text(value, textAlign = TextAlign.End, fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal, color = color, modifier = Modifier.weight(1.4f))
    }
}

@Composable
fun Dot(color: Color) = Box(Modifier.size(8.dp).background(color, CircleShape))
