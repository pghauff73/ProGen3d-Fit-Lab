"""Render the source-pixel audit from the original photograph and actual Java outputs."""
from pathlib import Path
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PHOTO = ROOT/"screen-array/leg-matcher/inputs/Screenshot_20261129_082631_Chrome~2.webp"
W, H = 1280, 646
TILE_W, TILE_H = 572, 286
INK, SECONDARY = "#192820", "#435249"
GREEN, RED, YELLOW = "#007a66", "#b42337", "#fff462"


def font(size, bold=False):
    return ImageFont.truetype("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf", size)


def line_label(draw, box, caption):
    x, y = box
    f = font(16, True)
    l, t, r, b = draw.textbbox((x, y), caption, font=f)
    draw.rounded_rectangle((l-6, t-4, r+6, b+4), radius=4, fill="#fcfcf5")
    draw.text(box, caption, font=f, fill=INK)


def render(tmp):
    pic = Image.open(PHOTO).convert("RGB")
    overlay = Image.frombytes("L", pic.size, (tmp/"group.u8").read_bytes()).point(lambda n: n*85)
    colored = Image.composite(Image.new("RGB", pic.size, "#0094ae"), pic, overlay)
    fig = Image.new("RGB", (W,H), "#f8f8f2")
    draw = ImageDraw.Draw(fig)
    draw.text((46, 22), "Chair pixel connectivity at two scales", font=font(40,True), fill=INK)
    draw.text((48, 83), "Original front photograph  •  988 × 1,133 source pixels  •  adjacent RGB distance < 12", font=font(20), fill=SECONDARY)
    left, right, top = 48, 660, 166
    lbox, rbox = (380,362,780,562), (271,277,431,357)

    def place(image, box, offset):
        fig.paste(image.crop(box).resize((TILE_W,TILE_H), Image.Resampling.BILINEAR), (offset,top))
        def point(x,y):
            # PIL crop boundaries are pixel edges; these annotations locate integer pixel centres.
            return (round(offset+(x+.5-box[0])*TILE_W/(box[2]-box[0])),
                    round(top+(y+.5-box[1])*TILE_H/(box[3]-box[1])))
        return point

    draw.text((left,121), "Lower panels · connected 3 × 3 tiles", font=font(22,True), fill=INK)
    draw.text((right,121), "Backrest · 7 × 7 walking square", font=font(22,True), fill=INK)
    lpt = place(colored, lbox, left)
    rpt = place(pic, rbox, right)
    for x,y in ((491,450),(665,450)):
        u,v=lpt(x,y)
        draw.ellipse((u-6,v-6,u+6,v+6), fill=GREEN, outline="white", width=2)
    draw.line([lpt(589,396),lpt(594,530)], fill=RED, width=2)
    cuts = [list(map(int,k.split())) for k in (tmp/"cut-links.txt").read_text().splitlines()]
    if len(cuts) != 4:
        raise ValueError("Expected four measured seams crossings in the Java audit")
    for ax, ay, bx, by, contacts in cuts:
        if contacts < 2:
            raise ValueError("A joined tile interface must have enough passing pixel contacts")
        u,v=lpt((ax+bx)/2,(ay+by)/2)
        draw.line((u-7,v,u+7,v), fill=YELLOW, width=3)
    line_label(draw, (left+86,top+93), "Centre")
    line_label(draw, (left+388,top+93), "Right")
    ux,uy = lpt(591,408)
    label = (left+32,top+14)
    draw.line(((label[0]+175,label[1]+13),(ux-10,uy)), fill=YELLOW, width=2)
    line_label(draw, label, "4 passing tile links")

    rows = [tuple(map(int,row.split())) for row in (tmp/"walk.txt").read_text().splitlines()]
    reference = [tuple(map(int,row.split())) for row in
                 (ROOT/"android/tests/java/front-walker-v11.txt").read_text().splitlines() if row and row[0] != "#"]
    if [r[:6] for r in reference[:30]] != rows[1:]:
        raise ValueError("Java and Walker v11 differ before or at first refusal")
    for step,x,y,accepted,area,failed in rows:
        if accepted and step%3==0:
            u,v=rpt(x,y)
            draw.ellipse((u-2,v-2,u+2,v+2), fill=GREEN)
    seed, final, refusal = rows[0],rows[-2],rows[-1]
    sx,sy = rpt(*seed[1:3]); ex,ey = rpt(*final[1:3]); rx,ry = rpt(*refusal[1:3])
    draw.line((sx,sy,ex,ey),fill=GREEN,width=3)
    for step,row,color in [(0,seed,GREEN),(29,final,GREEN),(30,refusal,RED)]:
        _,x,y,_,_,_ = row
        draw.rectangle((*rpt(x-3.5,y-3.5),*rpt(x+3.5,y+3.5)),outline=color,width=3)
    draw.line((rx,ry+14,rx-5,ry+35),fill=RED,width=2)
    line_label(draw, (rx-124,ry+38), "Step 30 · stopped")
    draw.line((sx,sy-13,sx,sy-30),fill=GREEN,width=2)
    line_label(draw,(sx-34,sy-52),"Seed")
    draw.line((ex,ey-15,ex-38,ey-48),fill=GREEN,width=2)
    line_label(draw,(ex-138,ey-68),"Step 29")
    for offset in (left,right):
        draw.rectangle((offset-1,top-1,offset+TILE_W,top+TILE_H),outline="#87938a",width=1)
    draw.text((left,477),"One region spans the crease",font=font(22,True),fill=INK)
    draw.text((right,477),"Step 30 is the first refusal",font=font(22,True),fill=INK)
    for x, lines in [(left,["Cyan shows group 46. It covers 22,047 centre-panel", "pixels and 20,685 pixels in the adjacent right panel.",
             "Red shows the supplied crease used to audit leakage."]),
             (right,["The walker advanced from (320,320) to (407,320).","At (410,320), seven internal RGB pairs failed. The",
              "directional blockade kept accepted area at 658 pixels."])]:
        for j,line in enumerate(lines):
            draw.text((x,525+j*30),line,font=font(19),fill=SECONDARY)
    fig.save(HERE/"front-pixel-verification.png",optimize=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run([str(ROOT/"android/tests/java/test-connected-squares.sh"),temp],check=True)
        render(Path(temp))
