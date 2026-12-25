package vn.sochungkhoan.app;

import android.app.PendingIntent;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.text.SpannableStringBuilder;
import android.text.style.ForegroundColorSpan;
import android.app.WallpaperColors;
import android.os.Build;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.NumberFormat;
import java.util.Locale;

public class PortfolioWidgetProvider extends AppWidgetProvider {
    private static final String PREFS = "portfolio_widget";
    private static final String DATA = "data";

    static void saveDataAndRefresh(Context context, String json) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(DATA, json).apply();
        updateAll(context);
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, PortfolioWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(component);
        for (int id : ids) updateOne(context, manager, id);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) updateOne(context, manager, id);
    }

    private static int textColor(Context context) {
        if (Build.VERSION.SDK_INT >= 27) {
            try {
                WallpaperColors colors = WallpaperManager.getInstance(context)
                    .getWallpaperColors(WallpaperManager.FLAG_SYSTEM);
                if (colors != null && (colors.getColorHints() & WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0)
                    return Color.BLACK;
            } catch (Exception ignored) { }
        }
        return Color.WHITE;
    }

    private static String money(double value) {
        NumberFormat f = NumberFormat.getIntegerInstance(new Locale("vi", "VN"));
        return f.format(Math.round(value));
    }

    private static String price(double value) {
        if (!(value > 0)) return "—";
        return String.format(Locale.US, "%.2f", value).replace('.', ',');
    }

    private static String percent(double value) {
        return String.format(Locale.US, "%+.2f%%", value * 100).replace('.', ',');
    }

    private static void updateOne(Context context, AppWidgetManager manager, int id) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.portfolio_widget);
        int color = textColor(context);
        views.setTextColor(R.id.widget_content, color);
        float textSize = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getFloat("text_size", 12.5f);
        views.setTextViewTextSize(R.id.widget_content, android.util.TypedValue.COMPLEX_UNIT_SP, textSize);
        views.setInt(R.id.widget_content, "setTypeface", android.graphics.Typeface.MONOSPACE);

        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 0, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, pi);

        String data = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(DATA, "[]");
        SpannableStringBuilder body = new SpannableStringBuilder();
        try {
            JSONArray rows = new JSONArray(data);
            if (rows.length() == 0) {
                body.append("Chưa có cổ phiếu đang nắm giữ");
            } else {
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject o = rows.getJSONObject(i);
                    String ticker = o.optString("k", "");
                    double qty = o.optDouble("q", 0);
                    double avg = o.optDouble("avg", 0);
                    double px = o.optDouble("px", 0);
                    double pl = o.optDouble("pl", 0);
                    double pct = o.optDouble("pct", 0);

                    if (i > 0) body.append("\n");
                    body.append(String.format(Locale.US, "%-5s  %-9s  %-7s  %-7s  ",
                        ticker, money(qty), price(avg), price(px)));
                    int plStart = body.length();
                    body.append(String.format(Locale.US, "%-12s", (pl > 0 ? "+" : "") + money(pl)));
                    int plEnd = body.length();
                    int plColor = pl > 0 ? Color.rgb(22, 132, 82)
                        : (pl < 0 ? Color.rgb(211, 55, 48) : color);
                    body.setSpan(new ForegroundColorSpan(plColor), plStart, plEnd,
                        android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    body.append("  ");
                    int pctStart = body.length();
                    body.append(percent(pct));
                    int pctEnd = body.length();
                    body.setSpan(new ForegroundColorSpan(plColor), pctStart, pctEnd,
                        android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                }
            }
        } catch (Exception e) {
            body = new SpannableStringBuilder("Không đọc được dữ liệu danh mục");
        }
        views.setTextViewText(R.id.widget_content, body);
        manager.updateAppWidget(id, views);
    }
}
