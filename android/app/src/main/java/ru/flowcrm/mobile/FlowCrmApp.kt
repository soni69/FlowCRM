package ru.flowcrm.mobile

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import ru.flowcrm.mobile.api.Session
import ru.flowcrm.mobile.sync.ContactsSyncWorker
import java.util.concurrent.TimeUnit

class FlowCrmApp : Application() {

    lateinit var session: Session
        private set

    override fun onCreate() {
        super.onCreate()
        session = Session(this)

        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_INCOMING, "Входящие звонки", NotificationManager.IMPORTANCE_HIGH)
                .apply { description = "Лид из FlowCRM звонит" }
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_SYNC, "Синхронизация", NotificationManager.IMPORTANCE_LOW)
        )

        // Периодическая синхронизация контактов лидов (раз в час)
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "contacts-sync",
            ExistingPeriodicWorkPolicy.UPDATE,
            PeriodicWorkRequestBuilder<ContactsSyncWorker>(1, TimeUnit.HOURS).build(),
        )
    }

    companion object {
        const val CHANNEL_INCOMING = "incoming_lead"
        const val CHANNEL_SYNC = "sync"
        const val ACCOUNT_TYPE = "ru.flowcrm.mobile"
        const val ACCOUNT_NAME = "FlowCRM"
    }
}
