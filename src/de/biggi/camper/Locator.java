package de.biggi.camper;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.*;
import android.os.*;
import java.util.List;

/** Einmalige Standortsuche ueber alle eingeschalteten Quellen (GPS, WLAN/Mobilfunk). Nur auf dem Hauptthread benutzen. */
class Locator implements LocationListener {
    interface Result { void rough(Location l, long age); void found(Location l); void failed(String reason); }

    static final int GOOD_METERS = 100;
    static final long SETTLE_MS = 15000, TIMEOUT_MS = 90000, RECENT_MS = 120000;

    final Activity activity;
    final LocationManager lm;
    final Result result;
    final Handler handler = new Handler(Looper.getMainLooper());
    boolean running, gps;
    Location best, rough;                                // rough: neuester bekannter Standort, auch alt oder ungenau

    Locator(Activity a, Result r) {
        activity = a;
        result = r;
        lm = (LocationManager) a.getSystemService(Context.LOCATION_SERVICE);
    }

    void start() {
        if (running) { if (rough != null) result.rough(rough, age(rough)); return; }
        if (activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
            result.failed("BIGGI darf den Standort nicht nutzen. Bitte in den Android-Einstellungen erlauben.");
            return;
        }
        best = rough = null;
        settled = false;
        gps = false;
        List<String> sources = lm.getProviders(true);
        for (String p : sources) {
            try {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (rough == null || age(l) < age(rough))) rough = l;
            } catch (SecurityException | IllegalArgumentException e) { /* Quelle nicht erlaubt: naechste */ }
        }
        sources.remove(LocationManager.PASSIVE_PROVIDER);
        for (String p : sources) {
            try {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && age(l) < RECENT_MS) keep(l);
                lm.requestLocationUpdates(p, 0, 0, this, Looper.getMainLooper());
                running = true;
                gps |= p.equals(LocationManager.GPS_PROVIDER);
            } catch (SecurityException | IllegalArgumentException e) { /* Quelle nicht erlaubt: naechste */ }
        }
        if (!running) { result.failed("Der Standort ist auf dem Tablet ausgeschaltet."); return; }
        handler.postDelayed(settle, SETTLE_MS);
        handler.postDelayed(timeout, TIMEOUT_MS);
        if (rough != null) result.rough(rough, age(rough));
        check();
    }
    void stop() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        try { lm.removeUpdates(this); } catch (SecurityException e) { /* Freigabe wurde entzogen */ }
    }

    static long age(Location l) {                        // die Uhrzeit zaehlt mit, falls das Tablet inzwischen neu gestartet wurde
        return Math.max(0, Math.max((SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000, System.currentTimeMillis() - l.getTime()));
    }
    void keep(Location l) { if (best == null || l.getAccuracy() < best.getAccuracy()) best = l; }
    void check() { if (running && best != null && best.getAccuracy() <= GOOD_METERS) finish(); }
    void finish() { stop(); result.found(best); }

    boolean settled;
    final Runnable settle = new Runnable() { public void run() { settled = true; if (best != null) finish(); } };
    final Runnable timeout = new Runnable() { public void run() {
        stop();
        boolean hasGps = activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS);
        result.failed(!hasGps ? "Dieses Tablet hat kein GPS, und über WLAN kam kein Standort."
                : gps ? "Kein GPS-Empfang. Bitte draußen oder am Fenster versuchen." : "GPS ist ausgeschaltet, und über WLAN kam kein Standort.");
    } };

    @Override public void onLocationChanged(Location l) {
        if (!running) return;
        keep(l);
        rough = l;
        if (settled) finish(); else check();
        if (running) result.rough(l, 0);
    }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
}
