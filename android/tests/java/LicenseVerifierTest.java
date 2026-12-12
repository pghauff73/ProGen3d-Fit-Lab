package au.com.progen3d.fitlab;
import java.io.BufferedReader;
import java.io.InputStreamReader;

public final class LicenseVerifierTest {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        String pin = in.readLine();
        String key = in.readLine();
        String temporary = in.readLine();
        String expired = in.readLine();
        long now = System.currentTimeMillis();
        long until = Long.parseLong(temporary.split("\\.")[2]) * 1000;
        if (LicenseVerifier.expiry(key,pin,now) != 0 ||
                LicenseVerifier.expiry(temporary,pin,now) != until ||
                LicenseVerifier.expiry(temporary,pin,until) != -1) throw new AssertionError("expiry");
        for (String bad : new String[]{"",null,key+"\n",expired,"P3D0"+key.substring(4),
                key.substring(0,21)+".1."+key.substring(24),temporary.replace("."+until/1000+".",".0."),
                key.substring(0,key.length()-1)+"B",key+"x"}) {
            if (LicenseVerifier.expiry(bad,pin,now) != -1) throw new AssertionError("accepted invalid key");
        }
        if (LicenseVerifier.expiry(key,in.readLine(),now) != -1) throw new AssertionError("wrong issuer");
        System.out.println("Android activation verifier passed signatures, expiry, issuer and rejection checks.");
    }
}
