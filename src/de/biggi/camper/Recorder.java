package de.biggi.camper;

import android.Manifest;
import android.app.*;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import java.util.Collections;

/** Misst bei geschlossener App alle 15 Minuten kurz. Startet nach Neustart und Update von selbst wieder. */
public class Recorder extends BroadcastReceiver {
    static final long EVERY_MS = 900000, SCAN_MS = 12000;
    static volatile boolean appOpen;                    // dann misst die App selbst laufend

    static void schedule(Context c) {
        PendingIntent p = PendingIntent.getBroadcast(c, 0, new Intent(c, Recorder.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE))
                .setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + EVERY_MS, p);
    }

    @Override public void onReceive(Context context, Intent i) {
        final Context c = context.getApplicationContext();
        schedule(c);
        final BluetoothAdapter bt = ((BluetoothManager) c.getSystemService(Context.BLUETOOTH_SERVICE)).getAdapter();
        if (appOpen || bt == null || !bt.isEnabled()
                || c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return;
        final BluetoothLeScanner scanner = bt.getBluetoothLeScanner();
        if (scanner == null) return;
        final ScanCallback cb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) { store(c, r); }
        };
        // Mit Filter, sonst pausiert neueres Android die Suche bei dunklem Bildschirm
        ScanFilter only = new ScanFilter.Builder().setManufacturerData(Ruuvi.MAKER, new byte[]{5}).build();
        scanner.startScan(Collections.singletonList(only), new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb);
        final PowerManager.WakeLock awake = ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "biggi:messung");
        awake.acquire(SCAN_MS + 5000);
        final PendingResult pending = goAsync();
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() { public void run() {
            if (bt.isEnabled()) scanner.stopScan(cb);
            if (awake.isHeld()) awake.release();
            if (pending != null) pending.finish();
        } }, SCAN_MS);
    }

    static void store(Context c, ScanResult r) {
        double[] v = r.getScanRecord() == null ? null : Ruuvi.parse(r.getScanRecord().getManufacturerSpecificData(Ruuvi.MAKER));
        if (v != null) Store.get(c).add(r.getDevice().getAddress(), System.currentTimeMillis(), v[0], v[1]);
    }
}
