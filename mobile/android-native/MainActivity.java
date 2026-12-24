package org.francestudent.chat;

import android.app.AlertDialog;
import android.content.Context;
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
        registerPlugin(SessionVaultPlugin.class);
        registerPlugin(ReplyNotificationsPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ChatStreamPlugin.class);
        super.onCreate(savedInstanceState);
        forgetOldGithubToken();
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

    // Versions 1.3.4 to 1.6.8 stored a GitHub token. Nothing uses it any more.
    private void forgetOldGithubToken() {
        if (!getSharedPreferences("frst.github.v1", Context.MODE_PRIVATE).contains("value")) return;
        try { new SecureValue(this, "github").remove(); }
        catch (Exception ignored) { /* Retried at the next start if the value is still there. */ }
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
