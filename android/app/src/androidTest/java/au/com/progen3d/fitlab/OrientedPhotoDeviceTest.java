package au.com.progen3d.fitlab;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Rect;
import androidx.exifinterface.media.ExifInterface;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Locale;

import static org.junit.Assert.*;

public final class OrientedPhotoDeviceTest {
    @Test public void eightExifOrientationsAgreeForFullImageAndSourceCrop() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File dir=Files.createTempDirectory(context.getCacheDir().toPath(),"pixel-orientation-").toFile();
        final int w=24,h=16;
        int[] raw=new int[w*h];
        for(int y=0;y<h;y++) for(int x=0;x<w;x++)
            raw[y*w+x]=0xff000000 | x*8<<16 | y*12<<8 | (x+y)*5;
        Bitmap bitmap=Bitmap.createBitmap(raw,w,h,Bitmap.Config.ARGB_8888);
        Bitmap decoded=null;
        try {
            for(int tag=1;tag<=8;tag++) {
                File stage=new File(dir,"temp.jpg");
                try(FileOutputStream out=new FileOutputStream(stage)) { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG,100,out)); }
                ExifInterface exif=new ExifInterface(stage);
                exif.setAttribute(ExifInterface.TAG_ORIENTATION,Integer.toString(tag));
                exif.saveAttributes();
                byte[] bytes=Files.readAllBytes(stage.toPath());
                StringBuilder sha=new StringBuilder();
                for (byte b:MessageDigest.getInstance("SHA-256").digest(bytes)) sha.append(String.format(Locale.ROOT,"%02x",b&255));
                File original=new File(dir,sha+".photo");
                Files.move(stage.toPath(),original.toPath());
                OrientedPhoto photo=new OrientedPhoto(sha.toString(),context.getAssets(),dir);
                Bitmap full=photo.region(new Rect(0,0,photo.width,photo.height));
                Bitmap crop=photo.region(new Rect(4,3,12,10));
                try {
                    assertEquals(tag,photo.orientation);
                    assertEquals(tag<5?w:h,photo.width);
                    if (tag==1) decoded=full.copy(Bitmap.Config.ARGB_8888,false);
                    int u=5,v=6;
                    // Independent inverse source mapping at an asymmetric upright pixel.
                    int[] xx={u,w-1-u,w-1-u,u,v,v,w-1-v,w-1-v};
                    int[] yy={v,v,h-1-v,h-1-v,u,h-1-u,h-1-u,u};
                    assertEquals(decoded.getPixel(xx[tag-1],yy[tag-1]),full.getPixel(u,v));
                    assertEquals(full.getPixel(u,v),crop.getPixel(u-4,v-3));
                } finally { crop.recycle();full.recycle(); }
                Files.delete(original.toPath());
            }
        } finally {
            bitmap.recycle();if(decoded!=null)decoded.recycle();
            File[] files=dir.listFiles();
            if(files!=null)for(File f:files)Files.deleteIfExists(f.toPath());
            Files.delete(dir.toPath());
        }
    }
}
