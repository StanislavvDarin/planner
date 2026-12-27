package io.github.stanislavvdarin.planner;

import android.content.Context;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Файлы сайта на телефоне. Приложение всегда открывает их из своей памяти, поэтому работает без сети.
 * Когда сеть есть, тихо скачивает новую версию сайта целиком и включает её при следующем запуске.
 */
final class Site {
    static final String HOST = "stanislavvdarin.github.io", PATH = "/planner/", BASE = "https://" + HOST + PATH;
    private static final Pattern VERSION = Pattern.compile("'planner-v(\\d+)'");
    private static final Pattern ASSETS = Pattern.compile("ASSETS\\s*=\\s*\\[(.*?)\\]", Pattern.DOTALL);
    private static final Pattern NAME = Pattern.compile("'([A-Za-z0-9_][A-Za-z0-9._-]*)'");

    private final Context ctx;
    private final File www, next;
    private boolean useWww;

    Site(Context c) {
        ctx = c.getApplicationContext();
        www = new File(ctx.getFilesDir(), "www");
        next = new File(ctx.getFilesDir(), "www.next");
        // скачанная раньше версия готова целиком — включаем
        if (new File(next, "sw.js").exists()) { delete(www); if (!next.renameTo(www)) delete(next); }
        int inApk = version(readAsset("sw.js")), inWww = version(readFile(new File(www, "sw.js")));
        useWww = inWww > inApk;
        if (!useWww) delete(www);
    }

    /** Ответ на запрос страницы к своему сайту; null — это чужой адрес. */
    WebResourceResponse serve(android.net.Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        String p = u.getPath() == null ? "" : u.getPath();
        String n = p.startsWith(PATH) ? p.substring(PATH.length()) : "?";
        if (n.isEmpty()) n = "index.html";
        InputStream in = null;
        if (n.matches("[A-Za-z0-9_][A-Za-z0-9._-]*")) {
            try { in = useWww ? new FileInputStream(new File(www, n)) : ctx.getAssets().open("www/" + n); } catch (IOException e) { /* ниже 404 */ }
        }
        Map<String, String> h = new HashMap<>(Collections.singletonMap("Cache-Control", "no-store"));
        if (in == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
        return new WebResourceResponse(mime(n), mime(n).startsWith("image/") || n.endsWith(".woff") ? null : "utf-8", 200, "OK", h, in);
    }

    private static String mime(String n) {
        String e = n.substring(n.lastIndexOf('.') + 1);
        switch (e) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "woff": return "font/woff";
            case "webmanifest": return "application/manifest+json";
            default: return "application/octet-stream";
        }
    }

    void updateInBackground() { new Thread(this::update, "site-update").start(); }

    private synchronized void update() {
        File tmp = new File(ctx.getFilesDir(), "www.tmp");
        try {
            String sw = new String(get("sw.js"), "UTF-8");
            int have = Math.max(Math.max(version(readAsset("sw.js")), version(readFile(new File(www, "sw.js")))), version(readFile(new File(next, "sw.js"))));
            Matcher m = ASSETS.matcher(sw);
            if (version(sw) <= have || !m.find()) return;
            Set<String> names = new LinkedHashSet<>();
            Matcher f = NAME.matcher(m.group(1));
            while (f.find()) names.add(f.group(1));
            if (!names.contains("index.html") || !names.contains("app.js")) return;
            delete(tmp);
            if (!tmp.mkdirs()) return;
            for (String n : names) write(new File(tmp, n), get(n));
            write(new File(tmp, "sw.js"), sw.getBytes("UTF-8"));   // последним: его наличие значит «скачано всё»
            delete(next);
            if (!tmp.renameTo(next)) delete(tmp);
        } catch (IOException e) { delete(tmp); }                    // нет сети — попробуем в другой раз
    }

    private static byte[] get(String name) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + name + "?t=" + System.currentTimeMillis()).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException(name);
            byte[] b = all(c.getInputStream());
            if (b.length == 0) throw new IOException(name);
            return b;
        } finally { c.disconnect(); }
    }

    private static int version(String sw) { Matcher m = VERSION.matcher(sw); return m.find() ? Integer.parseInt(m.group(1)) : 0; }
    private String readAsset(String n) { try { return new String(all(ctx.getAssets().open("www/" + n)), "UTF-8"); } catch (IOException e) { return ""; } }
    private static String readFile(File f) { try { return new String(all(new FileInputStream(f)), "UTF-8"); } catch (IOException e) { return ""; } }

    static byte[] all(InputStream in) throws IOException {
        try (InputStream i = in; ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            byte[] b = new byte[16384];
            for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
            return o.toByteArray();
        }
    }
    private static void write(File f, byte[] b) throws IOException { try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); } }
    static void delete(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) delete(x);
        f.delete();
    }
}
