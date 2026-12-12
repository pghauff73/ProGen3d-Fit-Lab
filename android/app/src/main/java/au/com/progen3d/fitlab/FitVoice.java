package au.com.progen3d.fitlab;

import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

/** Speech for guidance and AI replies, using only an installed offline voice. */
final class FitVoice {
    private final WebView web;
    private TextToSpeech engine;
    private boolean closed, ready;
    private String pending;
    private volatile String status = "untested";
    private String current;
    private int sequence;
    String state() { return status; }

    private void update(String id, String value) {
        web.post(() -> { if (!closed && id.equals(current)) status = value; });
    }
    FitVoice(WebView web) { this.web = web; }

    @JavascriptInterface public void speak(String text) {
        if (text == null || text.length() > 3500) return;
        web.post(() -> {
            if (closed) return;
            pending = text;
            current = "fit-" + ++sequence;
            status = text.isEmpty() ? "stopped" : "requested";
            if (text.isEmpty()) {
                if (engine != null) engine.stop();
            } else if (engine == null) {
                engine = new TextToSpeech(web.getContext().getApplicationContext(),
                        status -> web.post(() -> initialize(status)));
            } else if (ready) play();
        });
    }

    private void initialize(int status) {
        if (closed) return;
        if (status == TextToSpeech.SUCCESS && engine.getVoices() != null) {
            for (Voice voice : engine.getVoices()) {
                if (!voice.isNetworkConnectionRequired() && "en".equals(voice.getLocale().getLanguage())
                        && !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                        && engine.setVoice(voice) == TextToSpeech.SUCCESS) {
                    engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String id) { update(id, "speaking"); }
                        @Override public void onDone(String id) { update(id, "completed"); }
                        @Override public void onError(String id) { update(id, "error"); }
                        @Override public void onStop(String id, boolean interrupted) { update(id, "stopped"); }
                    });
                    ready = true;
                    play();
                    return;
                }
            }
        }
        unavailable();
    }

    private void play() {
        if (!pending.isEmpty() && engine.speak(pending, TextToSpeech.QUEUE_FLUSH, null, current) == TextToSpeech.ERROR) unavailable();
    }

    private void unavailable() {
        status = "unavailable";
        if (engine != null) engine.shutdown();
        ready = false;
        engine = null;
        web.evaluateJavascript("window.FitCoach?.unavailable()", null);
    }

    void close() {
        closed = true;
        if (engine != null) { engine.stop(); engine.shutdown(); }
    }
}
