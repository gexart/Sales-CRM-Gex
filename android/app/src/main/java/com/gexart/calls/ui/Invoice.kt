package com.gexart.calls.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import com.gexart.calls.core.Api
import com.gexart.calls.core.ApiError
import com.gexart.calls.core.day
import com.gexart.calls.core.json
import com.gexart.calls.core.list
import com.gexart.calls.core.money
import com.gexart.calls.core.rupeesText
import com.gexart.calls.core.str
import com.gexart.calls.core.toPaise
import com.gexart.calls.core.today
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.LocalDate
import kotlin.math.roundToLong

private fun fileUri(context: Context, file: File) = FileProvider.getUriForFile(context, "${context.packageName}.files", file)

private fun view(context: Context, file: File) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(fileUri(context, file), "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
        toast(context, "Saved in the app's downloads. Install a PDF viewer to open it.")
    }
}

private fun share(context: Context, file: File) {
    val send = Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, fileUri(context, file)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    context.startActivity(Intent.createChooser(send, "Share invoice"))
}

/** "GX/26/26-27" as prefix, running number and year, so the number can be changed without retyping the rest. */
private fun splitNumber(value: String): Triple<String, String, String> {
    val m = Regex("^(.*?)(\\d+)((?:[/-]\\d{2}-\\d{2})?)$").find(value) ?: return Triple("", value, "")
    return Triple(m.groupValues[1], m.groupValues[2], m.groupValues[3])
}

/** Section and its usual rate; the same list the website offers. */
private val TDS_SECTIONS = listOf("194J" to "10", "194C" to "2", "194H" to "5", "194I" to "10", "194Q" to "0.1", "194A" to "10", "194O" to "1", "OTHER" to "0")

