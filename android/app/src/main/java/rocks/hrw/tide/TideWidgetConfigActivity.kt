package rocks.hrw.tide

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.Switch
import android.widget.TextView

/**
 * Settings of a Tide widget, opened when it is placed or from its settings. Calendar widgets choose their view
 * and whether events show; every Tide widget chooses which tags it shows.
 */
class TideWidgetConfigActivity : Activity() {
    private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    private var isCalendar = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        widgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return }
        val info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId)
        isCalendar = info?.provider?.className == TideCalendarWidgetProvider::class.java.name
        val config = WidgetStore.config(this, widgetId)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 48, 48, 48) }
        root.addView(title(if (isCalendar) "Kalender-Widget" else "Todo-Widget"))

        var radios: RadioGroup? = null
        var showEvents: Switch? = null
        if (isCalendar) {
            root.addView(section("Ansicht"))
            val group = RadioGroup(this)
            listOf("Nur Monat", "Monat + Termine", "Großer Monat mit Terminen").forEachIndexed { i, label ->
                group.addView(RadioButton(this).apply { id = i; text = label; isChecked = i == config.view })
            }
            radios = group
            root.addView(group)
            showEvents = Switch(this).apply { text = "Termine zeigen"; isChecked = config.showEvents }
            root.addView(showEvents)
        }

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
            val view = radios?.checkedRadioButtonId?.takeIf { it >= 0 } ?: config.view
            WidgetStore.saveConfig(this, widgetId, WidgetStore.Config(
                view = view,
                showEvents = showEvents?.isChecked ?: config.showEvents,
                tags = chosen,
            ))
            val mgr = AppWidgetManager.getInstance(this)
            mgr.updateAppWidget(widgetId, if (isCalendar) TideCalendarWidgetProvider.build(this, widgetId)
                else TideTodoWidgetProvider.build(this, widgetId))
            setResult(RESULT_OK, intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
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
