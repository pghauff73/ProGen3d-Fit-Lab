"""Trace source-image contours and compare signed two- and three-arc forecasts."""
import argparse
import csv
import ctypes
import itertools
import json
import math
import os
import subprocess
import tempfile
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import correlate1d
from scipy.optimize import least_squares

HERE = Path(__file__).resolve().parent
STUDY = Path(os.environ.get('CHAIR_STUDY', HERE/'inputs' if (HERE/'inputs').is_dir() else HERE.parent/'chair-fit-study'))
OUT = HERE/'results'
VIEWS = ('front', 'oblique', 'left', 'back')
TRAIN, GAP, TEST_END = 24, 8, 40
COHERENCE_MIN, RMS_MIN = .45, 3.
MAX_TURN = math.radians(15)
GAINS = -np.asarray(json.loads((STUDY/'data/control-results.json').read_text())['correction']['gain']['median'])
NATIVE = None
CURVED = None

def write_csv(name, rows):
    with (OUT/(name+'.csv')).open('w', newline='') as f:
        if rows:
            writer=csv.DictWriter(f,fieldnames=rows[0]);writer.writeheader();writer.writerows(rows)

def compile_footprints():
    global NATIVE, CURVED
    build=tempfile.TemporaryDirectory()
    lib=Path(build.name)/'footprints.so'
    subprocess.run([os.environ.get('CXX','c++'),'-std=c++17','-shared','-fPIC','-O3',str(HERE/'footprint.cpp'),'-o',str(lib)],check=True)
    library=ctypes.CDLL(str(lib))
    NATIVE=library.rgb_patch
    array=np.ctypeslib.ndpointer(np.float64,flags='C_CONTIGUOUS')
    CURVED=library.curved_patch
    CURVED.argtypes=[np.ctypeslib.ndpointer(np.uint8,flags='C_CONTIGUOUS'),ctypes.c_int,ctypes.c_int,array,ctypes.c_int,array,array]
    CURVED.restype=ctypes.c_double
    NATIVE.argtypes=[np.ctypeslib.ndpointer(np.uint8,flags='C_CONTIGUOUS'),ctypes.c_int,ctypes.c_int,*([ctypes.c_double]*4),np.ctypeslib.ndpointer(np.float64,flags='C_CONTIGUOUS')]
    NATIVE.restype=ctypes.c_double
    return build

def tensor_field(im):
    # Opposite edge differences share the centre of each original 2x2 cell.
    im=im.astype(np.float32)
    dx=np.diff(im,axis=1); dy=np.diff(im,axis=0)
    gx=(dx[:-1]+dx[1:])*.5
    gy=(dy[:,:-1]+dy[:,1:])*.5
    field=np.stack([(gx*gx).sum(2),(gx*gy).sum(2),(gy*gy).sum(2)],axis=-1)
    w=np.exp(-.5*((np.arange(8)-3.5)/2)**2); w/=w.sum()
    # Correlate8 at integer i uses cells i-4,...,i+3, centred at i±3.5.
    return correlate1d(correlate1d(field,w,axis=0),w,axis=1)

def interp(arr,x,y):
    i,j=int(np.floor(x)),int(np.floor(y))
    a,b=x-i,y-j
    return (1-b)*((1-a)*arr[j,i]+a*arr[j,i+1])+b*((1-a)*arr[j+1,i]+a*arr[j+1,i+1])

def rotate(t,a):
    return np.array([t[0]*math.cos(a)-t[1]*math.sin(a),t[1]*math.cos(a)+t[0]*math.sin(a)])

def normal(t):
    return np.array([-t[1],t[0]])

def turn(a,b):
    return math.atan2(a[0]*b[1]-a[1]*b[0],a@b)

def direction(field,p,hint):
    a,b,c=interp(field,*p)
    total=float(a+c)
    conf=math.hypot(a-c,2*b)/max(total,1e-12)
    phi=.5*math.atan2(2*b,a-c)
    t=np.array([math.sin(phi),-math.cos(phi)])
    if t@hint<0:t=-t
    return t, min(1.,conf),math.sqrt(max(0.,total))

def interior(field,p):
    return 7<=p[0]<field.shape[1]-7 and 7<=p[1]<field.shape[0]-7

