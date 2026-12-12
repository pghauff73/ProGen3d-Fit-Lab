package au.com.progen3d.fitlab;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** A WebView-owned analysis session. All image buffers and algorithms stay on its serial worker. */
public final class PixelStudyBridge implements AutoCloseable {
    private final AssetManager assets;
    private final File originals;
    private final WebView web;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private Future<?> job;
    private Object requestId;
    private long generation;
    private boolean closed;
    private OrientedPhoto photo;
    private PixelField field;
    private Rect footprint;
    private String maskKey;
    private ConnectedSquares.Result tiles;
    private int tileContacts;
    private double tileDensity;
    private SquareWalker walker;
    private OutwardFlow.Clock flowClock;
    private int[] flowKey;
    private List<MeasuredFlowPaths.Path> boundaryPaths=Collections.emptyList();
    private JSONObject negotiation;
    private int circuitCount;

    PixelStudyBridge(AssetManager assets, File originals, WebView web) {
        this.assets=assets;
        this.originals=originals;
        this.web=web;
    }

    @JavascriptInterface public synchronized boolean submit(String request) {
        if (closed || job!=null || request==null || request.length()>500000) return false;
        final JSONObject args;
        try {
            args=new JSONObject(request);
            requestId=args.get("id");
            if (!(requestId instanceof Number) && !(requestId instanceof String)) return false;
        } catch (JSONException e) { return false; }
        Object id=requestId;
        long token=++generation;
        job=worker.submit(() -> {
            try { complete(token,id,"result",execute(args)); }
            catch (CancellationException e) { complete(token,id,"cancelled",null); }
            catch (IOException | JSONException | RuntimeException e) {
                complete(token,id,"error",e.getMessage()==null?"Could not analyse the photo.":e.getMessage());
            } catch (OutOfMemoryError e) {
                release();
                complete(token,id,"error","This analysis exhausted the image memory budget. Select a smaller source region.");
            }
        });
        return true;
    }

    private void complete(long token,Object id,String kind,Object value) {
        // Serialize on the worker; main only dispatches the finished string to the correct page.
        String script=event(id,kind,value);
        main.post(() -> {
            synchronized (this) {
                if (closed || token!=generation) return;
                job=null;
                requestId=null;
            }
            web.evaluateJavascript(script,null);
        });
    }

    private static String event(Object id,String kind,Object value) {
        return "window.FitLabFlowEvent?.("+(id instanceof Number?id.toString():JSONObject.quote(String.valueOf(id)))+","+JSONObject.quote(kind)+","+
                (value instanceof JSONObject ? "JSON.parse("+JSONObject.quote(value.toString())+")" :
                        (value==null?"null":JSONObject.quote(String.valueOf(value))))+")";
    }

    @JavascriptInterface public synchronized void cancel() {
        if (closed) return;
        ++generation;
        if (job!=null) {
            job.cancel(true);
            job=null;
            final String script=event(requestId,"cancelled",null);
            main.post(() -> { if (!closed) web.evaluateJavascript(script,null); });
        }
        requestId=null;
        worker.execute(this::release);
    }

    @Override public synchronized void close() {
        closed=true;
        ++generation;
        if (job!=null) job.cancel(true);
        worker.shutdownNow();
        main.removeCallbacksAndMessages(null);
    }

    private void release() {
        photo=null; field=null; tiles=null; walker=null; flowClock=null; flowKey=null; boundaryPaths=Collections.emptyList(); negotiation=null; circuitCount=0; footprint=null; maskKey=null;
    }

