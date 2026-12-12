"""Build the two-page field note from the versioned results with matplotlib."""
import csv
from pathlib import Path
from statistics import mean
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.ticker import PercentFormatter

root = Path(__file__).parent
with (root / 'noise-study.csv').open() as src:
    data = list(csv.DictReader(src))
sites = [r for r in data if r['view']!='control']
assert len(sites)==149
views = ['front','oblique','left','back']
navy,teal,grey,warm,light = '#132D3E','#007873','#4B6271','#BD4B2C','#E9F2EF'
plt.rcParams.update({'font.family':'DejaVu Sans','pdf.fonttype':42,'font.size':9,
                     'axes.labelcolor':navy,'text.color':navy,'axes.edgecolor':'#CCD8DC',
                     'xtick.color':grey,'ytick.color':grey})
def col(rows,name):
    return [float(r[name]) for r in rows]
def txt(x,y,s,size=10,c=navy,b=False,align='left'):
    fig.text(x/600,1-y/810,s,fontsize=size,color=c,va='top',ha=align,
             fontweight='bold' if b else 'normal',linespacing=1.48)
def line(y):
    fig.add_artist(plt.Line2D([.07,.93],[1-y/810]*2,color='#CBDADE',linewidth=.7))
def new(page,tag,title):
    global fig
    fig=plt.figure(figsize=(600/72,810/72))
    txt(42,30,'PROGEN3D    /    PIXEL FIELD                                    '+tag,8,teal,True)
    line(51)
    txt(42,68,title,22,navy,True)
    line(759)
    txt(42,771,'FIT LAB    /    0.7.0        •        WINTHROP CHAIR        /        FOUR VIEWS',7.8,grey,True)
    txt(558,771,str(page)+'   /   2',8,grey,True,'right')
def graph(x,y,w,h):
    ax=fig.add_axes([x/600,1-(y+h)/810,w/600,h/810])
    ax.spines[['top','right']].set_visible(False)
    ax.tick_params(labelsize=8,length=2)
    ax.set_axisbelow(True)
    ax.grid(color='#DFE7E9',linewidth=.6)
    return ax
def table(y,rows,xs,dy=24):
    for j,row in enumerate(rows):
        if j==0:
            fig.add_artist(plt.Rectangle((.07,1-(y+dy-5)/810),.86,dy/810,
                          transform=fig.transFigure,facecolor=light,zorder=-1))
        else:line(y+dy*(j+1)-5)
        for i,val in enumerate(row):
            txt(xs[i],y+dy*j+1,str(val),8.7,teal if not j else navy,j==0,'right' if i else 'left')
def done():
    doc.savefig(fig)
    plt.close(fig)

