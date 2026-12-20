package org.francestudent.chat;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(IDELinkVaultPlugin.class);
        registerPlugin(SessionVaultPlugin.class);
        registerPlugin(GitHubMcpPlugin.class);
        registerPlugin(QRScannerPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ChatStreamPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
