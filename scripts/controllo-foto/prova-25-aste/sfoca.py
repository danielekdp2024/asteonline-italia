import sys, json
from PIL import Image, ImageFilter
def sfoca(src, dst, boxes):
    im=Image.open(src).convert('RGB'); W,H=im.size
    for (x0,y0,x1,y1) in boxes:
        x0,y0,x1,y1=max(0,int(x0)),max(0,int(y0)),min(W,int(x1)),min(H,int(y1))
        reg=im.crop((x0,y0,x1,y1)); w,h=reg.size
        # pixellato grosso + sfocatura: non si ricostruisce
        p=reg.resize((max(1,w//8),max(1,h//8)),Image.BILINEAR).resize((w,h),Image.NEAREST).filter(ImageFilter.GaussianBlur(max(2,min(w,h)//4)))
        im.paste(p,(x0,y0))
    im.save(dst,quality=92)
if __name__=='__main__':
    for a,f,b in json.load(open(sys.argv[1])):
        sfoca(f'out/{a}/{f}', f"ritoccate/{a}__{f}", b)
