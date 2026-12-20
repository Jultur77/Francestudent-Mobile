package org.francestudent.chat;

import android.app.AlertDialog;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.WebViewListener;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean rendererLost;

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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    showDisplayRecovery(view);
                    return true;
                }
            });
        }
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (rendererLost) {
                    finish();
                    return;
                }
                getBridge().getWebView().evaluateJavascript(
                    "typeof handleAndroidBack === 'function' && handleAndroidBack()", handled -> {
                        if (!"true".equals(handled) && !isFinishing()) moveTaskToBack(true);
                    });
            }
        });
    }

    // Never reload a dead renderer or automatically repeat an interrupted action.
    // BridgeActivity destroys the old WebView when its window is detached.
    void showDisplayRecovery(WebView view) {
        if (rendererLost || isFinishing() || isDestroyed()) return;
        rendererLost = true;
        if (view.getParent() instanceof ViewGroup parent) parent.removeView(view);
        new AlertDialog.Builder(this)
            .setTitle("Affichage interrompu")
            .setMessage("Rouvre FranceStudent pour retrouver tes discussions enregistrées. Vérifie les actions en cours avant de les relancer.")
            .setCancelable(false)
            .setNegativeButton("Fermer", (dialog, which) -> finish())
            .setPositiveButton("Rouvrir", (dialog, which) -> recreate())
            .show();
    }
}
