package au.com.progen3d.fitlab;

import java.util.Arrays;

/** Pinhole, pixel-centre ray renderer for the two fixed chair photographs. */
final class LegFrameRenderer {
    private static final double NEAR = 1e-7;
    private static final double[] SEAT_LO = {-.53, .55, -.70};
    private static final double[] SEAT_HI = {.53, .62, .70};
    private static final double[] LIGHT = unit(-.45, .75, .55);
    // azimuth/elevation in radians, distance, target XYZ from photofit_inputs.json.
    private static final double[] FRONT = {.005597923770824979, .05704360209647562,
        4.008924315645254, -.007313965928377878, .7082675500741307, .03345445846208916};
    private static final double[] OBLIQUE = {-.4143066773102507, .09843286721844914,
        4.2792476430889925, .017856344898244014, .6863586993497659, -.010958852965199951};

    private final int width, height, y0;
    private final double[] eye, forward, right, up;
    private final double focal;
    // A pixel ray = (forward + u*right) + v*up. Split sums avoid storing a ray per pixel.
    private final double[][] rayColumn, rayRow;
    private final double[] seatDepth, seatLight, depth;
    private final byte[] owner;
    final double[] lightFactor;

    LegFrameRenderer(boolean front, int width, int height, int y0) {
        if (width<=0 || height<=0 || y0<0 || y0>height) throw new IllegalArgumentException("Invalid image ROI");
        this.width=width; this.height=height; this.y0=y0;
        double[] c=front?FRONT:OBLIQUE;
        double sinEl=Math.sin(c[1]), cosEl=Math.cos(c[1]);
        eye=new double[]{c[3]+c[2]*Math.sin(c[0])*cosEl,c[4]+c[2]*sinEl,c[5]+c[2]*Math.cos(c[0])*cosEl};
        forward=unit(c[3]-eye[0],c[4]-eye[1],c[5]-eye[2]);
        right=unit(-forward[2],0,forward[0]);
        up=new double[]{-right[2]*forward[1],right[2]*forward[0]-right[0]*forward[2],right[0]*forward[1]};
        focal=.5*height/Math.tan(.5*Math.toRadians(27.0));
        int rows=height-y0;
        rayColumn=new double[3][width]; rayRow=new double[3][rows];
        for (int k=0;k<3;k++) {
            for (int x=0;x<width;x++) rayColumn[k][x]=forward[k]+((x-(width-1)*.5)/focal)*right[k];
            for (int row=0;row<rows;row++) rayRow[k][row]=(((height-1)*.5-(y0+row))/focal)*up[k];
        }
        int count=Math.multiplyExact(width, rows);
        owner=new byte[count]; lightFactor=new double[count]; depth=new double[count];
        seatDepth=new double[count]; seatLight=new double[count];
        Arrays.fill(seatDepth, Double.POSITIVE_INFINITY);
        Arrays.fill(seatLight, 1.0);
        cacheSeat();
    }

    /** Reused arrays cover rows y0..height-1; zero owner is seat or background. */
    byte[] render(double splayX, double splayZ, double footRadius, double mountRadius) {
        System.arraycopy(seatDepth,0,depth,0,depth.length);
        System.arraycopy(seatLight,0,lightFactor,0,depth.length);
        Arrays.fill(owner,(byte)0);
        double[][] legs=sweepSamples(splayX,splayZ,footRadius,mountRadius);
        for(int i=0;i<legs.length;i++) {
            double[] l=legs[i];
            drawLeg(i+1,l[0],l[1],l[2],l[4],l[5],l[6],l[3],l[7]);
        }
        return owner;
    }