    private JSONObject execute(JSONObject a) throws IOException, JSONException {
        String source=a.getString("source"),action=a.getString("action");
        if (photo==null || !photo.name.equals(source)) {
            release();
            photo=new OrientedPhoto(source,assets,originals);
        }
        JSONObject settings=a.optJSONObject("settings");
        if (settings==null) settings=new JSONObject();
        Rect full=new Rect(0,0,photo.width,photo.height);
        int x=coord(a,"x",photo.width),y=coord(a,"y",photo.height);
        JSONObject out=new JSONObject();
        if (action.equals("open")) {
            out.put("preview",photo.preview());
        } else if (action.equals("crop")) {
            Rect r=roi(a.optJSONObject("roi"),centered(full,x,y,192),full);
            if (r.width()>512 || r.height()>512) throw new IOException("Pixel magnification supports regions up to 512 × 512.");
            Bitmap image;
            if (field!=null && footprint.contains(r)) {
                int offset=(r.top-footprint.top)*field.width+r.left-footprint.left;
                image=Bitmap.createBitmap(field.argb,offset,field.width,r.width(),r.height(),Bitmap.Config.ARGB_8888);
            } else image=photo.region(r);
            try { out.put("crop",rectangle(r).put("image",OrientedPhoto.dataUrl(image,Bitmap.CompressFormat.PNG,100))); }
            finally { image.recycle(); }
        } else {
            Rect crop=roi(a.optJSONObject("crop"),full,full);
            Rect curves=roi(a.optJSONObject("roi"),centered(crop,x,y,192),crop);
            long cap=Math.min(8_000_000L,Runtime.getRuntime().maxMemory()/48);
            if ((long)crop.width()*crop.height()>cap) {
                if (a.has("crop") || action.equals("tiles"))
                    throw new IOException("Choose a source region of at most "+cap+" pixels for this analysis.");
                if (action.equals("curves")) crop=curves;
                else if (action.equals("guided")) crop=guidedCrop(a.getJSONArray("nodes"),full);
                else if (action.equals("step") && footprint!=null && walker!=null) crop=footprint;
                else crop=centered(full,x,y,512);
                if ((long)crop.width()*crop.height()>cap) throw new IOException("The requested region exceeds the source-pixel memory budget.");
            }
            if (action.equals("curves") && (curves.width()>512 || curves.height()>512))
                throw new IOException("Trace boundaries in a source region up to 512 × 512.");
            prepareField(a,settings,crop);
            int col=x-crop.left,row=y-crop.top;
            if (!action.equals("tiles") && !action.equals("curves") && !action.equals("step") && !action.equals("guided") && !crop.contains(x,y))
                throw new IOException("Select a source pixel inside the analysis region.");
            switch(action) {
                case "tiles": out=tiles(settings); break;
                case "inspect": measureTiles(settings); out=inspect(col,row); break;
                case "reset":
                    walker=new SquareWalker(field,walkerConfig(settings),col,row);
                    out.put("x",x).put("y",y);
                    break;
                case "step":
                    if (walker==null) throw new IOException("Start the walker at a source pixel first.");
                    out=step(walker.next()); break;
                case "negotiate": settings.put("flowPattern","circular"); out=flow(col,row,settings,false); break;
                case "flow": case "flowTick": out=flow(col,row,settings,action.equals("flowTick")); break;
                case "curves":
                    out=new JSONObject(BoundaryNetwork.analyze(field,curves.left-crop.left,curves.top-crop.top,
                            curves.width(),curves.height(),fraction(settings,"maxOverlapFraction",.25)));
                    offsetCurves(out,crop.left,crop.top);
                    break;
                case "guided":
                    out=guided(a.getJSONArray("nodes"),crop);
                    break;
                case "proposals":
                    Map<String,Object> proposals=PixelProposals.analyze(field,col,row,integer(settings,"radius",64,1,128),
                            integer(settings,"size",7,2,51),integer(settings,"paletteSize",4,1,8));
                    List<?> catalogue=(List<?>)proposals.get("catalogue");
                    if (catalogue!=null) {
                        int start=integer(a,"catalogueOffset",0,0,catalogue.size());
                        proposals.put("catalogue",catalogue.subList(start,Math.min(start+512,catalogue.size())));
                        proposals.put("catalogueOffset",start);
                        proposals.put("catalogueTotal",catalogue.size());
                    }
                    out=new JSONObject(proposals);
                    offsetProposals(out,crop.left,crop.top);
                    break;
                default: throw new IOException("Unknown pixel-analysis action.");
            }
            out.put("footprint",rectangle(crop));
        }
        if (!out.has("source")) out.put("source",source);
        if (!out.has("width")) out.put("width",photo.width);
        return out.put("photoSource",source).put("sha256",photo.digest).put("orientation",photo.orientation)
                .put("imageWidth",photo.width).put("imageHeight",photo.height).put("height",photo.height);
    }

