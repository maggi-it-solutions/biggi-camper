package de.biggi.camper;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.view.WindowManager;
import android.webkit.*;
import java.io.IOException;
import java.util.UUID;

public class MainActivity extends Activity {
    static final String BASE = "https://app.biggi/";
    static final UUID SERVICE = UUID.fromString("b1661000-5c3a-4a7e-9d2b-0a1f6c2e7b10");
    static final UUID CTRL = UUID.fromString("b1661001-5c3a-4a7e-9d2b-0a1f6c2e7b10");
    static final UUID DATA = UUID.fromString("b1661002-5c3a-4a7e-9d2b-0a1f6c2e7b10");
    static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    WebView web;
    BluetoothAdapter bt;
    BluetoothLeScanner scanner;
    BluetoothDevice logger;
    BluetoothGatt gatt;
    boolean waitingForBond;
    long since;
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
                try { return new WebResourceResponse(type, "UTF-8", getAssets().open(name)); }
                catch (IOException e) { return null; }
            }
        });
        setContentView(web);
        web.loadUrl(BASE + "index.html");
        bt = ((BluetoothManager) getSystemService(BLUETOOTH_SERVICE)).getAdapter();
        registerReceiver(bondReceiver, new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED));
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, 1);
    }

    @Override protected void onResume() { super.onResume(); startScan(); }
    @Override protected void onPause() { stopScan(); super.onPause(); }
    @Override protected void onDestroy() { unregisterReceiver(bondReceiver); finishSync(null); super.onDestroy(); }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { startScan(); }

    void js(final String call) {
        handler.post(new Runnable() { public void run() { web.evaluateJavascript(call, null); } });
    }
    void status(String text) { js("app.status('" + text + "')"); }

    void startScan() {
        stopScan();
        if (bt == null || !bt.isEnabled()) { status("Bluetooth ist aus"); return; }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            status("Standortfreigabe fehlt"); return;
        }
        scanner = bt.getBluetoothLeScanner();
        if (scanner != null)
            scanner.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scanCb);
    }
    void stopScan() {
        if (scanner != null && bt.isEnabled()) scanner.stopScan(scanCb);
        scanner = null;
    }

    final ScanCallback scanCb = new ScanCallback() {
        @Override public void onScanResult(int type, ScanResult r) {
            ScanRecord rec = r.getScanRecord();
            if (rec == null) return;
            byte[] ruuvi = rec.getManufacturerSpecificData(0x0499);
            if (ruuvi != null) js("app.ruuvi('" + r.getDevice().getAddress() + "','" + hex(ruuvi) + "')");
            boolean isLogger = "BIGGI-GPS".equals(rec.getDeviceName())
                    || (rec.getServiceUuids() != null && rec.getServiceUuids().contains(new ParcelUuid(SERVICE)));
            if (isLogger) { logger = r.getDevice(); js("app.loggerSeen()"); }
        }
    };

    class Bridge {
        @JavascriptInterface public void sync(final String sinceText) {
            handler.post(new Runnable() { public void run() {
                if (gatt != null) return;
                if (logger == null) { status("Logger nicht in Reichweite"); js("app.syncDone(false)"); return; }
                since = Long.parseLong(sinceText);
                status("Verbinde mit Logger…");
                gatt = logger.connectGatt(MainActivity.this, false, gattCb, BluetoothDevice.TRANSPORT_LE);
                arm(30000);
            }});
        }
        @JavascriptInterface public void keepOn(final boolean on) {
            handler.post(new Runnable() { public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }});
        }
    }

    final Runnable timeout = new Runnable() { public void run() { finishSync("Abruf abgebrochen (Zeit abgelaufen)"); } };
    void arm(long ms) { handler.removeCallbacks(timeout); handler.postDelayed(timeout, ms); }

    void finishSync(String error) {
        handler.removeCallbacks(timeout);
        waitingForBond = false;
        if (gatt == null) return;
        gatt.disconnect();
        gatt.close();
        gatt = null;
        if (error != null) status(error);
        js("app.syncDone(" + (error == null) + ")");
    }

    void request() {
        BluetoothGattCharacteristic c = gatt.getService(SERVICE).getCharacteristic(CTRL);
        long s = since;
        c.setValue(new byte[]{(byte) s, (byte) (s >> 8), (byte) (s >> 16), (byte) (s >> 24)});
        status("Lade Fahrten…");
        gatt.writeCharacteristic(c);
        arm(30000);
    }

    final BroadcastReceiver bondReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            int s = i.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, -1);
            if (!waitingForBond || gatt == null) return;
            if (s == BluetoothDevice.BOND_BONDED) { waitingForBond = false; request(); }
            else if (s == BluetoothDevice.BOND_NONE) finishSync("Kopplung fehlgeschlagen (PIN prüfen)");
        }
    };

    // Callbacks laufen auf einem Bluetooth-Thread, deshalb alles auf den Handler
    final BluetoothGattCallback gattCb = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(final BluetoothGatt g, final int st, final int state) {
            handler.post(new Runnable() { public void run() {
                if (g != gatt) return;
                if (state == BluetoothProfile.STATE_CONNECTED && st == 0) g.requestMtu(247);
                else finishSync("Verbindung zum Logger verloren");
            }});
        }
        @Override public void onMtuChanged(final BluetoothGatt g, int mtu, int st) {
            handler.post(new Runnable() { public void run() { if (g == gatt) g.discoverServices(); }});
        }
        @Override public void onServicesDiscovered(final BluetoothGatt g, int st) {
            handler.post(new Runnable() { public void run() {
                if (g != gatt) return;
                BluetoothGattService svc = g.getService(SERVICE);
                if (svc == null) { finishSync("Logger-Dienst nicht gefunden"); return; }
                BluetoothGattCharacteristic data = svc.getCharacteristic(DATA);
                g.setCharacteristicNotification(data, true);
                BluetoothGattDescriptor d = data.getDescriptor(CCCD);
                d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                g.writeDescriptor(d);
            }});
        }
        @Override public void onDescriptorWrite(final BluetoothGatt g, BluetoothGattDescriptor d, int st) {
            handler.post(new Runnable() { public void run() {
                if (g != gatt) return;
                if (g.getDevice().getBondState() == BluetoothDevice.BOND_BONDED) request();
                else { waitingForBond = true; status("Bitte PIN eingeben"); arm(90000); g.getDevice().createBond(); }
            }});
        }
        @Override public void onCharacteristicWrite(final BluetoothGatt g, BluetoothGattCharacteristic c, final int st) {
            handler.post(new Runnable() { public void run() {
                if (g == gatt && st != 0) finishSync("Logger hat den Abruf abgelehnt (" + st + ")");
            }});
        }
        @Override public void onCharacteristicChanged(final BluetoothGatt g, BluetoothGattCharacteristic c) {
            final byte[] v = c.getValue().clone();
            handler.post(new Runnable() { public void run() {
                if (g != gatt) return;
                if (v.length == 1 && v[0] == (byte) 0xFF) finishSync(null);
                else { js("app.points('" + hex(v) + "')"); arm(30000); }
            }});
        }
    };

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }
}
