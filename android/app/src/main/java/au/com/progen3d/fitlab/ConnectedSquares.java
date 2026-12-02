package au.com.progen3d.fitlab;

import java.util.Arrays;

/** Classifies anchored source-pixel tiles, then joins accepted neighbours on shared cardinal contacts. */
public final class ConnectedSquares {
    public static final int EXCLUDED = 0, SPARSE = 1, DISCONNECTED = 2, BOTTLENECK = 3, ACCEPTED = 4;
    private ConnectedSquares() {}

    public static final class Result {
        public final int cols, rows, side, groupCount, acceptedTiles, largestId, joinedSides, testedSides, fringePixels;
        /** Tiles and region IDs run in row-major order. Zero means no region. */
        public final int[] tiles, internalLinks, statusCounts, sizes, bestSideTiles, bestTileX, bestTileY;
        public final byte[] tileStatus;
        public final char[] rightContacts, downContacts;

        private Result(Scan scan) {
            cols = scan.cols;
            rows = scan.rows;
            side = scan.side;
            tileStatus = scan.status;
            internalLinks = scan.internalLinks;
            rightContacts = scan.rightContacts;
            downContacts = scan.downContacts;
            testedSides = scan.testedSides;
            joinedSides = scan.joinedSides;
            statusCounts = scan.statusCounts;
            acceptedTiles = statusCounts[ACCEPTED];
            groupCount = acceptedTiles - scan.merges;
            fringePixels = scan.field.width * scan.field.height - cols * side * rows * side;
            tiles = new int[tileStatus.length];
            int[] rootIds = new int[tiles.length];
            sizes = new int[groupCount + 1];
            int next = 0;
            for (int i = 0; i < tiles.length; i++) {
                if (tileStatus[i] != ACCEPTED) continue;
                int root = scan.root(i);
                if (rootIds[root] == 0) rootIds[root] = ++next;
                tiles[i] = rootIds[root];
                sizes[tiles[i]] += side * side;
            }
            int largest = 0;
            for (int id = 1; id <= groupCount; id++) {
                if (sizes[id] > sizes[largest]) largest = id;
            }
            largestId = largest;
            bestSideTiles = new int[groupCount + 1];
            bestTileX = new int[groupCount + 1];
            bestTileY = new int[groupCount + 1];
            Arrays.fill(bestTileX, -1);
            Arrays.fill(bestTileY, -1);
            findSupportedSquares(scan.minContacts);
        }

        public int tileAt(int x, int y) {
            if (x < 0 || y < 0 || x / side >= cols || y / side >= rows) return -1;
            return (y / side) * cols + x / side;
        }

        public int groupAt(int x, int y) {
            int tile = tileAt(x, y);
            return tile < 0 ? 0 : tiles[tile];
        }

        /** A k-tile square must have a direct accepted contact across every internal interface. */
        private void findSupportedSquares(int minContacts) {
            int[] previous = new int[cols + 1];
            for (int y = 0; y < rows; y++) {
                PixelField.checkCancelled();
                int diagonal = 0;
                for (int x = 0; x < cols; x++) {
                    int i = y * cols + x, id = tiles[i], above = previous[x + 1], blocks = 0;
                    if (id != 0 && x > 0 && y > 0) {
                        int west = i - 1, north = i - cols, nw = north - 1;
                        if (tiles[nw] == id && tiles[north] == id && tiles[west] == id &&
                            rightContacts[nw] >= minContacts && downContacts[nw] >= minContacts &&
                            downContacts[north] >= minContacts && rightContacts[west] >= minContacts) {
                            blocks = 1 + Math.min(diagonal, Math.min(above, previous[x]));
                        }
                    }
                    previous[x + 1] = blocks;
                    diagonal = above;
                    if (id != 0 && blocks + 1 > bestSideTiles[id]) {
                        bestSideTiles[id] = blocks + 1;
                        bestTileX[id] = x - blocks;
                        bestTileY[id] = y - blocks;
                    }
                }
            }
        }
    }

    public static Result analyze(PixelField field, int side, double minDensity, int minContacts) {
        if (field == null || side < 1 || side > 65535 || !Double.isFinite(minDensity) ||
            minDensity < 0 || minDensity > 1 || minContacts < 2)
            throw new IllegalArgumentException("Invalid connected-square settings.");
        return new Scan(field, side, minDensity, minContacts).run();
    }

    private static final class Scan {
        final PixelField field;
        final int side, cols, rows, minContacts;
        final double minDensity;
        final byte[] status, adjacency, remaining, rank;
        final char[] rightContacts, downContacts;
        final int[] internalLinks, parent, discovery, low, groups, delta;
        final int[] statusCounts = new int[5];
        int testedSides, joinedSides, merges;

