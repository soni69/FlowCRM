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

    private companion object {
        const val TAG = "CallLogSync"
    }

    private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val app = applicationContext as FlowCrmApp
        if (!app.session.isLoggedIn) return@withContext Result.success()
        try {
            sync(app)
            Result.success()
        } catch (e: Exception) {
            android.util.Log.w(TAG, "sync failed: ${e.message}")
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private suspend fun sync(app: FlowCrmApp) {
        val api = Api(app.session)
        val since = app.session.lastCallLogSync
        var lastOk = since
        var failed = false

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
                    lastOk = date // курсор двигаем только за успешно отправленный звонок
                    val callId = res.optLong("call_id", 0)
                    val orphanId = res.optLong("orphan_call_id", 0)
                    if ((callId > 0 || orphanId > 0) && durSec > 0) {
                        // Рекордер может дописывать файл ещё несколько секунд после конца звонка
                        for (attempt in 1..3) {
                            val rec = RecordingScanner.find(app, date, durSec)
                            if (rec != null) {
                                runCatching {
                                    if (callId > 0) api.uploadRecording(callId, rec.file, rec.mime)
                                    else api.uploadOrphanRecording(orphanId, rec.file, rec.mime)
                                }
                                rec.file.delete()
                                break
                            }
                            if (attempt < 3) kotlinx.coroutines.delay(8_000)
                        }
                    }
                } catch (e: Exception) {
                    android.util.Log.w(TAG, "call $number failed: ${e.message}")
                    failed = true
                    break
                }
            }
        }
        app.session.lastCallLogSync = lastOk
        if (failed) throw RuntimeException("not all calls synced, retrying")
    }
}
