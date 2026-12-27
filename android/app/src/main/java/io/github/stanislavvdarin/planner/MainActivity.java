package io.github.stanislavvdarin.planner;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.IntentSender;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;

public class MainActivity extends Activity {
    private static final int RC_AUTH = 1, RC_PICK = 2, RC_SAVE = 3;
    private static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";

    private WebView web;
    private Site site;
    private int authId = -1;                       // какой запрос страницы ждёт окно Google
    private ValueCallback<Uri[]> picker;
    private Uri photo;
    private File toSave;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        site = new Site(this);
        if (state != null && state.getString("save") != null) toSave = new File(state.getString("save"));
        openWeb();
        site.updateInBackground();
    }

    private void openWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        web.addJavascriptInterface(new Bridge(), "PlanerApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return site.serve(r.getUrl()); }
            /* Внутри приложения открываются только страницы планера, всё остальное — в браузере */
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(Site.BASE)) return false;
                openOutside(r.getUrl());
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v, String url, String msg, JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setMessage(msg)
                        .setPositiveButton("Да", (d, w) -> r.confirm()).setNegativeButton("Отмена", (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) { pick(cb, p); return true; }
        });
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(Site.BASE);
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (toSave != null) out.putString("save", toSave.getPath());
    }

    @Override protected void onDestroy() {
        if (web != null) { ((ViewGroup) web.getParent()).removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        web.evaluateJavascript("!!(window.planerApp&&planerApp.back())", r -> {
            if ("true".equals(r)) return;
            if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true);
        });
    }

    private void openOutside(Uri u) {
        String s = u.getScheme();
        if (!"https".equals(s) && !"http".equals(s) && !"mailto".equals(s) && !"tel".equals(s)) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { say("Нечем открыть эту ссылку"); }
    }

    private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    private void answer(int id, boolean ok, String val) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("planerApp.done(" + id + "," + ok + "," + JSONObject.quote(val) + ")", null); });
    }

    /* ---------- вход в Google ---------- */
    private void token(int id, boolean ask) {
        AuthorizationRequest q = AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
        Identity.getAuthorizationClient(this).authorize(q).addOnSuccessListener(r -> {
            if (!r.hasResolution()) { give(id, r); return; }
            if (!ask || r.getPendingIntent() == null) { answer(id, false, "auth"); return; }
            if (authId >= 0) answer(authId, false, "auth");
            authId = id;
            try { startIntentSenderForResult(r.getPendingIntent().getIntentSender(), RC_AUTH, null, 0, 0, 0); }
            catch (IntentSender.SendIntentException e) { authId = -1; answer(id, false, "auth"); }
        }).addOnFailureListener(e -> answer(id, false, why(e)));
    }

    private void give(int id, AuthorizationResult r) {
        if (r.getAccessToken() == null) answer(id, false, "auth"); else answer(id, true, r.getAccessToken());
    }

    private static String why(Exception e) {
        int c = e instanceof ApiException ? ((ApiException) e).getStatusCode() : 0;
        if (c == CommonStatusCodes.NETWORK_ERROR) return "net";
        if (c == CommonStatusCodes.CANCELED) return "auth";
        if (c == CommonStatusCodes.DEVELOPER_ERROR) return "Google не узнал приложение (код 10): проверьте ключ Android в консоли Google";
        return "Вход в Google не удался (код " + c + ")";
    }

    /* ---------- выбор файлов и фото ---------- */
    private void pick(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (picker != null) picker.onReceiveValue(null);
        picker = cb; photo = null;
        boolean images = true, any = false;
        for (String t : p.getAcceptTypes()) { if (t.isEmpty()) continue; any = true; if (!t.startsWith("image/")) images = false; }
        images = images && any;
        Intent get = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(images ? "image/*" : "*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        Intent choose = Intent.createChooser(get, images ? "Картинка" : "Файл");
        if (images) {
            try {
                File f = new File(dir(), "photo-" + System.currentTimeMillis() + ".jpg");
                photo = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                cam.setClipData(ClipData.newRawUri("", photo));
                choose.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
            } catch (RuntimeException e) { photo = null; }
        }
        try { startActivityForResult(choose, RC_PICK); }
        catch (ActivityNotFoundException e) { picker = null; cb.onReceiveValue(null); say("Нечем выбрать файл"); }
    }

    private void picked(int code, Intent d) {
        if (picker == null) return;
        Uri[] out = null;
        if (code == RESULT_OK) {
            if (d != null && d.getClipData() != null && d.getClipData().getItemCount() > 0) {
                out = new Uri[d.getClipData().getItemCount()];
                for (int i = 0; i < out.length; i++) out[i] = d.getClipData().getItemAt(i).getUri();
            } else if (d != null && d.getData() != null) out = new Uri[]{d.getData()};
            else if (photo != null) out = new Uri[]{photo};
        }
        picker.onReceiveValue(out); picker = null; photo = null;
    }

    private File dir() { File d = new File(getCacheDir(), "share"); d.mkdirs(); return d; }

    /* ---------- файлы из страницы: сохранить или открыть ---------- */
    private void fileReady(File f, String mime, String how) {
        if ("save".equals(how)) {
            toSave = f;
            try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, f.getName()), RC_SAVE); }
            catch (ActivityNotFoundException e) { say("Нечем сохранить файл"); }
            return;
        }
        Uri u = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
        try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
        catch (ActivityNotFoundException e) { say("На телефоне нет приложения, которое открывает такие файлы"); }
    }

    private void saveTo(Uri to) {
        File f = toSave; toSave = null;
        if (f == null || to == null) return;
        new Thread(() -> {
            String t = "Файл сохранён";
            try (InputStream i = new FileInputStream(f); OutputStream o = getContentResolver().openOutputStream(to)) {
                byte[] b = new byte[65536];
                for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
            } catch (IOException | RuntimeException e) { t = "Не удалось сохранить файл"; }
            String m = t;
            runOnUiThread(() -> say(m));
        }).start();
    }

    @Override protected void onActivityResult(int rc, int code, Intent d) {
        super.onActivityResult(rc, code, d);
        if (rc == RC_PICK) picked(code, d);
        else if (rc == RC_SAVE) saveTo(code == RESULT_OK && d != null ? d.getData() : null);
        else if (rc == RC_AUTH && authId >= 0) {
            int id = authId; authId = -1;
            try { give(id, Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(d)); }
            catch (ApiException e) { answer(id, false, why(e)); }
        }
    }

    /** То, что видит страница как window.PlanerApp. Чужие страницы внутри приложения не открываются. */
    private final class Bridge {
        private FileOutputStream out;
        private File tmp;

        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }
        @JavascriptInterface public void token(int id, boolean ask) { runOnUiThread(() -> MainActivity.this.token(id, ask)); }
        /** Google отверг токен: убираем его из памяти системы, чтобы следующий был новым. */
        @JavascriptInterface public void dropToken(int id, String t) {
            new Thread(() -> {
                try { GoogleAuthUtil.clearToken(getApplicationContext(), t); } catch (Exception e) { /* следующий запрос покажет ошибку */ }
                answer(id, true, "");
            }).start();
        }
        @JavascriptInterface public void signOut() { runOnUiThread(() -> Identity.getSignInClient(MainActivity.this).signOut()); }
        @JavascriptInterface public void openUrl(String u) { runOnUiThread(() -> openOutside(Uri.parse(u))); }

        @JavascriptInterface public synchronized void fileBegin(String key) {
            try {
                if (out != null) out.close();
                File[] old = dir().listFiles();
                if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 86400000L) Site.delete(f);
                File d = new File(dir(), key + "-" + System.currentTimeMillis()); d.mkdirs();
                tmp = new File(d, "part"); out = new FileOutputStream(tmp);
            } catch (IOException e) { out = null; }
        }
        @JavascriptInterface public synchronized void fileChunk(String key, String b64) {
            try { if (out != null) out.write(Base64.decode(b64, Base64.DEFAULT)); } catch (IOException e) { out = null; }
        }
        @JavascriptInterface public synchronized void fileEnd(String key, String name, String mime, String how) {
            FileOutputStream o = out; out = null;
            try { if (o == null) throw new IOException(); o.close(); } catch (IOException e) { runOnUiThread(() -> say("Не хватило места для файла")); return; }
            String n = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").trim();
            File f = new File(tmp.getParentFile(), n.isEmpty() ? "Файл" : n.length() > 100 ? n.substring(n.length() - 100) : n);
            if (!tmp.renameTo(f)) f = tmp;
            File g = f;
            runOnUiThread(() -> fileReady(g, mime, how));
        }
    }
}
