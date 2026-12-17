"""Original camera/aperture icon, generated at build time as multi-resolution ICO."""
from pathlib import Path
from PIL import Image, ImageDraw
import math

ROOT = Path(__file__).resolve().parent

def build(directory=ROOT):
    directory = Path(directory)
    size = 1024
    img = Image.new("RGBA", (size,size))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((52,52,972,972), radius=204, fill="#13271f", outline="#4ce29a", width=28)
    d.rounded_rectangle((197,278,827,746), radius=105, fill="#0a1612", outline="#a6f6cf", width=29)
    d.rounded_rectangle((312,224,491,300), radius=28, fill="#a6f6cf")
    cx,cy,r=512,512,184
    d.ellipse((cx-r,cy-r,cx+r,cy+r),fill="#183e2e",outline="#60efab",width=25)
    for i in range(6):
        a=math.radians(i*60-90)
        pts=[]
        for angle,rad in [(a,r-24),(a+math.radians(48),r-24),(a+math.radians(93),76),(a+math.radians(22),76)]:
            pts.append((cx+math.cos(angle)*rad,cy+math.sin(angle)*rad))
        d.polygon(pts,fill="#74edb2" if i%2==0 else "#3ca577")
    d.ellipse((cx-50,cy-50,cx+50,cy+50),fill="#0a1612")
    d.ellipse((745,303,782,340),fill="#74edb2")
    img = img.resize((256,256), Image.Resampling.LANCZOS)
    img.save(directory/"relay.png")
    img.save(directory/"relay.ico", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])

if __name__ == "__main__":
    build()
