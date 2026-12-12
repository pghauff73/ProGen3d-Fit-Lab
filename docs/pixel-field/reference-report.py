"""Run after the direct and two-bounce exports. Requires matplotlib, numpy, Pillow and ffmpeg."""
import csv
import json
import subprocess
import sys
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
from matplotlib import pyplot as plt
from matplotlib.patches import Rectangle
from matplotlib.backends.backend_pdf import PdfPages
from PIL import Image
import numpy as np

root = Path(sys.argv[1])
here = Path(__file__).resolve().parent
ink, teal, rust, muted = '#122c3d', '#007875', '#c15727', '#476372'
weights = [.2126, .7152, .0722]
regions = {'Rear foot':(244,410,114,90), 'Front foot':(330,488,122,96),
           'Far foot':(477,450,98,88), 'Clear floor':(64,374,122,64), 'Backrest':(324,142,76,115)}
def load(name,bounces):
    folder = root/name
    config = json.loads((folder/'trace.json').read_text())
    t = config['trace']
    assert t['pass']==128 and t['bounces']==bounces and (t['width'],t['height'])==(512,382)
    data = subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(folder/'trace.exr'),
                                    '-pix_fmt','gbrapf32le','-f','rawvideo','-'])
    linear = np.frombuffer(data,np.float32).reshape(4,382,512)
    assert np.isfinite(linear).all()
    return np.moveaxis(linear[[2,0,1]],0,-1) @ weights, config['settings']
direct, a = load('direct',0)
bounce, b = load('high',2)
assert a==b
def photo(path):
    pic = np.asarray(Image.open(root/path).convert('RGB'))
    assert pic.shape==(609,816,3)
    return pic
pictures = list(map(photo,['high/raster.png','direct/trace.png','high/trace.png']))
def region_mean(img,box):
    x,y,w,h = box
    iy,ix = img.shape
    return img[round(y*iy/609):round((y+h)*iy/609),round(x*ix/816):round((x+w)*ix/816)].mean()
table = []
for name,box in regions.items():
    d,t = (region_mean(img,box) for img in [direct,bounce])
    table.append([name,*box,*[round(region_mean(img@weights,box),3) for img in pictures],
                  round(d,6),round(t,6),round((t/d-1)*100,3)])
with (root/'comparison.csv').open('w',newline='') as f:
    out=csv.writer(f,lineterminator='\n')
    out.writerow('region x y width height raster_luma direct_luma two_bounce_luma direct_linear two_bounce_linear change_percent'.split())
    out.writerows(table)
def page(n,heading,sub):
    global fig
    fig=plt.figure(figsize=(8.27,11.69),facecolor='white')
    text(.063,.952,'PROGEN3D    /    FIT LAB     0.8                                      EXPERIMENT   0'+str(n),9,teal,True)
    text(.063,.893,heading,22,ink,True)
    text(.063,.86,sub,10,muted)
    text(.063,.044,'FIT LAB    /    OFFLINE REFERENCE STUDIES                                             '+str(n)+'   /   2',8,teal,True)
def text(x,y,s,size=10,color=ink,bold=False):
    fig.text(x,y,s,fontsize=size,fontweight='bold' if bold else 'normal',color=color,linespacing=1.5)
def finish():
    pdf.savefig(fig,dpi=185)
    plt.close(fig)
