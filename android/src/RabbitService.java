package io.github.cyanlee1147.lobit.overlay;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public final class RabbitService extends Service {
    private static final String CHANNEL = "rabbit-overlay";
    private static final String STOP = "io.github.cyanlee1147.lobit.overlay.STOP";
    static boolean running;
    private WindowManager windows;
    private WindowManager.LayoutParams params;
    private LinearLayout root, card, results;
    private EditText search;
    private JSONArray entries = new JSONArray();
    private boolean expanded;
    private boolean touchingRabbit;
    private ImageView rabbitArt;
    private ObjectAnimator hop;
    private final Handler animationHandler = new Handler(Looper.getMainLooper());
    private final Runnable showFace = () -> resetRabbitArt();
    private final Runnable showFullRabbit = () -> playHops();
    private static final int RABBIT_WIDTH = 58;
    private static final int RABBIT_HEIGHT = 70;

    private SharedPreferences appearance;
    private boolean fullBody;
    private final SharedPreferences.OnSharedPreferenceChangeListener onAppearanceChanged = (prefs, key) -> {
        if (MainActivity.COLOR.equals(key)) updateRabbitArt();
    };

    @Override public void onCreate() {
        super.onCreate();
        appearance = getSharedPreferences(MainActivity.APPEARANCE, MODE_PRIVATE);
        appearance.registerOnSharedPreferenceChangeListener(onAppearanceChanged);
    }

    private void updateRabbitArt() {
        if (rabbitArt == null) return;
        int drawable;
        switch (appearance.getString(MainActivity.COLOR, "brown")) {
            case "white": drawable = fullBody ? R.drawable.lobit_rabbit_full_white : R.drawable.lobit_rabbit_white; break;
            case "gray": drawable = fullBody ? R.drawable.lobit_rabbit_full_gray : R.drawable.lobit_rabbit_gray; break;
            case "black": drawable = fullBody ? R.drawable.lobit_rabbit_full_black : R.drawable.lobit_rabbit_black; break;
            default: drawable = fullBody ? R.drawable.lobit_rabbit_full : R.drawable.lobit_rabbit;
        }
        rabbitArt.setImageResource(drawable);
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction()) || !Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification notification = notification();
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, notification);
            if (root == null) showRabbit();
        } catch (SecurityException | IllegalStateException | WindowManager.BadTokenException e) {
            Toast.makeText(this, "無法顯示兔兔，請確認浮窗權限。", Toast.LENGTH_LONG).show();
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private Notification notification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "浮動兔兔", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, RabbitService.class).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Lobit 浮動兔兔")
            .setContentText("點螢幕上的兔兔查詢照護知識")
            .setContentIntent(open).setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "停止浮動", stop).build()).build();
    }

    private void showRabbit() {
        windows = getSystemService(WindowManager.class);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.END);
        card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(13), dp(9), dp(13), dp(10));
        card.setBackground(surface(0xfffdf8ee, 0xffdcc8a6, 18));
        root.addView(card, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        createCard();
        card.setVisibility(View.GONE);

        FrameLayout rabbit = new FrameLayout(this);
        rabbitArt = new ImageView(this);
        updateRabbitArt();
        rabbitArt.setScaleType(ImageView.ScaleType.FIT_CENTER);
        FrameLayout.LayoutParams artSize = new FrameLayout.LayoutParams(dp(RABBIT_WIDTH), dp(RABBIT_WIDTH), Gravity.BOTTOM);
        rabbit.addView(rabbitArt, artSize);
        rabbit.setContentDescription("開啟或收起兔兔知識庫");
        rabbit.setClickable(true);
        rabbit.setFocusable(true);
        root.addView(rabbit, new LinearLayout.LayoutParams(dp(RABBIT_WIDTH), dp(RABBIT_HEIGHT)));
        rabbit.setOnClickListener(view -> setExpanded(!expanded));
        attachDrag(rabbit);

        params = new WindowManager.LayoutParams(dp(RABBIT_WIDTH), dp(RABBIT_HEIGHT),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, overlayFlags(false), PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.LEFT;
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        Rect area = screen();
        params.x = area.width() - params.width - dp(12);
        params.y = area.height() / 2;
        windows.addView(root, params);
        running = true;
        scheduleHop();
    }

    private void createCard() {
        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this);
        title.setText("兔兔知識庫");
        title.setTextSize(18);
        title.setTextColor(0xff493728);
        header.addView(title, new LinearLayout.LayoutParams(0, dp(42), 1));
        Button close = new Button(this);
        close.setText("收起");
        close.setOnClickListener(view -> setExpanded(false));
        header.addView(close);
        card.addView(header);
        search = new EditText(this);
        search.setSingleLine(true);
        search.setTextSize(16);
        search.setHint("搜尋：不吃、便盆、傷口");
        card.addView(search);
        ScrollView scroll = new ScrollView(this);
        results = new LinearLayout(this);
        results.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(results);
        card.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        Button website = new Button(this);
        website.setText("開啟 Lobit 網站");
        website.setOnClickListener(view -> openLink("https://cyanlee1147.github.io/Lobit/"));
        card.addView(website);

        try (InputStream input = getAssets().open("rabbit-knowledge.json"); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            for (int size; (size = input.read(buffer)) != -1;) data.write(buffer, 0, size);
            entries = new JSONObject(data.toString(StandardCharsets.UTF_8.name())).getJSONArray("entries");
        } catch (IOException | JSONException e) {
            Toast.makeText(this, "知識庫讀取失敗", Toast.LENGTH_SHORT).show();
        }
        search.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) { render(s.toString()); }
            @Override public void afterTextChanged(Editable text) {}
        });
        render("");
    }

    private void render(String query) {
        results.removeAllViews();
        String term = query.trim().toLowerCase(Locale.ROOT);
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            String question = entry.optString("question");
            String answer = entry.optString("answer");
            String keywords = question + " " + answer + " " + entry.optString("category") + " " + entry.optString("tags");
            if (!keywords.toLowerCase(Locale.ROOT).contains(term)) continue;
            TextView row = new TextView(this);
            row.setText(("urgent".equals(entry.optString("urgency")) ? "緊急就醫 · " : "") + question);
            row.setTextColor(0xff493728);
            row.setTextSize(15);
            row.setPadding(dp(8), dp(8), dp(8), dp(8));
            row.setBackground(surface(0xfff6ead7, 0xfff6ead7, 10));
            row.setClickable(true);
            row.setFocusable(true);
            LinearLayout.LayoutParams rowSize = new LinearLayout.LayoutParams(-1, -2);
            rowSize.bottomMargin = dp(4);
            results.addView(row, rowSize);
            LinearLayout detail = new LinearLayout(this);
            detail.setOrientation(LinearLayout.VERTICAL);
            detail.setVisibility(View.GONE);
            TextView content = new TextView(this);
            content.setText(answer);
            content.setTextColor(0xff493728);
            content.setPadding(dp(8), 0, dp(8), dp(4));
            detail.addView(content);
            Button source = new Button(this);
            source.setText("查看資料來源");
            source.setOnClickListener(view -> openLink(entry.optString("source_url")));
            detail.addView(source);
            results.addView(detail);
            row.setOnClickListener(view -> detail.setVisibility(detail.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
        }
        if (results.getChildCount() == 0) {
            TextView empty = new TextView(this);
            empty.setText(entries.length() == 0 ? "知識庫暫時無法讀取" : "找不到相符的問題");
            results.addView(empty);
        }
    }

    private void setExpanded(boolean open) {
        if (expanded == open || params == null) return;
        if (!open) getSystemService(InputMethodManager.class).hideSoftInputFromWindow(search.getWindowToken(), 0);
        search.clearFocus();
        int right = params.x + params.width;
        int bottom = params.y + params.height;
        expanded = open;
        resetRabbitArt();
        scheduleHop();
        card.setVisibility(open ? View.VISIBLE : View.GONE);
        root.setFocusableInTouchMode(open);
        if (open) root.requestFocus();
        adjustSize();
        params.x = right - params.width;
        params.y = bottom - params.height;
        params.flags = overlayFlags(open);
        position();
    }

    private int overlayFlags(boolean open) {
        return WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL |
            (open ? 0 : WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
    }

    private void attachDrag(View rabbit) {
        rabbit.setOnTouchListener(new View.OnTouchListener() {
            float x, y;
            int left, top;
            boolean dragged;
            @Override public boolean onTouch(View view, android.view.MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        touchingRabbit = true;
                        resetRabbitArt();
                        scheduleHop();
                        x = e.getRawX(); y = e.getRawY(); left = params.x; top = params.y; dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = Math.round(e.getRawX() - x), dy = Math.round(e.getRawY() - y);
                        dragged |= Math.hypot(dx, dy) >= ViewConfiguration.get(RabbitService.this).getScaledTouchSlop();
                        if (dragged) { params.x = left + dx; params.y = top + dy; position(); }
                        return true;
                    case MotionEvent.ACTION_UP:
                        touchingRabbit = false;
                        if (!dragged) view.performClick();
                        scheduleHop();
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        touchingRabbit = false;
                        scheduleHop();
                        return true;
                    default: return false;
                }
            }
        });
    }
    private void scheduleHop() {
        animationHandler.removeCallbacks(showFullRabbit);
        if (!expanded && !touchingRabbit && ValueAnimator.areAnimatorsEnabled()) {
            animationHandler.postDelayed(showFullRabbit, 18000);
        }
    }

    private void playHops() {
        if (expanded || touchingRabbit || !ValueAnimator.areAnimatorsEnabled()) return;
        fullBody = true;
        updateRabbitArt();
        hop = ObjectAnimator.ofFloat(rabbitArt, View.TRANSLATION_Y,
            0f, -dp(10), 0f, -dp(7), 0f);
        hop.setDuration(900);
        hop.start();
        animationHandler.postDelayed(showFace, 2400);
        scheduleHop();
    }

    private void resetRabbitArt() {
        animationHandler.removeCallbacks(showFace);
        if (hop != null) {
            hop.cancel();
            hop = null;
        }
        if (rabbitArt != null) {
            rabbitArt.setTranslationY(0);
            fullBody = false;
            updateRabbitArt();
        }
    }

    private Rect screen() {
        if (Build.VERSION.SDK_INT >= 30) return windows.getCurrentWindowMetrics().getBounds();
        android.util.DisplayMetrics metrics = new android.util.DisplayMetrics();
        windows.getDefaultDisplay().getMetrics(metrics);
        return new Rect(0, 0, metrics.widthPixels, metrics.heightPixels);
    }
    private void adjustSize() {
        Rect area = screen();
        params.width = Math.min(dp(expanded ? 330 : RABBIT_WIDTH), area.width());
        params.height = Math.min(dp(expanded ? 420 : RABBIT_HEIGHT), Math.max(dp(RABBIT_HEIGHT), area.height() - dp(68)));
    }
    private void position() {
        Rect area = screen();
        params.x = Math.max(0, Math.min(params.x, area.width() - params.width));
        params.y = Math.max(0, Math.min(params.y, area.height() - params.height - dp(26)));
        try { windows.updateViewLayout(root, params); }
        catch (IllegalArgumentException | SecurityException e) { stopSelf(); }
    }
    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (params != null) { adjustSize(); position(); }
    }
    @Override public void onDestroy() {
        running = false;
        appearance.unregisterOnSharedPreferenceChangeListener(onAppearanceChanged);
        animationHandler.removeCallbacks(showFullRabbit);
        resetRabbitArt();
        if (root != null && root.isAttachedToWindow()) windows.removeView(root);
        super.onDestroy();
    }
    private void openLink(String url) {
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "找不到可用的瀏覽器", Toast.LENGTH_SHORT).show(); }
    }
    private GradientDrawable surface(int fill, int stroke, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setStroke(dp(1), stroke);
        shape.setCornerRadius(dp(radius));
        return shape;
    }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
