package au.com.progen3d.fitlab;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Regression on the original front-chair crease and a held-out-source corruption control. */
final class PhotoEvidenceAudit {
    // Supplied exploratory panel traces in Chair_Patch_Experiment_Kit/chair_quad_connections.cjs.
    // These geometry annotations are used exclusively to measure the fixed raw grouping.
    private static final int[][] LOWER_CENTER = {{414,394},{589,396},{594,530},{412,530}};
    private static final int[][] LOWER_RIGHT = {{589,396},{752,381},{749,547},{594,530}};
    private static final int SEAM_X = 589, SEAM_Y = 396, SEAM_DX = 5, SEAM_DY = 134;
    private static final int HALO = 8;

    private static boolean inside(int[][] corners, int x, int y) {
        boolean positive = false, negative = false;
        for (int i = 0; i < corners.length; i++) {
            int[] a = corners[i], b = corners[(i + 1) % corners.length];
            int cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
            positive |= cross > 0;
            negative |= cross < 0;
        }
        return !(positive && negative);
    }

    private static boolean crossesSeam(ConnectedSquares.Result r, int i, int j) {
        double x = (i % r.cols) * r.side + (r.side - 1) / 2.;
        double y = (i / r.cols) * r.side + (r.side - 1) / 2.;
        double dx = ((j % r.cols) - (i % r.cols)) * r.side;
        double dy = ((j / r.cols) - (i / r.cols)) * r.side;
        double a = SEAM_DX * (y - SEAM_Y) - SEAM_DY * (x - SEAM_X);
        double b = a + SEAM_DX * dy - SEAM_DY * dx;
        if ((a >= 0) == (b >= 0)) return false;
        double t = a / (a - b);
        double along = ((x + t * dx - SEAM_X) * SEAM_DX + (y + t * dy - SEAM_Y) * SEAM_DY)
                       / (SEAM_DX * SEAM_DX + SEAM_DY * SEAM_DY);
        return along >= 0 && along <= 1;
    }

    private static void require(boolean condition, String what) {
        if (!condition) throw new AssertionError(what);
    }

    private static void seamLeakage(ConnectedSquares.Result r) {
        int seed = r.tileAt(491, 450), target = r.tileAt(665, 450), region = r.tiles[seed];
        require(region == 46 && r.tiles[target] == region, "shared region across lower front crease");
        int center = 0, right = 0, centerInside = 0, rightInside = 0, removed = 0;
        for (int y = 380; y <= 547; y++) {
            for (int x = 411; x <= 752; x++) {
                boolean inRegion = r.groupAt(x,y) == region;
                if (inside(LOWER_CENTER, x, y)) { center++; if (inRegion) centerInside++; }
                if (inside(LOWER_RIGHT, x, y)) { right++; if (inRegion) rightInside++; }
            }
        }
        require(center == 24190 && centerInside == 22047 && right == 23852 && rightInside == 20685 &&
                r.sizes[region] == 42732, "measured lower-panels coverage");
        boolean[] seen = new boolean[r.tiles.length];
        int[] queue = new int[r.tiles.length];
        seen[seed] = true;
        queue[0] = seed;
        int length = 1;
        for (int k = 0; k < length; k++) {
            int i = queue[k], x = i % r.cols, y = i / r.cols;
            for (int d = 0; d < 4; d++) {
                int j, links;
                if (d == 0 && x + 1 < r.cols) { j = i + 1; links = r.rightContacts[i]; }
                else if (d == 1 && y + 1 < r.rows) { j = i + r.cols; links = r.downContacts[i]; }
                else if (d == 2 && x > 0) { j = i - 1; links = r.rightContacts[j]; }
                else if (d == 3 && y > 0) { j = i - r.cols; links = r.downContacts[j]; }
                else continue;
                if (r.tiles[j] != region || links < 2 || seen[j]) continue;
                if (crossesSeam(r, i, j)) {
                    removed++;
                    continue;
                }
                seen[j] = true;
                queue[length++] = j;
            }
        }
        require(removed == 4 && !seen[target] && length * 9 == 22059, "independent crease attribution diagnostic");
        System.out.printf("Front lower-centre/right, group %d: %d of %d pixels in centre, %d of %d in adjacent panel. " +
                "Suppressing %d direct tile links across the supplied divider separates the seeds (%d/%d pixels).%n",
                region, centerInside, center, rightInside, right, removed, length * 9, r.sizes[region] - length * 9);
    }

    private static boolean nearBand(int x, int y, int margin) {
        return x >= 583-margin && x <= 600+margin && y >= 440-margin && y <= 480+margin;
    }

    private static int differingTiles(ConnectedSquares.Result a, ConnectedSquares.Result b) {
        int count = 0;
        for (int i = 0; i < a.tiles.length; i++) {
            if (a.tileStatus[i] != b.tileStatus[i] || a.internalLinks[i] != b.internalLinks[i] ||
                a.rightContacts[i] != b.rightContacts[i] || a.downContacts[i] != b.downContacts[i]) count++;
        }
        return count;
    }

