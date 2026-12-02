"""Perspective ray renderer for tapered chair legs and a seat occluder.

World X increases to the right in the front camera, Y upwards, and Z towards
the front camera. The floor datum is Y=0. One unit is the same in all axes.
The camera is a pinhole with square pixels, centred principal point, no skew or
distortion. Pixels have integer centre coordinates. Depth is forward camera Z,
in world units: infinity is background. All colours, materials and light terms
are linear RGB. ID 0 denotes either a seat hit or the background; depth
distinguishes them. Pixels contain a single centre sample (no antialiasing).

Leg.foot and Leg.attachment are the centres of the two caps. Each cap is
perpendicular to the segment joining those centres. The bottommost point of
the projected leg can lie on the near rim and generally differs from the
projected foot centre. The default scene offsets the cap centres so that their
lowest rims touch Y=0. The floor itself is not rendered.
"""
from dataclasses import dataclass
from functools import lru_cache
import numpy as np


LEG_IDS = {"front_left": 1, "front_right": 2, "rear_left": 3, "rear_right": 4}
LEG_SIGNS = {1: (-1, +1), 2: (+1, +1), 3: (-1, -1), 4: (+1, -1)}
WOOD = (.51, .30, .13)
FABRIC = (.58, .53, .44)
BACKGROUND = (.93, .93, .93)
LIGHT_DIR = (-.45, .75, .55)
NEAR = 1.e-7


def _triple(p, label):
    a = np.asarray(p, dtype=np.float64)
    if a.shape != (3,) or not np.all(np.isfinite(a)):
        raise ValueError(f"{label} must contain three finite coordinates")
    return tuple(map(float, a))


def _colour(c, label):
    c = _triple(c, label)
    if min(c) < 0 or max(c) > 1:
        raise ValueError(f"{label} must be linear RGB in [0, 1]")
    return c


@dataclass(frozen=True)
class Camera:
    width: int
    height: int
    eye: tuple
    target: tuple
    vfov_deg: float = 35.
    up: tuple = (0., 1., 0.)

    def __post_init__(self):
        if not all(isinstance(v,(int,np.integer)) and v > 0 for v in (self.width,self.height)):
            raise ValueError("camera dimensions must be positive integers")
        if not 0 < self.vfov_deg < 179.99:
            raise ValueError("vertical FOV must lie between 0 and 179.99 degrees")
        for name in ("eye","target","up"):
            object.__setattr__(self,name,_triple(getattr(self,name),name))
        _camera_axes(self)


@dataclass(frozen=True)
class Leg:
    leg_id: int
    foot: tuple
    attachment: tuple
    foot_radius: float
    attachment_radius: float
    albedo: tuple = WOOD

    def __post_init__(self):
        if self.leg_id not in LEG_SIGNS:
            raise ValueError("leg_id must be 1, 2, 3, or 4")
        for name in ("foot","attachment"):
            object.__setattr__(self,name,_triple(getattr(self,name),name))
        if np.linalg.norm(np.subtract(self.attachment,self.foot)) <= 1.e-10:
            raise ValueError("leg axis must have nonzero length")
        if not all(np.isfinite(r) and r > 0 for r in (self.foot_radius,self.attachment_radius)):
            raise ValueError("both cap radii must be finite and positive")
        object.__setattr__(self,"albedo",_colour(self.albedo,"leg albedo"))


@dataclass(frozen=True)
class Seat:
    lo: tuple
    hi: tuple
    albedo: tuple = FABRIC

    def __post_init__(self):
        for name in ("lo","hi"):
            object.__setattr__(self,name,_triple(getattr(self,name),name))
        if np.any(np.array(self.lo) >= np.array(self.hi)):
            raise ValueError("seat bounds must have positive extent along each axis")
        object.__setattr__(self,"albedo",_colour(self.albedo,"seat albedo"))


def _unit(v):
    n = np.linalg.norm(v)
    if n <= 1.e-13 or not np.isfinite(n):
        raise ValueError("a camera or lighting direction has zero length")
    return v / n


@lru_cache(maxsize=48)
def _camera_axes(camera):
    eye = np.array(camera.eye)
    forward = _unit(np.subtract(camera.target,eye))
    right = _unit(np.cross(forward,camera.up))
    up = np.cross(right,forward)
    focal = .5*camera.height / np.tan(.5*np.deg2rad(camera.vfov_deg))
    return eye,forward,right,up,focal


def project(camera, xyz):
    """Return (...,2) original-image pixel coordinates; behind-camera values NaN."""
    p = np.asarray(xyz,dtype=float)
    if p.shape[-1:] != (3,):
        raise ValueError("expected one world XYZ or an array ending in XYZ")
    eye,forward,right,up,f = _camera_axes(camera)
    v = p-eye
    z = v@forward
    z = np.where(z > NEAR, z, np.nan)
    return np.stack(((camera.width-1)*.5+f*(v@right)/z,
                     (camera.height-1)*.5-f*(v@up)/z),axis=-1)


