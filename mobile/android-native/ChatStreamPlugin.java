package org.francestudent.chat;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Iterator;
import java.util.UUID;

// Flux de réponse natif Android, équivalent du ChatStreamPlugin iPhone.
//
// Pourquoi natif : dans la WebView, l'origine de l'application est
// https://localhost. L'API FranceStudent refuse cette origine (CORS, HTTP 403
// sur le préflight OPTIONS), donc le fetch WebView de /chats/stream échoue
// systématiquement avec « Failed to fetch », affiché « Impossible de joindre
// le serveur ». Les autres requêtes passent par CapacitorHttp (natif, sans
// CORS) et fonctionnent ; seul le flux SSE contournait le natif pour recevoir
// la réponse morceau par morceau. Ce plugin fait la requête en natif et
// remet les octets à JavaScript au fur et à mesure, comme sur iPhone.
@CapacitorPlugin(name = "ChatStream")
public class ChatStreamPlugin extends Plugin {
    private static final int MAX_BUFFERED_BYTES = 32 * 1024 * 1024;
    private static final int CHUNK_BYTES = 16 * 1024;

    private final Object lock = new Object();
    private final ArrayDeque<byte[]> chunks = new ArrayDeque<>();
    private int buffered = 0;
    private String streamId = "";
    private boolean active = false;
    private boolean finished = false;
    private boolean cancelled = false;
    private boolean wasBackgrounded = false;
    private String failure = null;
    private PluginCall pendingRead = null;
    private HttpURLConnection connection = null;
    private Thread worker = null;

