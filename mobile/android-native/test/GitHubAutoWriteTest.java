package org.francestudent.chat;

import static org.junit.Assert.*;
import java.net.HttpURLConnection;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** What may run without a confirmation once the user has enabled the option. */
public class GitHubAutoWriteTest {
    private static final String[] TOOLS = {"create_branch", "create_pull_request", "create_issue", "issue_write",
        "create_or_update_file", "push_files", "delete_file", "merge_pull_request", "actions_run_trigger"};

    static class Server extends GitHubMcpClient {
        String defaultBranch = "develop";
        int repoStatus = 200, lookups, calls;
        Server() throws Exception { super(UUID.randomUUID().toString().replace("-", "")); }
        @Override HttpURLConnection open(String endpoint) {
            try {
                if (USER.equals(endpoint)) return new GitHubMcpClientTest.Reply(200, "{\"login\":\"camille\"}");
                if (endpoint.startsWith(REPOS)) {
                    lookups++;
                    assertEquals(REPOS + "camille/site", endpoint);
                    return new GitHubMcpClientTest.Reply(repoStatus, "{\"default_branch\":\"" + defaultBranch + "\"}");
                }
                calls++;
                if (calls == 1) return rpc(1, new JSONObject().put("protocolVersion", "2025-11-25")
                    .put("capabilities", new JSONObject().put("tools", new JSONObject())));
                if (calls == 2) return new GitHubMcpClientTest.Reply(202, "");
                JSONArray tools = new JSONArray();
                for (String name : TOOLS) tools.put(new JSONObject().put("name", name)
                    .put("inputSchema", new JSONObject().put("type", "object")));
                return rpc(2, new JSONObject().put("tools", tools));
            } catch (Exception error) { throw new AssertionError(error); }
        }
        private static HttpURLConnection rpc(int id, JSONObject result) throws Exception {
            return new GitHubMcpClientTest.Reply(200, new JSONObject().put("jsonrpc", "2.0").put("id", id).put("result", result).toString());
        }
    }

    private static Server server() throws Exception {
        Server server = new Server();
        server.discover();
        return server;
    }
    private static JSONObject file(String branch, String path) throws Exception {
        return new JSONObject().put("owner", "camille").put("repo", "site").put("branch", branch).put("path", path);
    }

    @Test public void allowsOnlyTheAnnouncedActions() throws Exception {
        Server s = server();
        assertTrue(s.canWriteWithoutAsking("create_branch", new JSONObject()));
        assertTrue(s.canWriteWithoutAsking("create_pull_request", new JSONObject()));
        assertTrue(s.canWriteWithoutAsking("create_issue", new JSONObject()));
        assertTrue(s.canWriteWithoutAsking("issue_write", new JSONObject().put("method", "create")));
        assertFalse(s.canWriteWithoutAsking("issue_write", new JSONObject().put("method", "update")));
        assertFalse(s.canWriteWithoutAsking("issue_write", new JSONObject()));
        for (String name : new String[]{"delete_file", "merge_pull_request", "actions_run_trigger", "missing"})
            assertFalse(name, s.canWriteWithoutAsking(name, file("essai", "a.txt")));
        assertEquals(0, s.lookups);
    }

    @Test public void protectsTheDefaultBranch() throws Exception {
        Server s = server();
        assertTrue(s.canWriteWithoutAsking("create_or_update_file", file("essai", "src/a.js")));
        for (String branch : new String[]{"develop", "Develop", "main", "master", "refs/heads/essai", "heads/develop", "", " develop"})
            assertFalse(branch, s.canWriteWithoutAsking("create_or_update_file", file(branch, "a.js")));
        JSONObject missing = file("essai", "a.js");
        missing.remove("branch");
        assertFalse(s.canWriteWithoutAsking("create_or_update_file", missing));
        assertFalse(s.canWriteWithoutAsking("create_or_update_file", file("essai", "a.js").put("repo", "..")));
    }

    @Test public void asksWhenTheRepositoryCannotBeChecked() throws Exception {
        for (int status : new int[]{301, 403, 404, 503}) {
            Server s = server();
            s.repoStatus = status;
            assertFalse(s.canWriteWithoutAsking("create_or_update_file", file("essai", "a.js")));
            assertEquals(1, s.lookups);
        }
    }

    @Test public void asksForSensitiveFiles() throws Exception {
        Server s = server();
        for (String path : new String[]{".github/workflows/a.yml", "/.GitHub/a", "a/../b", ""})
            assertFalse(path, s.canWriteWithoutAsking("create_or_update_file", file("essai", path)));
        assertFalse(s.canWriteWithoutAsking("create_or_update_file", file("essai", "a").put("allow_symlink_write", true)));
        JSONArray files = new JSONArray().put(new JSONObject().put("path", "a.js"));
        JSONObject push = file("essai", "").put("files", files);
        assertTrue(s.canWriteWithoutAsking("push_files", push));
        files.put(new JSONObject().put("path", ".github/workflows/b.yml"));
        assertFalse(s.canWriteWithoutAsking("push_files", push));
        assertFalse(s.canWriteWithoutAsking("push_files", file("essai", "")));
        assertFalse(s.canWriteWithoutAsking("push_files", file("essai", "").put("files", new JSONArray())));
    }
}
