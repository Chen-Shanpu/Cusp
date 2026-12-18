# Render the original canvas illustrations with a local Chromium engine. No external files or services.
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,struct,sys
dir=Path(__file__).resolve().parent
app=dir.parent
out=app/'public/art'
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(viewport={'width':900,'height':1060})
    source=(dir/'prints.js').read_text('utf-8')
    for theme in sys.argv[1:] or ['siping','pine','passage','clay']:
        for variant,suffix in [('poster',''),('small','-small')]:
            data=page.evaluate('([name,variant])=>{'+source+'\nreturn render(name,variant);}',[theme,variant])
            (out/(theme+suffix+'.webp')).write_bytes(base64.b64decode(data.split(',')[1]))
        print('Built',theme,flush=True)
    svg=(app/'public/mark.svg').read_bytes()
    icons=[]
    for size in [16,20,24,32,40,48,64,96,128,256]:
        url='data:image/svg+xml;base64,'+base64.b64encode(svg).decode()
        png=page.evaluate('''async ([url,w])=>{const im=new Image();im.src=url;await im.decode();const el=document.createElement('canvas');el.width=el.height=w;el.getContext('2d').drawImage(im,0,0,w,w);return el.toDataURL()}''',[url,size])
        icons.append((size,base64.b64decode(png.split(',')[1])))
    with (app/'windows/Cusp.ico').open('wb') as f:
        f.write(struct.pack('<HHH',0,1,len(icons)))
        offset=6+16*len(icons)
        for size,data in icons:
            f.write(struct.pack('<BBBBHHII',size%256,size%256,0,0,1,32,len(data),offset))
            offset+=len(data)
        for _,data in icons:f.write(data)
    browser.close()
