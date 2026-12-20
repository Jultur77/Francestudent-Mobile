package org.francestudent.chat;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(IDELinkVaultPlugin.class);
        registerPlugin(SessionVaultPlugin.class);
        registerPlugin(GitHubMcpPlugin.class);
        registerPlugin(ReplyNotificationsPlugin.class);
        registerPlugin(QRScannerPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ChatStreamPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript(
                    "typeof handleAndroidBack === 'function' && handleAndroidBack()", handled -> {
                        if (!"true".equals(handled) && !isFinishing()) moveTaskToBack(true);
                    });
            }
        });
    }
}