with PdfPages(root/'Fit-Lab-0.8.pdf') as pdf:
    page(1,'How much light reaches the feet?', 'Dining chair   /   Same camera and HDR environment   /   5,004 triangles')
    for i,(pic,label) in enumerate(zip(pictures,['Real-time PBR','Direct path trace','Two bounces'])):
        x=.061+.296*i
        ax=fig.add_axes([x,.643,.282,.162])
        ax.imshow(pic)
        ax.set_axis_off()
        for box in regions.values():
            ax.add_patch(Rectangle(box[:2],*box[2:],edgecolor='#ffe993',facecolor='none',lw=.8))
        text(x,.814,label,10,ink,True)
    text(.063,.609,'A closer look at the front foot',13,ink,True)
    for i,pic in enumerate(pictures):
        ax=fig.add_axes([.061+.296*i,.474,.282,.116])
        ax.imshow(pic[462:600,263:501])
        ax.set_axis_off()
    text(.063,.437,'Mean brightness in the five marked regions',12,ink,True)
    for j,row in enumerate([['Region','Raster','Direct','2 bounces','Linear change']]+
                           [[r[0],*[f'{v:.1f}' for v in r[5:8]],f'{r[-1]:+.1f}%'] for r in table]):
        for i,(x,value) in enumerate(zip([.064,.34,.482,.63,.779],row)):
            text(x,.398-.029*j,value,9,teal if not j or i==4 else ink,j==0)
    text(.063,.188,'The first three columns use display luma on a 0–255 scale. Linear change compares\nonly the two EXRs. Each path trace used 128 samples per pixel at 512 × 382. The\nfront-foot region gained more light than the clear floor when bounce light was enabled.',9.7)
    text(.063,.092,'Studio Small 08 by Sergej Majboroda, Poly Haven (CC0). Relative calibration. Raster\nuses filtered lighting and screen effects. The trace uses base finishes. These differences\nmeasure rendering choices. Assess physical accuracy against a reserved photograph.',9.4,muted)
    finish()
    page(2,'How predictable is surface variation?', 'Winthrop chair   /   26 fitting patches and 6 reserved patches   /   19 × 19 pixels each')
    data=list(csv.DictReader((here/'material-study.csv').open()))
    groups=[('upholstery','Upholstery'),('timber','Timber'),('piping','Seam piping')]
    ax=fig.add_axes([.063,.52,.335,.3])
    ax.imshow(Image.open(here.parents[1]/'pixel-field'/'winthrop.webp'))
    ax.set_axis_off()
    for r in data:
        if r['channel']!='G':continue
        fit=r['split']=='fit'
        ax.scatter(int(r['x']),int(r['y']),s=25 if fit else 40,marker='o' if fit else 's',c=teal if fit else rust,edgecolor='white',lw=.6)
    text(.072,.507,'●  Fit locations',9,teal,True)
    text(.232,.507,'■  Reserved',9,rust,True)
    text(.45,.801,'Predicted and observed spread',12,ink,True)
    text(.45,.766,'Mean σ across reserved RGB channels',9,muted)
    ax=fig.add_axes([.59,.575,.33,.165])
    for i,(role,c) in enumerate([('expected_sigma',teal),('observed_sigma',rust)]):
        values=[np.mean([float(r[role]) for r in data if r['material']==key and r['split']=='check']) for key,_ in groups]
        ax.barh(np.arange(3)+i*.32,values,.29,color=c)
        for j,v in enumerate(values):ax.text(v+.0003,j+i*.32,f'{v:.4f}',va='center',color=ink,fontsize=8)
    ax.set_yticks(np.arange(3)+.16,[s for _,s in groups])
    ax.invert_yaxis()
    ax.set_xlim(0,.0168)
    ax.set_xticks([])
    ax.tick_params(length=0,labelsize=9,labelcolor=ink)
    for s in ax.spines.values():s.set_visible(False)
    text(.49,.539,'■  Predicted',9,teal,True)
    text(.707,.539,'■  Observed',9,rust,True)
    text(.063,.433,'The seam had the largest error',14,ink,True)
    text(.063,.344,'The seam model predicted about 0.0127 versus 0.0104 observed in linear RGB.\nThe model overestimated the spread by about 22%. Two locations per group provide\na local check. Two of the six timber channel readings required extrapolation.',10)
    text(.063,.28,'What the model estimates',14,ink,True)
    text(.063,.19,'Fit a separate nonnegative a and b for each channel using variance = a × signal + b.\nA single frame measures variation around a neighbourhood prediction. Real texture,\ncompression, lighting and edges can all contribute to the residual.',10)
    text(.063,.097,'To isolate temporal variation, take two registered exposures under fixed light. Pixel Field\nuses half the sample variance of their linear differences. This assumes independent errors\nwith equal variance. Repeat frames here were simulated. The chair study used one photo.',9.4,muted)
    finish()