with PdfPages(root/'noise-study.pdf',metadata={'Title':'Pixel Field | Predicting local colour and testing uncertainty'}) as doc:
    new(1,'STATISTICAL STUDY     /     01','How predictable is a chair contour?')
    txt(42,111,'A local predictor estimated the centre pixel from the eight surrounding pixels.\nWe compared it with their simple mean at 149 existing contour locations.',11,grey)
    vals=[('3.33 → 2.25','Mean patch RMS · luma'),('87.1%','90% interval coverage'),('5.2%','Errors above 5 levels')]
    for x,(label,caption) in zip([42,244,420],vals):
        txt(x,172,label,18,teal,True)
        txt(x,200,caption,8.4,grey)
    line(226)
    txt(42,243,'Prediction error fell at all 149 sites',10,navy,True)
    txt(314,243,'Large errors were underpredicted',10,navy,True)
    for j,(a,b,limit,labelx,labely) in enumerate([
      ('mean_filter_rms','predictor_rms',7,'Eight-neighbour mean RMS','Predictor RMS'),
      ('predicted_over_5','observed_over_5',.2,'Predicted exceedance','Observed exceedance')]):
        ax=graph(77+272*j,273,195,161)
        ax.plot([0,limit],[0,limit],ls='--',lw=1,color=grey)
        ax.scatter(col(sites,a),col(sites,b),s=11,alpha=.62,color=[teal,warm][j],edgecolors='none')
        ax.set(xlim=(0,limit),ylim=(0,limit),xlabel=labelx,ylabel=labely)
        if j:
            for axis in (ax.xaxis,ax.yaxis):
                axis.set_major_formatter(PercentFormatter(1,0))
    txt(42,479,'Each dot is one site. The dashed lines mark equal RMS and perfect agreement, respectively.',8.5,grey)
    rows=[['View','Sites','Mean RMS','Model RMS','Coverage','Risk >5','Actual >5']]
    for key in views+['All']:
        r=[s for s in sites if s['view']==key or key=='All']
        rows.append([key.title(),len(r)]+[f'{mean(col(r,k)):.2f}' for k in ('mean_filter_rms','predictor_rms')]+
                    [f'{mean(col(r,k)):.1%}' for k in ('coverage_90','predicted_over_5','observed_over_5')])
    table(511,rows,[48,164,239,323,405,478,552],22)
    txt(42,659,'What the comparison supports',11,teal,True)
    txt(42,681,'These 53,789 test positions include overlapping patches on four images of one chair.\nThe 32.3% reduction compares site-average RMS values. It measures interpolation\naccuracy at selected contours. Texture, light, compression and real edges all contribute\nto the residual. A single photograph cannot isolate sensor noise or physical roughness.',9.5)
    done()

    new(2,'CALIBRATION     /     02','Can the uncertainty be trusted?')
    txt(42,108,'At (732, 683) the predictor was close, but it missed a larger share of the most\nunusual readings nearby. Check the held-out results for each new patch.',10.8,grey)
    txt(42,160,'The five requested seam locations',11,teal,True)
    rows=[['Front pixel','Angle','Luma','Predicted','RMS','Covered','Grid RMS']]
    for r in sites[:5]:
        rows.append([f"({r['x']}, {r['y']})",r['angle']+'°']+
                    [f'{float(r[k]):.2f}' for k in ['center_observed','center_prediction','predictor_rms']]+
                    [f"{float(r['coverage_90']):.1%}",f"{float(r['grid_y_rms']):.2f}"])
    table(189,rows,[48,188,248,330,387,466,552],22)
    txt(42,330,'RMS uses 19 × 19 held-out luma values. Grid RMS measures a different quantity, the error in\nthe raw Y contrast predicted along each row of an 8 × 8 grid at the specified angle.',8.8,grey)
    txt(42,377,'Inside the seam patch at (732, 683)',11,teal,True)
    txt(42,400,'The central 90% interval was 133.05–141.28. The observed luma fell inside it. Across the\n361 test pixels, 7.5% of absolute errors exceeded five levels against a 5.1% forecast.\nThe lag-one correlations were 0.50 horizontally and 0.24 vertically. Nearby residuals\ncan share structure, so counting them as independent would overstate precision.',9.6)
    txt(42,476,'How Pixel Field separates prediction from testing',11,teal,True)
    ax=graph(42,509,134,134)
    ax.axis('off')
    for x,y,w,h,c in [(0,0,79,79,'#E5E9EB'),(0,0,15,79,teal),(64,0,15,79,teal),
                       (17,0,45,27,'#365674'),(17,52,45,27,'#365674'),(30,30,19,19,warm)]:
        ax.add_patch(plt.Rectangle((x,y),w,h,color=c,lw=0))
    ax.set(xlim=(0,79),ylim=(0,79))
    for x,y,n in [(7.5,39.5,'A'),(71.5,39.5,'A'),(39.5,13,'B'),(39.5,66,'B'),(39.5,39.5,'C')]:
        ax.text(x,y,n,color='white',fontweight='bold',ha='center',va='center')
    txt(196,506,'A    Train  ·  2,370 centres',9.6,teal,True)
    txt(196,522,'Learn activity bands and median residuals from the side strips.',8.6)
    txt(196,549,'B    Calibrate  ·  2,430 centres',9.6,'#365674',True)
    txt(196,565,'Use absolute errors to set interval widths and threshold risks.',8.6)
    txt(196,592,'C    Check  ·  361 centres',9.6,warm,True)
    txt(196,608,'Score each centre without reading its value during prediction.\nTwo-pixel gaps keep the three sets of 3 × 3 inputs separate.',8.6)
    txt(42,663,'Control tests explain the limits',11,teal,True)
    txt(42,686,'The constant image produced zero residual. An isolated impulse gave a tail probability of\n0.041%. A clean step also produced a small tail near the edge. On independent simulated\nGaussian noise, the simple mean did better (5.09 versus 5.25 RMS). Check the local\nbaseline before using the predictor to flag suspect pixels.',9.4)
    done()
