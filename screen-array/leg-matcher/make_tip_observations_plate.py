"""Draw archived manual leg-tip picks on original chair photos. Requires Pillow."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image,ImageDraw,ImageFont

ROOT=Path(__file__).resolve().parent
BG='#f7f6f2'
TEXT='#223331'
ACCENT='#085d5e'
GOLD='#ffd22d'


def font(size,bold=False):
    for name in (('DejaVuSans-Bold.ttf','arialbd.ttf') if bold else ('DejaVuSans.ttf','arial.ttf')):
        try:return ImageFont.truetype(name,size)
        except OSError:pass
    return ImageFont.load_default(size=size)


def photo_region(view, source, size):
    with Image.open(source) as im:
        assert list(im.size)==view['image_width_height']
        w,h=im.size
        x0,x1=0,w; y0=.62*h; y1=h
        region=im.convert('RGB').crop((x0,round(y0),x1,y1));y0=round(y0)
    factor=min(size[0]/region.width,size[1]/region.height)
    sw,sh=round(region.width*factor),round(region.height*factor)
    sx,sy=(size[0]-sw)//2,(size[1]-sh)//2
    frame=Image.new('RGB',size,'white')
    frame.paste(region.resize((sw,sh),Image.Resampling.LANCZOS),(sx,sy))
    coords=lambda x,y:(sx+(x+.5)*sw/(x1-x0)-.5,sy+(y-y0+.5)*sh/(y1-y0)-.5)
    return frame,coords


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--images',type=Path,default=ROOT/'inputs')
    p.add_argument('--data',type=Path,default=ROOT/'chair_tip_observations.json')
    p.add_argument('--out',type=Path,default=ROOT/'Chair_Leg_Tip_Observations.png')
    args=p.parse_args()
    data=json.loads(args.data.read_text(encoding='utf-8'))
    w,h=1290,965;canvas=Image.new('RGB',(w,h),BG);pen=ImageDraw.Draw(canvas)
    pen.text((32,19),'Chair leg tips in four views',fill=TEXT,font=font(44,True))
    pen.text((34,80),'Yellow squares mark the endpoints of the archived leg traces.',fill=TEXT,font=font(23))
    for i,view in enumerate(data['views']):
        x=32+626*(i%2);y=138+357*(i//2);name=view['name']
        missing=[k for k,v in view['visibility_by_physical_id'].items() if v!='labelled_visible_tip']
        header=f"{name}   ·   {len(view['observations'])} labelled tips"
        pen.text((x,y),header,font=font(27,True),fill=TEXT)
        photo=args.images/view['source_photo']
        assert hashlib.sha256(photo.read_bytes()).hexdigest()==view['sha256']
        frame,convert=photo_region(view,photo,(602,261));d=ImageDraw.Draw(frame)
        for note in view['observations']:
            px,py=convert(*note['xy'])
            square=(px-6,py-6,px+6,py+6)
            d.rectangle(square,outline=TEXT,width=4)
            d.rectangle((px-5,py-5,px+5,py+5),outline=GOLD,width=3)
            tx=px+11; ty=py-23
            d.rounded_rectangle((tx,ty,tx+34,ty+22),radius=3,fill=ACCENT)
            d.text((tx+17,ty+11),note['source_label'],font=font(16,True),anchor='mm',fill='white')
        canvas.paste(frame,(x,y+46))
        sub='Unlabelled in this view: '+', '.join(missing) if missing else 'All four physical IDs are present.'
        pen.text((x,y+313),sub,font=font(19),fill=TEXT)
    pen.line((33,858,1258,858),fill='#c0ccc7',width=2)
    pen.text((33,878),'FL  front left       FR  front right       RL  rear left       RR  rear right',font=font(24,True),fill=TEXT)
    pen.text((33,923),'IDs follow the chair model across views. Coordinates in the accompanying JSON use the full photographs.',font=font(20),fill=TEXT)
    canvas.save(args.out,optimize=True)


if __name__=='__main__':
    main()