    private static double[][] corners(JSONArray nodes,Rect bounds) throws JSONException {
        if (nodes.length()!=4) throw new JSONException("Supply four ordered corners.");
        double[][] result=new double[4][2];
        for (int i=0;i<4;i++) {
            JSONArray p=nodes.getJSONArray(i);
            if (p.length()!=2) throw new JSONException("Supply two coordinates for each corner.");
            double x=p.getDouble(0),y=p.getDouble(1);
            if (!Double.isFinite(x) || !Double.isFinite(y) || x<bounds.left || x>=bounds.right ||
                    y<bounds.top || y>=bounds.bottom) throw new JSONException("Corner outside the analysis region.");
            result[i][0]=x-bounds.left; result[i][1]=y-bounds.top;
        }
        return result;
    }
    private static Rect guidedCrop(JSONArray nodes,Rect full) throws JSONException {
        double[][] p=corners(nodes,full);
        Rect r=new Rect((int)p[0][0],(int)p[0][1],(int)p[0][0]+1,(int)p[0][1]+1);
        for (double[] v:p) r.union((int)v[0],(int)v[1],(int)v[0]+1,(int)v[1]+1);
        r.inset(-48,-48);
        if (!r.intersect(full)) throw new JSONException("Guided crop falls outside the image.");
        return r;
    }
    private JSONObject guided(JSONArray nodes,Rect crop) throws JSONException {
        JSONObject result=new JSONObject(BoundaryNetwork.guided(field,corners(nodes,crop)));
        if (crop.left!=0 || crop.top!=0) {
            points(result.optJSONArray("polygon"),crop.left,crop.top);
            points(result.optJSONArray("nodes"),crop.left,crop.top);
            JSONArray sides=result.optJSONArray("sides");
            if (sides!=null) for(int i=0;i<sides.length();i++) {
                JSONObject side=sides.getJSONObject(i);
                points(side.optJSONArray("controls"),crop.left,crop.top);
                points(side.optJSONArray("competitor"),crop.left,crop.top);
                points(side.optJSONArray("points"),crop.left,crop.top);
            }
        }
        return result;
    }
    private static int coord(JSONObject a,String key,int dimension) throws JSONException {
        return integer(a,key,dimension/2,0,dimension-1);
    }
    private static int integer(JSONObject a,String key,int fallback,int min,int max) throws JSONException {
        if (!a.has(key)) return fallback;
        double d=a.getDouble(key);
        if (!Double.isFinite(d) || d!=(int)d || d<min || d>max)
            throw new JSONException("Invalid "+key+" (expected whole number "+min+" through "+max+").");
        return (int)d;
    }
    private static double number(JSONObject a,String key,double fallback,double min,double max) throws JSONException {
        double d=a.has(key)?a.getDouble(key):fallback;
        if (!Double.isFinite(d)||d<min||d>max) throw new JSONException("Invalid "+key+".");
        return d;
    }
    private static double fraction(JSONObject a,String key,double fallback) throws JSONException {
        return number(a,key,fallback,0,1);
    }
    private static Rect centered(Rect bounds,int x,int y,int size) {
        int w=Math.min(size,bounds.width()),h=Math.min(size,bounds.height());
        int left=Math.max(bounds.left,Math.min(bounds.right-w,x-w/2));
        int top=Math.max(bounds.top,Math.min(bounds.bottom-h,y-h/2));
        return new Rect(left,top,left+w,top+h);
    }
    private static Rect roi(JSONObject v,Rect fallback,Rect bounds) throws JSONException {
        if (v==null) return fallback;
        int x=integer(v,"x",bounds.left,bounds.left,bounds.right-1);
        int y=integer(v,"y",bounds.top,bounds.top,bounds.bottom-1);
        int w=integer(v,"width",bounds.right-x,1,bounds.right-x);
        int h=integer(v,"height",bounds.bottom-y,1,bounds.bottom-y);
        return new Rect(x,y,x+w,y+h);
    }
    private static JSONObject rectangle(Rect rect) throws JSONException {
        return new JSONObject().put("x",rect.left).put("y",rect.top).put("width",rect.width()).put("height",rect.height());
    }

    private void prepareField(JSONObject request,JSONObject settings,Rect crop) throws IOException,JSONException {
        double threshold=number(settings,"threshold",12,0,442);
        JSONArray include=request.optJSONArray("include"),exclude=request.optJSONArray("exclude");
        JSONArray exclusions=request.optJSONArray("exclusions");
        String mask=String.valueOf(include)+";"+exclude+";"+exclusions;
        boolean same=crop.equals(footprint) && field!=null;
        if (same && field.threshold==threshold && mask.equals(maskKey)) return;
        int[] colors;
        if (same) colors=field.argb;
        else {
            Bitmap image=photo.region(crop);
            try {
                colors=new int[crop.width()*crop.height()];
                image.getPixels(colors,0,crop.width(),0,0,crop.width(),crop.height());
            } finally { image.recycle(); }
        }
        field=null; walker=null; tiles=null; flowClock=null; flowKey=null; boundaryPaths=Collections.emptyList(); negotiation=null; circuitCount=0;
        boolean hasInclude=include!=null&&include.length()>0,hasExclude=exclude!=null&&exclude.length()>0;
        boolean[] valid=null;
        if (hasInclude||hasExclude||(exclusions!=null&&exclusions.length()>0)) {
            valid=new boolean[colors.length];
            if (!hasInclude) Arrays.fill(valid,true);
            else paint(valid,crop,include,true);
            if (hasExclude) paint(valid,crop,exclude,false);
            if (exclusions!=null) for (int i=0;i<exclusions.length();i++) paint(valid,crop,exclusions.getJSONArray(i),false);
        }
        field=new PixelField(crop.width(),crop.height(),colors,valid,threshold);
        footprint=crop; maskKey=mask;
    }

    /** Even/odd scan-line fill in original, oriented pixel-centre coordinates. */
    private void paint(boolean[] valid,Rect crop,JSONArray polygon,boolean value) throws JSONException {
        int n=polygon.length();
        if (n<3 || n>4096) throw new JSONException("A mask needs between 3 and 4096 points.");
        double[] xs=new double[n],ys=new double[n],cuts=new double[n];
        for (int i=0;i<n;i++) {
            JSONObject p=polygon.getJSONObject(i);
            if (!p.has("x")||!p.has("y")) throw new JSONException("Incomplete mask point.");
            xs[i]=fraction(p,"x",0)*photo.width; ys[i]=fraction(p,"y",0)*photo.height;
        }
        for (int row=0;row<crop.height();row++) {
            OrientedPhoto.checkCancelled();
            double y=crop.top+row+.5;
            int count=0;
            for (int i=0,j=n-1;i<n;j=i++)
                if ((ys[i]>y)!=(ys[j]>y)) cuts[count++]=xs[i]+(y-ys[i])*(xs[j]-xs[i])/(ys[j]-ys[i]);
            Arrays.sort(cuts,0,count);
            for (int i=1;i<count;i+=2) {
                int left=Math.max(crop.left,(int)Math.ceil(cuts[i-1]-.5));
                int right=Math.min(crop.right,(int)Math.ceil(cuts[i]-.5));
                if (left<right) Arrays.fill(valid,row*crop.width()+left-crop.left,row*crop.width()+right-crop.left,value);
            }
        }
    }

