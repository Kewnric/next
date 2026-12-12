package io.github.kewnric.next;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The countdown in the notification shade: the task running now, ticking down
 * to its end, kept up to date with the app closed.
 *
 * The app hands over the whole plan (each task's start and end, worked out from
 * the chain). Android's own chronometer does the ticking, so nothing runs every
 * second; one alarm wakes this at the next start or end to show the next task.
 * The plan survives a restart (it is kept in SharedPreferences) and is re-armed
 * on boot and after an update (NowCardReceiver).
 */
final class NowCard {
    static final String CHANNEL = "now";
    static final int NOTE_ID = 7;
    static final String ACTION_REFRESH = "io.github.kewnric.next.NOWCARD_REFRESH";
    private static final String PREFS = "nowcard";

    private NowCard() {}

    static void savePlan(Context ctx, String json) {
        prefs(ctx).edit().putString("plan", json).apply();
    }

    static void clear(Context ctx) {
        prefs(ctx).edit().remove("plan").apply();
        manager(ctx).cancel(NOTE_ID);
        alarms(ctx).cancel(refreshIntent(ctx));
    }

    /** Show what runs now (or nothing) and set the alarm for the next change. */
    static void refresh(Context ctx) {
        long now = System.currentTimeMillis();
        JSONArray plan;
        try {
            plan = new JSONArray(prefs(ctx).getString("plan", "[]"));
        } catch (Exception e) {
            plan = new JSONArray();
        }
        JSONObject cur = null;
        int running = 0;
        long next = Long.MAX_VALUE;
        for (int i = 0; i < plan.length(); i++) {
            JSONObject it = plan.optJSONObject(i);
            if (it == null) continue;
            long s = it.optLong("start"), e = it.optLong("end");
            if (s <= now && now < e) {
                running++;
                if (cur == null || e < cur.optLong("end")) cur = it;
            }
            if (s > now && s < next) next = s;
            if (e > now && e < next) next = e;
        }

        NotificationManager nm = manager(ctx);
        if (cur == null || !nm.areNotificationsEnabled()) {
            nm.cancel(NOTE_ID);
        } else {
            ensureChannel(nm);
            String text = cur.optString("text", "");
            if (running > 1) text = text + " · " + (running - 1) + " more running";
            Notification.Builder b = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_next)
                .setColor(0xFF3EA6FF)
                .setContentTitle(cur.optString("title", "Task"))
                .setContentText(text)
                .setSubText("Current quest")
                .setWhen(cur.optLong("end"))
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(openApp(ctx));
            nm.notify(NOTE_ID, b.build());
        }

        AlarmManager am = alarms(ctx);
        PendingIntent pi = refreshIntent(ctx);
        if (next == Long.MAX_VALUE) {
            am.cancel(pi);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next + 250, pi);
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next + 250, pi);
        }
    }

    private static void ensureChannel(NotificationManager nm) {
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Current quest countdown", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("The task running now, counting down. Silent.");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private static PendingIntent openApp(Context ctx) {
        Intent i = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (i == null) i = new Intent(ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent refreshIntent(Context ctx) {
        Intent i = new Intent(ctx, NowCardReceiver.class).setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static NotificationManager manager(Context ctx) {
        return (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private static AlarmManager alarms(Context ctx) {
        return (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
    }
}
