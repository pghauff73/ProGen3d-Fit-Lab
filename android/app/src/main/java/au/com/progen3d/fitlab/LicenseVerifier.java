package au.com.progen3d.fitlab;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Also runs in the host JVM tests. No Android API or test key dependency. */
final class LicenseVerifier {
    private static final Pattern FORMAT = Pattern.compile(
            "P3D1\\.[0-9a-f]{16}\\.(0|[1-9][0-9]{0,11})\\.([A-Za-z0-9_-]{85}[AQgw])");

    private LicenseVerifier() {}

    /** Return -1 for invalid, 0 for perpetual, or the exclusive expiry in milliseconds. */
    static long expiry(String token, String publicSpki, long now) {
        if (token == null || token.length() > 128) return -1;
        Matcher m = FORMAT.matcher(token);
        if (!m.matches()) return -1;
        try {
            long until = Long.parseLong(m.group(1)) * 1000L;
            if (until > 253402300799000L || (until != 0 && until <= now)) return -1;
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(
                    new X509EncodedKeySpec(Base64.getDecoder().decode(publicSpki))));
            verifier.update(token.substring(0, token.lastIndexOf('.')).getBytes(StandardCharsets.US_ASCII));
            byte[] raw = Base64.getUrlDecoder().decode(m.group(2));
            return raw.length == 64 && verifier.verify(toDer(raw)) ? until : -1;
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return -1;
        }
    }

    // Web Crypto signs as r||s. Android's ECDSA provider expects ASN.1 integers.
    private static byte[] toDer(byte[] raw) {
        byte[] r = new BigInteger(1, Arrays.copyOfRange(raw, 0, 32)).toByteArray();
        byte[] s = new BigInteger(1, Arrays.copyOfRange(raw, 32, 64)).toByteArray();
        byte[] der = new byte[6 + r.length + s.length];
        der[0] = 0x30;
        der[1] = (byte)(der.length - 2);
        der[2] = 2;
        der[3] = (byte) r.length;
        System.arraycopy(r, 0, der, 4, r.length);
        der[4 + r.length] = 2;
        der[5 + r.length] = (byte) s.length;
        System.arraycopy(s, 0, der, 6 + r.length, s.length);
        return der;
    }
}
