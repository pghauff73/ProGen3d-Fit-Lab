# When a front reverses on a fitted path

A front has a source position and a signed speed along its path. In **Calm** mode it advances while capacity is available. In **Ebb and flow** it brakes, stops and moves back over the same source coordinates. The track shape is held fixed during this comparison so that changes in speed or coverage can be attributed to motion and congestion. Fit Lab negotiates the shape in a separate step using pixel support, bending and overlap.

![Signed velocity, position along a shared path and the effect of available capacity](oscillating-flow.png)

## What changes when the period changes

The control uses a 75.393 px sampled circular path, unit peak speed and 128 application ticks. Each trial uses the production Java clock. The unique arc is the length visited at least once, capped at the circumference.

| Motion | Period | Total distance travelled | Net signed distance | Unique arc visited |
|---|---:|---:|---:|---:|
| Calm | — | 128.00 px | +128.00 px | 75.39 px · 100% |
| Ebb and flow | 16 ticks | 81.49 px | 0.00 px | 5.09 px · 6.8% |
| Ebb and flow | 32 ticks | 81.49 px | 0.00 px | 10.19 px · 13.5% |
| Ebb and flow | 64 ticks | 81.49 px | 0.00 px | 20.37 px · 27.0% |
| Ebb and flow | 128 ticks | 81.49 px | 0.00 px | 40.74 px · 54.0% |

A solo 32-tick trial starts at rest. At tick 8 it passes the 5.09 px mark going forward at +1 px/tick. At tick 16 it reaches 10.19 px and stops. At tick 24 it passes the same 5.09 px mark at −1 px/tick. At tick 32 it reaches the start at rest. The recorded two-dimensional positions match on the outward and return halves.

The experiment imposes a periodic driver. With peak speed one and no load, speed is sin(2πt/P) and the greatest forward excursion is P/π pixels. Doubling the period therefore doubles the arc explored on each outward stroke. The constant-speed control never reversed. Oscillation gives a repeat pass over local image evidence. Revisiting a source pixel supplies the same RGB measurement. Whole-object or seam accuracy requires independent labelled evidence.

## What congestion changes

On the aligned test route, two simultaneous same-type fronts shared a capacity of two. Their clock advanced at two-thirds of the solo rate, stretching a 32-tick cycle to 48 ticks. The third simultaneous same-type request held all three on that passage. A front of the other type still completed four 32-tick cycles. Swapping the connection types produced the same result. A local rest at a turning point, a stationary front held by excess demand and cancelled opposing traffic are distinct conditions in the clock.

## What cancels a reversal

Two equal fronts launched along the same circuit from the same point in opposite directions. With both fronts of the same type, they transferred **0 px each** across all 128 ticks. With different types, each travelled **81.49 px** in the 32-tick oscillating trial, the same distance as an isolated front. The calm comparison gave 0 versus 128 px per front under those same two arrangements. Clockwise and anticlockwise traffic can oppose on a shared stretch. Merely meeting at an intersection uses no common length.

## Try the original chair photograph

In **Projects → Inspect connected pixels**, select **Front**. Tap source coordinate (440,230), use a 7 px square, RGB threshold 12, radius 36 and pitch 3. Choose **Negotiate circulation** with **Ebb and flow**, a 12-tick period and two cycles. **Advance flow time** shows the sign of the velocity. To reproduce the head-on comparison, select **Calm**, enable **Launch opposed pair**, and negotiate again.

On the 73×73 source window, the connected-area route's roundness increased from 0.893 to 0.989. RMS turning fell from 21.78° to 9.86°. The fit reached its 120-iteration budget with one playable circuit and seven open boundary traces. The blue loop lies inside supported upholstery pixels. It provides a route through the fabric interior. The photographed seams are visible above and to its left.

On that circuit, a single 12-tick driver travelled 3.820 px forward, stopped at tick 6, and retraced the arc to its starting coordinates at tick 12. Both cycles returned within 0.0000001 px. The paired calm launches each requested 1 px in opposite directions on the same stretch. Both recorded one opposing front, complete cancellation, and zero transfer on the first tick. The point-contact control and the unequal-demand control are included in the dedicated Java regression.

![Front photograph, measured source window, negotiated path and signed angular traversal](front-oscillation.png)

[Recorded source coordinates, fit parameters and signed observations](front-circulation.json).

## Reproduce

Run from the repository root with a JDK. The optional chart uses Python with NumPy and Matplotlib. The CSV contains one row per front and tick, including the physical image coordinates. The plotting script checks signed reversals, full-cycle return, spatial retracing and capacity isolation against those rows.

```sh
android/tests/java/run-oscillation-experiment.sh > /tmp/fit-ebb-comparison.csv
python docs/connected-pixels/plot-oscillation.py /tmp/fit-ebb-comparison.csv /tmp/fit-ebb.png
android/tests/java/test-counterflow.sh
python docs/connected-pixels/plot-front-circulation.py
```
