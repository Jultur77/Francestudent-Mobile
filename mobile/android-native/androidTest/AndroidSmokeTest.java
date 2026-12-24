package org.francestudent.chat;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Run on a clean emulator. Never submits credentials or requires an account. */
@RunWith(AndroidJUnit4.class)
public class AndroidSmokeTest {
    private static String evaluate(ActivityScenario<MainActivity> app, String script) throws Exception {
        LinkedBlockingQueue<String> result = new LinkedBlockingQueue<>();
        app.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(script, result::offer));
        String value = result.poll(20, TimeUnit.SECONDS);
        assertNotNull("WebView did not respond", value);
        return value;
    }

    private static void waitFor(ActivityScenario<MainActivity> app, String expression) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 60000;
        while (SystemClock.elapsedRealtime() < deadline) {
            if ("true".equals(evaluate(app, "Boolean(" + expression + ")"))) return;
            SystemClock.sleep(300);
        }
        fail("WebView did not reach expected state: " + expression);
    }

    private static int bottomMargin(View webView) {
        return ((ViewGroup.MarginLayoutParams) webView.getLayoutParams()).bottomMargin;
    }

    @Test public void keepsTheMessageFieldAboveTheKeyboard() throws Exception {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM);
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            evaluate(app, "$('login-screen').classList.add('hidden'); $('app').classList.remove('hidden');" +
                "window.fullHeight = innerHeight; true");
            int[] closedMargin = new int[1];
            int[] keyboard = new int[1];
            // WebView asks for fresh insets whenever its size changes. Add the simulated keyboard
            // to every dispatch, as the system does while a real one is open.
            app.onActivity(activity -> {
                View webView = activity.getBridge().getWebView();
                closedMargin[0] = bottomMargin(webView);
                keyboard[0] = webView.getHeight() / 2;
                ViewCompat.setOnApplyWindowInsetsListener((View) webView.getParent(), (view, insets) ->
                    new WindowInsetsCompat.Builder(insets)
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, keyboard[0]))
                        .build());
                ViewCompat.requestApplyInsets(webView);
            });
            waitFor(app, "innerHeight < fullHeight * 0.7 && $('prompt').getBoundingClientRect().height > 0 " +
                "&& $('prompt').getBoundingClientRect().bottom <= innerHeight");
            app.onActivity(activity -> {
                View webView = activity.getBridge().getWebView();
                assertEquals("Room for the keyboard", keyboard[0], bottomMargin(webView));
                ViewCompat.setOnApplyWindowInsetsListener((View) webView.getParent(), null);
                ViewCompat.requestApplyInsets(webView);
            });
            waitFor(app, "innerHeight > fullHeight * 0.9");
            app.onActivity(activity -> assertEquals("Original margin once closed", closedMargin[0],
                bottomMargin(activity.getBridge().getWebView())));
        }
    }

    @Test public void opensLoginAndForgetsTheOldGithubToken() throws Exception {
        // A fictitious value, as left behind by version 1.6.8 and earlier.
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        new SecureValue(context, "github").write("ancienne valeur");
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            app.onActivity(activity -> {
                assertEquals("FranceStudent", activity.getApplicationInfo().loadLabel(activity.getPackageManager()).toString());
                assertEquals("FranceStudent", activity.getTitle().toString());
                for (String name : new String[]{"ChatStream", "SessionVault", "FileSaver", "ReplyNotifications"}) {
                    assertNotNull(name, activity.getBridge().getPlugin(name));
                }
                for (String name : new String[]{"GitHubMcp", "IDELinkVault", "QRScanner"}) {
                    assertNull(name, activity.getBridge().getPlugin(name));
                }
            });
            assertNull("Old GitHub token", new SecureValue(context, "github").read());
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            assertEquals("Capacitor platform", "true", evaluate(app, "onAndroid()"));
            assertEquals("true", evaluate(app, "document.title === 'FranceStudent'"));
            assertEquals("Login initialized", "true", evaluate(app, "!$('login-error').textContent"));
            assertEquals("No session cookie field", "true", evaluate(app, "!document.querySelector('.cookie-login')"));
            assertEquals("No GitHub token button", "true", evaluate(app, "!$('github-connect')"));
            assertEquals("\"password\"", evaluate(app, "$('password-input').type"));
            assertEquals("\"text\"", evaluate(app, "$('password-reveal').click(); $('password-input').type"));
            assertEquals("\"password\"", evaluate(app, "$('password-reveal').click(); $('password-input').type"));
            assertEquals("true", evaluate(app, "document.querySelector('#password-input').value === ''"));
        }
    }

    @Test public void refreshesAllThreeSuggestionsWithoutSendingOrLosingDraft() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            evaluate(app, "$('login-screen').classList.add('hidden'); $('app').classList.remove('hidden');" +
                "window.ideas = () => Array.from(document.querySelectorAll('[data-starter]'), b => b.textContent);" +
                "window.firstIdeas = ideas(); $('prompt').value='mon brouillon'; true");
            waitFor(app, "document.querySelector('#empty-state .desk-art').naturalWidth > 0");
            assertEquals("true", evaluate(app, "new Set(firstIdeas).size === 3"));
            assertEquals("true", evaluate(app, "$('more-starters').click(); " +
                "ideas().every(label => !firstIdeas.includes(label)) && $('prompt').value === 'mon brouillon'"));
            assertEquals("true", evaluate(app, "document.querySelector('[data-starter]').click(); " +
                "$('prompt').value.endsWith('mon brouillon') && $('prompt').value.length > 13 && !currentId && !busy"));
            assertEquals("true", evaluate(app, "window.secondIdeas = ideas(); $('quick-new').click(); " +
                "ideas().every(label => !secondIdeas.includes(label))"));
        }
    }

    @Test public void filtersDiscussionsAndClosesActionsBeforeTheDrawer() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            // In-memory discussions only. No account, token or server calls.
            evaluate(app, "$('login-screen').classList.add('hidden'); $('app').classList.remove('hidden');" +
                "store.conversations=[{id:'a',title:'Révision',messages:[],pinned:true}," +
                "{id:'b',title:'Algèbre',messages:[]}]; renderHistory(); if(innerWidth<=768) $('menu-toggle').click(); true");
            waitFor(app, "$('sidebar').getBoundingClientRect().left >= -1 && document.querySelectorAll('.history-open').length === 2");
            assertEquals("true", evaluate(app, "Array.from(document.querySelectorAll('.drawer-shortcuts button'), b=>b.id).join(',') === 'projects-open,library-open' " +
                "&& typeof openFranceIDE === 'undefined' && !document.getElementById('france-ide-open')"));
            assertEquals("true", evaluate(app, "$('search-input').value='revision'; " +
                "$('search-input').dispatchEvent(new Event('input')); document.querySelectorAll('.history-open').length === 1"));
            assertEquals("true", evaluate(app, "$('search-clear').click(); $('history-pinned').click(); " +
                "document.querySelectorAll('.history-open').length === 1 && document.querySelector('.history-title').textContent === 'Révision'"));
            assertEquals("true", evaluate(app, "document.querySelector('.history-more').click(); " +
                "$('conv-menu').getBoundingClientRect().height > 0 && $('conv-pin').textContent.includes('Désépingler')"));
            assertEquals("true", evaluate(app, "handleAndroidBack() && $('conv-menu').classList.contains('hidden') " +
                "&& (innerWidth > 768 || $('sidebar').classList.contains('open'))"));
            assertEquals("true", evaluate(app, "innerWidth > 768 || (handleAndroidBack() && $('overlay').classList.contains('hidden'))"));
        }
    }

    @Test public void runsTheCanvasPreviewIsolated() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            // The page reports through its own storage whether it could reach the application.
            evaluate(app, "$('login-screen').classList.add('hidden'); $('app').classList.remove('hidden');" +
                "window.fence = String.fromCharCode(96).repeat(3);" +
                "window.page = ['<!DOCTYPE html>', '<title>Essai</title>', '<p>Bonjour</p>', '<script>', 'let etat = \"isole\";'," +
                "'try { if (parent.document) etat = \"ouvert\"; } catch (error) { }'," +
                "'localStorage.setItem(\"etat\", etat);', '</script>'].join('\\n');" +
                "store.conversations=[{id:'c',title:'Canvas',messages:[{role:'user',content:'Crée un jeu'}," +
                "{role:'assistant',content:'Voici.\\n' + fence + 'html\\n' + page + '\\n' + fence}]}];" +
                "currentId='c'; renderMessages(); true");
            waitFor(app, "document.querySelector('.canvas-card')");
            assertEquals("Canvas opened", "true", evaluate(app, "document.querySelector('.canvas-card').click(); " +
                "Boolean(canvasView) && !$('canvas-panel').hidden && !canvasView.frame.sandbox.contains('allow-same-origin')"));
            waitFor(app, "Object.values(currentConversation().canvasData || {}).some(data => data.etat)");
            assertEquals("Preview isolated", "true", evaluate(app,
                "Object.values(currentConversation().canvasData).every(data => data.etat === 'isole')"));
            assertEquals("Back closes the canvas", "true", evaluate(app,
                "handleAndroidBack() && !canvasView && $('canvas-panel').hidden"));
            evaluate(app, "store.conversations=[]; currentId=null; saveStore(); true");
        }
    }

    @Test public void recoveryDialogCanRecreateTheWebView() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)')");
            // Exercise the same recovery UI without deliberately crashing the renderer.
            app.onActivity(activity -> activity.showDisplayRecovery(activity.getBridge().getWebView()));
            onView(withText("Rouvrir")).inRoot(isDialog()).perform(click());
            waitFor(app, "document.querySelector('#login-screen:not(.hidden)') && !document.getElementById('startup-screen')");
            assertEquals("true", evaluate(app, "onAndroid() && !$('login-error').textContent"));
        }
    }

    @Test public void roundTripsASeparateTestValueUsingThePlatformKeystore() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SecureValue test = new SecureValue(context, "instrumentation");
        try {
            test.write("Donnée de contrôle");
            assertEquals("Donnée de contrôle", new SecureValue(context, "instrumentation").read());
            test.write("Autre valeur");
            assertEquals("Autre valeur", test.read());
        } finally {
            test.remove();
        }
        assertNull(test.read());
    }
}
