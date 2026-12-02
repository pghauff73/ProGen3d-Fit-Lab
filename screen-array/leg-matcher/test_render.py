"""Reference-renderer checks. Run python -m unittest leg_match.test_render."""
import unittest
from dataclasses import replace
import numpy as np

if __package__:
    from .render import Camera, Leg, Seat, default_scene, orbit_camera, project, render
else:
    from render import Camera, Leg, Seat, default_scene, orbit_camera, project, render


class TestRender(unittest.TestCase):
    def setUp(self):
        self.camera = Camera(101,101,(0,0,3),(0,0,0),60)

    def test_coordinates_and_vertical_fov(self):
        f = 50.5/np.tan(np.deg2rad(30))
        pixels = project(self.camera, [(0,0,0),(1,0,0),(0,1,0),(0,0,4)])
        np.testing.assert_allclose(pixels[:3], [(50,50),(50+f/3,50),(50,50-f/3)])
        self.assertTrue(np.isnan(pixels[3]).all())
        with self.assertRaises(ValueError):
            Camera(17,17,(0,2,0),(0,0,0),60)

    def test_taper_intersection_and_shading(self):
        leg = Leg(1,(0,-1,0),(0,1,0),.1,.5,(.3,.5,.7))
        rgb,ids,d = render(self.camera,[leg],ambient=0,light_dir=(0,0,1))
        self.assertEqual(ids[50,50],1)
        self.assertAlmostEqual(d[50,50],2.7,places=6)
        np.testing.assert_allclose(rgb[50,50],np.array(leg.albedo)/np.sqrt(1+.2**2),rtol=1e-6)
        self.assertTrue(np.isinf(d[0,0]))
        self.assertEqual(ids[0,0],0)

    def test_caps_and_reversed_axis(self):
        leg = Leg(4,(0,0,.7),(0,0,-.5),.23,.35,(.4,.6,.8))
        rgb,ids,d = render(self.camera,[leg],ambient=0,light_dir=(0,0,1))
        self.assertEqual(ids[50,50],4)
        self.assertAlmostEqual(d[50,50],2.3,places=6)
        np.testing.assert_allclose(rgb[50,50],leg.albedo)
        reverse = replace(leg,foot=leg.attachment,attachment=leg.foot,foot_radius=leg.attachment_radius,
                          attachment_radius=leg.foot_radius)
        a,b,c = render(self.camera,[reverse],ambient=0,light_dir=(0,0,1))
        np.testing.assert_array_equal(ids,b)
        np.testing.assert_allclose(rgb,a,atol=2e-7)
        np.testing.assert_allclose(d,c,atol=2e-6)
        inside = Camera(21,21,(0,0,0),(0,0,-1))
        _,_,interior = render(inside,[leg])
        self.assertAlmostEqual(interior[10,10],.5,places=6)

    def test_whole_scene_occlusion_and_seat_depth(self):
        near = Leg(2,(0,-.8,.55),(0,.8,.55),.23,.23)
        far = Leg(3,(0,-.8,-.35),(0,.8,-.35),.23,.23)
        for legs in ([near,far],[far,near]):
            _,ids,d = render(self.camera,legs)
            self.assertEqual(ids[50,50],2)
            self.assertAlmostEqual(d[50,50],2.22,places=6)
        seat = Seat((-.4,-.4,.8),(.4,.4,1.2),(.1,.6,.2))
        rgb,ids,d = render(self.camera,[near,far],seat,ambient=0,light_dir=(0,0,1))
        self.assertAlmostEqual(d[50,50],1.8,places=6)
        self.assertEqual(ids[50,50],0)
        np.testing.assert_allclose(rgb[50,50],seat.albedo)
        self.assertTrue(np.isinf(d[0,0]) and ids[0,0]==0)
        # Origin exactly on X slab boundary, looking along Z, must hit front face.
        boundary_cam = Camera(31,31,(.4,0,3),(.4,0,0))
        self.assertAlmostEqual(render(boundary_cam,[],seat)[2][15,15],1.8,places=6)

    def test_floor_symmetry_and_camera_id_stability(self):
        legs,seat = default_scene()
        for leg in legs:
            axis = np.subtract(leg.attachment,leg.foot)
            axis /= np.linalg.norm(axis)
            min_rim_y = leg.foot[1]-leg.foot_radius*np.sqrt(1-axis[1]**2)
            self.assertAlmostEqual(min_rim_y,0.,places=12)
        for az in (-35,0,35,90,180):
            cam = orbit_camera(180,160,az,distance=2)
            rgb,ids,d = render(cam,legs,seat)
            self.assertTrue(set(np.unique(ids[ids>0]))=={1,2,3,4})
            self.assertTrue(((rgb>=0)&(rgb<=1)).all())
            # Rendering separately and choosing nearest depth must reproduce IDs.
            all_depths = [render(cam,[],seat)[2]]+[render(cam,[leg])[2] for leg in legs]
            nearest = np.min(all_depths,axis=0)
            expected = np.argmin(all_depths,axis=0)
            np.testing.assert_allclose(nearest,d)
            np.testing.assert_array_equal(expected,ids)
        rgb,ids,_ = render(self.camera,[],Seat((-1,-1,5),(1,1,6)))
        self.assertFalse(np.any(ids))
        self.assertTrue(np.all(rgb==rgb[0,0]))

    def test_oblique_depth_with_independent_triangle_mesh(self):
        # Möller–Trumbore against a high-resolution independent polygon mesh.
        leg = Leg(4,(-.24,-.5,.25),(.19,.65,-.22),.14,.23)
        cam = Camera(53,47,(1.05,.9,2.8),(0,.03,0),38)
        a,b = np.array(leg.foot),np.array(leg.attachment)
        axis = (b-a)/np.linalg.norm(b-a)
        x = np.cross(axis,[0,0,1.]); x /= np.linalg.norm(x)
        y = np.cross(axis,x)
        t=np.linspace(0,2*np.pi,192,endpoint=False)
        radial=np.cos(t[:,None])*x+np.sin(t[:,None])*y
        lo,hi = a+leg.foot_radius*radial,b+leg.attachment_radius*radial
        ln,hn = np.roll(lo,-1,axis=0),np.roll(hi,-1,axis=0)
        mesh = np.concatenate((np.stack([lo,hi,hn],1), np.stack([lo,hn,ln],1),
                               np.stack([np.broadcast_to(a,lo.shape),lo,ln],1),
                               np.stack([np.broadcast_to(b,hi.shape),hn,hi],1)))
        tri,e1,e2 = mesh[:,0],mesh[:,1]-mesh[:,0],mesh[:,2]-mesh[:,0]
        origin=np.array(cam.eye)
        forward=np.array(cam.target)-origin; forward/=np.linalg.norm(forward)
        right=np.cross(forward,cam.up);right/=np.linalg.norm(right)
        up=np.cross(right,forward)
        focal=.5*cam.height/np.tan(np.deg2rad(cam.vfov_deg/2))
        _,_,depth=render(cam,[leg])
        for j in range(4,cam.height,4):
            for i in range(3,cam.width,3):
                ray=forward+right*(i-(cam.width-1)/2)/focal-up*(j-(cam.height-1)/2)/focal
                h=np.cross(ray,e2)
                det=np.einsum('ij,ij->i',e1,h)
                inv=np.divide(1.,det,out=np.zeros_like(det),where=np.abs(det)>1e-12)
                off=origin-tri
                u=np.einsum('ij,ij->i',off,h)*inv
                q=np.cross(off,e1)
                v=(q@ray)*inv
                distance=np.einsum('ij,ij->i',e2,q)*inv
                inside=(inv!=0)&(u>=0)&(v>=0)&(u+v<=1)&(distance>0)
                if np.any(inside):
                    self.assertAlmostEqual(float(depth[j,i]),float(distance[inside].min()),delta=.0003)
                else:
                    self.assertTrue(np.isinf(depth[j,i]))


if __name__=="__main__":
    unittest.main()