def orbit_camera(width,height,azimuth_deg,elevation_deg=10.,distance=3.2,
                 target=(0.,.47,0.),vfov_deg=35.):
    """Azimuth 0=front (+Z), 90=+X, 180=back. Elevation is above horizon."""
    if not np.isfinite(distance) or distance <= 0:
        raise ValueError("camera distance must be positive")
    az,el = np.deg2rad([azimuth_deg,elevation_deg])
    offset = distance*np.array([np.sin(az)*np.cos(el),np.sin(el),np.cos(az)*np.cos(el)])
    return Camera(width,height,np.asarray(target)+offset,target,vfov_deg)


def grounded_foot(foot_xz, attachment, radius, floor_y=0.):
    """Get the cap centre whose tilted bottom rim is tangent to the floor."""
    x,z = foot_xz
    ax,ay,az = attachment
    h = np.hypot(ax-x,az-z)
    if not np.isfinite(radius) or radius <= 0 or ay <= floor_y+radius:
        raise ValueError("foot radius must be positive and smaller than the leg clearance")
    lo,hi = floor_y, floor_y+radius
    for _ in range(50):
        y = .5*(lo+hi)
        if y-floor_y >= radius*h/np.hypot(h,ay-y):
            hi = y
        else:
            lo = y
    return (float(x), float(.5*(lo+hi)), float(z))


def default_scene(*,splay_x=.095,splay_z=.085,foot_radius=.037,
                  attachment_radius=.050,albedo=WOOD):
    """Create all four symmetric legs and the seat for the reference chair base."""
    legs = []
    for leg_id,(sx,sz) in LEG_SIGNS.items():
        attachment = (sx*.28,.67,sz*.23)
        xz = (sx*(.28+splay_x),sz*(.23+splay_z))
        foot = grounded_foot(xz,attachment,foot_radius)
        legs.append(Leg(leg_id,foot,attachment,foot_radius,attachment_radius,albedo))
    return legs,Seat((-.35,.645,-.30),(.35,.745,.30))


def _rect(camera,lo,hi):
    """Conservative projected box; a near-plane straddle needs the entire raster."""
    verts = np.where(np.indices((2,2,2)).reshape(3,8).T,hi,lo)
    depths = (verts-_camera_axes(camera)[0])@_camera_axes(camera)[1]
    if depths.max() <= NEAR:
        return 0,0,0,0
    if depths.min() <= NEAR:
        return 0,0,camera.width,camera.height
    xy = project(camera,verts)
    a = np.maximum(np.floor(xy.min(axis=0)),[0,0])
    b = np.minimum(np.ceil(xy.max(axis=0))+1,[camera.width,camera.height])
    if np.any(b<=a):
        return 0,0,0,0
    return int(a[0]),int(a[1]),int(b[0]),int(b[1])


def _rays(camera,bounds):
    x0,y0,x1,y1 = bounds
    _,forward,right,up,f = _camera_axes(camera)
    u = (np.arange(x0,x1) - (camera.width-1)*.5)/f
    v = ((camera.height-1)*.5 - np.arange(y0,y1))/f
    return forward + u[None,:,None]*right + v[:,None,None]*up


def _empty(camera,lo,hi):
    bounds = _rect(camera,lo,hi)
    d = _rays(camera,bounds)
    shape = d.shape[:2]
    return bounds,d,np.full(shape,np.inf),np.zeros((*shape,3))