    @PluginMethod
    public void configureNotifications(PluginCall call) {
        // Les notifications de fin de réponse sont propres à l'iPhone pour
        // l'instant ; répondre proprement plutôt que « non implémenté ».
        JSObject result = new JSObject();
        result.put("enabled", false);
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String method = call.getString("method", "POST");
        String value = call.getString("url");
        URL url;
        try {
            url = new URL(value == null ? "" : value);
        } catch (Exception error) {
            call.reject("Adresse de génération invalide.");
            return;
        }
        String path = url.getPath() == null ? "" : url.getPath();
        boolean allowed = "https".equals(url.getProtocol())
            && "api.francestudent.ai".equals(url.getHost())
            && (("POST".equals(method) && "/chats/stream".equals(path))
                || ("GET".equals(method) && path.matches("^/chats/[^/]+/stream$")));
        if (!allowed) {
            call.reject("Adresse de génération invalide.");
            return;
        }

        final String id;
        synchronized (lock) {
            if (active) {
                call.reject("Une réponse est déjà en cours.");
                return;
            }
            id = UUID.randomUUID().toString();
            streamId = id;
            active = true;
            finished = false;
            cancelled = false;
            wasBackgrounded = false;
            failure = null;
            buffered = 0;
            httpStatus = 0;
            chunks.clear();
            pendingRead = null;
        }

        JSObject headers = call.getObject("headers", new JSObject());
        String body = call.getString("body", "");
        worker = new Thread(() -> runStream(id, method, url, headers, body), "francestudent-chat-stream");
        worker.setDaemon(true);
        worker.start();

        // Attendre le code HTTP (ou l'échec de connexion) avant de répondre,
        // comme le plugin iPhone : JavaScript sait ainsi si le POST est parti.
        synchronized (lock) {
            while (active && !finished && statusFor(id) == 0) {
                try {
                    lock.wait(1000);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        JSObject result = new JSObject();
        synchronized (lock) {
            int status = statusFor(id);
            result.put("id", id);
            result.put("status", status);
            result.put("backgrounded", wasBackgrounded);
            if (status == 0) result.put("error", failure == null ? "Connexion interrompue." : failure);
        }
        call.resolve(result);
    }

    // Code HTTP reçu pour ce flux, 0 tant qu'il n'est pas connu.
    private int httpStatus = 0;

    private int statusFor(String id) {
        return id.equals(streamId) ? httpStatus : 0;
    }

    private void runStream(String id, String method, URL url, JSObject headers, String body) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) url.openConnection();
            synchronized (lock) {
                if (id.equals(streamId)) {
                    connection = conn;
                    httpStatus = 0;
                }
            }
            conn.setConnectTimeout(30000);
            // Même patience que sur iPhone : une génération peut rester
            // silencieuse longtemps avant le premier morceau.
            conn.setReadTimeout(330000);
            conn.setRequestMethod(method);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    Object headerValue = headers.opt(key);
                    if (headerValue instanceof String) conn.setRequestProperty(key, (String) headerValue);
                }
            }
            if ("POST".equals(method)) {
                byte[] payload = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(payload.length);
                try (OutputStream output = conn.getOutputStream()) {
                    output.write(payload);
                    output.flush();
                }
            }
            int status = conn.getResponseCode();
            synchronized (lock) {
                if (id.equals(streamId)) httpStatus = status;
                lock.notifyAll();
            }
            InputStream input = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (input != null) {
                try (InputStream stream = input) {
                    byte[] buffer = new byte[CHUNK_BYTES];
                    int read;
                    while ((read = stream.read(buffer)) != -1) {
                        if (read == 0) continue;
                        byte[] chunk = new byte[read];
                        System.arraycopy(buffer, 0, chunk, 0, read);
                        synchronized (lock) {
                            if (!id.equals(streamId) || cancelled) return;
                            if (buffered + read > MAX_BUFFERED_BYTES) {
                                failure = "La réponse dépasse la capacité du tampon.";
                                conn.disconnect();
                                return;
                            }
                            chunks.add(chunk);
                            buffered += read;
                            flushLocked();
                        }
                    }
                }
            }
        } catch (Exception error) {
            synchronized (lock) {
                if (id.equals(streamId) && !cancelled && failure == null) {
                    String message = error.getMessage();
                    failure = message == null || message.isEmpty() ? "Connexion interrompue." : message;
                }
            }
        } finally {
            synchronized (lock) {
                if (id.equals(streamId)) {
                    finished = true;
                    active = false;
                    connection = null;
                    flushLocked();
                    lock.notifyAll();
                }
            }
            if (conn != null) conn.disconnect();
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        synchronized (lock) {
            if (!streamId.equals(call.getString("id"))) {
                call.reject("Flux expiré.");
                return;
            }
            if (pendingRead != null) {
                call.reject("Lecture déjà en cours.");
                return;
            }
            pendingRead = call;
            flushLocked();
        }
    }

    // À appeler sous lock : répond à la lecture en attente si possible.
    private void flushLocked() {
        PluginCall call = pendingRead;
        if (call == null) return;
        if (!chunks.isEmpty()) {
            // Regrouper les petits morceaux déjà arrivés pour limiter les
            // allers-retours avec JavaScript, sans attendre la suite.
            ByteArrayOutputStream merged = new ByteArrayOutputStream();
            while (!chunks.isEmpty() && merged.size() < 256 * 1024) {
                byte[] chunk = chunks.poll();
                buffered -= chunk.length;
                merged.write(chunk, 0, chunk.length);
            }
            pendingRead = null;
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(merged.toByteArray(), Base64.NO_WRAP));
            result.put("done", false);
            call.resolve(result);
        } else if (finished) {
            pendingRead = null;
            JSObject result = new JSObject();
            result.put("done", true);
            result.put("backgrounded", wasBackgrounded);
            if (failure != null) result.put("error", failure);
            call.resolve(result);
        }
    }

    // Envoi de pièce jointe en natif (multipart/form-data construit ici).
    //
    // Pourquoi natif : l'envoi d'une photo passait par le fetch remplacé par
    // CapacitorHttp, qui convertit le FormData en base64 puis reconstruit le
    // multipart côté natif ; le serveur répondait HTTP 405 « The request
    // could not be completed » sur Android alors que le même envoi marche
    // depuis le navigateur. Ici le multipart est écrit directement, avec une
    // longueur fixe annoncée, comme un navigateur.
    @PluginMethod
    public void upload(PluginCall call) {
        String value = call.getString("url");
        URL url;
        try {
            url = new URL(value == null ? "" : value);
        } catch (Exception error) {
            call.reject("Adresse d'envoi invalide.");
            return;
        }
        String path = url.getPath() == null ? "" : url.getPath();
        boolean allowed = "https".equals(url.getProtocol())
            && "api.francestudent.ai".equals(url.getHost())
            && ("/files/upload".equals(path) || "/filesv2".equals(path));
        if (!allowed) {
            call.reject("Adresse d'envoi invalide.");
            return;
        }
        String dataBase64 = call.getString("dataBase64", "");
        if (dataBase64 == null || dataBase64.length() > 72 * 1024 * 1024) {
            call.reject("Fichier trop volumineux.");
            return;
        }
        JSObject headers = call.getObject("headers", new JSObject());
        String fileName = sanitizeFileName(call.getString("fileName", "fichier"));
        String mime = call.getString("mime", "application/octet-stream");
        if (mime == null || !mime.matches("^[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+$")) {
            mime = "application/octet-stream";
        }
        final String mimeType = mime;
        Thread thread = new Thread(
            () -> runUpload(call, url, headers, fileName, mimeType, dataBase64),
            "francestudent-upload");
        thread.setDaemon(true);
        thread.start();
    }

    private static String sanitizeFileName(String name) {
        String clean = name == null ? "" : name.replaceAll("[\"\\\\\\r\\n]", "_").trim();
        return clean.isEmpty() ? "fichier" : clean;
    }

    private void runUpload(PluginCall call, URL url, JSObject headers, String fileName, String mime, String dataBase64) {
        HttpURLConnection conn = null;
        try {
            byte[] fileBytes = Base64.decode(dataBase64, 0);
            String boundary = "----FranceStudentBoundary" + UUID.randomUUID().toString().replace("-", "");
            byte[] head = ("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"" + fileName + "\"\r\n"
                + "Content-Type: " + mime + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
            byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);

            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(120000);
            conn.setRequestMethod("POST");
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    if ("Content-Type".equalsIgnoreCase(key) || "Content-Length".equalsIgnoreCase(key)) continue;
                    Object headerValue = headers.opt(key);
                    if (headerValue instanceof String) conn.setRequestProperty(key, (String) headerValue);
                }
            }
            conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(head.length + fileBytes.length + tail.length);
            try (OutputStream output = conn.getOutputStream()) {
                output.write(head);
                output.write(fileBytes);
                output.write(tail);
                output.flush();
            }
            int status = conn.getResponseCode();
            InputStream input = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String body = "";
            if (input != null) {
                try (InputStream stream = input) {
                    ByteArrayOutputStream collected = new ByteArrayOutputStream();
                    byte[] buffer = new byte[CHUNK_BYTES];
                    int read;
                    while ((read = stream.read(buffer)) != -1 && collected.size() < 1024 * 1024) {
                        collected.write(buffer, 0, read);
                    }
                    body = collected.toString(StandardCharsets.UTF_8.name());
                }
            }
            JSObject result = new JSObject();
            result.put("status", status);
            result.put("body", body);
            call.resolve(result);
        } catch (Exception error) {
            String message = error.getMessage();
            call.reject(message == null || message.isEmpty() ? "Envoi interrompu." : message);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        HttpURLConnection conn;
        synchronized (lock) {
            if (streamId.equals(call.getString("id"))) {
                cancelled = true;
                finished = true;
                active = false;
                chunks.clear();
                buffered = 0;
                conn = connection;
                connection = null;
                flushLocked();
                lock.notifyAll();
            } else {
                conn = null;
            }
        }
        if (conn != null) conn.disconnect();
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        synchronized (lock) {
            if (active) wasBackgrounded = true;
        }
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        HttpURLConnection conn;
        synchronized (lock) {
            cancelled = true;
            finished = true;
            active = false;
            conn = connection;
            connection = null;
            flushLocked();
            lock.notifyAll();
        }
        if (conn != null) conn.disconnect();
        super.handleOnDestroy();
    }
}
