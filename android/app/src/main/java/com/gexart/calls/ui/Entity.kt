package com.gexart.calls.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gexart.calls.core.Api
import com.gexart.calls.core.entityOf

/** Each business has its own colour, so it is obvious which books are open. */
fun entityColor(id: String?) = if (id == "pvt") Color(0xFF1D4ED8) else Color(0xFFEA580C)

/** Always above the billing screens: which business this is, and the way to the other one. */
@Composable
fun EntitySwitch() {
    val me = LocalSession.current
    val current = Api.entity.value ?: return
    if (me.entities.size < 2) {
        Text(entityOf(current).name, Modifier.fillMaxWidth().background(entityColor(current)).padding(vertical = 6.dp), color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        return
    }
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(3.dp)) {
        me.entities.forEach { id ->
            val on = id == current
            Box(Modifier.weight(1f).height(38.dp).clip(RoundedCornerShape(10.dp)).background(if (on) entityColor(id) else Color.Transparent).clickable { if (!on) Api.open(id) }, Alignment.Center) {
                Text(entityOf(id).short, color = if (on) Color.White else MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
    }
}

/** The last step before something is created: from which business, what number, for whom, how much. */
@Composable
fun ConfirmCreate(
    title: String, button: String, entity: String, choices: List<String>, onChoose: (String) -> Unit,
    rows: List<Pair<String, String>>, note: String, onBack: () -> Unit, onYes: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onBack,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(entityColor(entity)).padding(12.dp)) {
                    Text("From", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
                    Text(entityOf(entity).name, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                }
                if (choices.size > 1) Chips(choices.map { it to entityOf(it).short }, entity, onChoose)
                rows.forEach { (k, v) -> KeyValue(k, v, strong = false) }
                Text(note, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = { Button(onClick = onYes) { Text(button) } },
        dismissButton = { TextButton(onClick = onBack) { Text("Go back") } },
    )
}