    private void measureTiles(JSONObject settings) throws JSONException {
        int side=integer(settings,"tileSide",3,2,51),contacts=integer(settings,"minContacts",2,2,51);
        double density=fraction(settings,"minDensity",.1);
        if (tiles==null || tiles.side!=side || tileDensity!=density || tileContacts!=contacts) {
            tiles=ConnectedSquares.analyze(field,side,density,contacts);
            tileDensity=density; tileContacts=contacts;
        }
    }
    private JSONObject tiles(JSONObject settings) throws JSONException,IOException {
        measureTiles(settings);
        int side=tiles.side;
        int w=Math.max(1,tiles.cols),h=Math.max(1,tiles.rows);
        int[] pixels=new int[w*h];
        int[] colors=new int[tiles.groupCount+1];
        for (int i=1;i<colors.length;i++) {
            int hash=Integer.rotateLeft(i*0x9e3779b9,9)*0x85ebca6b;
            colors[i]=0xff000000 | (hash&0x00bfbfbf) | 0x00404040;
        }
        for (int i=0;i<tiles.tiles.length;i++) pixels[i]=colors[tiles.tiles[i]];
        Bitmap overlay=Bitmap.createBitmap(pixels,w,h,Bitmap.Config.ARGB_8888);
        JSONObject result;
        try { result=new JSONObject().put("overlay",OrientedPhoto.dataUrl(overlay,Bitmap.CompressFormat.PNG,100)); }
        finally { overlay.recycle(); }
        int largest=tiles.largestId;
        if (largest!=0) result.put("largest",largestSquare(largest));
        return result.put("side",side).put("cols",tiles.cols).put("rows",tiles.rows)
                .put("acceptedTiles",tiles.acceptedTiles).put("groupCount",tiles.groupCount)
                .put("joinedSides",tiles.joinedSides).put("testedSides",tiles.testedSides)
                .put("largestId",largest).put("fringePixels",tiles.fringePixels);
    }

