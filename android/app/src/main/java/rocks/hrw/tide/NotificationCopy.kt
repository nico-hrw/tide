package rocks.hrw.tide

import kotlin.math.abs

/**
 * Dynamische, phasenabhängige Texte für laufende Benachrichtigungen.
 */
object NotificationCopy {
    fun formatDuration(min: Int): String {
        val m = maxOf(1, min)
        if (m < 60) return "$m Min"
        val hrs = m / 60
        val rem = m % 60
        return if (rem == 0) "$hrs Std" else "$hrs Std $rem Min"
    }

    private fun pick(key: String, options: List<String>): String {
        val idx = abs(key.hashCode()) % options.size
        return options[idx]
    }

    fun runningMessage(
        key: String,
        kind: String,
        totalMin: Int,
        doneMin: Int,
        leftMin: Int,
        nextUp: String,
    ): String {
        val pct = if (totalMin > 0) doneMin.toFloat() / totalMin.toFloat() else 0f
        val leftLabel = formatDuration(leftMin)

        val core = when {
            kind == "run_multi" -> when {
                leftMin <= 5 -> "Fast durch die Doppelbelastung! Noch $leftLabel"
                pct >= 0.7f -> "Du meisterst das – noch $leftLabel"
                pct >= 0.4f -> "Mehrere Termine parallel – Schritt für Schritt (noch $leftLabel)"
                else -> "Volles Programm – du meisterst das! (noch $leftLabel)"
            }

            totalMin >= 75 -> when {
                leftMin <= 5 -> "Nur noch wenige Minuten – bald bist du fertig! ($leftLabel)"
                pct > 0.82f || leftMin <= 15 -> pick(
                    key,
                    listOf(
                        "Endspurt! Bald bist du fertig (noch $leftLabel)",
                        "Fast geschafft – gleich durch! (noch $leftLabel)",
                    ),
                )
                pct in 0.45f..0.58f -> pick(
                    key,
                    listOf(
                        "Halbzeit! Stark durchgehalten (noch $leftLabel)",
                        "Die Hälfte ist geschafft! (noch $leftLabel)",
                    ),
                )
                pct > 0.58f -> pick(
                    key,
                    listOf(
                        "Du schaffst das – weiter so! (noch $leftLabel)",
                        "Schon über der Hälfte – stark! (noch $leftLabel)",
                    ),
                )
                pct >= 0.15f -> pick(
                    key,
                    listOf(
                        "Bleib dran, du schaffst das! (noch $leftLabel)",
                        "Fokus halten – du bist gut dabei! (noch $leftLabel)",
                    ),
                )
                else -> pick(
                    key,
                    listOf(
                        "Langer Termin gestartet – viel Erfolg! (noch $leftLabel)",
                        "Gut reinkommen – du packst das! (noch $leftLabel)",
                    ),
                )
            }

            totalMin >= 30 -> when {
                leftMin <= 5 || pct > 0.82f -> "Bald bist du fertig – noch $leftLabel"
                pct > 0.55f -> "Über die Hälfte geschafft – noch $leftLabel"
                pct >= 0.35f -> "Läuft gut – noch $leftLabel"
                else -> "Gerade gestartet – noch $leftLabel"
            }

            else -> when {
                leftMin <= 3 || pct > 0.75f -> "Gleich geschafft – noch $leftLabel"
                pct >= 0.3f -> "Läuft – noch $leftLabel"
                else -> "Gerade gestartet – noch $leftLabel"
            }
        }

        return if (nextUp.isNotEmpty() && (leftMin <= 10 || pct >= 0.8f)) {
            "$core · $nextUp"
        } else {
            core
        }
    }
}
