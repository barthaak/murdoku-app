package app.murdokuscanner;

import android.content.ContentValues;
import android.content.Intent;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // photos shared to the app (Google Photos: Share → Murdoku), until the page takes them
    private final ArrayList<Uri> shared = new ArrayList<>();

    private void keepShared(Intent intent) {
        if (intent == null || intent.getType() == null || !intent.getType().startsWith("image/")) return;
        synchronized (shared) {
            if (Intent.ACTION_SEND.equals(intent.getAction())) {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) shared.add(u);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) shared.addAll(list);
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        keepShared(intent);
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web != null) web.post(() -> web.evaluateJavascript("window.murdokuShared && window.murdokuShared()", null));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        keepShared(getIntent());

        // The back button goes back inside the app like the browser's back button (a puzzle -> home, the editor ->
        // the puzzle, a dialog closes, a selection ends); the app decides in window.murdokuBack() and only answers
        // "exit" on the home screen, where back leaves the app as usual.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() != null ? getBridge().getWebView() : null;
                if (web == null) { leave(this); return; }
                web.evaluateJavascript("(window.murdokuBack ? window.murdokuBack() : 'exit')", (answer) -> {
                    // no answer (page not loaded, script error): behave as usual
                    if (answer == null || answer.equals("null") || answer.contains("exit")) leave(this);
                });
            }
        });

        // Sharing files (photos, and the instruction as a text file) with a short text to another app, for scanning
        // through the Claude app: the WebView has no navigator.share. Straight to `pkg` when that app is installed,
        // else the usual share menu. window.MurdokuNative.share('[{"name":"a.jpg","base64":"..."}]', text, title, pkg)
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web != null) web.addJavascriptInterface(new Object() {
            // the shared photos as JSON [{ type, base64 }], once (then forgotten)
            @JavascriptInterface
            public String takeShared() {
                JSONArray out = new JSONArray();
                synchronized (shared) {
                    for (Uri u : shared) {
                        try (InputStream in = getContentResolver().openInputStream(u)) {
                            ByteArrayOutputStream buf = new ByteArrayOutputStream();
                            byte[] chunk = new byte[65536];
                            int n;
                            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                            String type = getContentResolver().getType(u);
                            out.put(new JSONObject().put("type", type != null ? type : "image/jpeg").put("base64", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP)));
                        } catch (Exception e) {
                            // unreadable: skip it
                        }
                    }
                    shared.clear();
                }
                return out.toString();
            }

            // saves files '[{"name":"a.json","type":"application/json","base64":"..."}]' in the Downloads folder (the
            // WebView can't download). Before Android 10 that needs a permission: false, and the page shares instead.
            @JavascriptInterface
            public boolean save(String filesJson) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
                ArrayList<Uri> made = new ArrayList<>();
                try {
                    JSONArray files = new JSONArray(filesJson);
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject f = files.getJSONObject(i);
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.MediaColumns.DISPLAY_NAME, new File(f.getString("name")).getName());
                        v.put(MediaStore.MediaColumns.MIME_TYPE, f.getString("type"));
                        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (u == null) throw new java.io.IOException("no file");
                        made.add(u);
                        try (OutputStream os = getContentResolver().openOutputStream(u)) { os.write(Base64.decode(f.getString("base64"), Base64.DEFAULT)); }
                    }
                    return true;
                } catch (Exception e) {
                    // nothing half saved
                    for (Uri u : made) { try { getContentResolver().delete(u, null, null); } catch (Exception gone) { /* already gone */ } }
                    return false;
                }
            }

            @JavascriptInterface
            public boolean share(String filesJson, String text, String title, String pkg) {
                try {
                    File dir = new File(getCacheDir(), "share");
                    dir.mkdirs();
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    ArrayList<Uri> uris = new ArrayList<>();
                    boolean allImages = true;
                    boolean anyImage = false;
                    JSONArray files = new JSONArray(filesJson);
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject f = files.getJSONObject(i);
                        String name = new File(f.getString("name")).getName();
                        if (name.endsWith(".jpg")) anyImage = true;
                        else allImages = false;
                        File out = new File(dir, name);
                        try (FileOutputStream os = new FileOutputStream(out)) { os.write(Base64.decode(f.getString("base64"), Base64.DEFAULT)); }
                        uris.add(FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", out));
                    }
                    Intent send = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                    // (a mix of photos and a text file: the receiving app reads each file's own type)
                    send.setType(allImages ? "image/jpeg" : anyImage ? "image/*" : "*/*");
                    if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                    else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                    if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (pkg != null && !pkg.isEmpty()) {
                        try {
                            startActivity(new Intent(send).setPackage(pkg));
                            return true;
                        } catch (android.content.ActivityNotFoundException e) {
                            // not installed: the share menu
                        }
                    }
                    startActivity(Intent.createChooser(send, title));
                    return true;
                } catch (Exception e) {
                    return false;
                }
            }
        }, "MurdokuNative");
    }

    // the usual back behaviour: leave the app
    private void leave(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        callback.setEnabled(true);
    }
}