    private JSONObject largestSquare(int group) throws JSONException {
        int left=footprint.left+tiles.bestTileX[group]*tiles.side;
        int top=footprint.top+tiles.bestTileY[group]*tiles.side,size=tiles.bestSideTiles[group]*tiles.side;
        return rectangle(new Rect(left,top,left+size,top+size));
    }
    private JSONObject inspect(int col,int row) throws JSONException {
        int color=field.argb[row*field.width+col];
        boolean valid=field.valid(col,row);
        JSONArray neighbors=new JSONArray();
        int[] dx={0,1,0,-1},dy={-1,0,1,0};
        String[] names={"Up","Right","Down","Left"};
        for (int i=0;i<4;i++) {
            int xx=col+dx[i],yy=row+dy[i];
            int d=field.distance2(col,row,xx,yy);
            neighbors.put(new JSONObject().put("direction",names[i])
                    .put("distance",d<0?JSONObject.NULL:Math.sqrt(d)).put("linked",d>=0&&field.linked(col,row,xx,yy)));
        }
        JSONObject result=new JSONObject().put("x",col+footprint.left).put("y",row+footprint.top)
                .put("rgb",new JSONArray().put(color>>16&255).put(color>>8&255).put(color&255))
                .put("valid",valid).put("neighbors",neighbors);
        if (tiles!=null) {
            int tile=tiles.tileAt(col,row);
            JSONObject record=new JSONObject();
            if (tile<0) record.put("status","Fringe");
            else {
                String[] states={"Excluded","Sparse","Disconnected","Single-pixel bottleneck","Accepted"};
                int group=tiles.tiles[tile];
                record.put("status",states[tiles.tileStatus[tile]]).put("group",group)
                        .put("internalLinks",tiles.internalLinks[tile]).put("rightContacts",(int)tiles.rightContacts[tile])
                        .put("downContacts",(int)tiles.downContacts[tile]);
                if (group>0) record.put("largest",largestSquare(group)).put("area",tiles.sizes[group]);
            }
            result.put("tile",record);
        }
        return result;
    }
    private static SquareWalker.Config walkerConfig(JSONObject v) throws JSONException {
        SquareWalker.Config c=new SquareWalker.Config();
        c.size=integer(v,"size",7,2,51); c.stride=integer(v,"stride",Math.min(3,c.size),1,c.size);
        c.seed=integer(v,"seed",1,0,Integer.MAX_VALUE);
        c.minMarks=integer(v,"minMarks",6,2,128);
        c.minLength=fraction(v,"minLength",.5); c.maxWidth=fraction(v,"maxWidth",.25);
        c.minCoverage=fraction(v,"minCoverage",.5); c.clusterWeight=number(v,"clusterWeight",2,0,100);
        c.barrier=v.optBoolean("barrier",true);
        c.weightedGate=v.optBoolean("weightedGate",false); c.medianGate=v.optBoolean("medianGate",false);
        c.riseGate=v.optBoolean("riseGate",false);
        c.medianLimit=number(v,"medianLimit",.1,0,2); c.riseLimit=number(v,"riseLimit",.020,0,2);
        return c;
    }
    private static Object finite(double value) { return Double.isFinite(value)?value:JSONObject.NULL; }
    private JSONObject step(SquareWalker.Step s) throws JSONException {
        int ox=footprint.left,oy=footprint.top;
        JSONArray sx=new JSONArray(),sy=new JSONArray(),reference=new JSONArray();
        if (s.supportX2!=null && s.supportY2!=null) for(int i=0;i<s.supportX2.length;i++) {
            sx.put(s.supportX2[i]+2*ox); sy.put(s.supportY2[i]+2*oy);
        }
        if (s.referenceLinearRGB!=null) for(double channel:s.referenceLinearRGB) reference.put(finite(channel));
        return new JSONObject().put("supportX2",sx).put("supportY2",sy).put("referenceLinearRGB",reference)
                .put("rawChange",finite(s.rawChange)).put("expectedRise",finite(s.expectedRise))
                .put("accepted",s.accepted).put("done",s.done).put("reason",s.reason)
                .put("sourceRule",s.source).put("fromX",s.fromX+ox).put("fromY",s.fromY+oy)
                .put("x",s.x+ox).put("y",s.y+oy).put("tested",s.tested).put("failed",s.failed)
                .put("marks",s.marks).put("area",s.area).put("newPixels",s.newPixels)
                .put("barrierX",s.barrierX+ox).put("barrierY",s.barrierY+oy)
                .put("medianDistance",finite(s.medianDistance)).put("rise",finite(s.rise))
                .put("span",finite(s.span)).put("width",finite(s.width)).put("coverage",finite(s.coverage))
                .put("weightedFraction",finite(s.weightedFraction));
    }
    private JSONObject flow(int col,int row,JSONObject v,boolean tick) throws JSONException {
        int size=integer(v,"size",7,2,51),radius=integer(v,"radius",48,4,128),pitch=integer(v,"pitch",3,1,51);
        int departureSpacing=integer(v,"departureSpacing",0,0,1000);
        String mode=v.optString("flowMode","connected");
        int modeId=Arrays.asList("connected","mixed","boundary").indexOf(mode);
        if(modeId<0) throw new JSONException("Unknown flow type selection.");
        String pattern=v.optString("flowPattern","outward");
        boolean circular="circular".equals(pattern);
        if(!circular && !"outward".equals(pattern)) throw new JSONException("Unknown flow pattern.");
        int laps=integer(v,"laps",2,1,20);
        String motion=v.optString("motionMode",circular?"oscillate":"calm");
        if(!"calm".equals(motion) && !"oscillate".equals(motion)) throw new JSONException("Unknown circulation motion.");
        int period=integer(v,v.has("periodTicks")?"periodTicks":"oscillationPeriod",32,4,240);
        int oscillation=circular && "oscillate".equals(motion)?period:0;
        boolean opposedPair=circular && v.optBoolean("opposedPair",false);
        double overlap=fraction(v,"maxOverlapFraction",.25);
        long overlapBits=Double.doubleToLongBits(overlap);
        int[] key={col,row,size,radius,pitch,departureSpacing,modeId,circular?1:0,laps,oscillation,opposedPair?1:0,(int)(overlapBits>>>32),(int)overlapBits};
        OutwardFlow.Wave wave;
        if (tick || modeId!=0 || circular) {
            if (!tick || flowClock==null || !Arrays.equals(key,flowKey)) {
                flowKey=null; flowClock=null; boundaryPaths=Collections.emptyList(); negotiation=null; circuitCount=0;
                int l=Math.max(0,col-radius),t=Math.max(0,row-radius);
                int r=Math.min(field.width-1,col+radius),b=Math.min(field.height-1,row+radius);
                OutwardFlow.Clock clock=modeId==2 || circular ?
                        OutwardFlow.clock(field,new int[0][2],new int[0][2],new int[0],size,pitch,l,t,r,b):
                        OutwardFlow.clock(field,col,row,size,radius,pitch,departureSpacing);
                if(circular) {
                    negotiation=negotiate(clock,col,row,size,radius,pitch,modeId,l,t,r,b,departureSpacing,laps,oscillation,opposedPair,overlap);
                } else if(modeId!=0) {
                    Map<String,Object> network=BoundaryNetwork.analyze(field,l,t,r-l+1,b-t+1,overlap);
                    List<MeasuredFlowPaths.Path> tracks=MeasuredFlowPaths.select(network,col,row,field.width,field.height,false);
                    for(int i=0;i<tracks.size();i++) {
                        MeasuredFlowPaths.Path path=tracks.get(i);
                        clock.withBoundary(path.xs,path.ys,i*departureSpacing);
                    }
                    boundaryPaths=tracks;
                }
                flowClock=clock; flowKey=key;
            }
            wave=flowClock.next();
        } else {
            flowClock=null; flowKey=null; boundaryPaths=Collections.emptyList(); negotiation=null; circuitCount=0;
            wave=OutwardFlow.walk(field,col,row,size,radius,pitch);
        }
        JSONArray routes=new JSONArray();
        int boundaryIndex=0;
        for (OutwardFlow.Route r : wave.routes) {
            JSONArray xs=new JSONArray(),ys=new JSONArray();
            for (int x:r.xs) xs.put(x+footprint.left);
            for (int y:r.ys) ys.put(y+footprint.top);
            JSONArray pathX=new JSONArray(),pathY=new JSONArray();
            if(r.pathX!=null) for(double x:r.pathX) pathX.put(x+footprint.left);
            if(r.pathY!=null) for(double y:r.pathY) pathY.put(y+footprint.top);
            boolean forecast=wave.tick==0;
            JSONObject info=new JSONObject().put("id",routes.length()).put("type",r.type.name().toLowerCase(Locale.ROOT))
                    .put("motionMode",r.motionMode).put("phase",r.phase).put("signedSpeed",finite(r.signedSpeed))
                    .put("opposingDemand",r.opposingDemand).put("cancelledFraction",finite(r.cancelledFraction))
                    .put("requestedSignedSpeed",finite(r.requestedSignedSpeed)).put("signedTransfer",finite(r.signedTransfer))
                    .put("unwrappedPx",finite(r.unwrappedPx)).put("completedCycles",r.completedCycles).put("periodTicks",r.periodTicks)
                    .put("lapLengthPx",finite(r.lapLengthPx)).put("closedLoop",r.closedLoop).put("circular",r.circular).put("smooth",r.smooth).put("laps",r.laps)
                    .put("progressPx",finite(r.progressPx)).put("lengthPx",finite(forecast?Math.max(0,r.xs.length-1):r.lengthPx)).put("maxTurnDegrees",finite(r.maxTurnDegrees))
                    .put("pathX",pathX).put("pathY",pathY).put("blockedBy",r.blockedBy).put("blockReason",r.blockReason)
                    .put("physicalX",finite((forecast?r.sourceX:r.physicalX)+footprint.left)).put("physicalY",finite((forecast?r.sourceY:r.physicalY)+footprint.top));
            if(Double.isFinite(r.conflictX) && Double.isFinite(r.conflictY))
                info.put("conflictX",r.conflictX+footprint.left).put("conflictY",r.conflictY+footprint.top);
            if(circular) info.put("negotiationTrack",negotiation.getJSONArray("routeTrackIds").getInt(routes.length()))
                    .put("reverseLaunch",negotiation.getJSONArray("reverseLaunches").getBoolean(routes.length()));
            if(!circular && r.type==OutwardFlow.Type.BOUNDARY && boundaryIndex<boundaryPaths.size()) {
                int evidence=boundaryPaths.get(boundaryIndex++).traceId;
                if(evidence<0) info.put("measuredFaceId",-1-evidence);
                else info.put("measuredTraceId",evidence);
            }
            routes.put(info.put("xs",xs).put("ys",ys)
                    .put("sourceX",r.sourceX+footprint.left).put("sourceY",r.sourceY+footprint.top)
                    .put("currentX",(forecast?r.sourceX:r.currentX)+footprint.left).put("currentY",(forecast?r.sourceY:r.currentY)+footprint.top)
                    .put("arrivalTick",r.arrivalTick).put("departureTick",r.departureTick)
                    .put("targetX",r.targetX+footprint.left).put("targetY",r.targetY+footprint.top).put("demand",r.demand).put("capacity",r.capacity)
                    .put("speed",finite(r.speed)).put("status",r.status));
        }
        JSONObject summary=new JSONObject();
        for (String type:new String[]{"connected","boundary"}) {
            int count=0,arrived=0,stalled=0,waiting=0,moving=0,peakDemand=0,opposed=0,partiallyOpposed=0,driveCompleted=0;
            double speeds=0,requestedFlux=0,cancelledFlux=0;
            for(int i=0;i<routes.length();i++) {
                JSONObject route=routes.getJSONObject(i);
                if(!type.equals(route.getString("type"))) continue;
                count++; String status=route.getString("status");
                double cancellation=route.optDouble("cancelledFraction",0);
                double requested=Math.abs(route.optDouble("requestedSignedSpeed",0));
                requestedFlux+=requested;
                cancelledFlux+=requested*cancellation;
                if("opposed".equals(status)) opposed++;
                else if(cancellation>0) partiallyOpposed++;
                if(status.equals("arrived")||route.optInt("arrivalTick",-1)>=0) arrived++;
                else if(status.equals("drive complete")) driveCompleted++;
                else if(status.equals("waiting")) waiting++;
                else if(route.optDouble("speed",0)<=0 && !"turnaround".equals(route.optString("phase"))) stalled++;
                else { moving++; speeds+=route.getDouble("speed"); }
                peakDemand=Math.max(peakDemand,route.optInt("demand",0));
            }
            summary.put(type,new JSONObject().put("count",count).put("completed",arrived).put("stalled",stalled)
                    .put("waiting",waiting).put("moving",moving).put("peakDemand",peakDemand)
                    .put("driveCompleted",driveCompleted).put("opposed",opposed).put("partiallyOpposed",partiallyOpposed).put("requestedFlux",requestedFlux).put("cancelledFlux",cancelledFlux)
                    .put("cancelledFraction",requestedFlux>0?cancelledFlux/requestedFlux:0)
                    .put("meanSpeed",moving==0?0:speeds/moving));
        }
        return new JSONObject().put("routes",routes).put("flowMode",mode).put("typeSummary",summary)
                .put("opposedPair",opposedPair).put("motionMode",oscillation>0?"oscillate":"calm").put("periodTicks",oscillation)
                .put("flowPattern",pattern).put("targetLaps",laps).put("measuredCircuitCount",circuitCount)
                .put("negotiation",negotiation).put("circuitDiagnostic",!circular?"":
                        circuitCount==0?"No supported candidate reached a smooth closed circuit in this window.":"The clock follows the negotiated source-supported circuits.")
                .put("measuredBoundaryLines",circular?summary.getJSONObject("boundary").getInt("count"):boundaryPaths.size())
                .put("closedPassages",wave.closedPassages).put("tick",wave.tick).put("done",wave.done);
    }
    private JSONObject negotiate(OutwardFlow.Clock clock,int cx,int cy,int size,int radius,int pitch,int mode,
                                 int left,int top,int right,int bottom,int depart,int laps,int period,boolean opposedPair,double maxOverlap) throws JSONException {
        int w=right-left+1,h=bottom-top+1;
        int[] colors=new int[w*h];
        boolean[] mask=new boolean[w*h];
        for(int y=0;y<h;y++) {
            PixelField.checkCancelled();
            System.arraycopy(field.argb,(top+y)*field.width+left,colors,y*w,w);
            for(int x=0;x<w;x++) mask[y*w+x]=field.valid(x+left,y+top);
        }
        PixelField local=new PixelField(w,h,colors,mask,field.threshold);
        List<CirculationFit.Seed> seeds=new ArrayList<>();
        List<Integer> evidence=new ArrayList<>();
        if(mode!=2) {
            List<CirculationFit.Seed> starts=CirculationFit.connectedSeeds(local,cx-left,cy-top,size,radius);
            for(int i=0;i<Math.min(starts.size(),mode==1?4:8);i++) { seeds.add(starts.get(i)); evidence.add(null); }
        }
        if(mode!=0) {
            Map<String,Object> graph=BoundaryNetwork.analyze(local,0,0,w,h,maxOverlap);
            List<MeasuredFlowPaths.Path> closed=MeasuredFlowPaths.select(graph,cx-left,cy-top,w,h,true);
            List<MeasuredFlowPaths.Path> open=MeasuredFlowPaths.select(graph,cx-left,cy-top,w,h,false);
            int limit=8-seeds.size(),added=0;
            for(MeasuredFlowPaths.Path c:closed) {
                if(added>=limit-(open.isEmpty()?0:1)) break;
                seeds.add(new CirculationFit.Seed(true,c.xs,c.ys)); evidence.add(c.traceId); added++;
            }
            for(MeasuredFlowPaths.Path c:open) {
                if(added>=limit) break;
                if(evidence.contains(c.traceId) && closed.stream().anyMatch(p->p.traceId==c.traceId)) continue;
                seeds.add(new CirculationFit.Seed(true,c.xs,c.ys)); evidence.add(c.traceId); added++;
            }
        }
        JSONArray tracks=new JSONArray(),active=new JSONArray(),reversed=new JSONArray();
        if(seeds.isEmpty()) return new JSONObject().put("budget",120).put("iterations",0).put("converged",false)
                .put("tracks",tracks).put("routeTrackIds",active).put("reverseLaunches",reversed);
        CirculationFit.Result fit=CirculationFit.negotiate(local,seeds,120,Math.max(1,pitch));
        for(int i=0;i<fit.tracks.size();i++) {
            CirculationFit.Track v=fit.tracks.get(i);
            double[] xx=new double[v.xs.length],yy=new double[v.ys.length];
            JSONArray points=new JSONArray();
            for(int j=0;j<xx.length;j++) {
                xx[j]=left+v.xs[j]; yy[j]=top+v.ys[j];
                points.put(new JSONArray().put(xx[j]+footprint.left).put(yy[j]+footprint.top));
            }
            boolean play=v.closed && v.circular && v.supported && xx.length>=4;
            JSONObject row=new JSONObject().put("id",i).put("type",v.boundary?"boundary":"connected").put("points",points)
                    .put("initiallyClosed",v.initiallyClosed).put("closed",v.closed).put("circular",v.circular).put("supported",v.supported).put("active",play)
                    .put("energyBefore",finite(v.energyBefore)).put("energyAfter",finite(v.energyAfter))
                    .put("overlapBefore",finite(v.overlapBefore)).put("overlapAfter",finite(v.overlapAfter))
                    .put("rmsDisplacement",finite(v.rmsDisplacement)).put("turnRms",finite(v.turnRms))
                    .put("turnRmsBefore",finite(v.turnRmsBefore)).put("roundnessBefore",finite(v.roundnessBefore)).put("roundness",finite(v.roundness)).put("reason",v.reason);
            Integer edge=evidence.get(i);
            if(edge!=null) { if(edge<0) row.put("measuredFaceId",-1-edge); else row.put("measuredTraceId",edge); }
            tracks.put(row);
            if(play) {
                OutwardFlow.Type type=v.boundary?OutwardFlow.Type.BOUNDARY:OutwardFlow.Type.CONNECTED;
                int arrival=circuitCount*depart;
                clock.withCircle(type,xx,yy,arrival,laps,period);
                active.put(i); reversed.put(false); circuitCount++;
                if(opposedPair) {
                    double[][] reverse=returningCircuit(xx,yy);
                    clock.withCircle(type,reverse[0],reverse[1],arrival,laps,period);
                    active.put(i); reversed.put(true);
                }
            }
        }
        return new JSONObject().put("budget",120).put("iterations",fit.iterations).put("converged",fit.converged)
                .put("tracks",tracks).put("routeTrackIds",active).put("reverseLaunches",reversed);
    }
    /** Start the reversed companion slightly ahead on the actual first measured segment. */
    private static double[][] returningCircuit(double[] xs,double[] ys) {
        int n=xs.length,first=1;
        while(first<n-1 && xs[first]==xs[0] && ys[first]==ys[0]) first++;
        double distance=Math.hypot(xs[first]-xs[0],ys[first]-ys[0]);
        double fraction=Math.min(.5,.75/distance);
        double[][] out=new double[2][n-first+2];
        int end=out[0].length-1;
        out[0][0]=out[0][end]=xs[0]+fraction*(xs[first]-xs[0]);
        out[1][0]=out[1][end]=ys[0]+fraction*(ys[first]-ys[0]);
        int index=1;
        for(int i=n-1;i>=first;i--) {out[0][index]=xs[i];out[1][index++]=ys[i];}
        return out;
    }

