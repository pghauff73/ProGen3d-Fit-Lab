"""Geometry, sampling, numerical convergence and source-coordinate checks."""
import json
import math
import numpy as np
import pandas as pd
from PIL import Image
import mapping as m
from compare import curved

def main():
    build=m.compile_footprints()
    yy,xx=np.mgrid[:128,:128]
    u=m.rotate(np.array([1.,0.]),math.radians(-61));n=m.normal(u)
    v=(xx-64)*n[0]+(yy-64)*n[1]
    ramp=np.clip(132+v*3,0,255).round().astype('uint8')
    rgb=np.repeat(ramp[:,:,None],3,axis=2)
    ax,c,e=m.direction(m.tensor_field(rgb),np.array([64.,64.]),u)
    angle_error=abs(math.degrees(m.turn(u,ax)))
    assert angle_error<1 and c>.9
    flat=np.full((128,128,3),117,dtype='uint8')
    assert m.walk(m.tensor_field(flat),np.array([64.,64.]),u,5)[1]=='weak seed'
    area_err=0;color_err=0
    for k in [-.19,0,.19]:
        colors,area,loss,deviation=curved(flat,np.array([64.35,61.24]),u,k,16)
        area_err=max(area_err,deviation);color_err=max(color_err,float(np.max(abs(colors-117))))
        assert loss<1e-12 and deviation<.0001 and color_err<1e-9
    rng=np.random.default_rng(480);noise=rng.integers(0,255,(96,96,3),dtype='uint8')
    grid=np.empty((9,9,3));pt=np.array([40.33,50.11])
    m.NATIVE(noise,96,96,*pt,*u,grid)
    zero=curved(noise,pt,u,0,16)[0]
    flat_match=float(np.max(abs(grid-zero)));assert flat_match<1e-9
    # Compare one rotated pixel against an independently supersampled flat-pixel reference.
    edge=(np.arange(600)+.5)/600-.5
    i,j=np.meshgrid(edge,edge);x=pt[0]+i*u[0]+j*n[0];y=pt[1]+i*u[1]+j*n[1]
    dense=noise[np.floor(y+.5).astype(int),np.floor(x+.5).astype(int)].mean((0,1))
    dense_error=float(np.max(np.abs(dense-grid[4,4])))
    assert dense_error<.01
    recover={}
    for k in [[-.04,.05],[.034,-.047,.028]]:
        nspan=len(k);s=np.arange(25.);q=np.array([50.,50.,.4,*k])
        ref=m.continuous_arcs(s,q,nspan,24)
        pred=m.fit(s,ref,nspan)
        err=np.max(np.abs(m.continuous_arcs(np.arange(41.),pred,nspan,24)-m.continuous_arcs(np.arange(41.),q,nspan,24)))
        assert err<1e-6
        recover[str(nspan)]=float(err)
    ss=pd.read_csv(m.OUT/'samples.csv')
    assert np.max(np.abs(np.hypot(ss.normal_x,ss.normal_y)-1))<1e-9
    assert (ss.max_area_error<1e-10).all()
    r=pd.read_csv(m.OUT/'arc-fits.csv')
    assert r.groupby('seed').model.nunique().eq(4).all()
    f=pd.read_csv(m.OUT/'withheld-errors.csv')
    assert sorted(f.distance_px.unique())==list(range(33,41))
    g=pd.read_csv(m.OUT/'curved-patch-matches.csv')
    assert g.max_clipping_area_error.max()<1e-10
    verify=dict(synthetic_angle_error_deg=angle_error,grid_zero_curvature_rgb_difference=flat_match,control_max_analytic_area_error=area_err,constant_rgb_error=color_err,dense_reference_error=dense_error,known_model_recovery_px=recover,chair_max_clipping_error_px2=g.max_clipping_area_error.max(),chair_max_analytic_area_error_px2=g.max_analytic_area_error.max(),chair_max_rgb_change_sub8_to_16=g.max_rgb_change_8_to_16.max())
    (m.OUT/'checks.json').write_text(json.dumps(verify,indent=2))
    print(verify)
    build.cleanup()
if __name__=='__main__':main()
