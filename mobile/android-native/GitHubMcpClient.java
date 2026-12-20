package org.francestudent.chat;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Request-scoped Streamable HTTP. No endpoint, headers or token are provided by the model. */
class GitHubMcpClient {
    static final String USER = "https://api.github.com/user";
    static final String MCP = "https://api.githubcopilot.com/mcp/";
    private static final String VERSION = "2025-11-25";
    private static final int LIMIT = 2 * 1024 * 1024;
    private final String token;
    private String session, version, scopes;
    private int sequence;
    private final Set<String> names = new HashSet<>();

    static final class Failure extends IOException {
        final String code;
        Failure(String code) { super(code); this.code = code; }
    }

    GitHubMcpClient(String token) throws Failure {
        if (token == null || !token.matches("[A-Za-z0-9_]{20,512}")) throw new Failure("TOKEN");
        this.token = token;
    }

    HttpURLConnection open(String endpoint) throws IOException {
        return (HttpURLConnection) new URL(endpoint).openConnection();
    }

    private JSONObject exchange(JSONObject request) throws Exception {
        boolean profile = request == null;
        HttpURLConnection conn = open(profile ? USER : MCP);
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "FranceStudent-Android");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", profile ? "application/vnd.github+json" : "application/json, text/event-stream");
            if (!profile) {
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                if (version != null) conn.setRequestProperty("MCP-Protocol-Version", version);
                if (session != null) conn.setRequestProperty("Mcp-Session-Id", session);
                byte[] data = request.toString().getBytes(StandardCharsets.UTF_8);
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = conn.getOutputStream()) { out.write(data); }
            }
            int status = conn.getResponseCode();
            if (status == 401) throw new Failure("TOKEN");
            if (status == 429 || (status == 403 && "0".equals(conn.getHeaderField("X-RateLimit-Remaining"))))
                throw new Failure("RATE");
            if (status == 403) throw new Failure("DENIED");
            if (status >= 500) throw new Failure("SERVER");
            if (status < 200 || status >= 300) throw new Failure("HTTP");
            if (profile) scopes = conn.getHeaderField("X-OAuth-Scopes");
            else if ("initialize".equals(request.optString("method"))) {
                session = conn.getHeaderField("Mcp-Session-Id");
                if (session != null && !session.matches("[!-~]{1,2048}")) throw new Failure("PROTOCOL");
            }
            if (!profile && !request.has("id")) {
                if (status != 202 && status != 204) throw new Failure("PROTOCOL");
                return null;
            }
            String type = String.valueOf(conn.getContentType()).toLowerCase(Locale.ROOT);
            boolean sse = !profile && type.startsWith("text/event-stream");
            if (!sse && !type.startsWith("application/json") && !type.contains("+json")) throw new Failure("PROTOCOL");
            try (BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                return readReply(in, sse, profile ? -1 : request.getInt("id"));
            }
        } finally { conn.disconnect(); }
    }

    // Stop reading an SSE response as soon as the matching RPC result arrives.
    static JSONObject readReply(BufferedReader in, boolean sse, int id) throws Exception {
        StringBuilder data = new StringBuilder(), line = new StringBuilder();
        long deadline = System.nanoTime() + 45000000000L;
        for (int count = 0; count <= LIMIT; count++) {
            if ((count & 4095) == 0 && System.nanoTime() > deadline) throw new Failure("TIMEOUT");
            int c = in.read();
            if (c >= 0 && c != '\n') {
                if (c != '\r') line.append((char)c);
                continue;
            }
            String part = line.toString();
            line.setLength(0);
            if (!sse) data.append(part);
            else if (part.startsWith("data:")) data.append(part.substring(5).trim()).append('\n');
            if (c < 0 || (sse && part.isEmpty())) {
                String raw = data.toString().trim();
                data.setLength(0);
                if (!raw.isEmpty()) {
                    JSONObject reply = new JSONObject(raw);
                    if (id < 0) return reply;
                    if (!"2.0".equals(reply.optString("jsonrpc"))) throw new Failure("PROTOCOL");
                    if (reply.optInt("id", -1) == id) {
                        if (reply.has("error")) throw new Failure("RPC");
                        return reply.getJSONObject("result");
                    }
                }
                if (c < 0) throw new Failure("PROTOCOL");
            }
        }
        throw new Failure("SIZE");
    }

    private JSONObject rpc(String method, JSONObject params) throws Exception {
        JSONObject request = new JSONObject().put("jsonrpc", "2.0").put("method", method);
        if (params != null) request.put("id", ++sequence).put("params", params);
        return exchange(request);
    }

    JSONObject discover() throws Exception {
        names.clear();
        JSONObject user = exchange(null);
        String login = user.getString("login");
        if (!login.matches("[A-Za-z0-9_-]{1,100}")) throw new Failure("PROTOCOL");
        JSONObject hello = rpc("initialize", new JSONObject().put("protocolVersion", VERSION)
            .put("capabilities", new JSONObject())
            .put("clientInfo", new JSONObject().put("name","francestudent-android").put("version","1.0")));
        version = hello.getString("protocolVersion");
        if (!VERSION.equals(version) && !"2025-06-18".equals(version) && !"2025-03-26".equals(version))
            throw new Failure("VERSION");
        if (hello.getJSONObject("capabilities").optJSONObject("tools") == null) throw new Failure("NO_TOOLS");
        rpc("notifications/initialized", null);
        JSONArray tools = new JSONArray();
        Set<String> cursors = new HashSet<>();
        String cursor = "";
        do {
            JSONObject params = new JSONObject();
            if (!cursor.isEmpty()) params.put("cursor", cursor);
            JSONObject page = rpc("tools/list", params);
            JSONArray chunk = page.getJSONArray("tools");
            for (int i = 0; i < chunk.length(); i++) {
                JSONObject tool = chunk.getJSONObject(i);
                String name = tool.getString("name");
                JSONObject schema = tool.getJSONObject("inputSchema");
                if (!name.matches("[A-Za-z0-9_.-]{1,128}") || !"object".equals(schema.optString("type"))
                        || !names.add(name) || names.size() > 300) throw new Failure("PROTOCOL");
                tools.put(new JSONObject().put("name", name).put("inputSchema", schema));
            }
            cursor = page.isNull("nextCursor") ? "" : page.optString("nextCursor");
            if (!cursor.isEmpty() && (!cursors.add(cursor) || cursors.size() > 12)) throw new Failure("PROTOCOL");
        } while (!cursor.isEmpty());
        if (tools.length() == 0) throw new Failure("NO_TOOLS");
        JSONObject profile = new JSONObject().put("login", login).put("version", version).put("tools", tools);
        String avatar = user.optString("avatar_url");
        if (avatar.matches("https://avatars\\.githubusercontent\\.com/u/[0-9]+(\\?v=[0-9]+)?")) profile.put("avatar", avatar);
        if (scopes != null && scopes.matches("[a-zA-Z0-9_:, .-]{1,1024}")) profile.put("scopes", scopes);
        if (profile.toString().contains(token)) throw new Failure("PROTOCOL");
        return profile;
    }

    String invoke(String name, JSONObject arguments) throws Exception {
        if (!names.contains(name)) throw new Failure("UNKNOWN_TOOL");
        JSONObject answer = rpc("tools/call", new JSONObject().put("name", name).put("arguments", arguments));
        if (answer.optBoolean("isError")) throw new Failure("TOOL");
        JSONArray content = answer.getJSONArray("content");
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < content.length(); i++) {
            JSONObject block = content.getJSONObject(i);
            if ("text".equals(block.optString("type"))) text.append(block.getString("text")).append('\n');
        }
        if (text.length() == 0 && answer.has("structuredContent")) text.append(answer.get("structuredContent"));
        if (text.length() == 0) throw new Failure("NO_TEXT");
        if (text.indexOf(token) >= 0) throw new Failure("PROTOCOL");
        return text.toString().trim();
    }
}