def advance(field,p,t,s,axis):
    direct=t if axis=='X' else normal(t)
    q=p+s*direct
    if not interior(field,q):return None,'image boundary'
    new,c,e=direction(field,q,t)
    if c<COHERENCE_MIN or e<RMS_MIN:return None,'weak direction'
    if abs(turn(t,new))>MAX_TURN:return None,'rapid turn'
    return (q,new,c,e),''

def walk(field,start,hint,max_length,axis='X',sign=1):
    if not interior(field,start):return [],'image boundary'
    t,c,e=direction(field,start,hint)
    pts=[(0.,start.copy(),t,c,e)]
    if c<COHERENCE_MIN or e<RMS_MIN:return pts,'weak seed'
    distance=0.
    while distance<max_length-1e-8:
        s=min(1.,math.ceil(distance+1e-8)-distance,max_length-distance)
        step,reason=advance(field,pts[-1][1],t,sign*s,axis)
        if step is None and s>.5:
            s*=.5
            step,reason=advance(field,pts[-1][1],t,sign*s,axis)
        if step is None:return pts,reason
        q,t,c,e=step;distance+=s;pts.append((distance,q,t,c,e))
    return pts,'complete'

def continuous_arcs(s,q,spans,length):
    # q=(origin_x,origin_y,angle,k1,...). Extend the last fitted curvature forward.
    theta=q[2]; x=np.full(len(s),q[0]);y=np.full(len(s),q[1])
    for i,k in enumerate(q[3:] if spans else [0.]):
        start=i*length/max(1,spans)
        d=np.maximum(s-start,0.)
        if i<spans-1:d=np.minimum(d,length/spans)
        a=k*d
        ds=d*np.sinc(a/(2*np.pi))
        x+=ds*np.cos(theta+a*.5);y+=ds*np.sin(theta+a*.5)
        theta+=k*length/max(1,spans)
    return np.column_stack((x,y))

def fit(s,xy,n):
    v=xy[2]-xy[0];a=math.atan2(v[1],v[0])
    init=np.r_[xy[0],a,np.zeros(n)]
    lo=np.r_[[-np.inf]*3,[-.20]*n];hi=-lo
    opt=least_squares(lambda q:(continuous_arcs(s,q,n,s[-1])-xy).ravel(),init,bounds=(lo,hi),ftol=1e-9,xtol=1e-9,gtol=1e-9)
    if not opt.success:raise RuntimeError(opt.message)
    return opt.x

def rgb_z(im,p,t):
    colors=np.empty((9,9,3),np.float64)
    mass=NATIVE(im,im.shape[1],im.shape[0],*p,*t,colors)
    return z_fields(colors),mass

def z_fields(colors):
    w=((np.arange(8)+1)/9)[:,None,None]
    dx=np.diff(colors,axis=1);X=(1-w)*dx[:-1]+w*dx[1:]
    w=w.transpose(1,0,2);dy=np.diff(colors,axis=0);Y=(1-w)*dy[:,:-1]+w*dy[:,1:]
    corrected=Y-GAINS*(X-np.median(X,axis=1,keepdims=True))
    return np.stack([np.linalg.norm(Y,axis=2),np.linalg.norm(corrected,axis=2)],axis=-1)

def curve_paths(k):
    path=STUDY/'maps'/(k+'-native')/'beziers.csv'
    shapes=defaultdict(list);kinds={}
    with path.open() as f:
        for row in csv.DictReader(f):
            idx=int(row['feature']);kinds[idx]=row['type']
            P=np.array([[float(row[f'p{j}x']),float(row[f'p{j}y'])] for j in range(4)])
            # Reparameterize the prior mapped XY contour in image pixels (its s also includes relief).
            if not shapes[idx]:shapes[idx].append(P[0])
            tt=np.linspace(0.,1.,max(2,math.ceil(np.linalg.norm(np.diff(P,axis=0),axis=1).sum()/.6)+1))[1:,None]
            sample=(1-tt)**3*P[0]+3*tt*(1-tt)**2*P[1]+3*tt**2*(1-tt)*P[2]+tt**3*P[3]
            shapes[idx].extend(sample)
    curves=[]
    for idx,row in shapes.items():
        p=np.array(row);s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
        if s[-1]>=TEST_END+4:curves.append((idx,kinds[idx],s,p))
    return curves

