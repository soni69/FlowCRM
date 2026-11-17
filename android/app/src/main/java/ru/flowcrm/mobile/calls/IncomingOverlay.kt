package ru.flowcrm.mobile.calls

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.provider.Settings
import android.view.LayoutInflater
import android.view.WindowManager
import android.widget.TextView
import androidx.core.app.NotificationCompat
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.R
import ru.flowcrm.mobile.sync.LeadsCache
import ru.flowcrm.mobile.ui.MainActivity

/**
 * Карточка «звонит лид»:
 * - heads-up уведомление (работает всегда);
 * - плавающее окно поверх звонилки (если выдано SYSTEM_ALERT_WINDOW).
 */
object IncomingOverlay {

    private var view: android.view.View? = null
    private const val NOTIF_ID = 42

    fun show(context: Context, number: String, lead: LeadsCache.LeadRef) {
        val app = context.applicationContext as FlowCrmApp
        val nm = context.getSystemService(NotificationManager::class.java)

        val text = buildString {
            append(lead.name)
            if (lead.company.isNotBlank()) append(" · ").append(lead.company)
        }

        // 1) Heads-up уведомление
        val open = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notif = NotificationCompat.Builder(context, FlowCrmApp.CHANNEL_INCOMING)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Звонит лид")
            .setContentText("$text\n$number")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setContentIntent(open)
            .build()
        nm.notify(NOTIF_ID, notif)

        // 2) Оверлей поверх звонилки — только если разрешение выдано
        if (app.session.overlayEnabled && Settings.canDrawOverlays(context)) {
            showWindow(context, text, number)
        }
    }

    private fun showWindow(context: Context, text: String, number: String) {
        hide(context)
        val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val v = LayoutInflater.from(context).inflate(R.layout.overlay_incoming, null)
        v.findViewById<TextView>(R.id.ov_title).text = text
        v.findViewById<TextView>(R.id.ov_sub).text = number
        v.setOnClickListener { hide(context) }

        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        )
        runCatching { wm.addView(v, lp); view = v }
    }

    fun hide(context: Context) {
        view?.let {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            runCatching { wm.removeView(it) }
            view = null
        }
    }
}