@lru_cache(maxsize=64)
def _leg_hits(camera,leg):
    a,b = np.array(leg.foot),np.array(leg.attachment)
    length = np.linalg.norm(b-a)
    axis = (b-a)/length
    extent = np.sqrt(np.maximum(0.,1-axis*axis))
    lo = np.minimum(a-leg.foot_radius*extent,b-leg.attachment_radius*extent)
    hi = np.maximum(a+leg.foot_radius*extent,b+leg.attachment_radius*extent)
    bounds,d,depth,normal = _empty(camera,lo,hi)
    if not depth.size:
        return bounds,depth,normal
    q = np.asarray(camera.eye)-a
    h0 = q@axis
    hd = d@axis
    qp = q-h0*axis
    dp = d-hd[...,None]*axis
    slope = (leg.attachment_radius-leg.foot_radius)/length
    r = leg.foot_radius+slope*h0
    A = np.sum(dp*dp,axis=-1)-(slope*hd)**2
    B = 2*(dp@qp-r*slope*hd)
    C = qp@qp-r*r
    disc = B*B-4*A*C
    valid = disc >= -1e-13*np.maximum(B*B+np.abs(4*A*C),1e-15)
    root = np.sqrt(np.maximum(0,disc))
    # Stable quadratic roots, plus the first-order case for rays parallel
    # to one generator of the conical surface.
    half = -.5*(B+np.copysign(root,B))
    quadratic = np.abs(A)>1.e-14
    with np.errstate(invalid="ignore",divide="ignore",over="ignore"):
        t1 = np.where(quadratic,half/A, np.where(np.abs(B)>1.e-14,-C/B,np.inf))
        t2 = np.where(quadratic & (half!=0),C/half,np.inf)
        for t in (t1,t2):
            h = h0+t*hd
            take = valid & (t>NEAR) & (t<depth) & (h>=-1e-10) & (h<=length+1e-10)
            depth[take] = t[take]
            normal[take] = qp + t[take,None]*dp[take] - slope*(leg.foot_radius+slope*h[take,None])*axis
        for target,radius,sign in [(0.,leg.foot_radius,-1.),(length,leg.attachment_radius,1.)]:
            t = np.where(np.abs(hd)>1e-14,(target-h0)/hd,np.inf)
            take = (t>NEAR) & (t<=depth+1e-10) & np.isfinite(t)
            ix = np.where(take)
            perp = qp + t[ix][:,None]*dp[ix]
            ok = np.sum(perp*perp,axis=1) <= radius*radius+1.e-12
            ix = tuple(v[ok] for v in ix)
            depth[ix] = t[ix]
            normal[ix] = sign*axis
    lengths = np.linalg.norm(normal,axis=-1)
    np.divide(normal,lengths[...,None],out=normal,where=(lengths>0)[...,None])
    return bounds,depth,normal


@lru_cache(maxsize=32)
def _seat_hits(camera,seat):
    lo,hi = np.array(seat.lo),np.array(seat.hi)
    bounds,d,depth,normal = _empty(camera,lo,hi)
    if not depth.size:
        return bounds,depth,normal
    eye = np.array(camera.eye)
    nonparallel = np.abs(d)>1.e-14
    with np.errstate(divide="ignore",invalid="ignore"):
        t0,t1 = (lo-eye)/d,(hi-eye)/d
    low = np.where(nonparallel,np.minimum(t0,t1),-np.inf)
    high = np.where(nonparallel,np.maximum(t0,t1),np.inf)
    outside = (~nonparallel) & ((eye<lo) | (eye>hi))
    near,far = np.max(low,axis=-1),np.min(high,axis=-1)
    front = near>NEAR
    hit = (near<=far) & (far>NEAR) & ~np.any(outside,axis=-1)
    t = np.where(front,near,far)
    k = np.where(front,np.argmax(low,axis=-1),np.argmin(high,axis=-1))
    j,i = np.where(hit)
    k = k[hit]
    depth[hit] = t[hit]
    normal[j,i,k] = np.where(front[hit],-1.,1.)*np.sign(d[j,i,k])
    return bounds,depth,normal


def render(camera,legs,seat=None,*,light_dir=LIGHT_DIR,ambient=.45,background=BACKGROUND):
    """Return (linear RGB float32, visible leg IDs uint8, forward depth float32).

    light_dir points from a surface toward a white directional light.
    A Lambert cosine term and constant ambient illumination are fixed across
    views. This direct-light example has no cast shadow, gamma, or tone map.
    The nearest front-facing or rear-facing surface from each ray wins.
    """
    legs = tuple(legs)
    if len({leg.leg_id for leg in legs})!=len(legs):
        raise ValueError("leg IDs must be distinct within a scene")
    if not 0<=ambient<=1:
        raise ValueError("ambient must be a fraction in [0,1]")
    light = _unit(np.array(_triple(light_dir,"light direction")))
    shape = (camera.height,camera.width)
    rgb = np.empty((*shape,3),dtype=np.float32)
    rgb[...] = _colour(background,"background")
    ids = np.zeros(shape,dtype=np.uint8)
    depth = np.full(shape,np.inf)
    primitives = []
    if seat is not None:
        primitives.append((0,seat.albedo,_seat_hits(camera,seat)))
    primitives.extend((leg.leg_id,leg.albedo,_leg_hits(camera,leg))
                      for leg in sorted(legs,key=lambda leg:leg.leg_id))
    for leg_id,albedo,(bounds,t,normal) in primitives:
        x0,y0,x1,y1=bounds
        roi = np.s_[y0:y1,x0:x1]
        take = t<depth[roi]
        if not np.any(take):
            continue
        depth[roi][take]=t[take]
        ids[roi][take]=leg_id
        diffuse = np.maximum(0,normal[take]@light)
        rgb[roi][take]=(ambient+(1-ambient)*diffuse[:,None])*np.asarray(albedo)
    return rgb,ids,depth.astype(np.float32)
