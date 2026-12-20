package org.francestudent.chat;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "ReplyNotifications", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public final class ReplyNotificationsPlugin extends Plugin {
    private static final String CHANNEL = "assistant_replies";
    private static final String OPEN = "org.francestudent.chat.OPEN_REPLY";
    private static final int NOTICE = 147;
    private volatile boolean paused;
    private String pending;

    private boolean available() {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getContext().getSystemService(NotificationManager.class);
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    @PluginMethod public void configureNotifications(PluginCall call) {
        if (call.getBoolean("enabled", false) && Build.VERSION.SDK_INT >= 33 &&
                getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionResult");
        } else permissionResult(call);
    }

    @PermissionCallback private void permissionResult(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false) && available();
        if (!enabled) NotificationManagerCompat.from(getContext()).cancel(NOTICE);
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod public void complete(PluginCall call) {
        if (!paused || !available()) { call.resolve(); return; }
        try {
            Context context = getContext();
            if (Build.VERSION.SDK_INT >= 26) {
                context.getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "Réponses du chat", NotificationManager.IMPORTANCE_DEFAULT));
            }
            Intent intent = new Intent(context, MainActivity.class).setAction(OPEN)
                .putExtra("conversation", call.getString("id"))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent tap = PendingIntent.getActivity(context, NOTICE, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            NotificationManagerCompat.from(context).notify(NOTICE, new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_email)
                .setContentTitle("FranceStudent").setContentText("Ta réponse est prête.")
                .setContentIntent(tap).setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build());
            call.resolve();
        } catch (SecurityException error) { call.reject("Notifications non autorisées."); }
    }

    @Override protected void handleOnPause() { paused = true; }
    @Override protected void handleOnResume() { paused = false; }

    @Override protected synchronized void handleOnNewIntent(Intent intent) {
        if (!OPEN.equals(intent.getAction())) return;
        pending = intent.getStringExtra("conversation");
        intent.removeExtra("conversation");
        notifyListeners("openReply", new JSObject());
    }

    @PluginMethod public synchronized void consume(PluginCall call) {
        JSObject result = new JSObject();
        result.put("id", pending);
        pending = null;
        call.resolve(result);
    }
}
