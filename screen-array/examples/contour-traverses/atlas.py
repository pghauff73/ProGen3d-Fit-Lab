"""Build a single-file offline atlas for all test starts from the recorded CSVs."""
import base64,io,json
import numpy as np
import pandas as pd
from PIL import Image
import mapping as m

def build():
    root=m.HERE
    seeds=pd.read_csv(m.OUT/'seeds.csv')
    models=pd.read_csv(m.OUT/'arc-fits.csv')
    guided=pd.read_csv(m.OUT/'guided-fits.csv')
    paths=pd.read_csv(m.OUT/'paths.csv');gp=pd.read_csv(m.OUT/'guided-paths.csv');samples=pd.read_csv(m.OUT/'samples.csv')
    data={'views':{},'seeds':{}}
    for view in m.VIEWS:
        buf=io.BytesIO()
        Image.open(m.STUDY/'maps'/(view+'-native')/'rgb.png').save(buf,format='WEBP',lossless=True)
        data['views'][view]='data:image/webp;base64,'+base64.b64encode(buf.getvalue()).decode()
    def numbers(table,keys):
        return table[keys.split()].round(5).to_numpy().tolist()
    def num(v):
        return round(float(v),5) if np.isfinite(v) else None
    for row in seeds.itertuples():
        sid=row.seed
        d=dict(view=row.view,xy=[row.seed_x,row.seed_y],kind=row.reference_kind,source=row.selection,end=row.status,travel=row.tracked_px,tracks={},guided={},branches={},metrics={})
        for name,pts in paths[paths.seed==sid].groupby('series'):
            if name in ['measured','reference','two-radius','three-radius']:d['tracks'][name]=numbers(pts,'distance_px x y')
        for name,pts in gp[gp.seed==sid].groupby('model'):d['guided'][name]=numbers(pts,'s x y')
        sm=samples[samples.seed==sid]
        for dist,pts in sm[sm.along_px%4==0].groupby('along_px'):
            d['branches'][str(int(dist))]=numbers(pts.sort_values('cross_px'),'cross_px x y tangent_deg coherence raw_z corrected_z normal_x normal_y rgb_gradient_rms')
        for r in models[models.seed==sid].itertuples():
            if r.model not in ['two-radius','three-radius']:continue
            g=guided[(guided.seed==sid)&(guided.model==r.model)].iloc[0]
            count=2 if r.model=='two-radius' else 3
            d['metrics'][r.model]=dict(open=num(r.test_rms_px),guided=num(g.guided_rms_px),stopped=num(g.last_s),radii=[num(getattr(r,f'R{i}_px')) for i in range(1,count+1)],resolved=[bool(getattr(r,f'resolved{i}')) for i in range(1,count+1)])
        data['seeds'][sid]=d
    template=(root/'atlas.template.html').read_text()
    (root/'Chair-Contour-Atlas.html').write_text(template.replace('__DATA__',json.dumps(data,allow_nan=False,separators=(',',':'))))
if __name__=='__main__':build()
