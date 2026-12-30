import json,sys,time
sys.path.insert(0,'.')
import numpy as np
from PIL import Image
import rilevatori as R
B=sys.argv[1]; out={}
for x in json.load(open(f"{B}/lista.json")):
    a=np.array(Image.open(x['path']).convert('RGB')); t=time.time()
    r=R.targhe_yolo(a); out[x['id']]=r
    print(x['id'], a.shape[:2], round(time.time()-t,1),'s', r, flush=True)
json.dump(out,open(sys.argv[2],'w'))
