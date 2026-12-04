package rocks.hrw.tide

import android.appwidget.AppWidgetManager

/**
 * Which of the three designs a widget uses, from the size the launcher gave it (Figma sizes):
 * small = 2 cells wide, medium = 4 wide and 2 high, large = 4 wide and 4 high.
 */
enum class WidgetSize { SMALL, MEDIUM, LARGE }

object WidgetSizes {
    private const val WIDE_DP = 250
    private const val TALL_DP = 250

    fun of(mgr: AppWidgetManager, widgetId: Int): WidgetSize {
        val o = mgr.getAppWidgetOptions(widgetId)
        val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
        val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
        return when {
            w < WIDE_DP -> WidgetSize.SMALL
            h >= TALL_DP -> WidgetSize.LARGE
            else -> WidgetSize.MEDIUM
        }
    }
}
