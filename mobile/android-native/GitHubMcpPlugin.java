package org.francestudent.chat;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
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
    private static final int MAX_ARGUMENTS = 100000;
    // Suggested values only: GitHub shows them and the user can change everything.
    private static final String NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new"
        + "?name=FranceStudent&expires_in=90&contents=write&issues=write&pull_requests=write";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile long generation;
    private volatile GitHubMcpClient client;
    private volatile String owner, login;
    // Enabled only from a native dialog, stored next to the token it applies to.
    private volatile boolean autoWrite;
    private AlertDialog dialog;

    private SecureValue vault() { return new SecureValue(getContext(), "github"); }

    private interface Task { JSObject run() throws Exception; }
    private void run(PluginCall call, Task task) {
        long ticket = generation;
        worker.execute(() -> perform(call, ticket, task));
    }

    // Worker thread only.
    private void perform(PluginCall call, long ticket, Task task) {
        try {
            if (ticket != generation) throw new GitHubMcpClient.Failure("CANCELLED");
            JSObject result = task.run();
            if (ticket != generation) throw new GitHubMcpClient.Failure("CANCELLED");
            call.resolve(result);
        } catch (GitHubMcpClient.Failure e) { call.reject(e.detail == null ? "GitHub" : e.detail, e.code); }
        catch (SocketTimeoutException e) { call.reject("GitHub", "TIMEOUT"); }
        catch (JSONException e) { call.reject("GitHub", "PROTOCOL"); }
        catch (java.io.IOException e) { call.reject("GitHub", "NETWORK"); }
        catch (Exception e) { call.reject("GitHub", "VAULT"); }
    }

    private void save(String value) throws Exception {
        try { vault().write(value); }
        catch (Exception staleKey) {
            // An unusable Keystore entry would block every new connection.
            vault().remove();
            vault().write(value);
        }
    }

    // A new token always starts with the option disabled.
    private JSObject validate(String account, String token, boolean persist, boolean auto) throws Exception {
        GitHubMcpClient next = new GitHubMcpClient(token);
        JSONObject profile = next.discover();
        if (persist) save(new JSONObject().put("account", account).put("token", token).toString());
        owner = account;
        login = profile.getString("login");
        autoWrite = auto;
        client = next;
        return JSObject.fromJSONObject(profile.put("autoWrite", auto));
    }

    // A network failure keeps the working client. Only a refused token drops it.
    @PluginMethod public void refresh(PluginCall call) {
        String account = call.getString("account", "");
        run(call, () -> {
            String saved = account.isEmpty() ? null : vault().read();
            JSONObject credentials = saved == null ? null : new JSONObject(saved);
            if (credentials == null || !account.equals(credentials.getString("account"))) {
                client = null;
                autoWrite = false;
                return new JSObject();
            }
            try { return validate(account, credentials.getString("token"), false, credentials.optBoolean("autoWrite")); }
            catch (GitHubMcpClient.Failure error) {
                if ("TOKEN".equals(error.code)) client = null;
                throw error;
            }
        });
    }

    private int dp(int value) {
        return Math.round(value * getContext().getResources().getDisplayMetrics().density);
    }

    private boolean show(PluginCall call, AlertDialog.Builder builder, View view, String action, Runnable positive, Runnable cleanup) {
        if (getActivity().isFinishing() || getActivity().isDestroyed() || (dialog != null && dialog.isShowing())) {
            call.reject("GitHub", "BUSY");
            return false;
        }
        dialog = builder.setView(view).setNegativeButton("Annuler", (d, which) -> call.reject("GitHub", "CANCELLED"))
            .setOnCancelListener(d -> call.reject("GitHub", "CANCELLED"))
            .setPositiveButton(action, (d, which) -> positive.run()).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d -> cleanup.run());
        dialog.show();
        return true;
    }

    private void openTokenPage() {
        try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(NEW_TOKEN))); }
        catch (ActivityNotFoundException error) {
            Toast.makeText(getContext(), "Aucun navigateur disponible.", Toast.LENGTH_LONG).show();
        }
    }

    // Contains the type and length of the pasted text, never the token: a screenshot is safe.
    private void explainRefusal(String detail) {
        getActivity().runOnUiThread(() -> {
            if (getActivity().isFinishing() || getActivity().isDestroyed() || (dialog != null && dialog.isShowing())) return;
            dialog = new AlertDialog.Builder(getActivity()).setTitle("Jeton GitHub refusé")
                .setMessage(detail + "\n\nGitHub n’affiche le jeton complet qu’une seule fois, juste après sa création. Utilise alors le bouton Copier de GitHub : le nom du jeton ne fonctionne pas.")
                .setNeutralButton("Créer un jeton", (d, which) -> openTokenPage())
                .setPositiveButton("Fermer", null).create();
            dialog.show();
        });
    }

    // The PAT is entered natively. It never crosses the Capacitor bridge.
    @PluginMethod public void connect(PluginCall call) {
        String account = call.getString("account", "");
        if (account.isEmpty()) { call.reject("GitHub", "ACCOUNT"); return; }
        getActivity().runOnUiThread(() -> {
            AlertDialog.Builder builder = new AlertDialog.Builder(getActivity()).setTitle("Connecter GitHub")
                .setMessage("Colle ton jeton GitHub ci-dessous. Il reste chiffré sur ce téléphone et n’est envoyé qu’à GitHub. L’assistant pourra lire les dépôts autorisés, et leur contenu sera transmis à FranceStudent. Toute modification te demandera ton accord.")
                .setNeutralButton("Créer un jeton", null);
            // The dialog context carries the right colours in light and dark mode.
            EditText input = new EditText(builder.getContext());
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            input.setHint("Jeton d’accès personnel GitHub");
            input.setSingleLine(true);
            input.setSaveEnabled(false);
            // Large enough to never cut a token pasted with other text.
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(4000)});
            if (Build.VERSION.SDK_INT >= 26) input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            FrameLayout box = new FrameLayout(builder.getContext());
            box.setPadding(dp(20), dp(8), dp(20), 0);
            box.addView(input);
            boolean shown = show(call, builder, box, "Se connecter", () -> {
                String token = GitHubMcpClient.clean(input.getText().toString());
                input.getText().clear();
                run(call, () -> {
                    try { return validate(account, token, true, false); }
                    catch (GitHubMcpClient.Failure error) {
                        if ("TOKEN".equals(error.code) && error.detail != null) explainRefusal(error.detail);
                        throw error;
                    }
                });
            }, () -> input.getText().clear());
            // Replacing the listener keeps the dialog open while the browser creates the token.
            if (shown) dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> openTokenPage());
        });
    }

    // The page can ask for the option, but only a tap in this native dialog enables it.
    @PluginMethod public void setAutoWrite(PluginCall call) {
        String account = call.getString("account", "");
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (!enabled) autoWrite = false;
        if (client == null || account.isEmpty() || !account.equals(owner)) { call.reject("GitHub", "ACCOUNT"); return; }
        if (!enabled) {
            run(call, () -> storeAutoWrite(account, false));
            return;
        }
        getActivity().runOnUiThread(() -> show(call, new AlertDialog.Builder(getActivity())
            .setTitle("Modifier sans me demander")
            .setMessage("L’assistant pourra créer des branches, modifier des fichiers sur une branche de travail, ouvrir des issues et des pull requests sans te demander.\n\n"
                + "Supprimer, fusionner, écrire dans la branche principale ou toucher au dossier .github demandera toujours ton accord.\n\n"
                + "L’assistant peut se tromper ou suivre une consigne cachée dans un fichier. Limite ton jeton aux dépôts concernés."),
            null, "Activer", () -> run(call, () -> storeAutoWrite(account, true)), () -> { }));
    }

    private JSObject storeAutoWrite(String account, boolean enabled) throws Exception {
        if (!enabled) autoWrite = false;
        String saved = vault().read();
        JSONObject credentials = saved == null ? null : new JSONObject(saved);
        if (client == null || credentials == null || !account.equals(owner) || !account.equals(credentials.getString("account")))
            throw new GitHubMcpClient.Failure("ACCOUNT");
        save(credentials.put("autoWrite", enabled).toString());
        autoWrite = enabled;
        JSObject result = new JSObject();
        result.put("autoWrite", enabled);
        return result;
    }

    // Tools declared read-only by GitHub run directly. Everything else needs a native approval,
    // unless the user enabled the option and the action is on the short list of the client.
    // Decided here so that neither the page nor the model can skip it.
    @PluginMethod public void invoke(PluginCall call) {
        String account = call.getString("account", "");
        String name = call.getString("name", "");
        JSObject args = call.getObject("arguments");
        String shownLogin = login;
        GitHubMcpClient current = client;
        if (current == null || shownLogin == null || !account.equals(owner)) { call.reject("GitHub", "ACCOUNT"); return; }
        if (args == null || !name.matches("[A-Za-z0-9_.-]{1,128}")) { call.reject("GitHub", "UNKNOWN_TOOL"); return; }
        if (args.toString().length() > MAX_ARGUMENTS) { call.reject("GitHub", "ARGS"); return; }
        if (current.isReadOnly(name)) {
            run(call, () -> execute(current, name, args));
            return;
        }
        if (!autoWrite) {
            approve(call, account, shownLogin, name, args);
            return;
        }
        long ticket = generation;
        worker.execute(() -> {
            boolean allowed = current.canWriteWithoutAsking(name, args);
            // After a disconnection, perform() only reports the cancellation.
            if (ticket != generation || (allowed && autoWrite)) perform(call, ticket, () -> {
                JSObject result = execute(current, name, args);
                result.put("auto", true);
                return result;
            });
            else approve(call, account, shownLogin, name, args);
        });
    }

    private void approve(PluginCall call, String account, String shownLogin, String name, JSObject args) {
        getActivity().runOnUiThread(() -> {
            String preview;
            try { preview = args.toString(2); }
            catch (JSONException e) { call.reject("GitHub", "PROTOCOL"); return; }
            AlertDialog.Builder builder = new AlertDialog.Builder(getActivity()).setTitle("GitHub · @" + shownLogin)
                .setMessage("Cette opération peut modifier un dépôt. Vérifie tous ses paramètres. Son résultat sera transmis à l’assistant.");
            TextView detail = new TextView(builder.getContext());
            detail.setPadding(dp(24), dp(8), dp(24), dp(12));
            detail.setTextIsSelectable(true);
            detail.setText(name + "\n\n" + preview);
            ScrollView scroll = new ScrollView(builder.getContext());
            scroll.addView(detail);
            show(call, builder, scroll, "Autoriser une fois", () -> run(call, () -> {
                // A refresh may have replaced the client. Same accounts, same authorization.
                GitHubMcpClient active = client;
                if (active == null || !account.equals(owner) || !shownLogin.equals(login)) throw new GitHubMcpClient.Failure("ACCOUNT");
                return execute(active, name, args);
            }), () -> { });
        });
    }

    private static JSObject execute(GitHubMcpClient active, String name, JSObject args) throws Exception {
        JSObject result = new JSObject();
        result.put("text", active.invoke(name, args));
        result.put("failed", active.failed);
        return result;
    }

    @PluginMethod public void disconnect(PluginCall call) {
        generation++;
        client = null;
        autoWrite = false;
        getActivity().runOnUiThread(() -> { if (dialog != null && dialog.isShowing()) dialog.cancel(); });
        run(call, () -> {
            client = null;
            autoWrite = false;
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
