package org.francestudent.chat;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private String name(PluginCall call) {
        String name = call.getString("name", "fichier").replaceAll("[\\\\/\\p{Cntrl}]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) return "fichier";
        return name.length() <= 120 ? name : name.substring(0, 90) + name.substring(name.length() - 24);
    }

    private boolean valid(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.length() > 70 * 1024 * 1024) {
            call.reject("Fichier absent ou supérieur à 50 Mo.");
            return false;
        }
        return true;
    }

    // Decode in small blocks so the UI thread never holds a second full file.
    private void write(PluginCall call, OutputStream output) throws IOException {
        if (output == null) throw new IOException();
        String data = call.getString("data", "");
        for (int i = 0; i < data.length(); i += 65536) {
            output.write(Base64.decode(data.substring(i, Math.min(i + 65536, data.length())), Base64.NO_WRAP));
        }
        output.flush();
    }

    @PluginMethod public void save(PluginCall call) {
        if (!valid(call)) return;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mime", "application/octet-stream"));
        intent.putExtra(Intent.EXTRA_TITLE, name(call));
        try { startActivityForResult(call, intent, "finishSave"); }
        catch (RuntimeException error) { call.reject("Aucun sélecteur de fichiers disponible."); }
    }

    @ActivityCallback private void finishSave(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent intent = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || intent == null || intent.getData() == null) {
            call.reject("Enregistrement annulé."); return;
        }
        Uri uri = intent.getData();
        io.execute(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
                write(call, output);
            } catch (Exception error) { call.reject("Enregistrement impossible. Vérifie la destination et l’espace disponible."); return; }
            JSObject value = new JSObject();
            value.put("path", uri.toString());
            call.resolve(value);
        });
    }

    @PluginMethod public void share(PluginCall call) {
        if (!valid(call)) return;
        io.execute(() -> {
            try {
                File root = new File(getContext().getCacheDir(), "shared");
                File[] old = root.listFiles();
                if (old != null) for (File folder : old) {
                    if (System.currentTimeMillis() - folder.lastModified() < 86400000L) continue;
                    File[] expired = folder.listFiles();
                    if (expired != null) for (File file : expired) file.delete();
                    folder.delete();
                }
                File dir = new File(root, UUID.randomUUID().toString());
                if (!dir.mkdirs()) throw new IOException();
                File file = new File(dir, name(call));
                try (OutputStream out = new FileOutputStream(file)) { write(call, out); }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent intent = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "application/octet-stream"))
                    .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                intent.setClipData(ClipData.newRawUri("FranceStudent", uri));
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(Intent.createChooser(intent, "Partager"));
                        call.resolve();
                    } catch (RuntimeException e) { call.reject("Aucune application de partage disponible."); }
                });
            } catch (Exception e) { call.reject("Partage impossible. Essaie d’enregistrer le fichier."); }
        });
    }

    @Override protected void handleOnDestroy() { io.shutdown(); super.handleOnDestroy(); }
}
