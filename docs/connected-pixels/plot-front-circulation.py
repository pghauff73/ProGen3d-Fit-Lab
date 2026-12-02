"""Plot a measured front-chair circuit and its Android signed motion observations."""
from pathlib import Path
import json
import hashlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
import numpy as np
from PIL import Image

HERE=Path(__file__).resolve().parent
data=json.loads((HERE/"front-circulation.json").read_text())
root=HERE.parents[1]
reference=json.loads((root/"android/tests/java/real-chair-photo-reference.json").read_text())
file=root/"screen-array/leg-matcher/inputs"/reference["images"]["front"]["file"]
assert hashlib.sha256(file.read_bytes()).hexdigest()==data["sha256"]
photo=Image.open(file).convert("RGB")
path=np.array(data["path"])
trace=np.array(data["motion"])
x,y,w,h=data["roi"]
start=path[0]
for a in data["opposedFirstTick"]:
    assert a["opposingDemand"]==1 and a["cancelledFraction"]==1 and a["signedTransfer"]==0
np.testing.assert_allclose(trace[11,1:3],start,atol=1e-7)
np.testing.assert_allclose(trace[23,1:3],start,atol=1e-7)
plt.rcParams.update({"font.family":"DejaVu Sans","font.size":10,"axes.titleweight":"bold"})
fig=plt.figure(figsize=(10,5),layout="constrained")
gs=fig.add_gridspec(2,3,width_ratios=(1.0,1.25,1.4),height_ratios=(.12,1))
for i,title in enumerate(("Front photograph","Negotiated route in the fabric","Two passes on the same route")):
    header=fig.add_subplot(gs[0,i]);header.axis("off");header.text(.5,.5,title,ha="center",va="center",weight="bold")
a=fig.add_subplot(gs[1,0]);a.imshow(photo)
a.add_patch(Rectangle((x,y),w,h,edgecolor="#bc3d0d",facecolor="none",lw=2.3))
a.axis("off")
b=fig.add_subplot(gs[1,1]);b.imshow(photo.crop((x,y,x+w,y+h)),extent=(x-.5,x+w-.5,y+h-.5,y-.5),interpolation="nearest")
b.plot(*path.T,color="#007391",lw=2,label="Fitted connected-area route")
b.plot(*trace[:6,1:3].T,color="#fb8a1d",lw=4,label="Arc traversed and retraced")
b.scatter(*start,color="#222",edgecolors="white",s=35,zorder=5)
b.scatter(*trace[5,1:3],color="#e46005",edgecolors="white",s=35,zorder=5)
b.set_xlabel("Source x (px)");b.set_ylabel("Source y (px)");b.legend(loc="upper center",bbox_to_anchor=(.5,-.19),fontsize=8,frameon=False)
c=fig.add_subplot(gs[1,2]);c.axhline(0,color="#727e87",lw=.75)
c.plot(np.r_[0,trace[:,0]],np.r_[0,trace[:,3]],lw=2,color="#007391")
c.scatter([6,12,18,24],[0]*4,c="#bc5100",s=17,zorder=3)
c.set(xlabel="Clock tick",ylabel="Signed speed (px/tick)",xticks=[0,3,6,9,12,15,18,21,24],ylim=(-1.23,1.23),box_aspect=.92)
c.spines[['top','right']].set_visible(False);c.grid(axis="y",alpha=.22)
fig.savefig(HERE/"front-oscillation.png",dpi=155,facecolor="white",bbox_inches="tight")
