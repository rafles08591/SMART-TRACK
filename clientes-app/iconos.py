# Genera íconos, pantalla de inicio, ícono de notificación y las imágenes de la ficha de Play Store
# a partir de public/logo-marjus.png. Correr: python3 iconos.py (ya está corrido; solo si cambias el logo).
from PIL import Image, ImageDraw, ImageFont
import glob, os
AQUI = os.path.dirname(os.path.abspath(__file__))
R = os.path.join(AQUI, 'android', 'app', 'src', 'main', 'res')
BLANCO, ROJO = (255, 255, 255), (185, 28, 28)
logo = Image.open(os.path.join(AQUI, 'public', 'logo-marjus.png')).convert('RGBA')

def cuadro(W, H, frac, fondo=BLANCO, texto=None):
    im = Image.new('RGB', (W, H), fondo)
    w = int(min(W, H) * frac); h = int(logo.height * w / logo.width)
    y = (H - h) // 2 - (int(H * 0.06) if texto else 0)
    im.paste(logo.resize((w, h), Image.LANCZOS), ((W - w) // 2, y), logo.resize((w, h), Image.LANCZOS))
    if texto:
        d = ImageDraw.Draw(im)
        try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(min(W, H) * 0.09))
        except Exception: f = ImageFont.load_default()
        tw = d.textlength(texto, font=f); d.text(((W - tw) / 2, y + h + int(H * 0.03)), texto, fill=ROJO, font=f)
    return im

for dpi, f in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    n = int(48 * f)
    cuadro(n, n, 0.84).save(f'{R}/mipmap-{dpi}/ic_launcher.png')
    rd = Image.new('RGBA', (n, n), (0, 0, 0, 0)); m = Image.new('L', (n, n), 0)
    ImageDraw.Draw(m).ellipse((0, 0, n - 1, n - 1), fill=255)
    rd.paste(cuadro(n, n, 0.72), (0, 0), m); rd.save(f'{R}/mipmap-{dpi}/ic_launcher_round.png')
    k = int(108 * f); cuadro(k, k, 0.56).save(f'{R}/mipmap-{dpi}/ic_launcher_foreground.png')
for p in glob.glob(f'{R}/drawable*/splash.png'):
    W, H = Image.open(p).size
    cuadro(W, H, 0.55 if H >= W else 0.32, texto='Pedidos').save(p)
with open(f'{R}/values/ic_launcher_background.xml', 'w') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n')
with open(f'{R}/values/colores_marjus.xml', 'w') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="marjus_rojo">#B91C1C</color>\n</resources>\n')
# Ícono de notificación: silueta blanca (Android la pinta del color de arriba). Carrito de compras.
with open(f'{R}/drawable/ic_stat_marjus.xml', 'w') as fh:
    fh.write('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M7,18c-1.1,0 -2,0.9 -2,2s0.9,2 2,2 2,-0.9 2,-2 -0.9,-2 -2,-2zM1,2v2h2l3.6,7.59 -1.35,2.45c-0.16,0.28 -0.25,0.61 -0.25,0.96 0,1.1 0.9,2 2,2h12v-2H7.42c-0.14,0 -0.25,-0.11 -0.25,-0.25l0.03,-0.12 0.9,-1.63h7.45c0.75,0 1.41,-0.41 1.75,-1.03l3.58,-6.49A1,1 0,0 0,20 4H5.21l-0.94,-2H1zM17,18c-1.1,0 -2,0.9 -2,2s0.9,2 2,2 2,-0.9 2,-2 -0.9,-2 -2,-2z"/>
</vector>
''')
# Ficha de Play Store
os.makedirs(os.path.join(AQUI, 'play-store'), exist_ok=True)
cuadro(512, 512, 0.84).save(os.path.join(AQUI, 'play-store', 'icono-512.png'))
fg = Image.new('RGB', (1024, 500), ROJO)
w = 420; h = int(logo.height * w / logo.width)
caja = Image.new('RGB', (w + 60, h + 40), BLANCO); caja.paste(logo.resize((w, h), Image.LANCZOS), (30, 20), logo.resize((w, h), Image.LANCZOS))
fg.paste(caja, (60, (500 - caja.height) // 2))
d = ImageDraw.Draw(fg)
fb = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 58)
fr = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 30)
d.text((600, 165), 'Pedidos', fill=BLANCO, font=fb)
d.text((600, 245), 'Catálogo, promociones', fill=BLANCO, font=fr)
d.text((600, 285), 'y tus pedidos en un toque', fill=BLANCO, font=fr)
fg.save(os.path.join(AQUI, 'play-store', 'grafico-1024x500.png'))
print('Íconos generados')
