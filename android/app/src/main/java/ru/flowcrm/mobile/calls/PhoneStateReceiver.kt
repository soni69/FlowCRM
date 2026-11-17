package ru.flowcrm.mobile.calls

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.TelephonyManager
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.sync.LeadsCache

/**
 * Следит за состоянием звонка:
 * - RINGING  → показать «звонит лид» (кэш лидов, без сети);
 * - IDLE после разговора → воркер журнала звонков (запись + отправка в CRM).
 *
 * EXTRA_INCOMING_NUMBER доступен благодаря READ_CALL_LOG (API 29+).
 */
class PhoneStateReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val app = context.applicationContext as FlowCrmApp
        if (!app.session.isLoggedIn) return

        when (intent.getStringExtra(TelephonyManager.EXTRA_STATE)) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
                    ?: return
                val lead = LeadsCache(context).find(number) ?: return
                IncomingOverlay.show(context, number, lead)
            }
            TelephonyManager.EXTRA_STATE_IDLE -> {
                // Конец звонка (принятый или пропущенный) → подтянуть журнал
                // и записи с задержкой, чтобы запись разговора дописалась
                IncomingOverlay.hide(context)
                WorkManager.getInstance(context).enqueue(
                    OneTimeWorkRequestBuilder<CallLogSyncWorker>()
                        .setInitialDelay(20, java.util.concurrent.TimeUnit.SECONDS)
                        .build(),
                )
            }
        }
    }
}
