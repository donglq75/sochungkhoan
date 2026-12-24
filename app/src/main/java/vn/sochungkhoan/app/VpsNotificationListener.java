package vn.sochungkhoan.app;

import android.app.Notification;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.content.SharedPreferences;
import android.os.Bundle;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.Normalizer;
import java.util.Locale;

public class VpsNotificationListener extends NotificationListenerService {
    public static final String PREFS = "vps_notification_capture";
    public static final String QUEUE = "matched_trade_notifications";
    private static final String VPS_PACKAGE = "vn.com.vpbs.smartone";

    @Override public void onListenerConnected() {
        super.onListenerConnected();
        try { StatusBarNotification[] active = getActiveNotifications(); if (active != null) for (StatusBarNotification item : active) onNotificationPosted(item); } catch (Exception ignored) { }
    }

    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !VPS_PACKAGE.equals(sbn.getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        Bundle e = n.extras;
        String title = value(e.getCharSequence(Notification.EXTRA_TITLE));
        String body = value(e.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (body.isEmpty()) body = value(e.getCharSequence(Notification.EXTRA_TEXT));
        CharSequence[] lines = e.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) { StringBuilder b = new StringBuilder(body); for (CharSequence line : lines) if (line != null && !b.toString().contains(line.toString())) b.append("\n").append(line); body = b.toString(); }
        String all = (title + "\n" + body).trim();
        if (all.isEmpty() || !isExecutedTrade(all)) return;
        String id = sbn.getKey() + ":" + sbn.getPostTime();
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        try {
            JSONArray old = new JSONArray(p.getString(QUEUE, "[]")); JSONArray next = new JSONArray();
            for (int i=0;i<old.length();i++) { JSONObject item=old.optJSONObject(i); if(item!=null && !id.equals(item.optString("id"))) next.put(item); }
            JSONObject item = new JSONObject(); item.put("id",id); item.put("title",title); item.put("text",body); item.put("postedAt",sbn.getPostTime()); item.put("package",VPS_PACKAGE); next.put(item);
            if (next.length() > 100) { JSONArray trimmed = new JSONArray(); for(int i=next.length()-100;i<next.length();i++) trimmed.put(next.get(i)); next=trimmed; }
            p.edit().putString(QUEUE,next.toString()).apply();
        } catch (Exception ignored) { }
    }
    private String value(CharSequence c) { return c == null ? "" : c.toString().trim(); }
    private boolean isExecutedTrade(String text) {
        String s = Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFD).replaceAll("\\p{M}+", "").replace('đ','d');
        return s.contains("khop lenh") || s.contains("lenh da khop") || s.contains("matched") || s.contains("order executed") || s.contains("da khop") || s.contains("khop thanh cong");
    }
}
