"""Compare blind radius forecasts, image-guided forecasts, and curved source footprints."""
import math
import numpy as np
import pandas as pd
from PIL import Image
import mapping as m

def guided(field,start,t,k,amount):
    p=start.copy()
    route={0:(p.copy(),t.copy())}
    d=0.
    while d<amount:
        h=min(1.,math.ceil(d+1e-8)-d)
        for attempt in range(2):
            pred=m.rotate(t,k*h)
            q=p+h*m.rotate(t,k*h*.5)
            if not m.interior(field,q):return route,'image boundary'
            measured,c,e=m.direction(field,q,t)
            if c>=m.COHERENCE_MIN and e>=m.RMS_MIN and abs(m.turn(t,measured))<=m.MAX_TURN:
                break
            if h<=.5:return route,'weak or rapidly turning RGB axis'
            h*=.5
        # Coherence controls angular blending. Remeasure only from uncorrected RGB.
        t=m.rotate(pred,c*m.turn(pred,measured))
        p=q;d+=h;route[d]=(p.copy(),t.copy())
    return route,'complete'

def curved(im,centre,t,k,sub):
    s=np.linspace(-4.5,4.5,9*sub+1)
    phi=math.atan2(t[1],t[0]);a=s*k
    amp=s*np.sinc(a/(2*np.pi))
    path=np.column_stack([centre[0]+amp*np.cos(phi+a*.5),centre[1]+amp*np.sin(phi+a*.5),-np.sin(phi+a),np.cos(phi+a)])
    colors=np.empty((9,9,3),float);area=np.empty((9,9),float)
    loss=m.CURVED(im,im.shape[1],im.shape[0],path,sub,colors,area)
    analytic=1.-k*np.arange(-4,5)[:,None]
    return colors,area,loss,float(np.max(np.abs(area-analytic)))

def rms(d):
    return float(np.sqrt(np.mean(d*d)))

def main():
    build=m.compile_footprints()
    seeds=pd.read_csv(m.OUT/'seeds.csv').set_index('seed')
    models=pd.read_csv(m.OUT/'arc-fits.csv')
    paths=pd.read_csv(m.OUT/'paths.csv')
    measures=pd.read_csv(m.OUT/'samples.csv')
    steps=[];guided_paths=[];photometry=[]
    for key in m.VIEWS:
        im=np.ascontiguousarray(np.asarray(Image.open(m.STUDY/'maps'/(key+'-native')/'rgb.png').convert('RGB')))
        field=m.tensor_field(im)
        for seed,table in models[models.view==key].groupby('seed'):
            ss=paths[paths.seed==seed];actual=ss[ss.series=='reference'].set_index('distance_px')
            truth=actual.loc[33:40,['x','y']].to_numpy()
            anchor=measures[(measures.seed==seed)&(measures.along_px==m.TRAIN)&(measures.axis=='X')].iloc[0]
            pos=np.array([anchor.x,anchor.y]);t=m.rotate(np.array([1,0]),math.radians(anchor.tangent_deg))
            p_ref=actual.loc[36,['x','y']].to_numpy(dtype=float)
            v_ref=(actual.loc[37,['x','y']]-actual.loc[35,['x','y']]).to_numpy(dtype=float)
            v_ref/=np.linalg.norm(v_ref)
            ref_z,_=m.rgb_z(im,p_ref,v_ref)
            for row in table.itertuples():
                n=['line','one-radius','two-radius','three-radius'].index(row.model)
                k=getattr(row,f'k{n}_per_px') if n else 0.
                route,reason=guided(field,pos,t,k,16)
                full=reason=='complete'
                heading=math.atan2(t[1],t[0])
                no_update=m.continuous_arcs(np.arange(9,17),np.r_[pos,heading,k],1,16)
                anchored_rms=float(np.sqrt(np.mean(np.sum((no_update-truth)**2,axis=1))))
                record=dict(view=key,seed=seed,model=row.model,anchored_no_update_rms_px=anchored_rms,completed=int(full),last_s=24+max(route),status=reason,guided_rms_px='',delta_vs_open_px='')
                if full:
                    pred=np.array([route[j][0] for j in range(9,17)])
                    value=math.sqrt(np.mean(np.sum((pred-truth)**2,axis=1)))
                    record.update(guided_rms_px=value,delta_vs_open_px=value-row.test_rms_px)
                steps.append(record)
                if n not in (2,3):continue
                for j,(p,v) in route.items():guided_paths.append(dict(view=key,seed=seed,model=row.model,s=24+j,x=p[0],y=p[1]))
                pp=ss[ss.series==row.model].set_index('distance_px')
                v=(pp.loc[37,['x','y']]-pp.loc[35,['x','y']]).to_numpy(dtype=float);v/=np.linalg.norm(v)
                versions=[('open',pp.loc[36,['x','y']].to_numpy(dtype=float),v)]
                if 12 in route:versions.append(('guided',*route[12]))
                for how,centre,u in versions:
                    if not m.interior(field,centre):continue
                    rect,_=m.rgb_z(im,centre,u);fine,ar,mass,err=curved(im,centre,u,k,16);coarse=curved(im,centre,u,k,8)[0]
                    z=m.z_fields(fine)
                    photometry.append(dict(view=key,seed=seed,model=row.model,mode=how,s=36,centre_x=centre[0],centre_y=centre[1],last_k_per_px=k,rect_raw_rmse=rms(rect[:,:,0]-ref_z[:,:,0]),curved_raw_rmse=rms(z[:,:,0]-ref_z[:,:,0]),rect_corrected_rmse=rms(rect[:,:,1]-ref_z[:,:,1]),curved_corrected_rmse=rms(z[:,:,1]-ref_z[:,:,1]),min_cell_area=ar.min(),max_cell_area=ar.max(),max_clipping_area_error=mass,max_analytic_area_error=err,max_rgb_change_8_to_16=np.max(np.abs(fine-coarse))))
    for name,rows in [('guided-fits',steps),('guided-paths',guided_paths),('curved-patch-matches',photometry)]:m.write_csv(name,rows)
    build.cleanup()

if __name__=='__main__':main()
