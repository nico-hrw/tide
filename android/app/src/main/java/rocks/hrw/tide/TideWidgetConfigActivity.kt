package rocks.hrw.tide

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Settings of a Tide widget, opened when it is placed or from its settings. The size of the widget decides its
 * design; the settings only choose which tags it shows.
 */
class TideWidgetConfigActivity : Activity() {
    private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    private var isCalendar = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        widgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { setResult(RESULT_CANCELED); finish(); return }
        // The widget is placed even when the user leaves this screen without saving: it then shows all tags.
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        val info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId)
        isCalendar = info?.provider?.className == TideCalendarWidgetProvider::class.java.name
        val config = WidgetStore.config(this, widgetId)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 48, 48, 48) }
        root.addView(title(if (isCalendar) "Kalender-Widget" else "Todo-Widget"))


        root.addView(section("Tags"))
        val tags = WidgetStore.knownTags(this)
        val boxes = mutableListOf<Pair<String, CheckBox>>()
        if (tags.isEmpty()) {
            root.addView(TextView(this).apply { text = "Noch keine Tags. Tide einmal öffnen, dann erscheinen sie hier." })
        } else {
            tags.forEach { tag ->
                val box = CheckBox(this).apply { text = tag; isChecked = tag in config.tags }
                boxes += tag to box
                root.addView(box)
            }
        }
        root.addView(TextView(this).apply { text = "Ohne Auswahl zeigt das Widget alles." })

        val save = Button(this).apply { text = "Speichern" }
        save.setOnClickListener {
            val chosen = boxes.filter { it.second.isChecked }.map { it.first }.toSet()
            WidgetStore.saveConfig(this, widgetId, WidgetStore.Config(tags = chosen))
            val mgr = AppWidgetManager.getInstance(this)
            mgr.updateAppWidget(widgetId, if (isCalendar) TideCalendarWidgetProvider.build(this, widgetId)
                else TideTodoWidgetProvider.build(this, widgetId))
            finish()
        }
        root.addView(save, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        setContentView(android.widget.ScrollView(this).apply { addView(root) })
    }

    private fun title(text: String) = TextView(this).apply {
        this.text = text; textSize = 20f; setPadding(0, 0, 0, 24)
    }

    private fun section(text: String) = TextView(this).apply {
        this.text = text; textSize = 14f; setPadding(0, 32, 0, 8)
    }
}
