"""Gera os ícones do app de celular (public-ios/icon-*.png) no estilo do logo: globo escuro sobre laranja."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'public-ios'
ORANGE = (245, 165, 36, 255)
INK = (27, 18, 4, 255)


def icon(size: int) -> Image.Image:
    s = 4  # desenha grande e reduz (bordas suaves)
    N = size * s
    img = Image.new('RGBA', (N, N), ORANGE)
    d = ImageDraw.Draw(img)
    c = N / 2
    r = N * 0.30
    w = max(2, round(N * 0.034))
    d.ellipse([c - r, c - r, c + r, c + r], outline=INK, width=w)
    # meridiano central (elipse estreita) e linha do equador, como o ícone Globe2
    d.ellipse([c - r * 0.42, c - r, c + r * 0.42, c + r], outline=INK, width=w)
    d.line([c - r, c, c + r, c], fill=INK, width=w)
    # paralelos
    for k in (-0.5, 0.5):
        y = c + r * k
        half = (r * r - (r * k) ** 2) ** 0.5
        d.line([c - half, y, c + half, y], fill=INK, width=round(w * 0.8))
    return img.resize((size, size), Image.LANCZOS).convert('RGB')


OUT.mkdir(exist_ok=True)
for n in (180, 192, 512):
    icon(n).save(OUT / f'icon-{n}.png', optimize=True)
print('ok')
