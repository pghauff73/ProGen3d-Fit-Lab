package au.com.progen3d.fitlab;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class NativeScreenArray {
    private static final String ASSET_DIRECTORY = "native-screen-array/";
    private static final String[] SAMPLE_FILES = {
        "manifest.json", "scene.p3d", "geometry.obj", "materials.tsv",
        "front.ppm", "front-mask.pgm", "high.ppm", "high-mask.pgm", "side.ppm", "side-mask.pgm",
    };
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final boolean AVAILABLE = loadLibrary();

    private NativeScreenArray() {}

    private static boolean loadLibrary() {
        try {
            System.loadLibrary("fitlab_screen_array");
            return true;
        } catch (UnsatisfiedLinkError unavailable) {
            return false;
        }
    }

    static boolean isAvailable() {
        return AVAILABLE;
    }

    interface ResultCallback {
        void completed(JSONObject result);
    }

    static void runSample(Context context, ResultCallback callback) {
        Context app = context.getApplicationContext();
        WORKER.execute(() -> {
            JSONObject result;
            try {
                result = fitSample(app);
            } catch (IOException | JSONException | RuntimeException problem) {
                result = errorResult("The native sample fit could not finish.");
            }
            callback.completed(result);
        });
    }

    static void auditProject(Context context, String request, ResultCallback callback) {
        Context app = context.getApplicationContext();
        WORKER.execute(() -> {
            JSONObject result;
            String jobId = "";
            try {
                JSONObject payload = new JSONObject(request);
                jobId = payload.getString("jobId");
                result = fitProject(app, payload);
            } catch (IOException | JSONException | RuntimeException problem) {
                android.util.Log.w("FitLab", "Project audit failed", problem);
                result = errorResult("Screen-array could not complete the project audit.");
            }
            try { result.put("jobId", jobId); }
            catch (JSONException impossible) { throw new AssertionError(impossible); }
            callback.completed(result);
        });
    }

    private static JSONObject fitProject(Context app, JSONObject request) throws IOException, JSONException {
        File directory = Files.createTempDirectory(app.getCacheDir().toPath(), "screen-project-").toFile();
        try {
            String mesh = request.getString("mesh");
            if (mesh.length() > 160_000) throw new IOException("Chair geometry exceeds the audit limit");
            for (String line : mesh.split("\\n")) {
                if (!line.trim().isEmpty() && !line.startsWith("# ") && !line.startsWith("g ")
                        && !line.startsWith("v ") && !line.startsWith("f ")) {
                    throw new IOException("Invalid chair geometry");
                }
            }
            writeText(directory, "chair.obj", mesh);
            int intensity = request.optInt("intensity", 800);
            if (intensity < 100 || intensity > 3000) throw new IOException("Invalid lighting intensity");
            writeText(directory, "scene.p3d", "Start -> Light(FitKey type(Directional) "
                    + "direction(.4 -.7 -1) lux(" + intensity + ") shadow(off))\n");
            try (InputStream source = app.getAssets().open(ASSET_DIRECTORY + "materials.tsv")) {
                Files.copy(source, new File(directory, "materials.tsv").toPath());
            }
            double fov = request.getDouble("fov");
            if (!Double.isFinite(fov) || fov < 20 || fov > 75) throw new IOException("Invalid field of view");
            JSONArray supplied = request.getJSONArray("views");
            if (supplied.length() < 2 || supplied.length() > 8) throw new IOException("Two to eight views required");
            JSONArray views = new JSONArray();
            int fitViews = 0;
            for (int i = 0; i < supplied.length(); i++) {
                JSONObject item = supplied.getJSONObject(i);
                String role = item.getString("role");
                if ("fit".equals(role)) fitViews++;
                else if (!"holdout".equals(role)) throw new IOException("Invalid photo role");
                String photo = "photo-" + i + ".jpg", target = "mask-" + i + ".png";
                writeImage(directory, photo, item.getString("photo"), "image/jpeg");
                writeImage(directory, target, item.getString("target"), "image/png");
                JSONObject camera = item.getJSONObject("camera");
                JSONObject view = new JSONObject().put("name", "view-" + i).put("role", role)
                        .put("image", photo).put("score_mask", target)
                        .put("camera", new JSONObject().put("eye", vector(camera.getJSONArray("eye"), 3))
                                .put("lookat", vector(camera.getJSONArray("lookat"), 3)));
                if (item.has("excluded")) {
                    String excluded = "occlusion-" + i + ".png";
                    writeImage(directory, excluded, item.getString("excluded"), "image/png");
                    view.put("occlusion_mask", excluded);
                }
                if (item.has("patchMask")) {
                    String patchMask = "patch-mask-" + i + ".png";
                    writeImage(directory, patchMask, item.getString("patchMask"), "image/png");
                    view.put("patch_mask", patchMask);
                }
                JSONArray annotations = item.optJSONArray("landmarks");
                if (annotations != null && annotations.length() <= 16) {
                    JSONArray marks = new JSONArray();
                    for (int j = 0; j < annotations.length(); j++) {
                        JSONObject mark = annotations.getJSONObject(j);
                        marks.put(new JSONObject().put("world", vector(mark.getJSONArray("world"), 3))
                                .put("pixel", vector(mark.getJSONArray("pixel"), 2))
                                .put("visible", mark.optBoolean("visible", true)));
                    }
                    view.put("leg_landmarks", marks);
                }
                views.put(view);
            }
            if (fitViews < 2) throw new IOException("Two fitting views required");
            JSONObject manifest = new JSONObject().put("scene", "scene.p3d").put("leg_model", "chair.obj")
                    .put("material", "SOR_ChairFabric").put("env_registry", "materials.tsv")
                    .put("output", "fit-report.json").put("views", views)
                    .put("base_color", new JSONArray().put(.35).put(.3).put(.25))
                    .put("fov", new JSONObject().put("min", fov).put("max", fov + .01)
                            .put("step", .02).put("fine_step", .02));
            if (request.optBoolean("searchLight", true)) {
                manifest.put("light_search", new JSONObject().put("light_id", "FitKey")
                        .put("intensity_units", "lux").put("intensities", new JSONArray()
                                .put(Math.max(100, intensity - 200)).put(Math.min(3000, intensity + 200))));
            }
            JSONObject patch = request.optJSONObject("texture");
            if (patch != null) {
                writeImage(directory, "appearance.png", patch.getString("pixels"), "image/png");
                patch = patchPlacement(patch).put("enabled", false);
                manifest.put("patch_texture", patch);
            }
            JSONObject baseline = runManifest(directory, manifest);
            if (patch == null) return baseline;

            // Freeze the selected light before comparing the same covered patch pixels.
            Files.copy(new File(directory, "fit-report.selected-light.p3d").toPath(),
                    new File(directory, "locked-light.p3d").toPath(), StandardCopyOption.REPLACE_EXISTING);
            manifest.put("scene", "locked-light.p3d").remove("light_search");
            JSONObject fixed = runManifest(directory, manifest);
            patch.put("enabled", true);
            JSONObject textured = runManifest(directory, manifest);
            boolean validated = validatesTexture(fixed.getJSONObject("report"),
                    textured.getJSONObject("report"), supplied);
            boolean enabled = request.optBoolean("scoreTexture") && validated;
            JSONObject chosen = enabled ? textured : baseline;
            return chosen.put("fixedRawReport", fixed.getString("nativeRawReport"))
                    .put("textureRawReport", textured.getString("nativeRawReport"))
                    .put("searchRawReport", baseline.getString("nativeRawReport"))
                    .put("textureValidated", validated).put("scoringMode", enabled ? "texture" : "albedo");
        } finally {
            File[] files = directory.listFiles();
            if (files != null) for (File file : files) file.delete();
            directory.delete();
        }
    }

    private static boolean validatesTexture(JSONObject fixed, JSONObject textured, JSONArray views)
            throws JSONException {
        JSONArray a = fixed.getJSONArray("views"), b = textured.getJSONArray("views");
        boolean compared = false;
        for (int i = 0; i < views.length(); i++) {
            JSONObject suppliedView = views.getJSONObject(i);
            if (!suppliedView.optBoolean("sameFaceHoldout")) continue;
            if (!"holdout".equals(suppliedView.optString("role"))) return false;
            JSONObject first = a.getJSONObject(i).getJSONObject("rendered_patch");
            JSONObject second = b.getJSONObject(i).getJSONObject("rendered_patch");
            int count = first.optInt("compared_pixels");
            if (count < 32 || count != second.optInt("compared_pixels")
                    || first.optInt("eligible_pixels") <= 0
                    || count / (double) first.optInt("eligible_pixels") < .35
                    || first.isNull("mean_linear_rgb_error") || second.isNull("mean_linear_rgb_error")
                    || second.getDouble("mean_linear_rgb_error") >= first.getDouble("mean_linear_rgb_error")) return false;
            compared = true;
        }
        return compared;
    }

    private static JSONObject patchPlacement(JSONObject source) throws JSONException, IOException {
        JSONObject result = new JSONObject().put("image", "appearance.png")
                .put("repeat", source.optBoolean("repeat"));
        for (String field : new String[]{"origin", "axis_u", "axis_v"}) {
            result.put(field, vector(source.getJSONArray(field), 3));
        }
        for (String field : new String[]{"patch_width", "patch_height", "tile_width", "tile_height",
                "offset_u", "offset_v", "plane_tolerance", "rotation_degrees", "normal_sign"}) {
            double value = source.getDouble(field);
            if (!Double.isFinite(value) || Math.abs(value) > 10_000) throw new IOException("Invalid " + field);
            result.put(field, value);
        }
        return result;
    }

    private static JSONArray vector(JSONArray source, int size) throws JSONException, IOException {
        if (source.length() != size) throw new IOException("Invalid coordinate vector");
        JSONArray safe = new JSONArray();
        for (int i = 0; i < size; i++) {
            double number = source.getDouble(i);
            if (!Double.isFinite(number) || Math.abs(number) > 100_000) throw new IOException("Invalid coordinate");
            safe.put(number);
        }
        return safe;
    }

    private static JSONObject runManifest(File directory, JSONObject manifest) throws IOException, JSONException {
        writeText(directory, "manifest.json", manifest.toString());
        byte[] summary = fit(new File(directory, "manifest.json").getAbsolutePath());
        String raw = readText(directory, "fit-report.json");
        return new JSONObject().put("summary", new JSONObject(new String(summary, StandardCharsets.UTF_8)))
                .put("report", new JSONObject(raw)).put("nativeRawReport", raw)
                .put("grammar", readText(directory, "fit-report.selected-light.p3d"));
    }

    private static void writeText(File directory, String name, String value) throws IOException {
        Files.write(new File(directory, name).toPath(), value.getBytes(StandardCharsets.UTF_8));
    }

    private static void writeImage(File directory, String name, String data, String mime) throws IOException {
        String prefix = "data:" + mime + ";base64,";
        if (!data.startsWith(prefix) || data.length() > 650_000) throw new IOException("Invalid project image");
        Files.write(new File(directory, name).toPath(), Base64.decode(data.substring(prefix.length()), Base64.NO_WRAP));
    }

    private static JSONObject fitSample(Context app) throws IOException, JSONException {
        File directory = Files.createTempDirectory(app.getCacheDir().toPath(), "screen-array-").toFile();
        try {
            AssetManager assets = app.getAssets();
            for (String name : SAMPLE_FILES) {
                try (InputStream input = assets.open(ASSET_DIRECTORY + name)) {
                    Files.copy(input, new File(directory, name).toPath());
                }
            }
            JSONObject manifest = new JSONObject(readText(directory, "manifest.json"));
            return runManifest(directory, manifest);
        } finally {
            File[] files = directory.listFiles();
            if (files != null) {
                for (File file : files) file.delete();
            }
            directory.delete();
        }
    }

    private static String readText(File directory, String fileName) throws IOException {
        return new String(Files.readAllBytes(new File(directory, fileName).toPath()), StandardCharsets.UTF_8);
    }

    private static JSONObject errorResult(String message) {
        try {
            return new JSONObject().put("error", message);
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static native double[] curveOwners(double[] triangles, double[] probes);

    private static double[] coordinates(JSONArray values, int limit) throws JSONException {
        if (values.length() > limit) throw new JSONException("Oversized probe input");
        double[] result = new double[values.length()];
        for (int i=0;i<result.length;i++) result[i]=values.getDouble(i);
        return result;
    }

    static void queryCurves(String request, ResultCallback callback) {
        WORKER.execute(() -> {
            try {
                JSONObject input = new JSONObject(request);
                if (input.getInt("version") != 1) throw new JSONException("Unknown probe format");
                double[] hits = curveOwners(coordinates(input.getJSONArray("triangles"),8192),
                        coordinates(input.getJSONArray("probes"),4096));
                if (hits == null) throw new JSONException("Invalid geometry");
                callback.completed(new JSONObject().put("hits",new JSONArray(hits)));
            } catch (RuntimeException | JSONException failure) {
                callback.completed(errorResult("Visibility query failed"));
            }
        });
    }

    static native byte[] fit(String manifestPath) throws IOException;
}
