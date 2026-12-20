package org.francestudent.chat;

import android.app.AlertDialog;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.ScrollView;
import android.widget.TextView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.SocketTimeoutException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "GitHubMcp")
public final class GitHubMcpPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile long generation;
    private volatile GitHubMcpClient client;
    private volatile String owner, login;
    private AlertDialog dialog;

    private SecureValue vault() { return new SecureValue(getContext(), "github"); }

    private interface Task { JSObject run() throws Exception; }
    private void run(PluginCall call, Task task) {
        long ticket = generation;
        worker.execute(() -> {
            try {
                if (ticket != generation) throw new GitHubMcpClient.Failure("CANCELLED");
                JSObject result = task.run();
                if (ticket != generation) throw new GitHubMcpClient.Failure("CANCELLED");
                call.resolve(result);
            } catch (GitHubMcpClient.Failure e) { call.reject("GitHub", e.code); }
            catch (SocketTimeoutException e) { call.reject("GitHub", "TIMEOUT"); }
            catch (JSONException e) { call.reject("GitHub", "PROTOCOL"); }
            catch (java.io.IOException e) { call.reject("GitHub", "NETWORK"); }
            catch (Exception e) { call.reject("GitHub", "VAULT"); }
        });
    }

    private JSObject validate(String account, String token, boolean persist) throws Exception {
        GitHubMcpClient next = new GitHubMcpClient(token);
        JSONObject profile = next.discover();
        if (persist) vault().write(new JSONObject().put("account", account).put("token", token).toString());
        owner = account;
        login = profile.getString("login");
        client = next;
        return JSObject.fromJSONObject(profile);
    }

    @PluginMethod public void refresh(PluginCall call) {
        String account = call.getString("account", "");
        run(call, () -> {
            client = null;
            String saved = vault().read();
            if (saved == null || account.isEmpty()) return new JSObject();
            JSONObject credentials = new JSONObject(saved);
            if (!account.equals(credentials.getString("account"))) return new JSObject();
            return validate(account, credentials.getString("token"), false);
        });
    }

    private void show(PluginCall call, AlertDialog.Builder builder, View view, String action, Runnable positive) {
        if (getActivity().isFinishing() || getActivity().isDestroyed() || (dialog != null && dialog.isShowing())) {
            call.reject("GitHub", "BUSY");
            return;
        }
        dialog = builder.setView(view).setNegativeButton("Annuler", (d, which) -> call.reject("GitHub", "CANCELLED"))
            .setOnCancelListener(d -> call.reject("GitHub", "CANCELLED"))
            .setPositiveButton(action, (d, which) -> positive.run()).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d -> { if (view instanceof EditText) ((EditText) view).getText().clear(); });
        dialog.show();
    }

    // The PAT is entered natively. It never crosses the Capacitor bridge.
    @PluginMethod public void connect(PluginCall call) {
        String account = call.getString("account", "");
        if (account.isEmpty()) { call.reject("GitHub", "ACCOUNT"); return; }
        getActivity().runOnUiThread(() -> {
            EditText input = new EditText(getActivity());
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            input.setHint("Jeton d’accès personnel GitHub");
            input.setSingleLine(true);
            input.setSaveEnabled(false);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(520)});
            if (Build.VERSION.SDK_INT >= 26) input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            AlertDialog.Builder builder = new AlertDialog.Builder(getActivity()).setTitle("Connecter GitHub")
                .setMessage("Privilégie un jeton à durée limitée, en lecture seule sur les dépôts choisis. Le jeton reste chiffré sur cet appareil et ne sera envoyé qu’à GitHub.");
            show(call, builder, input, "Se connecter", () -> {
                String token = input.getText().toString().trim();
                input.getText().clear();
                run(call, () -> validate(account, token, true));
            });
        });
    }

    @PluginMethod public void invoke(PluginCall call) {
        String account = call.getString("account", "");
        String name = call.getString("name", "");
        JSObject args = call.getObject("arguments");
        GitHubMcpClient current = client;
        if (current == null || !account.equals(owner) || args == null || !name.matches("[A-Za-z0-9_.-]{1,128}")
                || args.toString().length() > 32768) {
            call.reject("GitHub", "ACCOUNT");
            return;
        }
        getActivity().runOnUiThread(() -> {
            TextView detail = new TextView(getActivity());
            detail.setPadding(42, 16, 42, 20);
            detail.setTextIsSelectable(true);
            String preview;
            try { preview = args.toString(2); }
            catch (JSONException e) { call.reject("GitHub", "PROTOCOL"); return; }
            detail.setText(name + "\n\n" + preview);
            ScrollView scroll = new ScrollView(getActivity());
            scroll.addView(detail);
            AlertDialog.Builder builder = new AlertDialog.Builder(getActivity()).setTitle("GitHub · @" + login)
                .setMessage("Vérifie l’opération et tous ses paramètres. Elle peut modifier un dépôt. Le résultat restera sur ton téléphone jusqu’à ton choix de le partager.");
            show(call, builder, scroll, "Autoriser une fois", () -> run(call, () -> {
                if (current != client || !account.equals(owner)) throw new GitHubMcpClient.Failure("ACCOUNT");
                JSObject result = new JSObject();
                result.put("text", current.invoke(name, args));
                return result;
            }));
        });
    }

    @PluginMethod public void disconnect(PluginCall call) {
        generation++;
        client = null;
        getActivity().runOnUiThread(() -> { if (dialog != null && dialog.isShowing()) dialog.cancel(); });
        run(call, () -> {
            client = null;
            owner = login = null;
            vault().remove();
            return new JSObject();
        });
    }

    @Override protected void handleOnDestroy() {
        generation++;
        client = null;
        worker.shutdownNow();
        if (dialog != null) dialog.dismiss();
        super.handleOnDestroy();
    }
}
