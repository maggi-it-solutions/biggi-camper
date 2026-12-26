package de.biggi.camper;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import java.io.*;

public class MainActivity extends Activity {
    static final String BASE = "https://app.biggi/";
    static final int CAMERA = 2, EXPORT = 3, IMPORT = 4, FOLDER = 5;

    WebView web;
    BluetoothAdapter bt;
    BluetoothLeScanner scanner;
    Locator locator;
    final Handler handler = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setGeolocationEnabled(true);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " BIGGI-Camper/1.0");
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                cb.invoke(origin, origin.startsWith("https://app.biggi"), false);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (!url.startsWith(BASE)) return null;
                String name = url.substring(BASE.length());
                String type = name.endsWith(".js") ? "application/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
                try {
                    if (name.matches("photos/" + Files.PHOTO))
                        return new WebResourceResponse("image/jpeg", null, new FileInputStream(new File(getFilesDir(), name)));
                    return new WebResourceResponse(type, "UTF-8", getAssets().open(name));
                }
                catch (IOException e) { return null; }
            }
        });
        setContentView(web);
        locator = new Locator(this, new Locator.Result() {
            @Override public void rough(Location l, long age) { js("app.roughly(" + l.getLatitude() + "," + l.getLongitude() + "," + Math.round(l.getAccuracy()) + "," + age + ")"); }
            @Override public void found(Location l) { js("app.located(" + l.getLatitude() + "," + l.getLongitude() + "," + Math.round(l.getAccuracy()) + ",'" + (LocationManager.GPS_PROVIDER.equals(l.getProvider()) ? "gps" : "netz") + "')"); }
            @Override public void failed(String reason) { js("app.locateFailed('" + reason + "')"); }
        });
        web.loadUrl(BASE + "index.html");
        bt = ((BluetoothManager) getSystemService(BLUETOOTH_SERVICE)).getAdapter();
        registerReceiver(btChanged, new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED));
        Recorder.schedule(this);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, 1);
    }

    /** Zurueck fuehrt erst zur Startseite, von dort aus der App. */
    @Override public void onBackPressed() {
        web.evaluateJavascript("app.back()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) { if (!"true".equals(handled)) finish(); }
        });
    }

    /** Vollbild ohne Android-Leisten; nach Tastatur, Dialog oder Kamera erneut setzen. */
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }
    @Override protected void onResume() { super.onResume(); Recorder.appOpen = true; startScan(); js("app.resumed()"); }
    @Override protected void onPause() { Recorder.appOpen = false; stopScan(); super.onPause(); }
    @Override protected void onDestroy() { locator.stop(); unregisterReceiver(btChanged); super.onDestroy(); }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { startScan(); }

    void js(final String call) {
        handler.post(new Runnable() { public void run() { web.evaluateJavascript(call, null); } });
    }
    final BroadcastReceiver btChanged = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { if (Recorder.appOpen) startScan(); }
    };
    boolean allowed() { return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED; }

    void startScan() {
        stopScan();
        if (bt == null || !bt.isEnabled() || !allowed()) return;    // Grund zeigt die Statusleiste
        scanner = bt.getBluetoothLeScanner();
        if (scanner != null)
            scanner.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scanCb);
        handler.postDelayed(rescan, 600000);
    }
    /** Neueres Android drosselt Suchen, die laenger als 30 Minuten laufen. */
    final Runnable rescan = new Runnable() { public void run() { startScan(); } };
    void stopScan() {
        handler.removeCallbacks(rescan);
        if (scanner != null && bt.isEnabled()) scanner.stopScan(scanCb);
        scanner = null;
    }

    final ScanCallback scanCb = new ScanCallback() {
        @Override public void onScanResult(int type, ScanResult r) {
            ScanRecord rec = r.getScanRecord();
            if (rec == null) return;
            byte[] ruuvi = rec.getManufacturerSpecificData(0x0499);
            byte[] victron = rec.getManufacturerSpecificData(0x02E1);
            if (victron != null && victron.length > 7 && victron[0] == 0x10 && victron[4] == 2)   // nur Batteriemonitore
                js("app.victron('" + r.getDevice().getAddress() + "','" + hex(victron) + "')");
            if (ruuvi != null) js("app.ruuvi('" + r.getDevice().getAddress() + "','" + hex(ruuvi) + "')");
            Recorder.store(MainActivity.this, r);
        }
    };

    class Bridge {
        @JavascriptInterface public String series(String mac, double from, double bucket, double offset) {
            return Store.get(MainActivity.this).series(mac, (long) from, (long) bucket, (long) offset);
        }
        @JavascriptInterface public String latest() { return Store.get(MainActivity.this).latest(); }
        /** Verlauf aus Version 1.8 uebernehmen. */
        @JavascriptInterface public void addReadings(String csv) {
            try { Store.get(MainActivity.this).merge(new StringReader(csv)); } catch (IOException e) { /* Text im Speicher */ }
        }
        @JavascriptInterface public void restoreReadings() {
            File f = Files.readings(MainActivity.this);
            if (!f.exists()) return;
            try (Reader in = new InputStreamReader(new FileInputStream(f), "UTF-8")) { Store.get(MainActivity.this).merge(in); }
            catch (IOException e) { message("Temperaturen konnten nicht gelesen werden"); }
            f.delete();
        }
        /** Was am Tablet eingeschaltet ist. */
        @JavascriptInterface public String sensors() {
            LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            boolean gps = lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
            return "{\"bt\":" + (bt != null && bt.isEnabled()) + ",\"perm\":" + allowed() + ",\"gps\":" + gps
                    + ",\"loc\":" + (gps || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) + "}";
        }
        @JavascriptInterface public String backupInfo() { return AutoBackup.info(MainActivity.this); }
        @JavascriptInterface public void chooseFolder() { open(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), FOLDER); }
        @JavascriptInterface public void autoBackup(final String json) {
            new Thread() { @Override public void run() { AutoBackup.run(MainActivity.this, json); js("app.backupDone()"); } }.start();
        }
        @JavascriptInterface public void takePhoto() {
            Intent i = new Intent("android.media.action.IMAGE_CAPTURE");
            i.putExtra("output", PhotoProvider.URI);
            i.setClipData(ClipData.newRawUri("", PhotoProvider.URI));
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            PhotoProvider.file(MainActivity.this).delete();
            open(i, CAMERA);
        }
        @JavascriptInterface public void deletePhoto(String name) {
            if (name.matches(Files.PHOTO)) new File(Files.photos(MainActivity.this), name).delete();
        }
        @JavascriptInterface public void exportBackup(String json, String fileName) {
            try { Files.write(exportFile(), json); }
            catch (IOException e) { message("Sicherung fehlgeschlagen"); return; }
            open(document(Intent.ACTION_CREATE_DOCUMENT).setType("application/zip").putExtra(Intent.EXTRA_TITLE, fileName), EXPORT);
        }
        @JavascriptInterface public void importBackup() {
            open(document(Intent.ACTION_OPEN_DOCUMENT).setType("*/*"), IMPORT);
        }
        /** Ergebnis abholen (Dateiname oder Sicherung). Bleibt liegen, falls Android die App waehrend der Kamera beendet hat. */
        @JavascriptInterface public String takePending(String kind) {
            File f = pendingFile(kind);
            if (!kind.matches("photo|import") || !f.exists()) return "";
            try (InputStream in = new FileInputStream(f)) { return Files.read(in); }
            catch (IOException e) { return ""; }
            finally { f.delete(); }
        }
        @JavascriptInterface public void locate() {
            handler.post(new Runnable() { public void run() { locator.start(); } });
        }
        /** Oeffnet Google Maps, ohne die App ersatzweise den Browser. */
        @JavascriptInterface public void openMaps(String app, String url) {
            if (!url.startsWith("https://www.google.com/maps/") || !(app.startsWith("geo:") || app.equals(url))) return;
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(app)).setPackage("com.google.android.apps.maps")); }
            catch (ActivityNotFoundException e) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                catch (ActivityNotFoundException e2) { message("Google Maps ist nicht installiert"); }
            }
        }
        /** Oeffnet die Webseite eines Platzes im Browser, nur http und https. */
        @JavascriptInterface public void openWeb(String url) {
            Uri u = Uri.parse(url);
            if (!("https".equals(u.getScheme()) || "http".equals(u.getScheme())) || u.getHost() == null) return;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
            catch (ActivityNotFoundException e) { message("Kein Browser installiert"); }
        }
        @JavascriptInterface public String battery() {
            Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int scale = i == null ? 0 : i.getIntExtra(BatteryManager.EXTRA_SCALE, 0);
            if (scale <= 0) return "";
            return i.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) * 100 / scale + (i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0 ? "+" : "");
        }
        @JavascriptInterface public void keepOn(final boolean on) {
            handler.post(new Runnable() { public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }});
        }
    }

    File pendingFile(String kind) { return new File(getFilesDir(), "pending-" + kind); }
    File exportFile() { return new File(getFilesDir(), "export.json"); }
    void message(String text) { js("app.message('" + text + "')"); }
    static Intent document(String action) { return new Intent(action).addCategory(Intent.CATEGORY_OPENABLE); }
    void open(Intent i, int code) {
        try { startActivityForResult(i, code); }
        catch (ActivityNotFoundException e) { message(code == CAMERA ? "Keine Kamera-App gefunden" : "Keine Datei-App gefunden"); }
    }

    @Override protected void onActivityResult(final int code, int result, Intent data) {
        if (result != RESULT_OK) return;
        final Uri uri = data == null ? null : data.getData();
        new Thread() { @Override public void run() {
            try {
                if (code == CAMERA) {
                    Files.write(pendingFile("photo"), Files.storePhoto(MainActivity.this));
                    js("app.pendingReady()");
                } else if (code == EXPORT && uri != null) {
                    try (InputStream in = new FileInputStream(exportFile())) { Files.exportZip(MainActivity.this, Files.read(in), uri); }
                    exportFile().delete();
                    message("Sicherung gespeichert");
                } else if (code == FOLDER && uri != null) {
                    AutoBackup.setFolder(MainActivity.this, uri);
                    js("app.backupNow()");
                } else if (code == IMPORT && uri != null) {
                    Files.write(pendingFile("import"), Files.importZip(MainActivity.this, uri));
                    js("app.pendingReady()");
                }
            } catch (Exception e) {
                message(code == CAMERA ? "Foto konnte nicht gespeichert werden" : code == EXPORT ? "Sicherung fehlgeschlagen" : code == FOLDER ? "Dieser Ordner geht nicht. Bitte einen anderen wählen"
                        : "Das ist keine lesbare BIGGI-Sicherung");
            }
        }}.start();
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }
}