@Composable
private fun NumberInput(value: String, onChange: (String) -> Unit) {
    // The three boxes keep their own text; they are only re-split when the value comes from outside.
    var parts by remember { mutableStateOf(splitNumber(value)) }
    if (parts.first + parts.second + parts.third != value) parts = splitNumber(value)
    fun set(next: Triple<String, String, String>) {
        parts = next
        onChange(next.first + next.second + next.third)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Field("Prefix", parts.first, { set(parts.copy(first = it)) }, Modifier.weight(1f), caps = true)
        Field("Number", parts.second, { set(parts.copy(second = it)) }, Modifier.weight(1.1f), keyboard = KeyboardType.Number)
        Field("Year", parts.third, { set(parts.copy(third = it)) }, Modifier.weight(1.1f), keyboard = KeyboardType.Ascii)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InvoiceScreen(id: String) {
    val nav = LocalNav.current
    val context = LocalContext.current
    val me = LocalSession.current
    val action = rememberAction()
    var open by remember { mutableStateOf("") }
    var payment by remember { mutableStateOf<JSONObject?>(null) }
    val remote = rememberRemote("/billing/sales/invoices/$id")
    val inv = remote.data?.optJSONObject("invoice")
    val path = "/billing/sales/invoices/$id"
    val reminders = rememberRemote("$path/reminders")
    suspend fun pdf(): File = Api.download(context, "$path/pdf", "${inv!!.str("invoice_no")}.pdf")

    Page(inv?.str("invoice_no") ?: "Invoice", { nav.popBackStack() }) { pad ->
        Feed(remote, Modifier.padding(pad)) { root ->
            val i = root.getJSONObject("invoice")
            val cancelled = i.str("status") == "CANCELLED"
            val balance = i.optLong("balance_amount_paise")
            item {
                Panel {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(i.str("party_name"), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                            Text("${day(i.str("date"))} · due ${day(i.str("due_date"))}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (i.str("reference_no").isNotBlank()) Text("Ref ${i.str("reference_no")}", fontSize = 12.5.sp)
                        }
                        Chip(i.str("status"))
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(money(i.optLong("total_paise")), fontSize = 30.sp, fontWeight = FontWeight.Bold)
                    if (!cancelled) Text(if (balance > 0) "${money(balance)} still due" else "Paid in full", color = if (balance > 0) Warn else Good, fontWeight = FontWeight.Medium)
                }
            }
            item {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { action.run { view(context, pdf()) } }, enabled = !action.busy) { Text(if (action.busy) "Working..." else "PDF") }
                    FilledTonalButton(onClick = { action.run { share(context, pdf()) } }, enabled = !action.busy) { Text("Share") }
                    val phone = i.str("party_phone")
                    if (phone.any { it.isDigit() } && !cancelled) FilledTonalButton(onClick = {
                        val token = i.str("shareToken")
                        val text = "Hello ${i.str("party_name")}, your invoice ${i.str("invoice_no")} for ${money(i.optLong("total_paise"))} is ready." +
                            (if (balance > 0) " Amount due: ${money(balance)} by ${day(i.str("due_date"))}." else " Paid in full. Thank you!") +
                            (if (token.isNotBlank()) "\nView and pay: ${Api.base}/i/$token" else "") + "\n\nThank you, Gexart"
                        whatsApp(context, phone, text)
                    }) { Text("WhatsApp") }
                    if (!cancelled && balance > 0 && me.can("payment.receive")) FilledTonalButton(onClick = { open = "pay" }) { Text("Record payment") }
                    if (!cancelled && balance > 0 && me.can("payment.receive")) FilledTonalButton(onClick = { open = "tds" }) { Text("TDS") }
                    if (!cancelled && balance > 0) FilledTonalButton(onClick = { open = "remind" }) { Text("Remind") }
                    if (me.can("invoice.edit")) OutlinedButton(onClick = { open = "number" }) { Text("Number & ref") }
                    if (me.can("invoice.edit")) OutlinedButton(onClick = { openWeb(context, "/billing/invoices/$id/edit") }) { Text("Edit") }
                    if (!cancelled && me.can("invoice.cancel")) OutlinedButton(onClick = { open = "cancel" }) { Text("Cancel") }
                    if (me.can("invoice.delete")) OutlinedButton(onClick = { open = "delete" }) { Text("Delete", color = Bad) }
                }
            }
            val auto = reminders.data
            if (auto != null && !cancelled && balance > 0) item {
                val on = auto.optBoolean("on")
                Panel {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Notify the client automatically", fontWeight = FontWeight.SemiBold)
                            Text(if (auto.optBoolean("available")) "Email reminders ${auto.str("schedule")}, until it is paid." else "Reminders are switched off in Billing settings.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (on && auto.str("next").isNotBlank()) Text("Next reminder: ${day(auto.str("next"))}", fontSize = 12.sp, color = Good)
                            if (on && auto.str("email").isBlank()) Text("This customer has no email address saved", fontSize = 12.sp, color = Warn)
                        }
                        Switch(on, { wanted -> action.run { Api.put("$path/reminders", json("on" to wanted)); reminders.reload() } }, enabled = auto.optBoolean("available") && !action.busy)
                    }
                }
            }
            item { Section("Items") }
            items(i.list("lines")) { l ->
                val qty = (l.optLong("quantity_thousandths") / 1000.0).toString().removeSuffix(".0")
                ItemRow(l.str("name"), "$qty × ${money(l.optLong("unit_price_paise"))} · GST ${l.optInt("tax_rate_basis_points") / 100}%", money(l.optLong("line_total_paise")))
            }
            item {
                Panel {
                    KeyValue("Subtotal", money(i.optLong("subtotal_paise")))
                    if (i.optLong("discount_paise") > 0) KeyValue("Discount", money(-i.optLong("discount_paise")))
                    KeyValue("GST", money(i.optLong("tax_total_paise")))
                    if (i.optLong("round_off_paise") != 0L) KeyValue("Round off", money(i.optLong("round_off_paise")))
                    Divider()
                    KeyValue("Total", money(i.optLong("total_paise")), strong = true)
                    KeyValue("Received", money(i.optLong("paid_amount_paise")))
                    KeyValue("Balance", money(balance), strong = true)
                }
            }
            val payments = i.list("payments")
            if (payments.isNotEmpty()) {
                item { Section("Payments received") }
                items(payments) { p ->
                    ItemRow(money(p.optLong("amount_paise")), listOf(p.str("payment_no"), p.str("mode"), day(p.str("date")), p.str("reference_no")).filter { it.isNotBlank() }.joinToString(" · ")) {
                        Column {
                            TextButton(onClick = { action.run { view(context, Api.download(context, "/billing/payments/${p.str("id")}/receipt", "${p.str("payment_no")}.pdf")) } }) { Text("Receipt") }
                            if (!cancelled) TextButton(onClick = { payment = p; open = "mailReceipt" }) { Text("Email") }
                            if (me.can("payment.remove")) TextButton(onClick = { payment = p; open = "removePayment" }) { Text("Remove", color = Bad) }
                        }
                    }
                }
            }
            item { Panel { MenuRow("More on this invoice", Icons.Filled.Add, "Credit note, email, TDS, repeat, attachments, Word") { openWeb(context, "/billing/invoices/$id") } } }
        }
    }

    if (inv == null) return
    val close = { open = "" }
    val saved = { open = ""; remote.reload() }
    when (open) {
        "pay" -> {
            var amount by remember { mutableStateOf(rupeesText(inv.optLong("balance_amount_paise"))) }
            var mode by remember { mutableStateOf("UPI") }
            var date by remember { mutableStateOf(today()) }
            var utr by remember { mutableStateOf("") }
            var receipt by remember { mutableStateOf<Boolean?>(null) } // null = the company setting
            val prefs = rememberRemote(if (me.can("settings.view")) "/billing/settings/billing" else null)
            val emailIt = receipt ?: prefs.data?.optBoolean("emailInvoiceAuto", true) ?: true
            FormDialog("Record payment", "Save", action.busy, toPaise(amount) > 0, close, {
                action.run {
                    Api.post("$path/payments", json("amountPaise" to toPaise(amount), "paymentMode" to mode, "branchId" to inv.str("branch_id"), "date" to date, "referenceNo" to utr.trim().ifBlank { null }, "notifyCustomer" to receipt))
                    saved()
                }
            }) {
                Field("Amount (₹)", amount, { amount = it }, keyboard = KeyboardType.Decimal)
                Chips(listOf("UPI" to "UPI", "BANK" to "Bank", "CASH" to "Cash", "CHEQUE" to "Cheque", "CARD" to "Card"), mode, { mode = it })
                DateField("Received on", date, { date = it })
                Field("UTR / cheque number (optional)", utr, { utr = it }, caps = true)
                Row(Modifier.fillMaxWidth().clickable { receipt = !emailIt }, verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Email the receipt to the customer", fontWeight = FontWeight.Medium)
                        Text(inv.str("party_email").ifBlank { "Sent only if the customer has an email saved" }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Switch(emailIt, { receipt = it })
                }
            }
        }
        "tds" -> {
            var section by remember { mutableStateOf("194J") }
            var rate by remember { mutableStateOf("10") }
            var exact by remember { mutableStateOf("") }
            val taxable = inv.optLong("subtotal_paise") - inv.optLong("discount_paise")
            val typed = exact.isNotBlank()
            val tds = if (typed) toPaise(exact) else Math.round(taxable * (rate.toDoubleOrNull() ?: 0.0) / 100)
            val due = inv.optLong("balance_amount_paise")
            FormDialog("TDS deducted by customer", "Record TDS", action.busy, tds > 0 && tds <= due, close, {
                action.run {
                    val body = if (typed) json("section" to section, "amountPaise" to tds) else json("section" to section, "ratePercent" to rate.toDouble())
                    Api.post("$path/tds", body)
                    saved()
                }
            }) {
                Chips(TDS_SECTIONS.map { it.first to it.first }, section, { chosen -> section = chosen; rate = TDS_SECTIONS.first { it.first == chosen }.second; exact = "" })
                Field("Rate %", rate, { rate = it; exact = "" }, keyboard = KeyboardType.Decimal)
                Field("Or exact amount (₹)", exact, { exact = it }, keyboard = KeyboardType.Decimal)
                Text("TDS ${money(tds)} on ${money(taxable)} taxable · ${money(due)} due" + if (tds > due) ". TDS cannot be more than the balance." else "", fontSize = 12.5.sp, color = if (tds > due) Bad else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        "remind" -> {
            val phone = inv.str("party_phone")
            val hasPhone = phone.any { it.isDigit() }
            var how by remember { mutableStateOf("email") }
            var to by remember { mutableStateOf(inv.str("party_email")) }
            val prefs = rememberRemote(if (me.can("settings.view")) "/billing/settings/billing" else null)
            val balance = inv.optLong("balance_amount_paise")
            val emailing = how == "email"
            FormDialog("Payment reminder", if (emailing) "Send email" else "Open WhatsApp", action.busy, !emailing || to.contains("@"), close, {
                if (emailing) action.run {
                    Api.post("$path/email", json("kind" to "reminder", "to" to to.trim()))
                    toast(context, "Reminder emailed")
                    open = ""
                } else {
                    val token = inv.str("shareToken")
                    val template = prefs.data?.optJSONObject("billing")?.optJSONObject("reminders")?.str("message")?.ifBlank { null }
                        ?: "Dear {customer}, a gentle reminder that invoice {invoice} of {amount} is due on {due}. View and pay: {link}"
                    whatsApp(context, phone, template.replace("{customer}", inv.str("party_name")).replace("{invoice}", inv.str("invoice_no"))
                        .replace("{amount}", money(balance)).replace("{due}", day(inv.str("due_date"))).replace("{link}", if (token.isNotBlank()) "${Api.base}/i/$token" else ""))
                    open = ""
                }
            }) {
                Text("${money(balance)} is due on ${day(inv.str("due_date"))}.")
                if (hasPhone) Chips(listOf("email" to "Email", "whatsapp" to "WhatsApp"), how, { how = it })
                if (emailing) Field("Email to", to, { to = it }, keyboard = KeyboardType.Email)
            }
        }
        "number" -> {
            var number by remember { mutableStateOf(inv.str("invoice_no")) }
            var reference by remember { mutableStateOf(inv.str("reference_no")) }
            FormDialog("Number and reference", "Save", action.busy, number.isNotBlank(), close, {
                action.run { Api.put("$path/details", json("invoiceNo" to number.trim(), "reference" to reference.trim())); saved() }
            }) {
                NumberInput(number) { number = it }
                Field("Reference (optional)", reference, { reference = it })
                if (number != inv.str("invoice_no")) Text("Copies already sent, filed in GST or pushed to the CRM keep the old number.", fontSize = 12.sp, color = Warn)
            }
        }
        "cancel", "delete" -> {
            val deleting = open == "delete"
            var reason by remember { mutableStateOf("") }
            FormDialog(if (deleting) "Delete this invoice?" else "Cancel this invoice?", if (deleting) "Delete" else "Cancel invoice", action.busy, reason.trim().length >= 3, close, {
                action.run {
                    if (deleting) {
                        Api.delete(path, json("reason" to reason.trim()))
                        open = ""
                        nav.popBackStack()
                    } else {
                        Api.post("$path/cancel", json("reason" to reason.trim()))
                        saved()
                    }
                }
            }) {
                Text(if (deleting) "The record is removed and its number can be used again." else "It stays in the books as cancelled and keeps its number.")
                Field("Reason", reason, { reason = it })
            }
        }
        "mailReceipt" -> {
            val p = payment ?: return
            var to by remember { mutableStateOf(inv.str("party_email")) }
            FormDialog("Email the receipt", "Send email", action.busy, to.contains("@"), close, {
                action.run {
                    Api.post("$path/payments/${p.str("id")}/email", json("to" to to.trim()))
                    toast(context, "Receipt emailed")
                    open = ""
                }
            }) {
                Text("${money(p.optLong("amount_paise"))} received on ${day(p.str("date"))}.")
                Field("Send to", to, { to = it }, keyboard = KeyboardType.Email)
            }
        }
        "removePayment" -> {
            var reason by remember { mutableStateOf("") }
            val p = payment ?: return
            FormDialog("Remove ${money(p.optLong("amount_paise"))}?", "Remove", action.busy, reason.trim().length >= 3, close, {
                action.run { Api.delete("/billing/sales/payments/${p.str("id")}", json("reason" to reason.trim())); saved() }
            }) {
                Text("The money will show as due again on this invoice.")
                Field("Reason", reason, { reason = it })
            }
        }
    }
}

/** One line of a new bill, as typed. */
private data class Line(val itemId: String = "", val name: String = "", val hsn: String = "", val unitId: String = "", val qty: String = "1", val price: String = "", val discount: String = "", val taxPercent: Double = 0.0, val inclusive: Boolean = false) {
    private val net get() = ((qty.toDoubleOrNull() ?: 0.0) * toPaise(price)).roundToLong() - toPaise(discount)
    val tax get() = if (inclusive) net - (net / (1 + taxPercent / 100)).roundToLong() else (net * taxPercent / 100).roundToLong()
    val total get() = if (inclusive) net else net + tax
}

/** Search and pick one record from a list on the server, or add a new one. */
@Composable
private fun Picker(title: String, address: (String) -> String, key: String, line: (JSONObject) -> Pair<String, String>, addLabel: String?, onAdd: () -> Unit, onClose: () -> Unit, onPick: (JSONObject) -> Unit) {
    var search by remember { mutableStateOf("") }
    val list = rememberRemote(address(enc(search)), if (search.isBlank()) 0 else 300)
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(title) },
        text = {
            Column {
                Field("Search", search, { search = it })
                LazyColumn(Modifier.heightIn(max = 340.dp)) {
                    val rows = list.data?.list(key).orEmpty()
                    if (list.data == null) item { Text(list.error ?: "Loading...", Modifier.padding(12.dp)) }
                    else if (rows.isEmpty()) item { Text("Nothing found", Modifier.padding(12.dp)) }
                    items(rows) { row ->
                        val (main, sub) = line(row)
                        Column(Modifier.fillMaxWidth().clickable { onPick(row) }.padding(vertical = 10.dp)) {
                            Text(main, fontWeight = FontWeight.Medium)
                            if (sub.isNotBlank()) Text(sub, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Divider()
                    }
                }
            }
        },
        confirmButton = { if (addLabel != null) Button(onClick = onAdd) { Text(addLabel) } },
        dismissButton = { TextButton(onClick = onClose) { Text("Close") } },
    )
}

@Composable
fun InvoiceNew(partyId: String?) {
    val nav = LocalNav.current
    val context = LocalContext.current
    val me = LocalSession.current
    val action = rememberAction()
    val ref = remember { Api.newRef() }

    var party by remember { mutableStateOf<JSONObject?>(null) }
    var date by remember { mutableStateOf(today()) }
    var due by remember { mutableStateOf(LocalDate.now().plusDays(15).toString()) }
    var number by remember { mutableStateOf<String?>(null) } // null = the automatic next number
    var reference by remember { mutableStateOf("") }
    val lines = remember { mutableStateListOf<Line>() }
    var received by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("UPI") }
    var utr by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var terms by remember { mutableStateOf("") }
    var defaultsDone by remember { mutableStateOf(false) }
    var notify by remember { mutableStateOf<Boolean?>(null) } // null = the company setting
    var remind by remember { mutableStateOf<Boolean?>(null) } // null = the company setting
    var picking by remember { mutableStateOf("") }

    // The company's defaults (credit days, notes, terms, bank, signatory), applied once.
    val settings = rememberRemote(if (me.can("settings.view")) "/billing/settings/billing" else null)
    val prefs = settings.data?.optJSONObject("billing")
    LaunchedEffect(prefs != null) {
        if (prefs != null && !defaultsDone) {
            defaultsDone = true
            prefs.optJSONObject("preferences")?.let { due = LocalDate.now().plusDays(it.optLong("defaultCreditDays", 15)).toString() }
            val saved = prefs.optJSONObject("notesTerms")?.optJSONObject("INVOICE")
            if (notes.isBlank()) notes = saved?.str("notes").orEmpty()
            if (terms.isBlank()) terms = saved?.str("terms").orEmpty()
        }
    }
    LaunchedEffect(partyId) {
        if (partyId != null && party == null) runCatching { Api.get("/billing/masters/parties/$partyId") }.getOrNull()?.let { party = it.optJSONObject("party") ?: it }
    }
    val next = rememberRemote("/billing/sales/invoices/next-number?date=$date" + (party?.str("id")?.let { "&partyId=$it" } ?: ""))
    val nextNumber = next.data?.str("number").orEmpty()

    val exact = lines.sumOf { it.total }
    val total = if (prefs?.optJSONObject("preferences")?.optBoolean("roundOff", true) != false) (exact / 100.0).roundToLong() * 100 else exact
    val paid = minOf(toPaise(received), total)
    val ready = party != null && lines.isNotEmpty() && lines.all { it.price.isNotBlank() && (it.qty.toDoubleOrNull() ?: 0.0) > 0 }

    fun body(): JSONObject {
        val p = party!!
        val rows = JSONArray()
        lines.forEach {
            rows.put(json(
                "itemId" to it.itemId, "name" to it.name, "hsnSac" to it.hsn, "quantityThousandths" to ((it.qty.toDouble()) * 1000).roundToLong(), "unitId" to it.unitId,
                "unitPricePaise" to toPaise(it.price), "discountPaise" to toPaise(it.discount), "taxRatePercent" to it.taxPercent, "isTaxInclusive" to it.inclusive,
            ))
        }
        val company = prefs?.optJSONObject("preferences")
        val branding = prefs?.optJSONObject("branding")
        val signatory = branding?.optJSONArray("signatures")?.optJSONObject(0)?.str("name")?.ifBlank { null } ?: branding?.str("signatoryName")?.ifBlank { null }
        return json(
            "partyId" to p.str("id"), "partyName" to p.str("name"), "partyGstin" to p.str("gstin").ifBlank { null }, "partyStateCode" to p.str("stateCode").ifBlank { "19" },
            "date" to date, "dueDate" to due, "paymentMode" to if (paid > 0) mode else "CREDIT", "paidAmountPaise" to paid, "items" to rows,
            "enableRoundOff" to (company?.optBoolean("roundOff", true) ?: true), "notes" to notes.trim().ifBlank { null }, "terms" to terms.trim().ifBlank { null },
            "bankAccountId" to company?.str("defaultBankAccountId")?.ifBlank { null }, "signatoryName" to signatory,
            "invoiceNo" to number?.trim()?.takeIf { it.isNotBlank() && it != nextNumber }, "reference" to reference.trim().ifBlank { null },
            "paymentReference" to utr.trim().takeIf { paid > 0 && it.isNotBlank() },
            "notifyCustomer" to notify,
            "autoRemind" to remind,
        )
    }

    // The business the invoice (or the request for one) goes to; asked for in the confirmation.
    var confirming by remember { mutableStateOf(false) }
    var target by remember { mutableStateOf("") }
    val direct = me.can("invoice.create")

    fun send() {
        confirming = false
        action.run {
            val request = body()
            // Asked from another business: this one's bank account and signature do not belong to it.
            if (target != Api.entity.value) { request.remove("bankAccountId"); request.remove("signatoryName") }
            val result = Api.post("/billing/sales/invoices", request, mapOf("x-client-ref" to ref, "X-Company-Id" to target))
            val id = result.optJSONObject("invoice")?.str("id").orEmpty()
            nav.popBackStack()
            if (id.isNotBlank()) {
                toast(context, "Invoice created")
                nav.navigate("invoice/$id")
            } else {
                toast(context, "Sent for approval")
            }
        }
    }
    if (confirming) ConfirmCreate(
        title = if (direct) "Create this invoice?" else "Send this for approval?",
        button = if (direct) "Yes, create" else "Yes, send",
        entity = target, choices = if (direct) emptyList() else me.entities, onChoose = { target = it },
        rows = listOfNotNull(
            if (direct) "Number" to (number?.trim()?.ifBlank { null } ?: nextNumber.ifBlank { "..." }) else null,
            "Customer" to party?.str("name")?.trim().orEmpty(),
            "Amount" to money(total),
        ),
        note = if (direct) "If that number has just been taken, the next one is used." else "The number is given when it is approved.",
        onBack = { confirming = false }, onYes = { send() },
    )

    Page("New invoice", { nav.popBackStack() }, bottom = {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh) {
            Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Total", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(money(total), fontSize = 22.sp, fontWeight = FontWeight.Bold)
                }
                Button(onClick = { target = if (direct) Api.entity.value ?: me.defaultEntity else me.defaultEntity.takeIf { it in me.entities } ?: Api.entity.value.orEmpty(); confirming = true}, enabled = ready && !action.busy, modifier = Modifier.height(50.dp).width(150.dp)) { Text(if (action.busy) "Saving..." else if (direct) "Save" else "Send", fontSize = 16.sp) }
            }
        }
    }) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).imePadding().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Panel(onClick = { picking = "party" }) {
                Text("Customer", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(party?.str("name")?.trim() ?: "Tap to choose", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                party?.str("gstin")?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 12.sp) }
            }
            Section("Invoice number")
            NumberInput(number ?: nextNumber) { number = it }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DateField("Invoice date", date, { date = it }, Modifier.weight(1f))
                DateField("Due date", due, { due = it }, Modifier.weight(1f))
            }
            Field("Reference (optional)", reference, { reference = it })
            Section("Items")
            lines.forEachIndexed { index, l ->
                Panel {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(l.name, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                        IconButton(onClick = { lines.removeAt(index) }) { Icon(Icons.Filled.Close, "Remove") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Field("Qty", l.qty, { v -> lines[index] = l.copy(qty = v) }, Modifier.weight(0.7f), KeyboardType.Decimal)
                        Field("Price (₹)", l.price, { v -> lines[index] = l.copy(price = v) }, Modifier.weight(1f), KeyboardType.Decimal)
                        Field("Discount", l.discount, { v -> lines[index] = l.copy(discount = v) }, Modifier.weight(1f), KeyboardType.Decimal)
                    }
                    Text("GST ${l.taxPercent.toString().removeSuffix(".0")}%${if (l.inclusive) " included" else ""} · line ${money(l.total)}", Modifier.padding(top = 6.dp), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            OutlinedButton(onClick = { picking = "item" }, Modifier.fillMaxWidth().height(48.dp)) { Icon(Icons.Filled.Add, null); Text("  Add product or service") }
            Section("Money received now (optional)")
            Field("Amount (₹)", received, { received = it }, keyboard = KeyboardType.Decimal)
            if (paid > 0) {
                Chips(listOf("UPI" to "UPI", "BANK" to "Bank", "CASH" to "Cash", "CARD" to "Card"), mode, { mode = it })
                Field("UTR / transaction number (optional)", utr, { utr = it }, caps = true)
            }
            Field("Notes", notes, { notes = it }, lines = 2)
            Field("Terms", terms, { terms = it }, lines = 2)
            val emailIt = notify ?: settings.data?.optBoolean("emailInvoiceAuto", true) ?: true
            Row(Modifier.fillMaxWidth().clickable { notify = !emailIt }, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Email the invoice to the customer", fontWeight = FontWeight.Medium)
                    if (party != null && party?.str("email").isNullOrBlank()) Text("This customer has no email address saved", fontSize = 12.sp, color = Warn)
                }
                Switch(emailIt, { notify = it })
            }
            val reminding = remind ?: prefs?.optJSONObject("reminders")?.optBoolean("autoEmail", false) ?: false
            Row(Modifier.fillMaxWidth().clickable { remind = !reminding }, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Send payment reminders automatically", fontWeight = FontWeight.Medium)
                    Text("Before and after the due date, until it is paid", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(reminding, { remind = it })
            }
            TextButton(onClick = { openWeb(context, "/billing/invoices/new") }) { Text("Need extra discount, split payment or drafts? Open the full form") }
        }
    }

    when (picking) {
        "party" -> Picker("Choose customer", { "/billing/masters/parties?type=CUSTOMER&search=$it&limit=30" }, "parties", { it.str("name").trim() to listOf(it.str("phone"), it.str("gstin")).filter { s -> s.isNotBlank() }.joinToString(" · ") },
            if (me.can("parties.manage")) "New customer" else null, { picking = "newParty" }, { picking = "" }) { party = it; picking = "" }
        "newParty" -> PartyDialog(null, { picking = "" }) { party = it.takeIf { p -> p.str("id").isNotBlank() }; picking = if (party == null) "party" else "" }
        "item" -> {
            val taxes = rememberRemote("/billing/masters/taxes")
            val units = rememberRemote("/billing/masters/units")
            fun add(it: JSONObject) {
                val rate = taxes.data?.list("taxRates")?.firstOrNull { t -> t.str("id") == it.str("taxRateId") }?.optInt("rate_basis_points") ?: 0
                val unit = it.str("unitId").ifBlank { units.data?.list("units")?.firstOrNull()?.str("id").orEmpty() }
                lines.add(Line(it.str("id"), it.str("name"), it.str("hsnSac"), unit, "1", rupeesText(it.optLong("salePricePaise")), "", rate / 100.0, it.optBoolean("priceIncludesTax")))
                picking = ""
            }
            // The GST rate comes from the tax list, so wait for it before offering items.
            if (taxes.data != null) Picker("Add product or service", { "/billing/masters/items?search=$it&limit=30" }, "items", { it.str("name") to money(it.optLong("salePricePaise")) },
                if (me.can("items.manage")) "New item" else null, { picking = "newItem" }, { picking = "" }, ::add)
        }
        "newItem" -> {
            val taxes = rememberRemote("/billing/masters/taxes")
            ItemDialog(null, { picking = "" }) { saved ->
                val rate = taxes.data?.list("taxRates")?.firstOrNull { t -> t.str("id") == saved.str("taxRateId") }?.optInt("rate_basis_points") ?: 0
                if (saved.str("id").isNotBlank()) lines.add(Line(saved.str("id"), saved.str("name"), saved.str("hsnSac"), saved.str("unitId"), "1", rupeesText(saved.optLong("salePricePaise")), "", rate / 100.0, saved.optBoolean("priceIncludesTax")))
                picking = ""
            }
        }
    }
}
