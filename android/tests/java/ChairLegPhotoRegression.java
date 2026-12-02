package au.com.progen3d.fitlab;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.nio.file.Path;
import java.util.Arrays;

/** Plain-JVM adapter; decode and reference comparisons run in the host test script. */
public final class ChairLegPhotoRegression {
    public static void main(String[] args) throws Exception {
        if (args.length!=3) throw new IllegalArgumentException("Expected front.rgb oblique.rgb result.json");
        int[] last={-1};
        ChairLegPhotoFit.Result r=ChairLegPhotoFit.fit(
                Files.readAllBytes(Paths.get(args[0])),988,1133,
                Files.readAllBytes(Paths.get(args[1])),1144,1129,
                (done,total)->{
                    if (done!=last[0]+1 || total!=225) throw new AssertionError("Bad progress at "+done);
                    last[0]=done;
                    return true;
                });
        if (last[0]!=225) throw new AssertionError("Incomplete search");
        Path output=Paths.get(args[2]);
        Files.write(output,r.toJson().getBytes(StandardCharsets.UTF_8));
        String grammar=r.selectedGrammar();
        if (grammar==null) throw new AssertionError("Unique real-photo match has no grammar");
        Files.write(output.resolveSibling("selected.p3d"),grammar.getBytes(StandardCharsets.UTF_8));
        for (int t:new int[]{0,224}) {
            String candidate=ChairLegPhotoFit.grammarForState(t,new double[]{.1,.2,.3});
            Files.write(output.resolveSibling("state-"+t+".p3d"),candidate.getBytes(StandardCharsets.UTF_8));
        }
        checkNoMatch();
    }

    private static void checkNoMatch() {
        byte[] front=new byte[3*988*1133], oblique=new byte[3*1144*1129];
        Arrays.fill(front,(byte)255);
        Arrays.fill(oblique,(byte)255);
        ChairLegPhotoFit.Result empty=ChairLegPhotoFit.fit(front,988,1133,oblique,1144,1129,null);
        if (empty.selectedT>=0 || empty.selectedGrammar()!=null)
            throw new AssertionError("A known-empty target must not yield a grammar");
    }
}