def along(path,s):
    _,_,dist,xy=path
    return np.stack([np.interp(s,dist,xy[:,i]) for i in range(2)],axis=-1)

def candidates(paths,k):
    selected=[]
    # Fixed user centres keep their original coordinates. Pair only with a close, oriented reference.
    if k=='front':
        for x,y,angle in [(852,622,-61),(888,559,49),(839,643,-59.5),(732,683,0),(614,680,0)]:
            p=np.array([x,y],dtype=float);hint=rotate(np.array([1,0]),math.radians(angle))
            options=[]
            for path in paths:
                for sign in [1,-1]:
                    d=path[2];ok=(d+sign*TEST_END>=0)&(d+sign*TEST_END<=d[-1]);idx=np.flatnonzero(ok)
                    if not len(idx):continue
                    j=idx[np.argmin(np.linalg.norm(path[3][idx]-p,axis=1))]
                    v=along(path,d[j]+sign)-path[3][j]
                    if v@hint/max(1e-9,np.linalg.norm(v)) < math.cos(math.radians(40)):continue
                    options.append((np.linalg.norm(path[3][j]-p),path,d[j],sign))
            best=min(options,key=lambda z:z[0]) if options else None
            ref=(best[1],best[2],best[3]) if best and best[0]<=3 else None
            selected.append((p,hint,ref,f'user-{x}-{y}'))
    # Stratify by detector class, then use maximin spacing across the image.
    pool=[]
    for path in paths:
        length=path[2][-1]
        for offset in np.arange(2,max(2,length-TEST_END-1),48):
            p=along(path,offset);v=along(path,offset+2)-p
            pool.append((p,v/np.linalg.norm(v),(path,offset,1),path[1]))
    count=0
    for group in itertools.islice(itertools.cycle(['seam_candidate','crease_candidate','edge']),90):
        subset=[u for u in pool if u[3]==group]
        if not subset:continue
        def distance(u):
            if not selected:return float(u[2][0][2][-1])
            return min(float(np.linalg.norm(u[0]-s[0])) for s in selected)
        choice=max(subset,key=distance)
        if selected and distance(choice)<28:continue
        selected.append(choice);pool=[u for u in pool if u is not choice];count+=1
        if count==36:break
    return selected

def reference_grid(seed,s):
    path,off,sign=seed
    return along(path,off+sign*np.asarray(s))

def emit_patch(im,k,sid,station,signed_d,point,axis,end,overlap,rows):
    _,p,t,c,e=point
    z,mass=rgb_z(im,p,t)
    n=normal(t);ang=math.degrees(math.atan2(t[1],t[0]))
    centre=interp(z,3.5,3.5)
    reliable=c>=COHERENCE_MIN and e>=RMS_MIN
    rows.append(dict(view=k,seed=sid,along_px=station,cross_px=signed_d,axis=axis,x=p[0],y=p[1],tangent_deg=ang,normal_x=n[0],normal_y=n[1],coherence=c,rgb_gradient_rms=e,reliable=int(reliable),raw_z=centre[0],corrected_z=centre[1],max_area_error=mass,branch_status=end))
    # Evaluate independent cross sections at identical integer source coordinates inside both 8x8 fields.
    if reliable:
        for y in range(round(p[1])-5,round(p[1])+6):
            for x in range(round(p[0])-5,round(p[0])+6):
                v=np.array([x,y])-p;a,b=v@t+3.5,v@n+3.5
                if 0<=a<7 and 0<=b<7:
                    key=(x,y,station);radius=v@v
                    old=overlap.get(key)
                    if old is None or radius<old[0]:
                        sample=interp(z,a,b)
                        overlap[key]=(radius,ang,*sample)