        Scan(PixelField field, int side, double minDensity, int minContacts) {
            this.field = field;
            this.side = side;
            this.minDensity = minDensity;
            this.minContacts = minContacts;
            cols = field.width / side;
            rows = field.height / side;
            int total = cols * rows;
            status = new byte[total];
            internalLinks = new int[total];
            groups = new int[total];
            rank = new byte[total];
            rightContacts = new char[total];
            downContacts = new char[total];
            int n = total == 0 ? 0 : side * side;
            adjacency = new byte[n];
            remaining = new byte[n];
            parent = new int[n];
            discovery = new int[n];
            low = new int[n];
            delta = new int[]{1, side, -1, -side};
        }

        Result run() {
            for (int row = 0; row < rows; row++) {
                PixelField.checkCancelled();
                for (int col = 0; col < cols; col++) {
                    int tile = row * cols + col;
                    groups[tile] = tile;
                    status[tile] = classify(tile, col * side, row * side);
                    statusCounts[status[tile]]++;
                }
            }
            for (int row = 0; row < rows; row++) {
                PixelField.checkCancelled();
                for (int col = 0; col < cols; col++) {
                    int i = row * cols + col;
                    if (status[i] != ACCEPTED) continue;
                    if (col + 1 < cols && status[i + 1] == ACCEPTED) joinSide(i, col, row, true);
                    if (row + 1 < rows && status[i + cols] == ACCEPTED) joinSide(i, col, row, false);
                }
            }
            return new Result(this);
        }

        private byte classify(int tile, int x0, int y0) {
            for (int y = 0; y < side; y++) {
                for (int x = 0; x < side; x++) {
                    if (!field.valid(x0 + x, y0 + y)) return EXCLUDED;
                }
            }
            Arrays.fill(adjacency, (byte) 0);
            int links = 0;
            for (int y = 0; y < side; y++) {
                for (int x = 0; x < side; x++) {
                    int i = y * side + x;
                    if (x + 1 < side && field.linked(x0 + x, y0 + y, x0 + x + 1, y0 + y)) {
                        adjacency[i] |= 1;
                        adjacency[i + 1] |= 4;
                        links++;
                    }
                    if (y + 1 < side && field.linked(x0 + x, y0 + y, x0 + x, y0 + y + 1)) {
                        adjacency[i] |= 2;
                        adjacency[i + side] |= 8;
                        links++;
                    }
                }
            }
            internalLinks[tile] = links;
            long possible = 2L * side * (side - 1);
            if (links == possible) return ACCEPTED;
            if (links / (double) possible < minDensity) return SPARSE;
            return topology();
        }

        /** Iterative Tarjan search. Disconnected takes precedence over an articulation vertex. */
        private byte topology() {
            System.arraycopy(adjacency, 0, remaining, 0, adjacency.length);
            Arrays.fill(discovery, 0);
            int current = 0, visited = 1, rootChildren = 0;
            boolean cut = false;
            parent[0] = -1;
            discovery[0] = low[0] = 1;
            while (current != -1) {
                int bits = remaining[current];
                if (bits != 0) {
                    int bit = bits & -bits;
                    remaining[current] ^= bit;
                    int next = current + delta[Integer.numberOfTrailingZeros(bit)];
                    if (discovery[next] == 0) {
                        if (current == 0) rootChildren++;
                        parent[next] = current;
                        discovery[next] = low[next] = ++visited;
                        current = next;
                    } else if (next != parent[current]) {
                        low[current] = Math.min(low[current], discovery[next]);
                    }
                } else {
                    int p = parent[current];
                    if (p >= 0) {
                        if (p != 0 && low[current] >= discovery[p]) cut = true;
                        low[p] = Math.min(low[p], low[current]);
                    }
                    current = p;
                }
            }
            if (visited != adjacency.length) return DISCONNECTED;
            return cut || rootChildren > 1 ? (byte) BOTTLENECK : (byte) ACCEPTED;
        }

        int root(int i) {
            while (groups[i] != i) {
                groups[i] = groups[groups[i]];
                i = groups[i];
            }
            return i;
        }

        private void joinSide(int i, int col, int row, boolean right) {
            int x = col * side + (right ? side - 1 : 0);
            int y = row * side + (right ? 0 : side - 1);
            int count = 0;
            for (int k = 0; k < side; k++) {
                if (field.linked(x, y, x + (right ? 1 : 0), y + (right ? 0 : 1))) count++;
                if (right) y++;
                else x++;
            }
            testedSides++;
            if (right) rightContacts[i] = (char) count;
            else downContacts[i] = (char) count;
            if (count < minContacts) return;
            joinedSides++;
            int a = root(i), b = root(i + (right ? 1 : cols));
            if (a == b) return;
            merges++;
            if (rank[a] < rank[b]) groups[a] = b;
            else {
                groups[b] = a;
                if (rank[a] == rank[b]) rank[a]++;
            }
        }
    }
}
