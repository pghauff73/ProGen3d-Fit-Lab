package au.com.progen3d.fitlab;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

public final class PixelProposalsTest {
    private static void require(boolean ok,String name) {
        if(!ok) throw new AssertionError(name);
    }
    private static List<?> list(Map<String,Object> v,String key) { return (List<?>)v.get(key); }

    public static void main(String[] args) {
        int w=63, h=35;
        int[] rgb=new int[w*h];Arrays.fill(rgb,0xffd0d0d0);
        for(int y=14;y<21;y++) for(int x=0;x<w;x++) rgb[y*w+x]=0xff303030;
        rgb[0]=0xffd1d0d0;
        PixelField field=new PixelField(w,h,rgb,null,12);
        Map<String,Object> result=PixelProposals.analyze(field,31,17,40,7,3);
        require(result.get("testedPixels").equals(w*h),"source support");
        require(list(result,"catalogue").size()==3,"exact histogram");
        require(((Map<?,?>)list(result,"catalogue").get(0)).get("count").equals(1763),"frequency");
        require(((Map<?,?>)result.get("closest")).get("distance").equals(1.),"nearest colors");
        double far=(Double)((Map<?,?>)result.get("farthest")).get("distance");
        require(Math.abs(far-Math.sqrt(161*161+2*160*160))<1e-9,"farthest colors");
        require(list(result,"rays").size()==24,"15 degree increment");
        Map<?,?> east=(Map<?,?>)list(result,"rays").get(0), south=(Map<?,?>)list(result,"rays").get(6);
        require((Integer)east.get("x2")>52 && (Integer)south.get("y2")<23,"radial boundary");
        boolean stripe=false;
        for(Object entry:list(result,"lines")) {
            Map<?,?> line=(Map<?,?>)entry;
            stripe|=line.get("y1").equals(17) && line.get("y2").equals(17) &&
                    (Double)line.get("meanRgbDistance")==0 && Math.abs((Integer)line.get("x1")-(Integer)line.get("x2"))>25;
        }
        require(stripe,"observed horizontal line mask");
        Arrays.fill(rgb,0xff888888);
        result=PixelProposals.analyze(new PixelField(w,h,rgb,null,12),31,17,40,7,4);
        require(list(result,"lines").isEmpty() && result.get("closest")==null,"flat region");
        result=PixelProposals.analyze(new PixelField(w,h,rgb,new boolean[rgb.length],12),31,17,40,7,4);
        require(list(result,"palette").isEmpty() && list(result,"rays").isEmpty(),"excluded region");
        System.out.println("Palette frequencies, exact color pairs, line masks, radial walk and exclusions passed.");
    }
}
