package ru.flowcrm.mobile.calls

import android.content.Context
import android.provider.CallLog
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.api.Api
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Читает журнал звонков с последней метки и отправляет в CRM.
 * Если у звонка есть запись разговора — загружает её к звонку на сервере.
 */
class CallLogSyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val app = applicationContext as FlowCrmApp
        if (!app.session.isLoggedIn) return@withContext Result.success()
        try {
            sync(app)
            Result.success()
        } catch (e: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private fun sync(app: FlowCrmApp) {
        val api = Api(app.session)
        val since = app.session.lastCallLogSync
        var maxSeen = since

        val cur = app.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            arrayOf(
                CallLog.Calls.NUMBER,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE,
                CallLog.Calls.DURATION,
            ),
            "${CallLog.Calls.DATE} > ?",
            arrayOf(since.toString()),
            "${CallLog.Calls.DATE} ASC",
        ) ?: return

        cur.use { c ->
            while (c.moveToNext()) {
                val number = c.getString(0) ?: continue
                val type = c.getInt(1)
                val date = c.getLong(2)
                val durSec = c.getInt(3)
                if (date > maxSeen) maxSeen = date

                val direction = when (type) {
                    CallLog.Calls.OUTGOING_TYPE -> "out"
                    CallLog.Calls.INCOMING_TYPE,
                    CallLog.Calls.MISSED_TYPE,
                    CallLog.Calls.REJECTED_TYPE -> "in"
                    else -> continue
                }

                try {
                    val res = api.ingestCall(
                        phone = number,
                        direction = direction,
                        durationSec = durSec,
                        startedAtIso = iso.format(Date(date)),
                        createIfMissing = app.session.autoCreateLead,
                    )
                    val callId = res.optLong("call_id", 0)
                    if (callId > 0 && durSec > 0) {
                        RecordingScanner.find(app, date, durSec)?.let { rec ->
                            runCatching { api.uploadRecording(callId, rec.file, rec.mime) }
                            rec.file.delete()
                        }
                    }
                } catch (_: Exception) {
                    // Один плохой звонок не ломает синхронизацию остальных
                }
            }
        }
        app.session.lastCallLogSync = maxSeen
    }
}
