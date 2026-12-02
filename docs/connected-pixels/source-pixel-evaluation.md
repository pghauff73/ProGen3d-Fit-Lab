# Source-pixel connectivity evaluation

![Front chair, group 46 leakage and the first blocked walker step](front-pixel-verification.png)

Rebuild this figure from the original photograph and Java measurements with [render-source-pixel-figure.py](render-source-pixel-figure.py).

## Front chair replay

The original bundled 988×1133 front photograph decodes to the same RGB8 bytes as the embedded PNG in Image Walker v11. The Java regression compares the region IDs, tile statuses, per-region pixel counts, shared-side contacts and largest-square results for every tile or region. The reference signatures came from running the v11 JavaScript worker on those source pixels.

| Walking tile | Accepted tiles | Regions | Joined / tested sides | Largest region’s fully supported square |
|---|---:|---:|---:|---:|
| 3×3, 10% links, 2 contacts | 110,950 | 226 | 211,327 / 211,724 | 375×375 source px |
| 7×7, 70% links, 4 contacts | 19,089 | 110 | 35,259 / 35,283 | 371×371 source px |

Both rows use a strict RGB8 Euclidean distance threshold of 12. In the screenshot preset the tile under (469,303) has 11/12 passing internal comparisons and a single-pixel bottleneck. The Java port rejects that tile exactly as the original did.

### Leakage at a visible front crease

The lower-centre panel seed (491,450) and lower-right seed (665,450) both enter group 46. It covers 22,047 of 24,190 reference pixels in the lower-centre panel and 20,685 of 23,852 reference pixels in the lower-right panel. The two exploratory four-corner outlines were traced in the archived experiment. They are approximate references on the fitting photograph. The supplied seam from (589,396) to (594,530) crosses four directly joined tile interfaces. Removing those four links splits group 46 into 22,059 and 20,673 pixels. This measures the observed source of leakage using the supplied crease. [Original experiment report](https://chatgpt.com/library?file_id=libfile_fde3_f-91c4aa1d23c48191ad584bb63cdddac6_92d3c8ad2f1081918822dcb7886a25a2&account_id=personal)

### Held-out RGB intervention

A repeatable checkerboard edit changes 738 source pixels in x=583…600, y=440…480. When the rectangular exclusion includes an eight-pixel margin before feature extraction, every tile measurement, group label and fitted largest square agrees before and after. In the 100×100 crease area starting at (540,405), the full boundary-network output also agrees, including eight fitted contour records. Removing the exclusion changes 125 tile measurements and the fitted network. This is an invariance test for the observed source band and region. Independent photos are needed to judge predictive accuracy.

Run `android/tests/java/test-connected-squares.sh` from the repository root. It requires a JDK and Python with Pillow.

## Independent chair silhouettes

The same 3×3 settings were frozen before evaluating COCO128-seg. Of 128 labelled-scene images, nine contained at least one chair polygon with raster area ≥1,024 px. Each used the largest qualifying chair. The Java analysis ran over the complete original-resolution image before examining its silhouette label. Each image contributes equally to the macro mean.

Across the nine, **69.11%** of internal adjacent pairs and **50.64%** of crossing pairs passed the raw RGB cutoff. Requiring both pixels to have the same nonzero tile-group ID gave **31.16%** internal agreement and **17.36%** crossing agreement. The stricter grouping assigned only **34.36%** of chair pixels. Of the assigned chair pixels, **52.38%** belonged to groups containing some background or other objects. These rates measure how the colour and grouping gates trade coverage for fewer boundary crossings.

The best single component selected *with* the silhouette label achieved mean IoU **0.176**. Predicting the whole image gave **0.049**. This label-assisted score is an upper bound for selecting one returned component per image. The photographs have chair-instance outlines and do not provide ground truth for individual cushion seams.

| COCO image ID | Annotation row | Chair pixels | Chair assigned | Crossing pairs in same group | Best single-component IoU |
|---|---:|---:|---:|---:|---:|
| 000000000110 | 16 | 4,819 | 39.7% | 37.9% | 0.258 |
| 000000000113 | 1 | 4,330 | 16.7% | 1.6% | 0.027 |
| 000000000164 | 12 | 7,945 | 27.2% | 2.4% | 0.070 |
| 000000000283 | 3 | 49,126 | 71.5% | 27.1% | 0.430 |
| 000000000315 | 21 | 9,439 | 0.5% | 0.2% | 0.002 |
| 000000000397 | 1 | 6,653 | 65.6% | 35.9% | 0.442 |
| 000000000536 | 10 | 10,252 | 32.0% | 19.2% | 0.031 |
| 000000000564 | 15 | 3,135 | 28.9% | 7.6% | 0.262 |
| 000000000623 | 3 | 12,867 | 27.2% | 24.3% | 0.058 |

Download the pinned dataset archive and run the command below from the repository root with a JDK, Python, NumPy and Pillow. The [machine-readable results](coco128-chair-silhouettes.json) include source SHA-256, dimensions, counts, mask convention and per-image rates. The evaluator reads the archive directly. [COCO128-seg archive](https://github.com/ultralytics/assets/releases/download/v0.0.0/coco128-seg.zip)

```sh
python android/tests/java/independent_chair_eval.py /path/to/coco128-seg.zip --out /tmp/fitlab-independent-chairs.json
```