    /** Each row is the two world-space cap centres and radii, exactly as rasterized. */
    static double[][] sweepSamples(double splayX,double splayZ,double footRadius,double mountRadius) {
        if (!(footRadius>0 && footRadius<.55 && mountRadius>0 &&
              Double.isFinite(splayX) && Double.isFinite(splayZ) && Double.isFinite(mountRadius)))
            throw new IllegalArgumentException("Invalid leg geometry");
        double h=Math.hypot((.5-splayX)-.5,(.709-splayZ)-.709);
        double lo=0, hi=footRadius;
        for (int i=0;i<50;i++) {
            double y=.5*(lo+hi);
            if (y>=footRadius*h/Math.hypot(h,.55-y)) hi=y; else lo=y;
        }
        double footY=.5*(lo+hi);
        double[][] samples=new double[4][];
        for (int id=1;id<=4;id++) {
            int sx=(id==1 || id==3)?-1:1, sz=id<=2?1:-1;
            samples[id-1]=new double[]{sx*.5,footY,sz*.709,footRadius,
                    sx*(.5-splayX),.55,sz*(.709-splayZ),mountRadius};
        }
        return samples;
    }

    static double[] seatBaseCentre() {
        return new double[]{(SEAT_LO[0]+SEAT_HI[0])*.5,SEAT_LO[1],(SEAT_LO[2]+SEAT_HI[2])*.5};
    }

    static double[] seatDimensions() {
        return new double[]{SEAT_HI[0]-SEAT_LO[0],SEAT_HI[1]-SEAT_LO[1],SEAT_HI[2]-SEAT_LO[2]};
    }

    private static double[] unit(double x,double y,double z) {
        double inv=1/Math.sqrt(x*x+y*y+z*z);
        return new double[]{x*inv,y*inv,z*inv};
    }
    private static double dot(double x,double y,double z,double[] v) {
        return x*v[0]+y*v[1]+z*v[2];
    }

    /** Conservative projection of the axis-aligned extent, clipped to the requested ROI. */
    private int[] bounds(double[] lo,double[] hi) {
        double xmin=Double.POSITIVE_INFINITY,ymin=xmin,xmax=-xmin,ymax=-xmin;
        double minZ=Double.POSITIVE_INFINITY,maxZ=-minZ;
        for (int i=0;i<8;i++) {
            double x=((i&1)==0?lo[0]:hi[0])-eye[0];
            double y=((i&2)==0?lo[1]:hi[1])-eye[1];
            double z=((i&4)==0?lo[2]:hi[2])-eye[2];
            double d=dot(x,y,z,forward);
            minZ=Math.min(minZ,d); maxZ=Math.max(maxZ,d);
            if (d<=NEAR) continue;
            double px=(width-1)*.5+focal*dot(x,y,z,right)/d;
            double py=(height-1)*.5-focal*dot(x,y,z,up)/d;
            xmin=Math.min(xmin,px); xmax=Math.max(xmax,px);
            ymin=Math.min(ymin,py); ymax=Math.max(ymax,py);
        }
        if (maxZ<=NEAR) return new int[]{0,y0,0,y0};
        if (minZ<=NEAR) return new int[]{0,y0,width,height};
        return new int[]{Math.max(0,(int)Math.floor(xmin)),Math.max(y0,(int)Math.floor(ymin)),
            (int)Math.min(width,Math.ceil(xmax)+1),(int)Math.min(height,Math.ceil(ymax)+1)};
    }

    private void cacheSeat() {
        int[] bb=bounds(SEAT_LO,SEAT_HI);
        for (int y=bb[1];y<bb[3];y++) for (int x=bb[0];x<bb[2];x++) {
            int row=y-y0, p=row*width+x;
            double tn=Double.NEGATIVE_INFINITY, tf=Double.POSITIVE_INFINITY, nearDot=0, farDot=0;
            boolean outside=false;
            for (int k=0;k<3;k++) {
                double d=rayColumn[k][x]+rayRow[k][row];
                if (Math.abs(d)<=1e-14) {
                    if (eye[k]<SEAT_LO[k] || eye[k]>SEAT_HI[k]) { outside=true; break; }
                    continue;
                }
                double a=(SEAT_LO[k]-eye[k])/d, b=(SEAT_HI[k]-eye[k])/d, sign=Math.signum(d);
                if (Math.min(a,b)>tn) {tn=Math.min(a,b); nearDot=-sign*LIGHT[k];}
                if (Math.max(a,b)<tf) {tf=Math.max(a,b); farDot=sign*LIGHT[k];}
            }
            if (!outside && tn<=tf && tf>NEAR) {
                boolean useNear=tn>NEAR;
                seatDepth[p]=useNear?tn:tf;
                seatLight[p]=.8+(1-.8)*Math.max(0,useNear?nearDot:farDot);
            }
        }
    }

