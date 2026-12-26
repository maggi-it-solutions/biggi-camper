package de.biggi.camper;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.*;
import java.io.*;
import java.util.*;

/** Temperaturen dauerhaft in SQLite: hoechstens ein Wert je Sensor und fuenf Minuten. */
class Store extends SQLiteOpenHelper {
    static final long STEP = 300000;
    static Store instance;
    final Map<String, Long> last = new HashMap<>();

    static synchronized Store get(Context c) {
        if (instance == null) instance = new Store(c.getApplicationContext());
        return instance;
    }
    Store(Context c) { super(c, "werte.db", null, 1); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE readings(mac TEXT NOT NULL, t INTEGER NOT NULL, temp REAL NOT NULL, hum REAL, PRIMARY KEY(mac, t)) WITHOUT ROWID");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) { }

    synchronized void add(String mac, long now, double temp, double hum) {
        long t = now / STEP * STEP;
        Long l = last.get(mac);
        if (l != null && l == t) return;
        insert(getWritableDatabase(), mac, t, temp, hum);
        last.put(mac, t);
    }
    static void insert(SQLiteDatabase db, String mac, long t, double temp, double hum) {
        db.execSQL("INSERT OR IGNORE INTO readings VALUES(?,?,?,?)", new Object[]{mac, t, temp, Double.isNaN(hum) ? null : hum});
    }

    /** JSON [[t, Mittel, Min, Max, Feuchte], ...], zusammengefasst je bucket ms; offset = Zeitzone in ms fuer Tageswerte. */
    String series(String mac, long from, long bucket, long offset) {
        long b = Math.max(STEP, bucket);
        StringBuilder s = new StringBuilder("[");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT (t+" + offset + ")/" + b + "*" + b + "-" + offset + " AS g, avg(temp), min(temp), max(temp), avg(hum)"
                + " FROM readings WHERE mac=? AND t>=" + from + " GROUP BY g ORDER BY g", new String[]{mac})) {
            while (c.moveToNext())
                s.append(s.length() > 1 ? "," : "").append('[').append(c.getLong(0)).append(',').append(round(c.getDouble(1))).append(',')
                        .append(round(c.getDouble(2))).append(',').append(round(c.getDouble(3))).append(',').append(c.isNull(4) ? "null" : round(c.getDouble(4))).append(']');
        }
        return s.append(']').toString();
    }
    static String round(double d) { return String.valueOf(Math.round(d * 100) / 100.0); }

    /** JSON { mac: [t, Temperatur, Feuchte] } mit dem letzten Wert je Sensor. */
    String latest() {
        StringBuilder s = new StringBuilder("{");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT r.mac, r.t, r.temp, r.hum FROM readings r JOIN (SELECT mac, max(t) AS x FROM readings GROUP BY mac) m ON m.mac=r.mac AND m.x=r.t", null)) {
            while (c.moveToNext())
                s.append(s.length() > 1 ? "," : "").append('"').append(c.getString(0)).append("\":[").append(c.getLong(1)).append(',')
                        .append(c.getDouble(2)).append(',').append(c.isNull(3) ? "null" : c.getString(3)).append(']');
        }
        return s.append('}').toString();
    }

    /** Eine Zeile je Wert: mac;t;temp;hum */
    void write(OutputStream out) throws IOException {
        Writer w = new OutputStreamWriter(out, "UTF-8");
        try (Cursor c = getReadableDatabase().rawQuery("SELECT mac, t, temp, hum FROM readings", null)) {
            while (c.moveToNext())
                w.write(c.getString(0) + ';' + c.getLong(1) + ';' + c.getDouble(2) + ';' + (c.isNull(3) ? "" : c.getDouble(3)) + '\n');
        }
        w.flush();                                      // out bleibt offen (ZIP)
    }
    /** Ergaenzt Werte, vorhandene bleiben. Unlesbare Zeilen werden uebersprungen. */
    void merge(Reader in) throws IOException {
        SQLiteDatabase db = getWritableDatabase();
        BufferedReader r = new BufferedReader(in);
        db.beginTransaction();
        try {
            for (String line; (line = r.readLine()) != null; ) {
                String[] p = line.split(";", -1);
                if (p.length != 4 || !p[0].matches("([0-9A-F]{2}:){5}[0-9A-F]{2}")) continue;
                try { insert(db, p[0], Long.parseLong(p[1]) / STEP * STEP, Double.parseDouble(p[2]), p[3].isEmpty() ? Double.NaN : Double.parseDouble(p[3])); }
                catch (NumberFormatException e) { /* naechste Zeile */ }
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
}
