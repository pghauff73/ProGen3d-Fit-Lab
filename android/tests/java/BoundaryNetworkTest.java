package au.com.progen3d.fitlab;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Structural checks use measured RGB differences rather than prelabelled graph marks. */
public final class BoundaryNetworkTest {
    private static void require(boolean v,String message){if(!v)throw new AssertionError(message);}
    @SuppressWarnings("unchecked")
    static List<Map<String,Object>> rows(Map<String,Object> result,String key){return (List<Map<String,Object>>)result.get(key);}
    static int count(Map<String,Object> result,String kind){
        int n=0;for(Map<String,Object> node:rows(result,"nodes"))if(kind.equals(node.get("kind")))n++;return n;
    }
    static PixelField field(int[][] input, boolean[] valid){
        int w=input[0].length,h=input.length;int[] rgb=new int[w*h];
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){int v=input[y][x];rgb[y*w+x]=0xff000000|(v<<16)|(v<<8)|v;}
        return new PixelField(w,h,rgb,valid,12);
    }
    static Map<String,Object> network(int[][] raster,boolean[] valid){
        PixelField f=field(raster,valid);
        return BoundaryNetwork.analyze(f,0,0,f.width,f.height,.25);
    }
    static void testGrid(){
        int[][] image=new int[60][60];
        for(int y=0;y<60;y++)for(int x=0;x<60;x++)image[y][x]=((x/15+y/15)%2==0?40:160);
        Map<String,Object> r=network(image,null);
        require(count(r,"crossing")==9,"Nine measured, stable crossings: "+count(r,"crossing"));
        List<Map<String,Object>> patches=rows(r,"quads");
        require(patches.size()==4,"Four closed interior cells: "+patches.size());
        for(Map<String,Object> p:patches){
            require(((Number)p.get("area")).intValue()==225,"15x15 pixel ownership");
            require(((Number)p.get("meanRgbDistance")).doubleValue()==0,"Uniform unmodified source RGB");
        }
        for(Map<String,Object> node:rows(r,"nodes"))if("crossing".equals(node.get("kind")))
            require(((List<?>)node.get("forward")).size()==4,"Two independent paired flows through +");
        // Each of the three long horizontal and vertical seams must run through both crossings.
        int longFlows=0;
        for(Map<String,Object> flow:rows(r,"flows"))if(((List<?>)flow.get("edgeIds")).size()>=4)longFlows++;
        require(longFlows>=6,"An intersecting flow cannot stop or turn the initial one: "+longFlows);
    }
    static void testRectangle(){
        int[][] image=new int[46][58];
        for(int y=8;y<34;y++)for(int x=10;x<42;x++)image[y][x]=110;
        Map<String,Object> r=network(image,null);
        require(count(r,"corner")==4 && rows(r,"quads").size()==1,"Rectangular four-sided loop");
        require(((Number)rows(r,"quads").get(0).get("area")).intValue()==26*32,"Rectangle area");
        boolean[] valid=new boolean[46*58];Arrays.fill(valid,true);
        for(int y=7;y<=9;y++)for(int x=22;x<=25;x++)valid[y*58+x]=false;
        require(rows(network(image,valid),"quads").isEmpty(),"Cannot close a missing or excluded side");
        Arrays.fill(valid,true);valid[20*58+22]=false;
        require(rows(network(image,valid),"quads").isEmpty(),"Excluded interior requires review");
    }
    static void gapAndOverlap(){
        int[][] pixels=new int[45][50];
        for(int y=0;y<45;y++)for(int x=0;x<50;x++)pixels[y][x]=x<25?100:(y==21?106:109);
        Map<String,Object> single=network(pixels,null);
        require(rows(single,"edges").size()==1,"Two long measured fragments connect over one gap");
        require(((Number)rows(single,"edges").get(0).get("bridged")).intValue()==1,"Single inferred sample identified");
        for(int x=25;x<50;x++)pixels[22][x]=106;
        require(rows(network(pixels,null),"edges").size()==2,"Two missing marks leave fragments separate");
        boolean[] prior=new boolean[6];
        require(BoundaryNetwork.sharedFraction(prior,new boolean[]{true,true})==.25,"Two shared in eight");
        require(BoundaryNetwork.sharedFraction(prior,new boolean[]{true,true,true})==.375,"Three shared in eight");
        require(BoundaryNetwork.sharedFraction(new boolean[]{true,true},new boolean[]{true,true,false,false,false,false,false,false})==.5,
                "Overlap from previous measured travel persists");
    }
    static void testCurve(){
        int h=69,w=75;int[][] image=new int[h][w];
        for(int y=0;y<h;y++)for(int x=0;x<w;x++)image[y][x]=(y>17+Math.round(.012*(x-34)*(x-34)))?125:70;
        Map<String,Object> r=network(image,null);
        require(rows(r,"edges").stream().anyMatch(e->"cubic".equals(e.get("kind"))),"Measured slanted curvature fits cubic");
        require(rows(r,"quads").isEmpty(),"Open curved seam should stay open");
    }
    static void photo(String file,int w,int h,int left,int top,int rw,int rh)throws Exception{
        byte[] rgb=Files.readAllBytes(Paths.get(file));require(rgb.length==3*w*h,"Raw photo dimensions");
        int[] px=new int[w*h];for(int i=0;i<px.length;i++)px[i]=0xff000000|((rgb[3*i]&255)<<16)|((rgb[3*i+1]&255)<<8)|(rgb[3*i+2]&255);
        PixelField f=new PixelField(w,h,px,null,12);
        Map<String,Object> result=BoundaryNetwork.analyze(f,left,top,rw,rh,.25);
        List<Map<String,Object>> edges=rows(result,"edges"),quads=rows(result,"quads");
        require(!edges.isEmpty(),"Source ROI must contain measured edges");
        double[][] target=w==988 ? new double[][]{{415.865,211.084},{585.324,213.026},{589.788,395.269},{414.304,393.79}}
                : new double[][]{{332.206,204.735},{488.239,202.409},{521.184,380.084},{369.09,384.27}};
        Map<String,Object> guided=BoundaryNetwork.guided(f,target);
        System.out.println("guided supplied corners: accepted="+guided.get("accepted")+" sideCount="+guided.get("sideCount")+" reasons="+guided.get("reasons"));
        for(Map<String,Object> side:rows(guided,"sides"))
            System.out.println("  coverage="+side.get("coverage")+" reasons="+side.get("reasons"));
        if(w==988)require(((List<?>)rows(guided,"sides").get(1).get("reasons")).contains("competing_curve"),"Front-right rival stays open");
        require(Boolean.valueOf(w==1144).equals(guided.get("accepted")),"Guided photo acceptance");
        require(((Number)guided.get("sideCount")).intValue()==(w==988 ? 3 : 4),"Frozen photo supported sides");
        double[] centre={0,0};
        for(double[] point:target){centre[0]+=point[0]/4;centre[1]+=point[1]/4;}
        double[][] inset=new double[4][2],open=new double[4][2];
        for(int j=0;j<4;j++)for(int k=0;k<2;k++){
            inset[j][k]=centre[k]+.58*(target[j][k]-centre[k]);
            open[j][k]=j<2?target[j][k]+.5*(target[3-j][k]-target[j][k]):target[j][k];
        }
        require(Boolean.FALSE.equals(BoundaryNetwork.guided(f,inset).get("accepted")),"Inset texture-only control");
        require(Boolean.FALSE.equals(BoundaryNetwork.guided(f,open).get("accepted")),"Open crossbar control");
        System.out.println("photo ROI "+left+","+top+" "+rw+"x"+rh+": "+edges.size()+" edges, "+
                count(result,"crossing")+" persistent crossings, "+quads.size()+" supported quads; "+result.get("diagnostics"));
    }
    static void additionalPhotos(String side,String rear)throws Exception{
        for(int n=0;n<2;n++){
            int w=(n==0?1242:1156),h=(n==0?1337:1180);
            byte[] rgb=Files.readAllBytes(Paths.get(n==0?side:rear));require(rgb.length==3*w*h,"Additional image dimensions");
            int[] pixels=new int[w*h];
            for(int i=0;i<pixels.length;i++)pixels[i]=0xff000000|((rgb[i*3]&255)<<16)|((rgb[i*3+1]&255)<<8)|(rgb[i*3+2]&255);
            PixelField f=new PixelField(w,h,pixels,null,12);
            if(n==0){
                Map<String,Object> result=GuidedBoundaryFit.side(f,new double[]{454,694.5},new double[]{1012,633.5});
                require(Boolean.TRUE.equals(result.get("accepted")),"Guided side armrest piping");
                System.out.println("Side armrest seam: "+result.get("coverage")+" support, "+result.get("distinctMarks")+" observed marks");
            }else require(Boolean.FALSE.equals(BoundaryNetwork.guided(f,new double[][]{{230,230},{413,230},{413,410},{230,410}}).get("accepted")),"Rear fabric control");
        }
    }
    public static void main(String[] args)throws Exception{
        testGrid();testRectangle();testCurve();gapAndOverlap();
        if(args.length>=2){photo(args[0],988,1133,387,185,235,237);photo(args[1],1144,1129,320,153,260,244);}
        if(args.length==4)additionalPhotos(args[2],args[3]);
        System.out.println("Boundary, transparent-crossing, masks, open-curve and quad checks passed.");
    }
}
