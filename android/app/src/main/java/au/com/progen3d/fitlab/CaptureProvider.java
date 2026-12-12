package au.com.progen3d.fitlab;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.UUID;

/** Non-exported. A camera receives a temporary grant for exactly one random JPEG. */
public final class CaptureProvider extends ContentProvider {
    static Uri prepare(Context context) throws IOException {
        File dir = new File(context.getCacheDir(), "capture");
        if (!dir.isDirectory() && !dir.mkdir()) throw new IOException();
        File[] previous = dir.listFiles();
        if (previous != null) for (File f : previous) {
            if (f.lastModified() < System.currentTimeMillis() - 86400000L) f.delete();
        }
        File photo = new File(dir, UUID.randomUUID() + ".jpg");
        if (!photo.createNewFile()) throw new IOException();
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".capture")
                .appendPath(photo.getName()).build();
    }

    static File file(Context context, Uri uri) {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("[0-9a-f-]{36}\\.jpg") || uri.getPathSegments().size() != 1
                || !(context.getPackageName() + ".capture").equals(uri.getAuthority())) {
            throw new IllegalArgumentException("Invalid capture");
        }
        return new File(new File(context.getCacheDir(), "capture"), name);
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(getContext(), uri);
        if (!f.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.parseMode(mode) & ~ParcelFileDescriptor.MODE_CREATE);
    }
    @Override public Cursor query(Uri uri, String[] projection, String where, String[] args, String sort) {
        File f = file(getContext(), uri);
        String[] keys = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(keys);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String k : keys) {
            if (OpenableColumns.DISPLAY_NAME.equals(k)) row.add("Camera.jpg");
            else if (OpenableColumns.SIZE.equals(k)) row.add(f.length());
            else row.add(null);
        }
        return cursor;
    }
    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException(); }
}
