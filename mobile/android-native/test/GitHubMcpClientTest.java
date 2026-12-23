package org.francestudent.chat;

import static org.junit.Assert.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;

public class GitHubMcpClientTest {
    private static final String FIXTURE = UUID.randomUUID().toString().replace("-", "");
    private static final String HELLO = "{\"protocolVersion\":\"2025-11-25\",\"capabilities\":{\"tools\":{}}}";
    private static final String TOOL = "{\"name\":\"get_me\",\"inputSchema\":{\"type\":\"object\"}}";

    static class Reply extends HttpURLConnection {
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        final String text;
        final int status;
        boolean timeout;
        Reply(int status, String text) throws Exception {
            super(new URL("https://example.invalid/"));
            this.status = status;
            this.text = text;
        }
        public void connect() {}
        public void disconnect() {}
        public boolean usingProxy() {return false;}
        public int getResponseCode() throws IOException {
            if (timeout) throw new SocketTimeoutException();
            return status;
        }
        public String getContentType() {return text.startsWith("data:") ? "text/event-stream" : "application/json";}
        public String getHeaderField(String name) {return "Mcp-Session-Id".equals(name) ? "test-session" : null;}
        public InputStream getInputStream() {return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));}
        public OutputStream getOutputStream() {return body;}
        JSONObject request() throws Exception {return new JSONObject(body.toString("UTF-8"));}
    }

    static class Fixture extends GitHubMcpClient {
        final ArrayDeque<Reply> remaining = new ArrayDeque<>();
        final List<Reply> sent = new ArrayList<>();
        Fixture() throws Exception { super(FIXTURE); }
        @Override HttpURLConnection open(String endpoint) {
            assertEquals(sent.isEmpty() ? USER : MCP, endpoint);
            Reply next = remaining.remove();
            sent.add(next);
            return next;
        }
        void reply(int status, String data) throws Exception { remaining.add(new Reply(status, data)); }
        void rpc(int id, String json) throws Exception {
            reply(200, "{\"jsonrpc\":\"2.0\",\"id\":" + id + ",\"result\":" + json + "}");
        }
        void start(String hello) throws Exception {
            reply(200, "{\"login\":\"test-user\"}");
            rpc(1, hello);
            reply(202, "");
        }
        void ready() throws Exception {
            start(HELLO);
            rpc(2, "{\"tools\":[" + TOOL + "]}");
            discover();
        }
    }

    @Test public void discoversPagesAndExecutesOnlyListedTools() throws Exception {
        Fixture f = new Fixture();
        f.start(HELLO);
        f.rpc(2, "{\"tools\":[],\"nextCursor\":\"abc\"}");
        f.reply(200,"data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\r\n\r\n"
            + "data: {\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"ping\"}\n\n"
            + "data: {\"jsonrpc\":\"2.0\",\"id\":3,\"result\":{\"tools\":[" + TOOL + "]}}\n\n");
        JSONObject profile = f.discover();
        assertEquals(1, profile.getJSONArray("tools").length());
        assertFalse(profile.toString().contains(FIXTURE));
        assertEquals("initialize", f.sent.get(1).request().getString("method"));
        assertEquals("notifications/initialized", f.sent.get(2).request().getString("method"));
        assertFalse(f.sent.get(2).request().has("id"));
        assertEquals("abc", f.sent.get(4).request().getJSONObject("params").getString("cursor"));
        assertThrows(GitHubMcpClient.Failure.class, () -> f.invoke("missing", new JSONObject()));
        f.rpc(4,"{\"content\":[{\"type\":\"text\",\"text\":\"démo\"}]}");
        assertEquals("démo", f.invoke("get_me",new JSONObject()));
        assertEquals("tools/call", f.sent.get(5).request().getString("method"));
        for (Reply r : f.sent) {
            assertFalse(r.getInstanceFollowRedirects());
            assertEquals("Bearer " + FIXTURE,r.getRequestProperty("Authorization"));
            assertFalse(r.body.toString("UTF-8").contains(FIXTURE));
        }
        assertEquals("test-session", f.sent.get(5).getRequestProperty("Mcp-Session-Id"));
        assertEquals("2025-11-25", f.sent.get(5).getRequestProperty("MCP-Protocol-Version"));
    }
    @Test public void onlyDeclaredReadsSkipTheApproval() throws Exception {
        Fixture f = new Fixture();
        f.start(HELLO);
        f.rpc(2, "{\"tools\":[" + TOOL
            + ",{\"name\":\"get_file\",\"inputSchema\":{\"type\":\"object\"},\"annotations\":{\"readOnlyHint\":true}}"
            + ",{\"name\":\"push_files\",\"inputSchema\":{\"type\":\"object\"},\"annotations\":{\"readOnlyHint\":false}}]}");
        f.discover();
        assertTrue(f.isReadOnly("get_file"));
        assertFalse("No annotation", f.isReadOnly("get_me"));
        assertFalse(f.isReadOnly("push_files"));
        assertFalse(f.isReadOnly("missing"));
    }
    @Test public void failsClosedOnHttpErrors() throws Exception {
        for (int code : new int[]{302,401,403,429,503}) {
            Fixture f = new Fixture();
            f.reply(code, FIXTURE);
            GitHubMcpClient.Failure error = assertThrows(GitHubMcpClient.Failure.class, f::discover);
            assertFalse(error.getMessage().contains(FIXTURE));
            assertEquals(1,f.sent.size());
        }
    }
    @Test public void rejectsBadHandshakeAndMalformedOrEmptyDiscovery() throws Exception {
        Fixture f = new Fixture();
        f.start(HELLO.replace("2025-11-25","unknown"));
        assertEquals("VERSION", assertThrows(GitHubMcpClient.Failure.class, f::discover).code);
        for (String page : new String[]{"{\"tools\":[]}","{\"tools\":[{}]}","not-json","{\"tools\":[],\"nextCursor\":\"again\"}"}) {
            Fixture bad = new Fixture();
            bad.start(HELLO);bad.rpc(2,page);bad.rpc(3,page);
            assertThrows(Exception.class,bad::discover);
        }
    }
    @Test public void oneInvalidToolDoesNotBreakTheConnection() throws Exception {
        Fixture f = new Fixture();
        f.start(HELLO);
        f.rpc(2, "{\"tools\":[{\"name\":\"nom invalide\",\"inputSchema\":{}}," + TOOL + "," + TOOL + "]}");
        assertEquals(1, f.discover().getJSONArray("tools").length());
    }
    @Test public void toolFailureOrTimeoutNeverRetries() throws Exception {
        Fixture f = new Fixture();
        f.ready();
        f.rpc(3,"{\"isError\":true}");
        assertEquals("TOOL",assertThrows(GitHubMcpClient.Failure.class,()->f.invoke("get_me",new JSONObject())).code);
        f.reply(200,"");
        f.remaining.getFirst().timeout = true;
        assertThrows(SocketTimeoutException.class, () -> f.invoke("get_me",new JSONObject()));
        assertEquals(6, f.sent.size());
    }
    @Test public void returnsFileContentsFromEmbeddedResources() throws Exception {
        Fixture f = new Fixture();
        f.ready();
        f.rpc(3, "{\"content\":[{\"type\":\"text\",\"text\":\"downloaded\"},"
            + "{\"type\":\"resource\",\"resource\":{\"uri\":\"repo://a\",\"text\":\"contenu du fichier\"}}]}");
        assertEquals("downloaded\ncontenu du fichier", f.invoke("get_me", new JSONObject()));
        assertFalse(f.failed);
    }
    @Test public void keepsTheExplanationsGivenByGithub() throws Exception {
        Fixture f = new Fixture();
        f.ready();
        f.rpc(3, "{\"isError\":true,\"content\":[{\"type\":\"text\",\"text\":\"Not Found\"}]}");
        assertEquals("Not Found", f.invoke("get_me", new JSONObject()));
        assertTrue(f.failed);
        f.reply(200, "{\"jsonrpc\":\"2.0\",\"id\":4,\"error\":{\"code\":-32602,\"message\":\"missing owner\"}}");
        GitHubMcpClient.Failure error = assertThrows(GitHubMcpClient.Failure.class, () -> f.invoke("get_me", new JSONObject()));
        assertEquals("RPC", error.code);
        assertEquals("missing owner", error.detail);
    }
    @Test public void reopensAnExpiredSessionOnce() throws Exception {
        Fixture f = new Fixture();
        f.ready();
        f.reply(404, "");
        f.rpc(4, HELLO);
        f.reply(202, "");
        f.rpc(5, "{\"content\":[{\"type\":\"text\",\"text\":\"ok\"}]}");
        assertEquals("ok", f.invoke("get_me", new JSONObject()));
        assertEquals(8, f.sent.size());
        assertNull(f.sent.get(5).getRequestProperty("Mcp-Session-Id"));
        f.reply(404, "");
        f.rpc(7, HELLO);
        f.reply(202, "");
        f.reply(404, "");
        assertEquals("SESSION", assertThrows(GitHubMcpClient.Failure.class, () -> f.invoke("get_me", new JSONObject())).code);
        assertEquals(12, f.sent.size());
    }
}
