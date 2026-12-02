package au.com.progen3d.fitlab;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapRegionDecoder;
import android.graphics.ColorSpace;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.RectF;
import android.util.Base64;
import androidx.exifinterface.media.ExifInterface;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.CancellationException;

/** Original source data, with all public coordinates in the upright image. */
final class OrientedPhoto {
    private interface Source { InputStream open() throws IOException; }
    private final Source bytes;
    private final Matrix rotation = new Matrix(), uprightToRaw = new Matrix();
    final String name, digest;
    final int width, height, orientation;

    OrientedPhoto(String name, AssetManager assets, File originals) throws IOException {
        this.name = name;
        String path;
        switch(name) {
            case "front": path = "Screenshot_20261129_082631_Chrome~2.webp"; break;
            case "oblique": path = "Screenshot_20261129_082610_Chrome.webp"; break;
            case "back": path = "Screenshot_20261129_082620_Chrome(1).webp"; break;
            case "side": path = "Screenshot_20261129_082626_Chrome.webp"; break;
            default: path = null;
        }
        if (path != null) {
            String asset = "chair-leg-study/" + path;
            bytes = () -> assets.open(asset);
        } else {
            if (!name.matches("[a-f0-9]{64}")) throw new IOException("Unknown original photograph.");
            File file = new File(originals, name + ".photo");
            bytes = () -> Files.newInputStream(file.toPath());
        }
        try {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            try (InputStream stream=bytes.open()) {
                byte[] buffer = new byte[16384];
                for (int n; (n=stream.read(buffer))!=-1;) {
                    checkCancelled();
                    hash.update(buffer,0,n);
                }
            }
            StringBuilder hex = new StringBuilder(64);
            for (byte b : hash.digest()) hex.append(Character.forDigit(b>>>4 & 15,16))
                    .append(Character.forDigit(b & 15,16));
            digest=hex.toString();
        } catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
        if (path==null && !digest.equals(name)) throw new IOException("Stored original photo failed the digest check.");

        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream stream=bytes.open()) { BitmapFactory.decodeStream(stream,null,bounds); }
        int w=bounds.outWidth,h=bounds.outHeight;
        if (w<1 || h<1 || (long)w*h>100_000_000L) throw new IOException("Unsupported original dimensions.");
        int tag = 1;
        try (InputStream stream=bytes.open()) {
            tag=new ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
        } catch (IOException unsupported) { /* Decodable image without EXIF. */ }
        orientation = tag >= 1 && tag <= 8 ? tag : 1;
        float[][] matrices = {{1,0,0,0,1,0}, {-1,0,w,0,1,0}, {-1,0,w,0,-1,h}, {1,0,0,0,-1,h},
                {0,1,0,1,0,0}, {0,-1,h,1,0,0}, {0,-1,h,-1,0,w}, {0,1,0,-1,0,w}};
        float[] a=matrices[orientation-1];
        rotation.setValues(new float[]{a[0],a[1],0,a[3],a[4],0,0,0,1});
        Matrix rawToUpright=new Matrix();
        rawToUpright.setValues(new float[]{a[0],a[1],a[2],a[3],a[4],a[5],0,0,1});
        if (!rawToUpright.invert(uprightToRaw)) throw new IOException("Invalid photo orientation.");
        width=orientation<=4?w:h;
        height=orientation<=4?h:w;
    }

    static void checkCancelled() {
        if (Thread.currentThread().isInterrupted()) throw new CancellationException();
    }

    private BitmapFactory.Options options() {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inScaled = false;
        o.inPreferredConfig = Bitmap.Config.ARGB_8888;
        o.inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB);
        return o;
    }

    private Bitmap upright(Bitmap raw) throws IOException {
        if (raw==null) throw new IOException("Could not decode the original photo.");
        if (rotation.isIdentity()) return raw;
        try {
            return Bitmap.createBitmap(raw,0,0,raw.getWidth(),raw.getHeight(),rotation,false);
        } finally { raw.recycle(); }
    }

    String preview() throws IOException {
        BitmapFactory.Options o = options();
        o.inSampleSize=1;
        while (Math.max(width,height)/o.inSampleSize>1440) o.inSampleSize*=2;
        try (InputStream stream=bytes.open()) {
            Bitmap image=upright(BitmapFactory.decodeStream(stream,null,o));
            try { return dataUrl(image,Bitmap.CompressFormat.JPEG,86); } finally { image.recycle(); }
        }
    }

    @SuppressWarnings("deprecation")
    Bitmap region(Rect rect) throws IOException {
        RectF mapped = new RectF(rect);
        uprightToRaw.mapRect(mapped);
        Rect rawRect = new Rect();
        mapped.round(rawRect);
        try (InputStream stream=bytes.open()) {
            Bitmap bitmap;
            if (rect.width()==width && rect.height()==height) {
                bitmap=upright(BitmapFactory.decodeStream(stream,null,options()));
            } else if ((long)width*height<=Math.min(3_000_000L,Runtime.getRuntime().maxMemory()/64L)) {
                // Small sources fit comfortably in memory. A full decode keeps cropped JPEG/WebP pixels
                // identical to the already-inspected entire image, including codec edge handling.
                Bitmap full=upright(BitmapFactory.decodeStream(stream,null,options()));
                try { bitmap=Bitmap.createBitmap(full,rect.left,rect.top,rect.width(),rect.height()); }
                finally { full.recycle(); }
            } else {
                BitmapRegionDecoder decoder=BitmapRegionDecoder.newInstance(stream,false);
                if (decoder==null) throw new IOException("This photo format does not support region decoding.");
                try { bitmap=upright(decoder.decodeRegion(rawRect,options())); }
                finally { decoder.recycle(); }
            }
            if (bitmap.getWidth()!=rect.width() || bitmap.getHeight()!=rect.height()) {
                bitmap.recycle();
                throw new IOException("Incorrect source region dimensions.");
            }
            return bitmap;
        }
    }

    static String dataUrl(Bitmap bitmap,Bitmap.CompressFormat format,int quality) throws IOException {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        if (!bitmap.compress(format,quality,out)) throw new IOException("Could not encode photo display.");
        String type=format==Bitmap.CompressFormat.PNG?"png":"jpeg";
        return "data:image/"+type+";base64,"+Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
    }
}
