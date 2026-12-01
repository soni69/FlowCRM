package ru.flowcrm.mobile.sync

import android.content.ContentProviderOperation
import android.content.ContentResolver
import android.content.Context
import android.provider.ContactsContract
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.api.Api

/**
 * Синхронизация контактов лидов из CRM в телефонную книгу.
 * Создаёт контакты под аккаунтом «FlowCRM» — они видны в звонилке,
 * WhatsApp и т.п. Удаляет контакты лидов, которых больше нет в CRM.
 */
class ContactsSyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val app = applicationContext as FlowCrmApp
        if (!app.session.isLoggedIn) return@withContext Result.success()
        try {
            val api = Api(app.session)
            if (app.session.userId <= 0) {
                app.session.userId = api.me().optLong("id")
            }
            val leads = api.leads()
            LeadsCache(applicationContext).replace(leads)
            syncContacts(app, leads)
            Result.success()
        } catch (e: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private fun syncContacts(app: FlowCrmApp, leads: JSONArray) {
        val cr = app.contentResolver
        val wanted = mutableMapOf<Long, JSONObject>() // leadId → lead

        for (i in 0 until leads.length()) {
            val l = leads.getJSONObject(i)
            if (l.optString("phone").isBlank()) continue
            wanted[l.getLong("id")] = l
        }

        // Существующие контакты нашего аккаунта: rawId → leadId (из SYNC1)
        val existing = mutableMapOf<Long, Long>()
        cr.query(
            ContactsContract.RawContacts.CONTENT_URI,
            arrayOf(ContactsContract.RawContacts._ID, ContactsContract.RawContacts.SYNC1),
            "${ContactsContract.RawContacts.ACCOUNT_TYPE} = ? AND ${ContactsContract.RawContacts.ACCOUNT_NAME} = ? AND ${ContactsContract.RawContacts.DELETED} = 0",
            arrayOf(FlowCrmApp.ACCOUNT_TYPE, FlowCrmApp.ACCOUNT_NAME), null,
        )?.use { c ->
            while (c.moveToNext()) {
                val leadId = c.getString(1)?.toLongOrNull() ?: continue
                existing[c.getLong(0)] = leadId
            }
        }

        // Удалить контакты исчезнувших лидов
        val stale = existing.filterValues { it !in wanted.keys }.keys
        if (stale.isNotEmpty()) {
            val ops = stale.map { rawId ->
                ContentProviderOperation.newDelete(ContactsContract.RawContacts.CONTENT_URI)
                    .withSelection("${ContactsContract.RawContacts._ID} = ?", arrayOf(rawId.toString()))
                    .build()
            }
            ops.chunked(400).forEach { cr.applyBatch(ContactsContract.AUTHORITY, ArrayList(it)) }
        }

        // Обновить/создать контакты актуальных лидов
        val existingByLead = existing.entries.associate { (k, v) -> v to k }
        wanted.forEach { (leadId, lead) ->
            val rawId = existingByLead[leadId]
            if (rawId == null) insertContact(cr, leadId, lead)
            else updateContact(cr, rawId, leadId, lead)
        }
    }

    private fun insertContact(cr: ContentResolver, leadId: Long, lead: JSONObject) {
        val ops = arrayListOf<ContentProviderOperation>()
        ops += ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
            .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, FlowCrmApp.ACCOUNT_TYPE)
            .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, FlowCrmApp.ACCOUNT_NAME)
            .withValue(ContactsContract.RawContacts.SYNC1, leadId.toString())
            .build()
        ops += dataRows(leadId, lead, backRef = true)
        cr.applyBatch(ContactsContract.AUTHORITY, ops)
    }

    private fun updateContact(cr: ContentResolver, rawId: Long, leadId: Long, lead: JSONObject) {
        // Проще и надёжнее: пересоздать data-строки контакта (их у нас немного)
        cr.delete(
            ContactsContract.Data.CONTENT_URI,
            "${ContactsContract.Data.RAW_CONTACT_ID} = ?",
            arrayOf(rawId.toString()),
        )
        val ops = dataRows(leadId, lead, backRef = false, rawId = rawId)
        cr.applyBatch(ContactsContract.AUTHORITY, ops)
    }

    /** Data-строки контакта: имя, телефон, email, компания, заметка. */
    private fun dataRows(
        leadId: Long, lead: JSONObject,
        backRef: Boolean, rawId: Long = 0L,
    ): ArrayList<ContentProviderOperation> {
        val ops = arrayListOf<ContentProviderOperation>()
        fun op() =
            if (backRef) ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            else ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                .withValue(ContactsContract.Data.RAW_CONTACT_ID, rawId)

        ops += op()
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, displayName(lead))
            .build()
        ops += op()
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, lead.optString("phone"))
            .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_WORK)
            .build()
        lead.optString("email").takeIf { it.isNotBlank() }?.let { email ->
            ops += op()
                .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE)
                .withValue(ContactsContract.CommonDataKinds.Email.ADDRESS, email)
                .withValue(ContactsContract.CommonDataKinds.Email.TYPE, ContactsContract.CommonDataKinds.Email.TYPE_WORK)
                .build()
        }
        lead.optString("company").takeIf { it.isNotBlank() }?.let { company ->
            ops += op()
                .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE)
                .withValue(ContactsContract.CommonDataKinds.Organization.COMPANY, company)
                .build()
        }
        ops += op()
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Note.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.Note.NOTE, "Лид FlowCRM #${leadId}${sourceSuffix(lead)}")
            .build()
        return ops
    }

    private fun displayName(lead: JSONObject): String =
        lead.optString("name").ifBlank { lead.optString("company") }

    private fun sourceSuffix(lead: JSONObject): String =
        lead.optString("source").takeIf { it.isNotBlank() }?.let { " · источник: $it" } ?: ""
}
