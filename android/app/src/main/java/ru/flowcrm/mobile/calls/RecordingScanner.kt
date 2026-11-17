package ru.flowcrm.mobile.calls

import android.content.ContentUris
import android.content.Context
import android.provider.MediaStore
import java.io.File
import java.io.FileOutputStream

/**
 * Ищет файл записи разговора, сделанной штатной звонилкой телефона.
 * Прошивки (MIUI, OneUI и др.) кладут записи в предсказуемые каталоги —
 * сканируем MediaStore по времени создания и «call» в пути.
 */
object RecordingScanner {

    private val CALL_DIRS_HINTS = listOf(
        "call", "record", "звонок", "запис",
    )

    data class Found(val file: File, val mime: String)

    /**
     * Ищет запись, созданную в окне [callStartMs .. +5 мин после].
     * durationSec — ожидаемая длительность разговора для ранжирования кандидатов.
     */
    fun find(context: Context, callStartMs: Long, durationSec: Int): Found? {
        val audio = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        val hasRelPath = android.os.Build.VERSION.SDK_INT >= 29
        val proj = mutableListOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DATE_ADDED,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.MIME_TYPE,
        ).apply {
            add(if (hasRelPath) MediaStore.Audio.Media.RELATIVE_PATH else MediaStore.Audio.Media.DATA)
        }.toTypedArray()
        val from = callStartMs / 1000 - 120
        val to = callStartMs / 1000 + durationSec + 600

        data class Cand(val id: Long, val name: String, val mime: String, val durationMs: Long, val path: String)
        val cands = mutableListOf<Cand>()

        context.contentResolver.query(
            audio, proj,
            "${MediaStore.Audio.Media.DATE_ADDED} BETWEEN ? AND ?",
            arrayOf(from.toString(), to.toString()),
            "${MediaStore.Audio.Media.DATE_ADDED} ASC",
        )?.use { c ->
            while (c.moveToNext()) {
                val path = (c.getString(5) ?: "") + "/" + (c.getString(3) ?: "")
                val lower = path.lowercase()
                // Берём только файлы из «звонковых» каталогов — иначе подхватим музыку/голосовые
                if (CALL_DIRS_HINTS.none { lower.contains(it) }) continue
                cands += Cand(c.getLong(0), c.getString(3) ?: "rec", c.getString(4) ?: "audio/*", c.getLong(2), path)
            }
        }
        if (cands.isEmpty()) return null

        // Ближайший по длительности к разговору
        val best = cands.minByOrNull { kotlin.math.abs(it.durationMs / 1000 - durationSec) } ?: return null

        // Копируем через контент-резолвер во временный файл — так надёжнее, чем прямой путь
        val uri = ContentUris.withAppendedId(audio, best.id)
        val tmp = File(context.cacheDir, "rec_${best.id}_${best.name}")
        context.contentResolver.openInputStream(uri)?.use { inp ->
            FileOutputStream(tmp).use { out -> inp.copyTo(out) }
        } ?: return null
        return Found(tmp, best.mime.ifBlank { "audio/*" })
    }
}
