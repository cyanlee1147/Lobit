package io.github.cyanlee1147.lobit.overlay;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    static final String APPEARANCE = "rabbit-appearance";
    static final String COLOR = "rabbit-color";
    private TextView status;
    private Button start;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setPadding(dp(24), dp(40), dp(24), dp(24));
        page.setBackgroundColor(Color.rgb(249, 243, 229));
        TextView title = new TextView(this);
        title.setText("🐇 樂兔 · 浮動兔兔");
        title.setTextSize(24);
        page.addView(title);
        status = new TextView(this);
        status.setPadding(0, dp(16), 0, dp(12));
        page.addView(status);
        start = new Button(this);
        start.setOnClickListener(view -> enableRabbit());
        page.addView(start);
        Button stop = new Button(this);
        stop.setText("停止浮動兔兔");
        stop.setOnClickListener(view -> {
            stopService(new Intent(this, RabbitService.class));
            updateStatus();
        });
        page.addView(stop);
        Button website = new Button(this);
        website.setText("開啟 Lobit 網站");
        website.setOnClickListener(view -> startActivity(new Intent(Intent.ACTION_VIEW,
            Uri.parse("https://cyanlee1147.github.io/Lobit/"))));
        page.addView(website);
        setContentView(page);
        if (state == null) applyWebColor(getIntent());
    }
    @Override public void onResume() {
        super.onResume();
        updateStatus();
    }
    @Override public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyWebColor(intent);
    }
    private void applyWebColor(Intent intent) {
        Uri uri = intent.getData();
        if (uri == null || !Intent.ACTION_VIEW.equals(intent.getAction()) ||
            !"lobit-rabbit".equals(uri.getScheme()) || !"appearance".equals(uri.getHost()) ||
            !"/color".equals(uri.getPath())) return;
        String color = uri.getQueryParameter("value");
        String label;
        if ("brown".equals(color)) label = "棕色";
        else if ("white".equals(color)) label = "白色";
        else if ("gray".equals(color)) label = "灰色";
        else if ("black".equals(color)) label = "黑色";
        else return;
        getSharedPreferences(APPEARANCE, MODE_PRIVATE).edit().putString(COLOR, color).apply();
        android.widget.Toast.makeText(this, "浮動兔兔已換成" + label, android.widget.Toast.LENGTH_SHORT).show();
        finish();
    }
    private void updateStatus() {
        boolean allowed = Settings.canDrawOverlays(this);
        start.setText(allowed ? "啟動浮動兔兔" : "開啟浮窗權限");
        status.setText(allowed ? (RabbitService.running ? "兔兔正在浮動。點兔兔可展開或收起知識庫。"
            : "按下方按鈕啟動，再切到其他 App 就能看到兔兔。") :
            "請先在 Android 設定允許樂兔「顯示在其他應用程式上層」，再回來啟動。");
    }
    private void enableRabbit() {
        if (!Settings.canDrawOverlays(this)) {
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())));
            } catch (android.content.ActivityNotFoundException e) {
                startActivity(new Intent(Settings.ACTION_SETTINGS));
            }
            return;
        }
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED &&
            !getPreferences(MODE_PRIVATE).getBoolean("notificationsAsked", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("notificationsAsked", true).apply();
            requestPermissions(new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            launchRabbit();
        }
    }
    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request == 1) launchRabbit();
    }
    private void launchRabbit() {
        try {
            startForegroundService(new Intent(this, RabbitService.class));
            status.setText("兔兔已啟動，可以切到其他 App。");
        } catch (IllegalStateException | SecurityException e) {
            status.setText("Android 目前無法啟動浮窗。請確認浮窗權限後再試。");
        }
    }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
