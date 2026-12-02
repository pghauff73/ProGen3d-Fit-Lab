package au.com.progen3d.fitlab;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.Arrays;

/** Original Walker v11 reference counts and bit-exact map signatures on the bundled front view. */
public final class ConnectedSquaresTest {
    private static void require(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }

    private static int gray(int v) { return 0xff000000 | 0x010101 * v; }

    private static String hex(byte[] data) {
        StringBuilder s = new StringBuilder();
        for (byte v : data) s.append(String.format("%02x", v & 255));
        return s.toString();
    }

    private static void add(MessageDigest md, int[] a) {
        for (int v : a) {
            md.update((byte) v);
            md.update((byte) (v >>> 8));
            md.update((byte) (v >>> 16));
            md.update((byte) (v >>> 24));
        }
    }

    private static void add(MessageDigest md, char[] a) {
        for (char v : a) {
            md.update((byte) v);
            md.update((byte) (v >>> 8));
        }
    }

    private static String referenceSignature(ConnectedSquares.Result r) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        add(md, r.tiles);
        md.update(r.tileStatus);
        add(md, r.sizes);
        add(md, r.rightContacts);
        add(md, r.downContacts);
        add(md, r.bestSideTiles);
        add(md, r.bestTileX);
        add(md, r.bestTileY);
        return hex(md.digest());
    }

    private static void tinyCases() {
        int[] rgb = {gray(0), gray(1), gray(1), 0};
        PixelField rgbTies = new PixelField(2, 2, rgb, null, Math.sqrt(3));
        require(rgbTies.distance2(1, 0, 0, 0) == 3, "reversible measured distance");
        require(!rgbTies.linked(0, 0, 1, 0), "strict threshold including sqrt ties");
        require(rgbTies.distance2(0, 0, 1, 1) == -1 && rgbTies.distance2(0, 1, 1, 1) == -1,
                "diagonal and transparent observations unknown");
        PixelField justAbove = new PixelField(2, 2, rgb, null, Math.nextUp(Math.sqrt(3)));
        require(justAbove.linked(0, 0, 0, 1) && !justAbove.valid(1, 1), "next representable threshold");
        require(!justAbove.valid(-1, 0) && justAbove.distance2(1, 0, 0, 1) == -1, "bounds and row wrap");
        PixelField masked = new PixelField(2, 2, new int[]{gray(0),gray(0),gray(0),gray(0)},
                new boolean[]{true,false,true,true}, 1);
        require(ConnectedSquares.analyze(masked, 2, .1, 2).tileStatus[0] == ConnectedSquares.EXCLUDED,
                "excluded mark invalidates entire tile");

        PixelField chain = new PixelField(2, 2, new int[]{gray(0),gray(5),gray(14),gray(10)}, null, 9);
        ConnectedSquares.Result r = ConnectedSquares.analyze(chain, 2, .7, 2);
        require(r.tileStatus[0] == ConnectedSquares.BOTTLENECK && r.internalLinks[0] == 3,
                "connected chain contains articulation vertices");
        r = ConnectedSquares.analyze(chain, 7, .7, 2);
        require(r.acceptedTiles == 0 && r.fringePixels == 4 && r.tileAt(0, 0) == -1, "empty tile grid");

        int[] ladder = new int[16];
        int[] colors = {0,3,9,6};
        for (int i = 0; i < ladder.length; i++) ladder[i] = gray(colors[i / 8 * 2 + (i % 4) / 2]);
        r = ConnectedSquares.analyze(new PixelField(4, 4, ladder, null, 7), 2, 1, 2);
        require(r.acceptedTiles == 4 && r.joinedSides == 3 && r.testedSides == 4 && r.groupCount == 1,
                "four tiles join via an indirect side");
        require(r.bestSideTiles[1] == 1 && r.bestTileX[1] == 0 && r.bestTileY[1] == 0,
                "indirect path cannot support a square across a missing direct side");
        Arrays.fill(ladder, gray(100));
        r = ConnectedSquares.analyze(new PixelField(4, 4, ladder, null, 1), 2, 1, 2);
        require(r.bestSideTiles[1] == 2 && r.groupAt(3, 3) == 1 && r.groupAt(4, 3) == 0, "fully joined square");
    }

    private static void comparePhoto(PixelField field, int side, double density, int contacts, int accepted,
                                     int regions, int joined, int tested, int largestSide, String signature) throws Exception {
        ConnectedSquares.Result r = ConnectedSquares.analyze(field, side, density, contacts);
        require(r.acceptedTiles == accepted && r.groupCount == regions, "front counts at side " + side);
        require(r.joinedSides == joined && r.testedSides == tested, "front shared sides");
        require(r.bestSideTiles[r.largestId] == largestSide, "largest supported square");
        require(referenceSignature(r).equals(signature), "front tile, region, contact or supported-square map differs");
        if (side == 3) {
            int selected = r.tileAt(469, 303);
            require(r.tileStatus[selected] == ConnectedSquares.BOTTLENECK && r.internalLinks[selected] == 11,
                    "screenshot selected tile");
        }
        System.out.printf("%dx%d tiles: %d accepted, %d regions, %d/%d joined/tested sides, largest region contains a %d px square. All v11 map digests match.%n",
                side, side, accepted, regions, joined, tested, largestSide * side);
    }

    public static void main(String[] args) throws Exception {
        tinyCases();
        byte[] rgb = Files.readAllBytes(Paths.get(args[0]));
        require(hex(MessageDigest.getInstance("SHA-256").digest(rgb)).equals(
                "8a7b7cf005b655c849fc7502946cecbdf486c6c868c305dc4d4b308343a963d5"), "front RGB differs from v11 PNG");
        int[] argb = new int[988 * 1133];
        for (int i = 0, j = 0; i < argb.length; i++, j += 3) {
            argb[i] = 0xff000000 | ((rgb[j] & 255) << 16) | ((rgb[j + 1] & 255) << 8) | (rgb[j + 2] & 255);
        }
        PixelField field = new PixelField(988, 1133, argb, null, 12);
        comparePhoto(field, 3, .1, 2, 110950, 226, 211327, 211724, 125,
                "85f6077b5c0fb81d3fb30d9cef52f0b3af2cb91f7dcffc339253ae63cbc71ba7");
        comparePhoto(field, 7, .7, 4, 19089, 110, 35259, 35283, 53,
                "43efb8229fe061316c48800d54544e415f91b4a12220222e71864de2c12ef54c");
        PhotoEvidenceAudit.run(field);
        if (args.length == 2) PhotoEvidenceAudit.exportFigure(field, Paths.get(args[1]));
    }
}
