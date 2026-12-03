# Baixa fotos dos produtos do site medixbrasil.com.br e liga ao SKU (código) do catálogo.
import re, json, os, io, time, urllib.request, urllib.parse, html, unicodedata
from PIL import Image
UA={'User-Agent':'Mozilla/5.0 (Chamae medix-luvas sync)'}
def get(u):
    for i in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read()
        except Exception as e: err=e; time.sleep(2)
    raise err
os.makedirs('img',exist_ok=True)
LOG=[]
def log(*a):
    s=' '.join(map(str,a)); print(s); LOG.append(s)
CORES=('azul','amarel','verde','pret','rosa','branc','laranja','vermelh','roxo','cinza','bege')
def sem_acento(t): return unicodedata.normalize('NFKD',t).encode('ascii','ignore').decode().lower()
def foto_por_cor(h,principal):
    # Página com várias cores (ex.: Silverix amarela/azul): cada SKU pega a foto da galeria com a cor do modelo.
    galeria=list(dict.fromkeys(re.findall(r'data-large="([^"]+\.(?:png|jpe?g|webp))"',h,re.I)))
    if principal and principal not in galeria: galeria.insert(0,principal)
    res={}
    for sku,modelo in re.findall(r'SKU:</span>\s*([0-9]{2,6})\s*</h4>\s*<h3[^>]*>([^<]+)</h3>',h):
        cor=[c for c in CORES if c in sem_acento(modelo)]
        if len(cor)!=1: continue
        fotos=[g for g in galeria if cor[0] in sem_acento(urllib.parse.unquote(g.rsplit('/',1)[-1]))]
        if fotos: res[sku]=fotos[0]
    return res
prods=set()
for mar in (1,2,3):
    for page in range(1,40):
        try: h=get(f'https://medixbrasil.com.br/index.php?page={page}&ipp=24&mar={mar}&pg=produtos').decode('utf-8','ignore')
        except Exception as e: log('lista erro',mar,page,repr(e)); break
        found={'https://medixbrasil.com.br/produto/'+s for s in re.findall(r'produto/([a-z0-9\-]+)',h)}
        if page==1 and not found: log('lista sem produtos',mar,len(h),h[:300].replace('\n',' '))
        if not found-prods: break
        prods|=found; time.sleep(.5)
log(len(prods),'páginas de produto')
mapa=json.load(open('img/mapa.json')) if os.path.exists('img/mapa.json') else {}
for u in sorted(prods):
    try: h=get(u).decode('utf-8','ignore')
    except Exception as e: log('erro',u,repr(e)); continue
    og=re.search(r'property="og:image"\s+content="([^"]+)"',h) or re.search(r'content="([^"]+)"\s+property="og:image"',h)
    img=og.group(1) if og else None
    if not img:
        m=re.search(r'https://medixbrasil\.s3[^"\' ]+/produtos/[^"\' ]+\.(?:png|jpe?g|webp)',h); img=m.group(0) if m else None
    skus=set(re.findall(r'SKU:\s*([0-9]{2,6})',html.unescape(re.sub('<[^>]+>',' ',h))))
    if not img or not skus: log('sem img/sku',u,img,len(skus)); continue
    por_cor=foto_por_cor(h,img); cache={}
    for s in sorted(skus):
        f=por_cor.get(s,img)
        if f not in cache:
            try:
                im=Image.open(io.BytesIO(get(f.replace(' ','%20')))).convert('RGBA'); bg=Image.new('RGB',im.size,(255,255,255)); bg.paste(im,mask=im.split()[3]); im=bg
                im.thumbnail((600,600)); cache[f]=im
            except Exception as e: log('img',u,f,repr(e)); cache[f]=None
        if cache[f] is None: continue
        if f!=img: log('foto pela cor',s,f.rsplit('/',1)[-1])
        cache[f].save(f'img/{s}.jpg','JPEG',quality=80,optimize=True); mapa[s]={'url':u,'img':f}
    time.sleep(.4)
json.dump(mapa,open('img/mapa.json','w'),ensure_ascii=False,indent=0)
json.dump({k:v['url'] for k,v in mapa.items()},open('fichas.json','w'),ensure_ascii=False,indent=0)
log(len(mapa),'SKUs com foto')
open('img/sync_log.txt','w').write('\n'.join(LOG))