    /** Optional source for the verification figure; all overlays come from the actual Java results. */
    static void exportFigure(PixelField field, Path directory) throws IOException {
        Files.createDirectories(directory);
        ConnectedSquares.Result result = ConnectedSquares.analyze(field, 3, .1, 2);
        byte[] mask = new byte[field.width * field.height];
        int region = result.groupAt(491, 450);
        for (int y = 0; y < field.height; y++)
            for (int x = 0; x < field.width; x++)
                if (result.groupAt(x,y) == region) mask[y*field.width+x] = 1;
        Files.write(directory.resolve("group.u8"), mask);
        StringBuilder cuts = new StringBuilder();
        for (int i = 0; i < result.tiles.length; i++) {
            if (result.tiles[i] != region) continue;
            for (int d = 0; d < 2; d++) {
                int j = d == 0 ? i+1 : i+result.cols;
                int links = d == 0 ? result.rightContacts[i] : result.downContacts[i];
                if (links < 2 || !crossesSeam(result,i,j)) continue;
                cuts.append((i%result.cols)*3+1).append(' ').append((i/result.cols)*3+1).append(' ')
                    .append((j%result.cols)*3+1).append(' ').append((j/result.cols)*3+1).append(' ').append(links).append('\n');
            }
        }
        Files.write(directory.resolve("cut-links.txt"), cuts.toString().getBytes(StandardCharsets.UTF_8));
        SquareWalker.Config config = new SquareWalker.Config();
        config.seed = 73;
        SquareWalker walker = new SquareWalker(field, config, 320, 320);
        StringBuilder steps = new StringBuilder("0 320 320 1 49 0\n");
        for (int i = 1; i <= 30; i++) {
            SquareWalker.Step step = walker.next();
            steps.append(i).append(' ').append(step.x).append(' ').append(step.y).append(' ')
                    .append(step.accepted ? 1 : 0).append(' ').append(step.area).append(' ').append(step.failed).append('\n');
        }
        Files.write(directory.resolve("walk.txt"), steps.toString().getBytes(StandardCharsets.UTF_8));
    }

    static void run(PixelField field) {
        ConnectedSquares.Result original = ConnectedSquares.analyze(field, 3, .1, 2);
        seamLeakage(original);
        int[] altered = field.argb.clone();
        boolean[] training = new boolean[altered.length];
        int withheld = 0;
        for (int y = 0; y < field.height; y++) {
            for (int x = 0, i = y * field.width; x < field.width; x++, i++) {
                training[i] = !nearBand(x, y, HALO);
                if (nearBand(x, y, 0)) {
                    altered[i] = ((x ^ y) & 1) == 0 ? 0xff000000 : 0xffffffff;
                    withheld++;
                }
            }
        }
        PixelField guardedField = new PixelField(field.width, field.height, field.argb, training, 12);
        PixelField alteredGuardedField = new PixelField(field.width, field.height, altered, training, 12);
        PixelField openField = new PixelField(field.width, field.height, altered, null, 12);
        Map<String, Object> trace = BoundaryNetwork.analyze(guardedField, 540, 405, 100, 100, .25);
        Map<String, Object> changedTrace = BoundaryNetwork.analyze(alteredGuardedField, 540, 405, 100, 100, .25);
        require(trace.equals(changedTrace), "held-out pixels changed curve controls, junctions or patch fits");
        require(!BoundaryNetwork.analyze(field, 540, 405, 100, 100, .25)
                .equals(BoundaryNetwork.analyze(openField, 540, 405, 100, 100, .25)),
                "unmasked RGB corruption must influence curve fitting");
        int survivingCurves = ((List<?>)trace.get("edges")).size();
        require(survivingCurves > 0, "curve invariance check needs observed curves");
        System.out.printf("Masked front crease ROI preserved all %d fitted contour records and junction/patch results; " +
                "unmasked trace control changes.%n", survivingCurves);
        ConnectedSquares.Result guarded = ConnectedSquares.analyze(
                guardedField, 3, .1, 2);
        ConnectedSquares.Result corruptedGuarded = ConnectedSquares.analyze(
                alteredGuardedField, 3, .1, 2);
        require(differingTiles(guarded, corruptedGuarded) == 0 &&
                Arrays.equals(guarded.tiles, corruptedGuarded.tiles) &&
                Arrays.equals(guarded.bestTileX, corruptedGuarded.bestTileX) &&
                Arrays.equals(guarded.bestTileY, corruptedGuarded.bestTileY) &&
                Arrays.equals(guarded.bestSideTiles, corruptedGuarded.bestSideTiles), "held-out RGB influenced a source-masked group");
        ConnectedSquares.Result open = ConnectedSquares.analyze(
                openField, 3, .1, 2);
        int changed = differingTiles(original, open);
        require(changed > 0, "unmasked corruption control must affect source evidence");
        System.out.printf("Withheld RGB mutation in %d source pixels, %d px training exclusion halo: %d changed tile " +
                "measurements unmasked, 0 masked; every masked group and largest-square fit identical.%n", withheld, HALO, changed);
    }
}
