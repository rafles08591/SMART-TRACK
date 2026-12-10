# Genera los íconos y la pantalla de inicio de la app Android a partir de logo_st.png y logo_st_texto.png.
# Lo corre GitHub Actions antes de compilar (no hace falta subir decenas de archivos).
from PIL import Image, ImageDraw
import glob, os
BG = (200, 226, 235)
AQUI = os.path.dirname(os.path.abspath(__file__))
st = Image.open(os.path.join(AQUI, 'logo_st.png')).convert('RGB')
full = Image.open(os.path.join(AQUI, 'logo_st_texto.png')).convert('RGB')
R = os.path.join(AQUI, 'android', 'app', 'src', 'main', 'res')

def cuadro(src, W, H, frac):
    im = Image.new('RGB', (W, H), BG)
    w = int(min(W, H) * frac); h = int(src.height * w / src.width)
    im.paste(src.resize((w, h), Image.LANCZOS), ((W - w) // 2, (H - h) // 2))
    return im

for d, f in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    n = int(48 * f)
    cuadro(st, n, n, 0.74).save(f'{R}/mipmap-{d}/ic_launcher.png')
    rd = Image.new('RGBA', (n, n), (0, 0, 0, 0)); m = Image.new('L', (n, n), 0)
    ImageDraw.Draw(m).ellipse((0, 0, n - 1, n - 1), fill=255)
    rd.paste(cuadro(st, n, n, 0.62), (0, 0), m); rd.save(f'{R}/mipmap-{d}/ic_launcher_round.png')
    k = int(108 * f); cuadro(st, k, k, 0.5).save(f'{R}/mipmap-{d}/ic_launcher_foreground.png')
for p in glob.glob(f'{R}/drawable*/splash.png'):
    W, H = Image.open(p).size
    cuadro(full, W, H, 0.55 if H >= W else 0.35).save(p)
with open(f'{R}/values/ic_launcher_background.xml', 'w') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#C8E2EB</color>\n</resources>\n')
print('Íconos generados')
