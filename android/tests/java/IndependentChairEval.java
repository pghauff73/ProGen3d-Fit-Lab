package au.com.progen3d.fitlab;

import java.nio.file.Files;
import java.nio.file.Paths;

/** Host adapter for a frozen-settings silhouette diagnostic. Labels are read only after grouping. */
public final class IndependentChairEval {
    public static void main(String[] args) throws Exception {
        int width = Integer.parseInt(args[0]), height = Integer.parseInt(args[1]);
        byte[] rgb = Files.readAllBytes(Paths.get(args[2]));
        int[] argb = new int[Math.multiplyExact(width, height)];
        if (rgb.length != argb.length * 3) throw new IllegalArgumentException("Unexpected source size");
        for (int i=0,j=0; i<argb.length; i++,j+=3) {
            argb[i]=0xff000000 | ((rgb[j]&255)<<16) | ((rgb[j+1]&255)<<8) | (rgb[j+2]&255);
        }
        PixelField field = new PixelField(width, height, argb, null, 12);
        ConnectedSquares.Result groups = ConnectedSquares.analyze(field, 3, .1, 2);
        byte[] target = Files.readAllBytes(Paths.get(args[3]));
        if (target.length != argb.length) throw new IllegalArgumentException("Unexpected mask size");
        int[] fgByGroup = new int[groups.groupCount + 1];
        // Columns classify the endpoints as both inside / crossing the annotated instance boundary.
        int[] tested = new int[2], rawPassed = new int[2], sameGroup = new int[2];
        for (int y=0; y<height; y++) {
            for (int x=0; x<width; x++) {
                int i = y*width+x, id=groups.groupAt(x,y);
                if (target[i]!=0) fgByGroup[id]++;
                for (int d=0; d<2; d++) {
                    int a=x+(d==0 ? 1 : 0), b=y+(d==1 ? 1 : 0);
                    if (a>=width || b>=height) continue;
                    int sum=target[i]+target[b*width+a];
                    if (sum==0) continue;
                    int col=sum==2 ? 0 : 1;
                    tested[col]++;
                    if (field.linked(x,y,a,b)) rawPassed[col]++;
                    if (id!=0 && id==groups.groupAt(a,b)) sameGroup[col]++;
                }
            }
        }
        int foreground=0, mixedRegions=0, fgInMixed=0;
        for (int n : fgByGroup) foreground+=n;
        double bestSingle=0;
        for (int g=1; g<=groups.groupCount; g++) {
            int fg=fgByGroup[g], bg=groups.sizes[g]-fg;
            if (fg>0 && bg>0) { mixedRegions++; fgInMixed+=fg; }
            bestSingle=Math.max(bestSingle, fg/(double)(foreground+bg));
        }
        System.out.printf(java.util.Locale.ROOT,
                "%d %d %d %d %d %d %d %d %d %d %d %d %.12f%n",
                foreground, foreground-fgByGroup[0], tested[0], rawPassed[0], sameGroup[0],
                tested[1], rawPassed[1], sameGroup[1], groups.groupCount, mixedRegions,
                fgInMixed, groups.acceptedTiles, bestSingle);
    }
}
