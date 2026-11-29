package com.atharqurani.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.util.Calendar;

/** يضبط منبّه النظام (setAlarmClock) على أقرب صلاة قادمة — بيشتغل في Doze وبعد إعادة التشغيل وبدون نت. */
final class AdhanScheduler {
    static final String ACTION_ALARM = "com.atharqurani.app.ADHAN_ALARM";
    static final String ACTION_STOP = "com.atharqurani.app.ADHAN_STOP";
    static final String ACTION_LOCK_REMINDER = "com.atharqurani.app.ADHAN_LOCK_REMINDER";
    static final String[] NAMES = {"الفجر", "الظهر", "العصر", "المغرب", "العشاء"};

    private static int piFlags() { return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0); }

    /** Android 12+ exact alarms require the user's special Alarms & reminders access. */
    private static boolean exactAllowed(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static void scheduleFallback(AlarmManager am, long at, PendingIntent op) {
        if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, op);
        else am.set(AlarmManager.RTC_WAKEUP, at, op);
    }

    /** أقرب صلاة مفعّلة بعد الوقت ده: {epochMillis, index} أو null */
    static long[] nextAfter(Context c, long after) {
        String all = AdhanPrefs.times(c);
        if (all.length() == 0) return null;
        long bestT = Long.MAX_VALUE; int bestI = -1;
        for (String day : all.split("~")) {
            String[] f = day.split(",");
            if (f.length < 6 || f[0].length() != 8) continue;
            try {
                int y = Integer.parseInt(f[0].substring(0, 4)), m = Integer.parseInt(f[0].substring(4, 6)), d = Integer.parseInt(f[0].substring(6, 8));
                for (int i = 0; i < 5; i++) {
                    if (!(AdhanPrefs.lockOn(c) || (AdhanPrefs.on(c) && AdhanPrefs.flag(c, i))) || f[i + 1].length() != 4) continue;
                    Calendar cal = Calendar.getInstance();
                    cal.set(y, m - 1, d, Integer.parseInt(f[i + 1].substring(0, 2)), Integer.parseInt(f[i + 1].substring(2, 4)), 0);
                    cal.set(Calendar.MILLISECOND, 0);
                    long t = cal.getTimeInMillis();
                    if (t > after && t < bestT) { bestT = t; bestI = i; }
                }
            } catch (NumberFormatException e) { /* سطر تالف: نتجاهله */ }
        }
        if (bestI < 0) return fallbackNext(c, all, after);
        return new long[]{bestT, bestI};
    }

    /** خلصت المواقيت المحفوظة (مفتحتش التطبيق من فترة): نكمل بنفس مواعيد آخر يوم معروف — فرق دقيقة أو اتنين أحسن من سكوت. */
    private static long[] fallbackNext(Context c, String all, long after) {
        String[] days = all.split("~");
        String[] f = days[days.length - 1].split(",");
        if (f.length < 6) return null;
        long bestT = Long.MAX_VALUE; int bestI = -1;
        try {
            for (int off = 0; off < 3; off++) {
                for (int i = 0; i < 5; i++) {
                    if (!(AdhanPrefs.lockOn(c) || (AdhanPrefs.on(c) && AdhanPrefs.flag(c, i))) || f[i + 1].length() != 4) continue;
                    Calendar cal = Calendar.getInstance();
                    cal.setTimeInMillis(after);
                    cal.add(Calendar.DAY_OF_MONTH, off);
                    cal.set(Calendar.HOUR_OF_DAY, Integer.parseInt(f[i + 1].substring(0, 2)));
                    cal.set(Calendar.MINUTE, Integer.parseInt(f[i + 1].substring(2, 4)));
                    cal.set(Calendar.SECOND, 0);
                    cal.set(Calendar.MILLISECOND, 0);
                    long t = cal.getTimeInMillis();
                    if (t > after && t < bestT) { bestT = t; bestI = i; }
                }
            }
        } catch (NumberFormatException e) { return null; }
        return bestI < 0 ? null : new long[]{bestT, bestI};
    }

    static void schedule(Context c) { scheduleAfter(c, System.currentTimeMillis()); }

    /** تأجيل بطاقة التأكيد 15 دقيقة من غير تسجيل الصلاة كمؤكدة. */
    static void scheduleLockReminder(Context c, int idx, long epoch) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent in = new Intent(c, AdhanReceiver.class).setAction(ACTION_LOCK_REMINDER)
                .putExtra("idx", idx).putExtra("epoch", epoch);
        PendingIntent op = PendingIntent.getBroadcast(c, 7010, in, piFlags());
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent show = PendingIntent.getActivity(c, 7011, launch != null ? launch : new Intent(), piFlags());
        long at = System.currentTimeMillis() + 15 * 60 * 1000L;
        try {
            if (exactAllowed(c)) am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), op);
            else scheduleFallback(am, at, op);
        } catch (SecurityException denied) {
            scheduleFallback(am, at, op);
        }
    }

    /** يُلغى التأجيل فور إيقاف المستخدم لميزة تذكير الصلاة. */
    static void cancelLockReminder(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent in = new Intent(c, AdhanReceiver.class).setAction(ACTION_LOCK_REMINDER);
        PendingIntent op = PendingIntent.getBroadcast(c, 7010, in, piFlags());
        am.cancel(op);
        op.cancel();
    }

    static void scheduleAfter(Context c, long after) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent in = new Intent(c, AdhanReceiver.class).setAction(ACTION_ALARM);
        long[] next = (AdhanPrefs.on(c) || AdhanPrefs.lockOn(c)) ? nextAfter(c, after) : null;
        if (next == null) {
            am.cancel(PendingIntent.getBroadcast(c, 7001, in, piFlags()));
            am.cancel(PendingIntent.getBroadcast(c, 7003, new Intent(c, AdhanReceiver.class).setAction(ACTION_ALARM), piFlags()));
            return;
        }
        in.putExtra("idx", (int) next[1]).putExtra("epoch", next[0]);
        PendingIntent op = PendingIntent.getBroadcast(c, 7001, in, piFlags());
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent show = PendingIntent.getActivity(c, 7002, launch != null ? launch : new Intent(), piFlags());
        // Exact alarms are used only after the user grants Alarms & reminders access.
        // Otherwise keep a functional, battery-aware inexact reminder without crashing.
        try {
            if (exactAllowed(c)) am.setAlarmClock(new AlarmManager.AlarmClockInfo(next[0], show), op);
            else scheduleFallback(am, next[0], op);
        } catch (SecurityException denied) {
            scheduleFallback(am, next[0], op);
        }

        // Backup alarm. AdhanReceiver deduplicates the two deliveries.
        try {
            Intent in2 = new Intent(c, AdhanReceiver.class).setAction(ACTION_ALARM).putExtra("idx", (int) next[1]).putExtra("epoch", next[0]);
            PendingIntent op2 = PendingIntent.getBroadcast(c, 7003, in2, piFlags());
            if (exactAllowed(c)) {
                try {
                    if (Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next[0], op2);
                    else am.setExact(AlarmManager.RTC_WAKEUP, next[0], op2);
                } catch (SecurityException denied) {
                    scheduleFallback(am, next[0], op2);
                }
            } else {
                scheduleFallback(am, next[0], op2);
            }
        } catch (Exception ignored) { }
    }
}