    private void drawLeg(int id,double x0,double yFoot,double z0,double x1,double y1,double z1,
                         double rf,double rm) {
        double ax=x1-x0,ay=y1-yFoot,az=z1-z0,length=Math.sqrt(ax*ax+ay*ay+az*az);
        ax/=length; ay/=length; az/=length;
        double[] axis={ax,ay,az}, foot={x0,yFoot,z0}, mount={x1,y1,z1};
        double[] lo=new double[3],hi=new double[3];
        for (int k=0;k<3;k++) {
            double e=Math.sqrt(Math.max(0,1-axis[k]*axis[k]));
            lo[k]=Math.min(foot[k]-rf*e,mount[k]-rm*e);
            hi[k]=Math.max(foot[k]+rf*e,mount[k]+rm*e);
        }
        int[] bb=bounds(lo,hi);
        double qx=eye[0]-x0,qy=eye[1]-yFoot,qz=eye[2]-z0;
        double h0=qx*ax+qy*ay+qz*az;
        qx-=h0*ax; qy-=h0*ay; qz-=h0*az;
        double slope=(rm-rf)/length,r=rf+slope*h0,C=qx*qx+qy*qy+qz*qz-r*r;
        for (int y=bb[1];y<bb[3];y++) {
            int row=y-y0;
            double rx=rayRow[0][row],ry=rayRow[1][row],rz=rayRow[2][row];
            for (int x=bb[0];x<bb[2];x++) {
                int p=row*width+x;
                double dx=rayColumn[0][x]+rx,dy=rayColumn[1][x]+ry,dz=rayColumn[2][x]+rz;
                double hd=dx*ax+dy*ay+dz*az;
                dx-=hd*ax; dy-=hd*ay; dz-=hd*az;
                double sh=slope*hd,A=dx*dx+dy*dy+dz*dz-sh*sh;
                double B=2*(dx*qx+dy*qy+dz*qz-r*slope*hd);
                double fourAC=4*A*C,disc=B*B-fourAC;
                double hit=Double.POSITIVE_INFINITY,nx=0,ny=0,nz=0;
                if (disc>=-1e-13*Math.max(B*B+Math.abs(fourAC),1e-15)) {
                    double half=-.5*(B+Math.copySign(Math.sqrt(Math.max(0,disc)),B));
                    boolean quadratic=Math.abs(A)>1e-14;
                    double t1=quadratic?half/A:(Math.abs(B)>1e-14?-C/B:Double.POSITIVE_INFINITY);
                    double t2=quadratic && half!=0?C/half:Double.POSITIVE_INFINITY;
                    for (int k=0;k<2;k++) {
                        double t=k==0?t1:t2, h=h0+t*hd;
                        if (t>NEAR && t<hit && h>=-1e-10 && h<=length+1e-10) {
                            hit=t;
                            double taper=slope*(rf+slope*h);
                            nx=qx+t*dx-taper*ax; ny=qy+t*dy-taper*ay; nz=qz+t*dz-taper*az;
                        }
                    }
                }
                if (Math.abs(hd)>1e-14) for (int cap=0;cap<2;cap++) {
                    double t=((cap==0?0:length)-h0)/hd;
                    if (!(t>NEAR && t<=hit+1e-10 && Double.isFinite(t))) continue;
                    double px=qx+t*dx, py=qy+t*dy, pz=qz+t*dz, radius=cap==0?rf:rm;
                    if (px*px+py*py+pz*pz<=radius*radius+1e-12) {
                        hit=t; double sign=cap==0?-1:1;
                        nx=sign*ax; ny=sign*ay; nz=sign*az;
                    }
                }
                if (hit<depth[p]) {
                    depth[p]=hit;
                    owner[p]=(byte)id;
                    double nn=Math.sqrt(nx*nx+ny*ny+nz*nz);
                    lightFactor[p]=.8+(1-.8)*Math.max(0,nn>0?dot(nx/nn,ny/nn,nz/nn,LIGHT):0);
                }
            }
        }
    }
}
