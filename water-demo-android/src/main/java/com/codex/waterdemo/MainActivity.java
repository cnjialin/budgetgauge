package com.codex.waterdemo;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.database.Cursor;
import android.net.Uri;
import android.graphics.Color;
import android.graphics.Rect;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.provider.Settings;
import android.provider.Telephony.Sms;
import android.text.TextUtils;
import android.view.Surface;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity implements SensorEventListener {
    private static final int REQUEST_SMS_PERMISSIONS = 43;
    private static final int REQUEST_REMINDER_NOTIFICATIONS = 44;
    private static final String[] SMS_PERMISSIONS = {
        Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS
    };
    private WebView web;
    private SensorManager sensors;
    private Sensor gravitySensor, skySensor, gameSensor;
    private boolean skyEnabled;
    private boolean skyRegistered, gravityRegistered;
    private volatile String latestSkyRotation = "";
    private android.location.LocationManager skyLocations;
    private android.location.LocationListener skyLocationListener;
    private final SkyHeading skyHeading = new SkyHeading();
    private final float[] sensorRotation = new float[9];
    private final float[] skyRotation = new float[9];
    private boolean enabled, resumed, ready, initialized;
    private long lastFrame;
    private boolean backPending;
    private float lastKeyboardFraction = -1f;
    private final float[] filtered = new float[3];
    private final ArrayList<Bundle> pendingSmsReminders = new ArrayList<>();
    private final ExecutorService smsReader = Executors.newSingleThreadExecutor();
    private int smsReadRequest;
    private CancellationSignal smsQuery;
    private volatile boolean smsRevocationPending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            ArrayList<Bundle> saved = state.getParcelableArrayList("pendingSmsReminders");
            if (saved != null) pendingSmsReminders.addAll(saved);
        } else {
            Bundle reminder = SmsReminderReceiver.takeReminder(this, getIntent());
            if (reminder != null) pendingSmsReminders.add(reminder);
        }
        sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
        gravitySensor = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY);
        if (gravitySensor == null) gravitySensor = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        gameSensor = sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
        skySensor = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (skySensor == null) skySensor = sensors.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new SensorBridge(), "WaterSensors");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // The sensor bridge is exposed only to the bundled page.
            }
            @Override public void onPageFinished(WebView view, String url) {
                ready = true;
                lastKeyboardFraction = -1f;
                reportKeyboardViewport();
                deliverSmsReminder();
            }
        });
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        setContentView(web);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::returnToHome);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            web.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                view.post(this::reportKeyboardViewport);
                return insets;
            });
        }
        web.getViewTreeObserver().addOnGlobalLayoutListener(this::reportKeyboardViewport);
        try (InputStream input = getAssets().open("index.html");
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int length;
            while ((length = input.read(buffer)) != -1) output.write(buffer, 0, length);
            web.loadDataWithBaseURL("https://water-demo.local/",
                new String(output.toByteArray(), StandardCharsets.UTF_8), "text/html", "UTF-8", null);
        } catch (Exception exception) {
            web.loadData("<p>Unable to load water demo.</p>", "text/html", "UTF-8");
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Bundle reminder = SmsReminderReceiver.takeReminder(this, intent);
        if (reminder != null) {
            pendingSmsReminders.add(reminder);
            deliverSmsReminder();
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putParcelableArrayList("pendingSmsReminders", new ArrayList<>(pendingSmsReminders));
    }

    private void deliverSmsReminder() {
        if (!ready || !resumed || pendingSmsReminders.isEmpty()) return;
        if (!SmsReminderReceiver.isEnabled(this)) {
            pendingSmsReminders.clear();
            return;
        }
        for (Bundle reminder : pendingSmsReminders) {
            String amount = reminder.getString("amount");
            long receivedAt = reminder.getLong("receivedAt");
            web.evaluateJavascript("window.waterOpenSmsExpense?.(" + JSONObject.quote(amount)
                + "," + receivedAt + ")", null);
        }
        pendingSmsReminders.clear();
    }

    private boolean hasAnySmsPermission() {
        return checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    // Also migrate users who disabled reminders before manual inbox access was gated.
    private void releaseSmsPermissionsIfOff() {
        if (SmsReminderReceiver.isEnabled(this) || !hasAnySmsPermission()) return;
        if (Build.VERSION.SDK_INT >= 33 && !smsRevocationPending) {
            try {
                revokeSelfPermissionsOnKill(java.util.Arrays.asList(SMS_PERMISSIONS));
                smsRevocationPending = true;
            } catch (SecurityException | IllegalArgumentException unavailable) {
                // Offer Android's permission settings if self-revocation is unavailable.
                smsRevocationPending = false;
            }
        }
    }

    private void updateSmsReminderStatus() {
        if (ready) web.evaluateJavascript("window.dispatchEvent(new Event('watersmsstatus'))", null);
    }

    private void sendExpenseSms(int request, String status, JSONArray rows) {
        if (ready && !isFinishing() && !isDestroyed()) {
            web.evaluateJavascript("window.waterExpenseSms?.(" + request + "," + JSONObject.quote(status)
                + "," + rows + ")", null);
        }
    }

    private void requestExpenseSms(int request, boolean list) {
        if (!SmsReminderReceiver.isEnabled(this)) {
            sendExpenseSms(request, "disabled", new JSONArray());
            return;
        }
        if (!resumed || smsReadRequest != 0) {
            sendExpenseSms(request, "busy", new JSONArray());
            return;
        }
        if (!SmsReminderReceiver.hasSmsPermissions(this)) {
            sendExpenseSms(request, "permission", new JSONArray());
            return;
        }
        SmsReminderRule rule = SmsReminderReceiver.getRule(this);
        if (rule == null) {
            sendExpenseSms(request, "invalidRule", new JSONArray());
            return;
        }
        smsReadRequest = request;
        final int limit = list ? 20 : 1;
        final CancellationSignal query = new CancellationSignal();
        smsQuery = query;
        smsReader.execute(() -> {
            if (query.isCanceled()) return;
            String placeholders = TextUtils.join(",", Collections.nCopies(rule.senders.size(), "?"));
            try (Cursor cursor = getContentResolver().query(Sms.Inbox.CONTENT_URI,
                    new String[]{Sms.ADDRESS, Sms.BODY, Sms.DATE}, Sms.ADDRESS + " IN (" + placeholders + ")",
                    rule.senders.toArray(new String[0]), Sms.DATE + " DESC, " + Sms._ID + " DESC", query)) {
                if (cursor == null) {
                    runOnUiThread(() -> { if (!query.isCanceled()) finishExpenseSms("failed"); });
                    return;
                }
                JSONArray rows = new JSONArray();
                while (rows.length() < limit && !query.isCanceled() && !Thread.currentThread().isInterrupted() && cursor.moveToNext()) {
                    String sender = cursor.getString(0);
                    String amount = rule.expenseAmount(sender, cursor.getString(1));
                    long received = cursor.getLong(2);
                    if (amount == null || received <= 0) continue;
                    // Never expose message bodies to the editor.
                    rows.put(new JSONObject().put("amount", amount).put("sender", sender).put("time", received));
                }
                runOnUiThread(() -> {
                    if (query.isCanceled()) return;
                    if (!SmsReminderReceiver.isEnabled(this)) {
                        finishExpenseSms("disabled");
                        return;
                    }
                    if (!SmsReminderReceiver.hasSmsPermissions(this)) {
                        finishExpenseSms("permission");
                        return;
                    }
                    sendExpenseSms(smsReadRequest, rows.length() == 0 ? "missing" : "ok", rows);
                    smsReadRequest = 0;
                });
            } catch (SecurityException denied) {
                runOnUiThread(() -> { if (!query.isCanceled()) finishExpenseSms("permission"); });
            } catch (JSONException | RuntimeException failed) {
                runOnUiThread(() -> { if (!query.isCanceled()) finishExpenseSms("failed"); });
            }
        });
    }

    private void finishExpenseSms(String status) {
        sendExpenseSms(smsReadRequest, status, new JSONArray());
        smsReadRequest = 0;
    }

    private void requestReminderNotifications() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_REMINDER_NOTIFICATIONS);
        }
    }

    private void openSmsSettings(String status) {
        Intent settings;
        if ("channelBlocked".equals(status) && Build.VERSION.SDK_INT >= 26) {
            settings = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, SmsReminderReceiver.CHANNEL_ID);
        } else if ("notificationPermission".equals(status) && Build.VERSION.SDK_INT >= 26) {
            settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        } else {
            settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getPackageName(), null));
        }
        startActivity(settings);
    }

    // Measure the keyboard without resizing the window or adding IME padding.
    // Send a fraction so the page can convert physical pixels to its CSS viewport.
    private void reportKeyboardViewport() {
        if (!ready || web.getHeight() <= 0) return;
        View root = web.getRootView();
        int[] rootLocation = new int[2], webLocation = new int[2];
        root.getLocationOnScreen(rootLocation);
        web.getLocationOnScreen(webLocation);
        float fraction = 1f;
        int keyboardTop = 0;
        boolean keyboardVisible = false;
        if (Build.VERSION.SDK_INT >= 30 && web.getRootWindowInsets() != null) {
            WindowInsets insets = web.getRootWindowInsets();
            keyboardVisible = insets.isVisible(WindowInsets.Type.ime());
            keyboardTop = rootLocation[1] + root.getHeight()
                    - insets.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            Rect visible = new Rect();
            root.getWindowVisibleDisplayFrame(visible);
            keyboardVisible = rootLocation[1] + root.getHeight() - visible.bottom
                    > 100 * getResources().getDisplayMetrics().density;
            keyboardTop = visible.bottom;
        }
        if (keyboardVisible) {
            int contentHeight = Math.max(1, web.getHeight() - web.getPaddingTop() - web.getPaddingBottom());
            fraction = Math.max(0f, Math.min(1f,
                    (keyboardTop - webLocation[1] - web.getPaddingTop()) / (float) contentHeight));
        }
        if (Math.abs(fraction - lastKeyboardFraction) < .001f) return;
        lastKeyboardFraction = fraction;
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('waterkeyboard',{detail:{visibleFraction:"
                + Float.toString(fraction) + "}}));", null);
    }

    public final class SensorBridge {
        @JavascriptInterface public void readExpenseSms(int request, boolean list) {
            if (request > 0) runOnUiThread(() -> requestExpenseSms(request, list));
        }

        @JavascriptInterface public String getSmsRule() {
            return SmsReminderReceiver.getRuleJson(MainActivity.this);
        }

        @JavascriptInterface public boolean saveSmsRule(String ruleJson) {
            return SmsReminderReceiver.saveRule(MainActivity.this, ruleJson);
        }

        @JavascriptInterface public String getSmsReminderStatus() {
            String status = SmsReminderReceiver.status(MainActivity.this);
            if ("off".equals(status) && hasAnySmsPermission()) {
                return smsRevocationPending ? "revoking" : "manualRevoke";
            }
            return status;
        }

        @JavascriptInterface public void setSmsReminderEnabled(boolean enabled) {
            runOnUiThread(() -> {
                if (enabled && (!resumed || (smsRevocationPending && hasAnySmsPermission()))) {
                    updateSmsReminderStatus();
                    return;
                }
                SmsReminderReceiver.setEnabled(MainActivity.this, enabled);
                if (!enabled) {
                    pendingSmsReminders.clear();
                    if (smsQuery != null) smsQuery.cancel();
                    if (smsReadRequest != 0) finishExpenseSms("disabled");
                    releaseSmsPermissionsIfOff();
                } else {
                    if (!SmsReminderReceiver.hasSmsPermissions(MainActivity.this)) {
                        requestPermissions(SMS_PERMISSIONS.clone(), REQUEST_SMS_PERMISSIONS);
                    } else requestReminderNotifications();
                }
                updateSmsReminderStatus();
            });
        }

        @JavascriptInterface public void openSmsReminderSettings() {
            runOnUiThread(() -> {
                if (resumed) openSmsSettings(SmsReminderReceiver.status(MainActivity.this));
            });
        }

        @JavascriptInterface public String getAppVersion() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (Exception exception) { return "2.1.1"; }
        }
        @JavascriptInterface public boolean openReleaseUrl(String url) {
            Uri uri = Uri.parse(url);
            if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost())
                    || uri.getUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)
                    || uri.getPath() == null || !(uri.getPath().equals("/cnjialin/budgetgauge/releases")
                    || uri.getPath().startsWith("/cnjialin/budgetgauge/releases/"))) return false;
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            runOnUiThread(() -> {
                try { startActivity(intent); }
                catch (ActivityNotFoundException exception) {
                    android.widget.Toast.makeText(MainActivity.this, "请安装浏览器后重试", android.widget.Toast.LENGTH_SHORT).show();
                }
            });
            return true;
        }
        @JavascriptInterface public void checkLatestRelease(String requestId) {
            if (requestId == null || !requestId.matches("[0-9]+")) return;
            new Thread(() -> {
                JSONObject result = new JSONObject();
                try {
                    result.put("requestId", requestId);
                    String[] urls = {
                        "https://api.github.com/repos/cnjialin/budgetgauge/releases/latest",
                        "https://raw.githubusercontent.com/cnjialin/budgetgauge/main/public/water-release.json"
                    };
                    Exception lastError = null;
                    for (String url : urls) {
                        try { result.put("release", new JSONObject(readRelease(url))); break; }
                        catch (Exception exception) { lastError = exception; }
                    }
                    if (!result.has("release")) {
                        String reason = lastError instanceof java.net.SocketTimeoutException ? "连接超时"
                            : lastError instanceof java.net.UnknownHostException ? "无法解析 GitHub 地址"
                            : lastError instanceof javax.net.ssl.SSLException ? "安全连接失败"
                            : lastError == null ? "网络不可用" : lastError.getMessage();
                        result.put("error", reason);
                    }
                } catch (Exception ignored) { return; }
                String payload = JSONObject.quote(result.toString());
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) web.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('waterrelease',{detail:JSON.parse(" + payload + ")}));", null);
                });
            }, "water-release-check").start();
        }
        @JavascriptInterface public String getSkyRotation() { return latestSkyRotation; }
        @JavascriptInterface public boolean isSkyAvailable() { return skySensor != null; }
        @JavascriptInterface public void setSkyEnabled(boolean value) {
            runOnUiThread(() -> { skyEnabled = value; if (!value) stopSkyLocation(); updateSensors(); });
        }
        @JavascriptInterface public float getSkyDeclination(double latitude, double longitude) {
            return new android.hardware.GeomagneticField((float) latitude, (float) longitude, 0f, System.currentTimeMillis()).getDeclination();
        }
        @JavascriptInterface public void requestSkyLocation() { runOnUiThread(() -> {
            if (!skyEnabled || !resumed) return;
            if (checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION}, 42);
            } else locateSky();
        }); }
        @JavascriptInterface public boolean isAvailable() { return gravitySensor != null; }
        @JavascriptInterface public void setEnabled(boolean value) {
            runOnUiThread(() -> {
                enabled = value;
                updateSensors();
            });
        }
    }

    private String readRelease(String url) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(8000);
        connection.setRequestProperty("User-Agent", "Water-Android");
        connection.setRequestProperty("Accept", "application/json");
        try {
            int code = connection.getResponseCode();
            if (code != 200) throw new java.io.IOException(code == 403 || code == 429
                ? "GitHub 请求受限" : "服务器响应 " + code);
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                    if (output.size() > 1048576) throw new java.io.IOException("版本数据过大");
                }
                return new String(output.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally { connection.disconnect(); }
    }

    @Override public void onBackPressed() { returnToHome(); }

    private void returnToHome() {
        if (backPending) return;
        if (!ready) { moveTaskToBack(true); return; }
        backPending = true;
        web.evaluateJavascript("Boolean(window.waterBack && window.waterBack())", result -> {
            backPending = false;
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }

    private void updateSensors() {
        boolean wantSky = skyEnabled && resumed && skySensor != null;
        if (wantSky != skyRegistered) {
            skyHeading.reset();
            if (wantSky) {
                skyRegistered = sensors.registerListener(this, skySensor, 10000);
                if (skyRegistered && gameSensor != null) sensors.registerListener(this, gameSensor, 10000);
            } else {
                sensors.unregisterListener(this, skySensor);
                if (gameSensor != null) sensors.unregisterListener(this, gameSensor);
                skyRegistered = false;
                latestSkyRotation = "";
            }
        }
        boolean wantGravity = enabled && resumed && gravitySensor != null;
        if (wantGravity != gravityRegistered) {
            initialized = false;
            lastFrame = 0;
            if (wantGravity) gravityRegistered = sensors.registerListener(this, gravitySensor, SensorManager.SENSOR_DELAY_GAME);
            else { sensors.unregisterListener(this, gravitySensor); gravityRegistered = false; }
        }
    }

    @Override public void onSensorChanged(SensorEvent event) {
        if (!ready || !resumed) return;
        if (event.sensor == skySensor || event.sensor == gameSensor) {
            if (!skyEnabled) return;
            SensorManager.getRotationMatrixFromVector(sensorRotation, event.values);
            if (!skyHeading.update(event.sensor == gameSensor, event.timestamp, sensorRotation,
                    event.accuracy != SensorManager.SENSOR_STATUS_UNRELIABLE, skyRotation)) return;
            // The JS draw frame pulls this latest snapshot. No queued WebView messages.
            StringBuilder data = new StringBuilder("[");
            for (int i = 0; i < 9; i++) { if (i > 0) data.append(','); data.append(Float.toString(skyRotation[i])); }
            latestSkyRotation = data.append(']').toString();
            return;
        }
        if (!enabled) return;
        for (int i = 0; i < 3; i++) {
            float alpha = event.sensor.getType() == Sensor.TYPE_ACCELEROMETER && initialized ? .12f : 1f;
            filtered[i] += alpha * (event.values[i] - filtered[i]);
        }
        initialized = true;
        if (event.timestamp - lastFrame < 32_000_000L) return;
        lastFrame = event.timestamp;
        // Android reports support acceleration, opposite physical gravity.
        // Natural screen coordinates: x right, y down.
        float x = -filtered[0] / SensorManager.GRAVITY_EARTH;
        float y = filtered[1] / SensorManager.GRAVITY_EARTH;
        float sx = x, sy = y;
        int rotation = getWindowManager().getDefaultDisplay().getRotation();
        if (rotation == Surface.ROTATION_90) { sx = y; sy = -x; }
        else if (rotation == Surface.ROTATION_180) { sx = -x; sy = -y; }
        else if (rotation == Surface.ROTATION_270) { sx = -y; sy = x; }
        if (!Float.isFinite(sx) || !Float.isFinite(sy)) return;
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('watergravity',{detail:{x:"
            + Float.toString(sx) + ",y:" + Float.toString(sy) + "}}));", null);
    }

    private void stopSkyLocation() {
        if (skyLocations != null && skyLocationListener != null) skyLocations.removeUpdates(skyLocationListener);
        skyLocationListener = null;
    }
    private void skyLocationError() {
        if (ready && skyEnabled && resumed) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('waterskylocation',{detail:{error:true}}));", null);
    }
    private void locateSky() {
        if (!skyEnabled || !resumed) return;
        stopSkyLocation();
        skyLocations = (android.location.LocationManager) getSystemService(LOCATION_SERVICE);
        try {
            String provider = skyLocations.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER)
                ? android.location.LocationManager.NETWORK_PROVIDER : android.location.LocationManager.GPS_PROVIDER;
            if (!skyLocations.isProviderEnabled(provider)) { skyLocationError(); return; }
            skyLocationListener = new android.location.LocationListener() {
                @Override public void onLocationChanged(android.location.Location location) {
                    if (skyEnabled && resumed && ready) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('waterskylocation',{detail:{lat:"
                        + location.getLatitude() + ",lon:" + location.getLongitude() + "}}));", null);
                    stopSkyLocation();
                }
                @Override public void onProviderDisabled(String provider) { stopSkyLocation(); skyLocationError(); }
                @Override public void onProviderEnabled(String provider) {}
                @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            };
            skyLocations.requestLocationUpdates(provider, 1000, 0, skyLocationListener);
            final android.location.LocationListener request = skyLocationListener;
            web.postDelayed(() -> { if (skyLocationListener == request) { stopSkyLocation(); skyLocationError(); } }, 15000);
        } catch (Exception exception) { stopSkyLocation(); skyLocationError(); }
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == 42) {
            if (results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) locateSky();
            else skyLocationError();
        }
        if (code == REQUEST_SMS_PERMISSIONS) {
            releaseSmsPermissionsIfOff();
            if (SmsReminderReceiver.isEnabled(this) && SmsReminderReceiver.hasSmsPermissions(this)) {
                requestReminderNotifications();
            }
        }
        if (code == REQUEST_SMS_PERMISSIONS || code == REQUEST_REMINDER_NOTIFICATIONS) updateSmsReminderStatus();
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        releaseSmsPermissionsIfOff();
        web.onResume();
        deliverSmsReminder();
        updateSmsReminderStatus();
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('waterforeground',{detail:{active:true}}));", null);
        updateSensors();
    }
    @Override protected void onPause() {
        resumed = false;
        stopSkyLocation();
        updateSensors();
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('waterforeground',{detail:{active:false}}));", null);
        web.onPause();
        super.onPause();
    }
    @Override protected void onDestroy() {
        if (smsQuery != null) smsQuery.cancel();
        smsReader.shutdownNow();
        stopSkyLocation();
        sensors.unregisterListener(this);
        web.removeJavascriptInterface("WaterSensors");
        web.destroy();
        super.onDestroy();
    }
}