    private static void shift(JSONObject object,String key,int by) throws JSONException {
        if (object!=null && object.has(key)) object.put(key,object.getDouble(key)+by);
    }
    private static void points(JSONArray list,int dx,int dy) throws JSONException {
        if (list==null) return;
        for (int i=0;i<list.length();i++) {
            JSONArray p=list.getJSONArray(i);
            p.put(0,p.getDouble(0)+dx); p.put(1,p.getDouble(1)+dy);
        }
    }
    private static void offsetCurves(JSONObject out,int dx,int dy) throws JSONException {
        if (dx==0&&dy==0) return;
        JSONArray nodes=out.getJSONArray("nodes"),edges=out.getJSONArray("edges"),quads=out.getJSONArray("quads");
        for (int i=0;i<nodes.length();i++) {
            JSONObject n=nodes.getJSONObject(i); shift(n,"x",dx); shift(n,"y",dy);
        }
        for (int i=0;i<edges.length();i++) {
            JSONObject edge=edges.getJSONObject(i);
            points(edge.optJSONArray("points"),dx,dy); points(edge.optJSONArray("controls"),dx,dy);
            JSONArray spans=edge.optJSONArray("spans");
            if (spans!=null) for(int j=0;j<spans.length();j++) points(spans.getJSONObject(j).optJSONArray("controls"),dx,dy);
        }
        for (int i=0;i<quads.length();i++) points(quads.getJSONObject(i).optJSONArray("polygon"),dx,dy);
        JSONArray r=out.getJSONObject("diagnostics").optJSONArray("roi");
        if (r!=null) { r.put(0,r.getInt(0)+dx);r.put(1,r.getInt(1)+dy); }
    }
    private static void offsetProposals(JSONObject out,int dx,int dy) throws JSONException {
        if (dx==0&&dy==0) return;
        for (String key:new String[]{"lines","rays"}) {
            JSONArray rows=out.optJSONArray(key);
            if (rows!=null) for(int i=0;i<rows.length();i++) {
                JSONObject r=rows.getJSONObject(i);
                shift(r,"x1",dx);shift(r,"x2",dx);shift(r,"y1",dy);shift(r,"y2",dy);
            }
        }
        for (String key:new String[]{"roi","density"}) {
            JSONObject r=out.optJSONObject(key); shift(r,"left",dx); shift(r,"top",dy);
        }
    }
}
