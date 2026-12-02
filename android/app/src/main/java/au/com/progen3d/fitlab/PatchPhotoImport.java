package au.com.progen3d.fitlab;

import android.content.ContentResolver;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.exifinterface.media.ExifInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.io.InputStream;

final class PatchPhotoImport {
    static final int MAX_VIEWS = 8;
    private static final int MAX_DIMENSION = 1200;
    private static final int MAX_JPEG_BYTES = 320_000;

    private PatchPhotoImport() {}

    static JSONObject read(ContentResolver resolver, Uri uri, int index) throws IOException, JSONException {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            throw new IOException("The picker did not return a content URI");
        }
        return decode(() -> open(resolver, uri), displayName(resolver, uri, index));
    }

    private interface PhotoInput {
        InputStream open() throws IOException;
    }

    private static JSONObject decode(File file, String name) throws IOException, JSONException {
        return decode(() -> Files.newInputStream(file.toPath()), name);
    }

    private static JSONObject decode(PhotoInput source, String name) throws IOException, JSONException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream input = source.open()) {
            BitmapFactory.decodeStream(input, null, options);
        }
        if (options.outWidth <= 0 || options.outHeight <= 0 ||
                (long) options.outWidth * options.outHeight > 100_000_000L) {
            throw new IOException("The photo cannot be decoded at a supported size");
        }
        int originalWidth = options.outWidth, originalHeight = options.outHeight;
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > MAX_DIMENSION) {
            options.inSampleSize *= 2;
        }
        Matrix transform = new Matrix();
        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try (InputStream input = source.open()) {
            ExifInterface exif = new ExifInterface(input);
            orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (exif.isFlipped()) transform.postScale(-1, 1);
            transform.postRotate(exif.getRotationDegrees());
        } catch (IOException unsupportedMetadata) {
            // Some decodable image formats do not supply EXIF metadata.
        }
        Bitmap bitmap;
        try (InputStream input = source.open()) {
            bitmap = BitmapFactory.decodeStream(input, null, options);
        }
        if (bitmap == null) throw new IOException("Could not decode photo");
        Bitmap oriented = bitmap;
        try {
            if (!transform.isIdentity()) {
                oriented = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), transform, true);
            }
            ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
            if (!oriented.compress(Bitmap.CompressFormat.JPEG, 90, jpeg) || jpeg.size() > MAX_JPEG_BYTES) {
                jpeg.reset();
                if (!oriented.compress(Bitmap.CompressFormat.JPEG, 72, jpeg) || jpeg.size() > MAX_JPEG_BYTES) {
                    throw new IOException("Photo preview exceeds the supported size");
                }
            }
            return new JSONObject().put("name", name)
                    .put("sourceWidth", originalWidth).put("sourceHeight", originalHeight)
                    .put("orientation", orientation).put("previewWidth", oriented.getWidth())
                    .put("previewHeight", oriented.getHeight()).put("url",
                    "data:image/jpeg;base64," + Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP));
        } finally {
            if (oriented != bitmap) oriented.recycle();
            bitmap.recycle();
        }
    }

    static JSONObject readProjectPhoto(ContentResolver resolver, Uri uri, int index, File originals)
            throws IOException, JSONException {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) throw new IOException("Invalid photo URI");
        String name = displayName(resolver, uri, index);
        if (!originals.isDirectory() && !originals.mkdirs()) throw new IOException("Could not open photo storage");
        File staged = File.createTempFile("import-", ".tmp", originals);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long size = 0;
            try (InputStream input = open(resolver, uri); FileOutputStream out = new FileOutputStream(staged)) {
                byte[] buffer = new byte[16384];
                int n;
                while ((n = input.read(buffer)) != -1) {
                    if ((size += n) > 40_000_000) throw new IOException("The original exceeds 40 MB");
                    digest.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                }
                out.getFD().sync();
            }
            StringBuilder hash = new StringBuilder(64);
            for (byte value : digest.digest()) {
                hash.append(Character.forDigit(value >> 4 & 15, 16));
                hash.append(Character.forDigit(value & 15, 16));
            }
            File original = new File(originals, hash + ".photo");
            JSONObject preview = decode(staged, name);
            if (!original.exists()) Files.move(staged.toPath(), original.toPath(), StandardCopyOption.ATOMIC_MOVE);
            return preview.put("originalHash", hash.toString()).put("originalBytes", size);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IOException("Could not hash the photo", impossible);
        } finally {
            Files.deleteIfExists(staged.toPath());
        }
    }

    private static InputStream open(ContentResolver resolver, Uri uri) throws IOException {
        InputStream stream = resolver.openInputStream(uri);
        if (stream == null) throw new IOException("No image stream");
        return stream;
    }

    private static String displayName(ContentResolver resolver, Uri uri, int index) {
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.isEmpty()) return name.substring(0, Math.min(100, name.length()));
            }
        }
        return "Photo " + index;
    }
}
