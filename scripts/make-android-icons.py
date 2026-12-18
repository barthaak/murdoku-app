"""Generate Android launcher icons + splash screens from the app's icon design (run from repo root)."""
import glob
from PIL import Image, ImageDraw

BG = '#1f2a37'


def board(size):
    """The icon artwork (grid with areas, a placed piece and an X) on a transparent square."""
    s = size / 320
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = size
    d.rectangle([0, 0, w, w], fill='#8cc06a')
    d.rectangle([0, 0, w / 2, w / 2], fill='#f3dc96')
    d.rectangle([w / 2, w / 2, w, w], fill='#b9cfe6')
    for k in (1, 2, 3):
        d.line([0, k * w / 4, w, k * w / 4], fill='#555', width=max(1, int(3 * s)))
        d.line([k * w / 4, 0, k * w / 4, w], fill='#555', width=max(1, int(3 * s)))
    t = max(2, int(12 * s))
    d.line([0, w / 2, w / 2, w / 2], fill='#111', width=t)
    d.line([w / 2, 0, w / 2, w / 2], fill='#111', width=t)
    d.line([w / 2, w, w / 2, w / 2], fill='#111', width=t)
    d.line([w / 2, w / 2, w, w / 2], fill='#111', width=t)
    d.rectangle([0, 0, w - 1, w - 1], outline='#111', width=max(2, int(14 * s)))
    c = (200 * s, 120 * s)
    r = 34 * s
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill='#e05a47', outline='#fff', width=max(1, int(8 * s)))
    d.line([80 * s, 240 * s, 128 * s, 288 * s], fill='#111', width=max(2, int(16 * s)))
    d.line([128 * s, 240 * s, 80 * s, 288 * s], fill='#111', width=max(2, int(16 * s)))
    return im


def square_icon(size, round_=False):
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if round_:
        d.ellipse([0, 0, size - 1, size - 1], fill=BG)
        inner = int(size * 0.5)
    else:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.18), fill=BG)
        inner = int(size * 0.62)
    b = board(inner)
    im.alpha_composite(b, ((size - inner) // 2, (size - inner) // 2))
    return im


def foreground(size):  # adaptive icon foreground: safe zone is the centre 66%
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inner = int(size * 0.5)
    im.alpha_composite(board(inner), ((size - inner) // 2, (size - inner) // 2))
    return im


RES = 'android/app/src/main/res'
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, f in DENS.items():
    square_icon(int(48 * f)).save(f'{RES}/mipmap-{name}/ic_launcher.png')
    square_icon(int(48 * f), True).save(f'{RES}/mipmap-{name}/ic_launcher_round.png')
    foreground(int(108 * f)).save(f'{RES}/mipmap-{name}/ic_launcher_foreground.png')

for path in glob.glob(f'{RES}/drawable*/splash.png'):
    old = Image.open(path)
    w, h = old.size
    im = Image.new('RGBA', (w, h), BG)
    inner = int(min(w, h) * 0.35)
    im.alpha_composite(board(inner), ((w - inner) // 2, (h - inner) // 2))
    im.convert('RGB').save(path)
print('icons + splash generated')
