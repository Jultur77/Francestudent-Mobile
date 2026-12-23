package org.francestudent.chat;

import static org.junit.Assert.*;
import java.net.HttpURLConnection;
import org.junit.Test;

/** Pasted text cleaning, and the reason given when a token is refused. No real token here. */
public class GitHubTokenTest {
    private static String body(int length) {
        StringBuilder text = new StringBuilder();
        while (text.length() < length) text.append("a1B2");
        return text.substring(0, length);
    }
    private static final String FINE = "github" + "_pat_" + body(22) + "_" + body(59);
    private static final String CLASSIC = "gh" + "p_" + body(36);

    private static GitHubMcpClient.Failure refusal(String token, int userStatus) throws Exception {
        GitHubMcpClient client = new GitHubMcpClient(token) {
            @Override HttpURLConnection open(String endpoint) {
                try {
                    return USER.equals(endpoint) ? new GitHubMcpClientTest.Reply(userStatus, "{\"login\":\"camille\"}")
                        : new GitHubMcpClientTest.Reply(401, "");
                } catch (Exception error) { throw new AssertionError(error); }
            }
        };
        return assertThrows(GitHubMcpClient.Failure.class, client::discover);
    }

    @Test public void keepsAValidTokenUnchanged() {
        assertEquals(93, FINE.length());
        assertEquals(FINE, GitHubMcpClient.clean(FINE));
        assertEquals(CLASSIC, GitHubMcpClient.clean(CLASSIC));
        assertEquals("", GitHubMcpClient.clean(null));
    }

    @Test public void removesWhatACopyCanAdd() {
        for (String token : new String[]{FINE, CLASSIC}) {
            assertEquals(token, GitHubMcpClient.clean(" " + token + "\n"));
            assertEquals(token, GitHubMcpClient.clean("\u200B" + token + "\u00A0\uFEFF"));
            assertEquals(token, GitHubMcpClient.clean("Bearer " + token));
            assertEquals(token, GitHubMcpClient.clean("\"" + token + "\""));
            assertEquals("Pasted twice", token, GitHubMcpClient.clean(token + token));
            assertEquals(token, GitHubMcpClient.clean(token.substring(0, 20) + "\n" + token.substring(20)));
        }
    }

    @Test public void explainsATextThatIsNotAToken() {
        for (String text : new String[]{"", "FranceStudent", "https://github.com/settings/personal-access-tokens"}) {
            GitHubMcpClient.Failure error = assertThrows(GitHubMcpClient.Failure.class, () -> new GitHubMcpClient(text));
            assertEquals("TOKEN", error.code);
            assertTrue(error.detail.contains("pas la forme"));
        }
    }

    @Test public void tellsWhichServiceRefusedTheToken() throws Exception {
        GitHubMcpClient.Failure account = refusal(FINE, 401), mcp = refusal(FINE, 200);
        assertEquals("TOKEN", account.code);
        assertEquals("TOKEN", mcp.code);
        assertTrue(account.detail.contains("ne reconnaît pas"));
        assertTrue(mcp.detail.contains("serveur MCP"));
        for (GitHubMcpClient.Failure error : new GitHubMcpClient.Failure[]{account, mcp}) {
            assertTrue(error.detail.contains("93 caractères"));
            assertFalse("The token is never shown", error.detail.contains(body(8)));
        }
    }
}
