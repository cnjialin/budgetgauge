package com.codex.waterdemo;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class SmsReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL_ID = "sms_expense_reminders";
    private static final String ACTION_RECORD = "com.codex.waterdemo.action.RECORD_BANK_SMS_EXPENSE";
    private static final String TOKEN = "notification_token";
    private static final String AMOUNT = "expense_amount";
    private static final String RECEIVED_AT = "expense_received_at";
    private static final String ENABLED = "enabled";
    private static final String RULE = "rule";
    private static final int REMINDER_ID = 1;

    @Override public void onReceive(Context context, Intent intent) {
        // Capture local delivery before rule evaluation, even without inbox read access.
        long receivedAt = System.currentTimeMillis();
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())
                || !"on".equals(status(context))) return;

        SmsReminderRule rule = getRule(context);
        if (rule == null) return;
        String sender = null;
        StringBuilder body = new StringBuilder();
        for (SmsMessage part : Telephony.Sms.Intents.getMessagesFromIntent(intent)) {
            if (part == null || !rule.matchesSender(part.getOriginatingAddress())) return;
            if (sender == null) sender = part.getOriginatingAddress();
            else if (!sender.equals(part.getOriginatingAddress())) return;
            if (part.getMessageBody() != null) body.append(part.getMessageBody());
        }
        String amount = rule.expenseAmount(sender, body.toString());
        if (amount != null) postReminder(context, amount, receivedAt);
    }

    static SmsReminderRule getRule(Context context) {
        return decodeRule(preferences(context).getString(RULE, null));
    }

    static String getRuleJson(Context context) {
        SmsReminderRule rule = getRule(context);
        return rule == null ? "" : encodeRule(rule);
    }

    static boolean saveRule(Context context, String json) {
        SmsReminderRule rule = decodeRule(json);
        return rule != null && preferences(context).edit().putString(RULE, encodeRule(rule)).commit();
    }

    static SmsReminderRule decodeRule(String json) {
        if (json == null || json.length() > 15000) return null;
        try {
            JSONObject value = new JSONObject(json);
            JSONArray senders = value.getJSONArray("senders");
            JSONArray groups = value.getJSONArray("groups");
            List<List<String>> terms = new ArrayList<>();
            for (int index = 0; index < groups.length(); index++) terms.add(strings(groups.getJSONArray(index)));
            return new SmsReminderRule(strings(senders), terms);
        } catch (JSONException | IllegalArgumentException exception) {
            return null;
        }
    }

    private static List<String> strings(JSONArray array) throws JSONException {
        List<String> values = new ArrayList<>();
        for (int index = 0; index < array.length(); index++) {
            Object value = array.get(index);
            if (!(value instanceof String)) throw new JSONException("Expected text");
            values.add((String) value);
        }
        return values;
    }

    private static String encodeRule(SmsReminderRule rule) {
        JSONArray groups = new JSONArray();
        for (List<String> group : rule.groups) groups.put(new JSONArray(group));
        try {
            return new JSONObject().put("senders", new JSONArray(rule.senders)).put("groups", groups).toString();
        } catch (JSONException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static String postReminder(Context context, String amount, long receivedAt) {
        createChannel(context);
        String status = notificationStatus(context);
        if (!"on".equals(status)) return status;
        String reminder = "sms-" + UUID.randomUUID();
        Intent open = new Intent(context, MainActivity.class)
            .setAction(ACTION_RECORD)
            .setData(Uri.fromParts("water-sms-reminder", reminder, null))
            .putExtra(TOKEN, notificationToken(context))
            .putExtra(AMOUNT, amount)
            .putExtra(RECEIVED_AT, receivedAt)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent record = PendingIntent.getActivity(context, 0, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_ONE_SHOT);
        Notification.Builder notification = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, CHANNEL_ID)
            : new Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
                .setDefaults(Notification.DEFAULT_SOUND);
        try {
            manager(context).notify(reminder, REMINDER_ID, notification
                .setWhen(receivedAt)
                .setSmallIcon(R.drawable.ic_sms_reminder)
                .setContentTitle("有一笔支出待记账")
                .setContentText("点此确认金额并选择分类")
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setContentIntent(record)
                .build());
            return "posted";
        } catch (SecurityException ignored) {
            return "notificationPermission";
        }
    }

    static Bundle takeReminder(Context context, Intent intent) {
        if (!isEnabled(context) || intent == null || !ACTION_RECORD.equals(intent.getAction())) return null;
        String token = preferences(context).getString(TOKEN, "");
        String amount = intent.getStringExtra(AMOUNT);
        if (token.isEmpty() || !token.equals(intent.getStringExtra(TOKEN))
                || amount == null || !amount.matches("[0-9]{1,8}\\.[0-9]{2}")) return null;
        Bundle reminder = new Bundle();
        reminder.putString("amount", amount);
        reminder.putLong("receivedAt", intent.getLongExtra(RECEIVED_AT, 0L));
        intent.removeExtra(RECEIVED_AT);
        intent.removeExtra(TOKEN);
        intent.removeExtra(AMOUNT);
        return reminder;
    }

    static void setEnabled(Context context, boolean enabled) {
        SharedPreferences.Editor editor = preferences(context).edit().putBoolean(ENABLED, enabled);
        if (!enabled) editor.remove(TOKEN);
        editor.apply();
        if (enabled) createChannel(context);
        else {
            for (android.service.notification.StatusBarNotification notification : manager(context).getActiveNotifications()) {
                if (notification.getId() == REMINDER_ID && notification.getTag() != null
                        && notification.getTag().startsWith("sms-")) {
                    manager(context).cancel(notification.getTag(), REMINDER_ID);
                }
            }
        }
    }

    static boolean isEnabled(Context context) {
        return preferences(context).getBoolean(ENABLED, false);
    }

    static boolean hasSmsPermissions(Context context) {
        return context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
            && context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    static String status(Context context) {
        if (!isEnabled(context)) return "off";
        if (!hasSmsPermissions(context)) {
            return "smsPermission";
        }
        return notificationStatus(context);
    }

    static String notificationStatus(Context context) {
        if (!manager(context).areNotificationsEnabled()) return "notificationPermission";
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = manager(context).getNotificationChannel(CHANNEL_ID);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return "channelBlocked";
            }
        }
        return "on";
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            manager(context).createNotificationChannel(new NotificationChannel(
                CHANNEL_ID, "短信记账提醒", NotificationManager.IMPORTANCE_HIGH));
        }
    }

    private static String notificationToken(Context context) {
        SharedPreferences prefs = preferences(context);
        String token = prefs.getString(TOKEN, null);
        if (token != null) return token;
        token = UUID.randomUUID().toString();
        // Keep a pending notification valid even if Android restarts the app process.
        prefs.edit().putString(TOKEN, token).commit();
        return token;
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("sms_expense_reminders", Context.MODE_PRIVATE);
    }

    private static NotificationManager manager(Context context) {
        return context.getSystemService(NotificationManager.class);
    }
}
