package de.biggi.camper;

import android.content.Context;
import android.graphics.*;
import android.media.ExifInterface;
import android.net.Uri;
import java.io.*;
import java.util.zip.*;

/** Fotos verkleinern und Sicherung als ZIP schreiben und lesen. */
class Files {
    static final String PHOTO = "[a-z0-9]+\\.jpg";
    static final int MAX = 1600;

    static File photos(Context c) {
        File d = new File(c.getFilesDir(), "photos");
        d.mkdirs();
        return d;
    }

    /** Kamerabild drehen, verkleinern, ablegen. Liefert den Dateinamen. */
    static String storePhoto(Context c) throws IOException {
        File src = PhotoProvider.file(c);
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(src.getPath(), o);
        int size = Math.max(o.outWidth, o.outHeight);
        o.inJustDecodeBounds = false;
        for (o.inSampleSize = 1; size / (o.inSampleSize * 2) >= MAX; ) o.inSampleSize *= 2;
        Bitmap b = BitmapFactory.decodeFile(src.getPath(), o);
        if (b == null) throw new IOException("Bild nicht lesbar");
        int e = new ExifInterface(src.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
        Matrix m = new Matrix();
        float f = Math.min(1f, (float) MAX / Math.max(b.getWidth(), b.getHeight()));
        m.postScale(f, f);
        m.postRotate(e == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : e == ExifInterface.ORIENTATION_ROTATE_180 ? 180
                : e == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0);
        b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        String name = "p" + System.currentTimeMillis() + ".jpg";
        try (OutputStream out = new FileOutputStream(new File(photos(c), name))) {
            if (!b.compress(Bitmap.CompressFormat.JPEG, 85, out)) throw new IOException("Speichern fehlgeschlagen");
        }
        src.delete();
        return name;
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[65536];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
    }
    static void write(File f, String text) throws IOException {
        try (OutputStream out = new FileOutputStream(f)) { out.write(text.getBytes("UTF-8")); }
    }
    static String read(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        copy(in, b);
        return b.toString("UTF-8");
    }

    static void exportZip(Context c, String json, Uri target) throws IOException {
        try (ZipOutputStream zip = new ZipOutputStream(c.getContentResolver().openOutputStream(target, "w"))) {
            zip.putNextEntry(new ZipEntry("tagebuch.json"));
            zip.write(json.getBytes("UTF-8"));
            zip.putNextEntry(new ZipEntry("temperaturen.csv"));
            Store.get(c).write(zip);
            for (File f : photos(c).listFiles()) {
                if (!json.contains("\"" + f.getName() + "\"")) continue;     // nur Fotos aus dem Tagebuch
                zip.putNextEntry(new ZipEntry("photos/" + f.getName()));
                try (InputStream in = new FileInputStream(f)) { copy(in, zip); }
            }
        }
    }

    /** Temperaturen aus einer gelesenen Sicherung, bis das Einspielen bestaetigt ist. */
    static File readings(Context c) { return new File(c.getFilesDir(), "restore.csv"); }

    /** Legt Fotos und Temperaturen ab und liefert tagebuch.json. */
    static String importZip(Context c, Uri source) throws IOException {
        String json = null;
        readings(c).delete();
        try (ZipInputStream zip = new ZipInputStream(c.getContentResolver().openInputStream(source))) {
            for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
                String n = e.getName();
                if (n.equals("tagebuch.json")) json = read(zip);
                else if (n.equals("temperaturen.csv")) {
                    try (OutputStream out = new FileOutputStream(readings(c))) { copy(zip, out); }
                } else if (n.matches("photos/" + PHOTO) && json != null) {
                    try (OutputStream out = new FileOutputStream(new File(photos(c), n.substring(7)))) { copy(zip, out); }
                }
            }
        }
        if (json == null) throw new IOException("Keine BIGGI-Sicherung");
        return json;
    }
}
