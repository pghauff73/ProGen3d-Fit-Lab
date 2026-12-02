"""Summarise a Java clock CSV and plot direction, local support revisits and same-type saturation."""
import argparse
import csv
from collections import defaultdict
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def close(a, b):
    np.testing.assert_allclose(a, b, rtol=1e-8, atol=5e-8)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("figure", type=Path)
    args = parser.parse_args()
    runs = defaultdict(list)
    with args.csv.open(newline="") as src:
        for row in csv.DictReader(src):
            runs[row["scenario"], int(row["period"]), int(row["line"])].append(row)

    def series(case, period, line, key):
        return np.array([float(r[key]) for r in runs[case, period, line]])

    def pos(case, period, line=0):
        return np.r_[0., series(case, period, line, "signed_position_px")]

    def speed(case, period, line=0):
        return np.r_[1. if period == 0 else 0., series(case, period, line, "signed_speed")]

    for period in (16,32,64,128):
        x = pos("solo", period)
        close(x[::period], 0.)
        close(x[period//2::period], period / np.pi)
        close(np.abs(np.diff(x)).sum(), 256 / np.pi)
        for axis in ("x","y"):
            coordinates = series("solo", period, 0, axis)
            # The same spatial coordinate is visited at complementary phases.
            close(coordinates[:period//2-1], coordinates[period-2:period//2-1:-1])

    for case in ("connected_overload","boundary_overload"):
        for period in (0,32):
            for line in range(3):
                close(pos(case, period, line), 0.)
            close(pos(case, period, 3), pos("solo", period))
    for p in (0,32):
        for i in (0,1):
            close(series("same_opposed",p,i,"travel_px"),0.)
            close(pos("mixed_opposed",p,i),pos("solo",p))
    close(pos("mixed_pair",32,0),pos("mixed_pair",32,1))
    close(pos("mixed_pair",32),pos("solo",32))
    close(pos("same_pair",32)[48::48],0.)
    close(pos("solo",0),np.arange(129))

    plt.rcParams.update({"font.size":10, "axes.spines.top":False, "axes.spines.right":False,
                         "font.family":"DejaVu Sans", "axes.titleweight":"bold"})
    fig, axes = plt.subplots(3,1,figsize=(8.3,7.5),layout="constrained")
    fig.suptitle("Ebb and flow on the same 75.39 px path",fontsize=17,weight="bold")
    ink, blue, amber, gray = "#273749","#07658d","#b34c19","#657381"
    t=np.arange(129)
    a=axes[0]
    a.plot(t[:65],speed("solo",0)[:65],color=gray,ls="--",label="Calm")
    a.plot(t[:65],speed("solo",32)[:65],color=blue,lw=2.4,label="Ebb and flow · 32 ticks")
    a.axhline(0,color=ink,lw=.65)
    a.set(title="Direction of one front",ylabel="Signed speed (px/tick)",xlim=(0,64),ylim=(-1.55,1.2))
    a.legend(frameon=False,ncol=2,loc="lower right")
    a=axes[1]
    for p,col in [(16,gray),(32,blue),(64,amber)]:
        a.plot(t[:65],pos("solo",p)[:65],c=col,lw=2,label=f"{p}-tick period")
    a.set(title="Distance along the path from the start",ylabel="Signed position (px)",xlim=(0,64),ylim=(-1,26))
    a.legend(frameon=False,ncol=3,loc="upper right",fontsize=9)
    a=axes[2]
    a.plot(t[:97],pos("connected_overload",32,3)[:97],color=blue,lw=2.3,label="Other type alongside 3 held fronts")
    a.plot(t[:97],pos("same_pair",32)[:97],color=amber,lw=1.9,ls="--",label="2 co-travelling fronts of one type")
    a.plot(t[:97],pos("same_opposed",32)[:97],color=ink,lw=2,label="Equal head-on requests · same type")
    a.set(title="Same route and 32-tick setting under different loads",ylabel="Signed position (px)",xlim=(0,96),ylim=(-1,15))
    a.legend(frameon=False,ncol=2,loc="upper right",fontsize=8)
    for a in axes:
        a.grid(axis="y",c="#e0e5e8",lw=.65)
        a.set_xlabel("Clock tick")
    fig.savefig(args.figure,dpi=155,bbox_inches="tight",facecolor="white")
    for p in [0,16,32,64,128]:
        x=pos("solo",p)
        distance=series("solo",p,0,"travel_px")[-1]
        length=series("solo",p,0,"path_px")[0]
        coverage=min(length,x.max()-x.min())
        print(f"{p:3d} ticks  travelled {distance:7.3f}, net {x[-1]:7.3f}, unique arc {coverage:6.3f} px ({100*coverage/length:.1f}%)")


if __name__ == "__main__":
    main()
