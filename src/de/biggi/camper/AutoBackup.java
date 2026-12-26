package de.biggi.camper;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

/** Sicherung in einen einmal gewaehlten Ordner. Loescht nur eigene, aeltere automatische Sicherungen. */
class AutoBackup {
    static final String NAME = "BIGGI-Auto-\\d{4}-\\d{2}-\\d{2}-\\d{4}\\.zip";
    static final int KEEP_NEWEST = 7, KEEP_MONTHS = 3;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("backup", 0); }

    static void setFolder(Context c, Uri tree) {
        c.getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        prefs(c).edit().putString("folder", tree.toString()).remove("at").remove("error").apply();
    }

    static synchronized void run(Context c, String json) {
        String folder = prefs(c).getString("folder", null);
        if (folder == null) return;
        ContentResolver r = c.getContentResolver();
        Uri tree = Uri.parse(folder), file = null;
        try {
            Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            file = DocumentsContract.createDocument(r, dir, "application/zip", "BIGGI-Auto-" + new SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(new Date()) + ".zip");
            if (file == null) throw new IOException("Datei nicht angelegt");
            Files.exportZip(c, json, file);
            prefs(c).edit().putLong("at", System.currentTimeMillis()).remove("error").apply();
        } catch (Exception e) {                         // Ordner weg, Karte entfernt, Speicher voll
            if (file != null) try { DocumentsContract.deleteDocument(r, file); } catch (Exception e2) { /* Karte weg */ }
            prefs(c).edit().putBoolean("error", true).apply();
            return;
        }
        try { prune(r, tree); } catch (Exception e) { /* Aufraeumen beim naechsten Mal */ }
    }

    static void prune(ContentResolver r, Uri tree) throws IOException {
        Map<String, String> ids = new HashMap<>();
        Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor q = r.query(list, new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            while (q != null && q.moveToNext()) if (q.getString(1) != null && q.getString(1).matches(NAME)) ids.put(q.getString(1), q.getString(0));
        }
        for (String n : outdated(ids.keySet())) DocumentsContract.deleteDocument(r, DocumentsContract.buildDocumentUriUsingTree(tree, ids.get(n)));
    }

    /** Es bleiben die 7 neuesten und je eine der 3 Monate davor. */
    static List<String> outdated(Collection<String> names) {
        List<String> all = new ArrayList<>(names), out = new ArrayList<>();
        Collections.sort(all, Collections.reverseOrder());
        Set<String> months = new HashSet<>();
        for (int i = 0; i < all.size(); i++) {
            String month = all.get(i).substring(11, 18);
            if (i < KEEP_NEWEST) { if (i == 0) months.add(month); continue; }
            if (months.size() > KEEP_MONTHS || !months.add(month)) out.add(all.get(i));
        }
        return out;
    }

    static String info(Context c) {
        SharedPreferences p = prefs(c);
        String folder = p.getString("folder", null);
        if (folder == null) return "{}";
        String id = DocumentsContract.getTreeDocumentId(Uri.parse(folder)), name = id.substring(id.indexOf(':') + 1);
        return "{\"folder\":" + org.json.JSONObject.quote(name.isEmpty() ? "Hauptordner" : name) + ",\"at\":" + p.getLong("at", 0) + ",\"error\":" + p.getBoolean("error", false) + "}";
    }
}
