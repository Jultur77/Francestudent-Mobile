package org.francestudent.chat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SessionVault")
public final class SessionVaultPlugin extends Plugin {
    private SecureValue vault() { return new SecureValue(getContext(), "session"); }

    @PluginMethod public void read(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("value", vault().read());
            call.resolve(result);
        } catch (Exception e) { call.reject("Session indisponible. Reconnecte-toi."); }
    }

    @PluginMethod public void save(PluginCall call) {
        try {
            vault().write(call.getString("value", ""));
            call.resolve();
        } catch (Exception e) { call.reject("Impossible de mémoriser la session sur ce téléphone."); }
    }

    @PluginMethod public void remove(PluginCall call) {
        try {
            vault().remove();
            call.resolve();
        } catch (Exception e) { call.reject("Impossible d’effacer la session. Réessaie."); }
    }
}