def main():
    build=compile_footprints();OUT.mkdir(exist_ok=True)
    rows=[];models=[];residuals=[];samples=[];crossings=[];predictions=[]
    for k in VIEWS:
        folder=STUDY/'maps'/(k+'-native')
        im=np.ascontiguousarray(np.asarray(Image.open(folder/'rgb.png').convert('RGB')))
        field=tensor_field(im);paths=curve_paths(k)
        for i,(start,hint,ref,group) in enumerate(candidates(paths,k)):
            sid=f'{k}-{i+1:02}';track,end=walk(field,start,hint,TEST_END)
            if not track:continue
            m={x[0]:x for x in track}
            tag=ref[0][1] if ref else 'unpaired'
            rows.append(dict(view=k,seed=sid,selection=group,reference_kind=tag,feature=ref[0][0] if ref else '',seed_x=start[0],seed_y=start[1],hint_deg=math.degrees(math.atan2(hint[1],hint[0])),measured_deg=math.degrees(math.atan2(track[0][2][1],track[0][2][0])),seed_coherence=track[0][3],seed_strength=track[0][4],ref_offset_px=float(np.linalg.norm(reference_grid(ref,0)-start)) if ref else '',tracked_px=track[-1][0],status=end))
            for dist,pt,t,c,e in track:
                predictions.append(dict(view=k,seed=sid,distance_px=dist,series='measured',x=pt[0],y=pt[1]))
            overlap={}
            for pos in track:
                station=pos[0]
                emit_patch(im,k,sid,station,0,pos,'X',end,overlap if station%4==0 else {},samples)
                if station%4 or (station==0 and end=='weak seed'):continue
                for sign in [-1,1]:
                    ray,reason=walk(field,pos[1],pos[2],5,axis='Y',sign=sign)
                    for point in ray[1:]:emit_patch(im,k,sid,station,sign*point[0],point,'Y',reason,overlap,samples)
            # Compare the nearest two distinct stations covering a point once per seed.
            by_pixel=defaultdict(list)
            for (x,y,station),v in overlap.items():by_pixel[x,y].append((v[0],station,*v[1:]))
            for (x,y),options in by_pixel.items():
                if len(options)<2:continue
                a,b=sorted(options)[:2]
                crossings.append(dict(view=k,seed=sid,x=x,y=y,station_a=a[1],station_b=b[1],axis_delta_deg=abs((a[2]-b[2]+90)%180-90),raw_z_a=a[3],raw_z_b=b[3],corrected_z_a=a[4],corrected_z_b=b[4]))
            if ref:
                for j,pt in enumerate(reference_grid(ref,np.arange(TEST_END+1))):
                    predictions.append(dict(view=k,seed=sid,distance_px=j,series='reference',x=pt[0],y=pt[1]))
            if TRAIN not in m or ref is None:continue
            ss=np.arange(TRAIN+1,dtype=float);xy=np.array([m[j][1] for j in ss])
            test=np.arange(TRAIN+GAP+1,TEST_END+1,dtype=float);truth=reference_grid(ref,test)
            all_s=np.arange(TEST_END+1,dtype=float)
            for n,name in enumerate(['line','one-radius','two-radius','three-radius']):
                q=fit(ss,xy,n);pred=continuous_arcs(all_s,q,n,TRAIN)
                errors=np.linalg.norm(pred[test.astype(int)]-truth,axis=1)
                result=dict(view=k,seed=sid,model=name,train_rms_px=float(np.sqrt(np.mean(np.sum((pred[:TRAIN+1]-xy)**2,axis=1)))),test_rms_px=float(np.sqrt(np.mean(errors**2))),test_end_px=float(errors[-1]))
                for a in range(3):
                    curv=q[3+a] if a<n else None
                    result[f'k{a+1}_per_px']=curv if curv is not None else ''
                    result[f'R{a+1}_px']=1/curv if curv is not None and abs(curv)>1e-8 else ''
                    result[f'resolved{a+1}']=int(abs(curv)*(TRAIN/n)**2/8>=.25 and abs(curv)<.1999) if curv is not None else ''
                models.append(result)
                for j,pt in enumerate(pred):
                    predictions.append(dict(view=k,seed=sid,distance_px=j,series=name,x=pt[0],y=pt[1]))
                for d,err in zip(test,errors):residuals.append(dict(view=k,seed=sid,model=name,distance_px=d,xy_error_px=err))
        print(k,len(rows),len(models),len(samples),flush=True)
    for name,table in [('seeds',rows),('arc-fits',models),('samples',samples),('overlaps',crossings),('paths',predictions),('withheld-errors',residuals)]:
        write_csv(name,table)
    build.cleanup()

if __name__=='__main__':main()
