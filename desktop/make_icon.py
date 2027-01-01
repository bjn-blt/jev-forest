"""Optional artwork tool. Install Pillow separately to regenerate the committed icons."""
from pathlib import Path

from PIL import Image, ImageDraw

target = Path(__file__).parent / 'assets'
target.mkdir(exist_ok=True)
image = Image.new('RGBA', (1024, 1024), (16, 25, 20, 255))
draw = ImageDraw.Draw(image)
for x, y, scale, color in [(320, 310, 0.82, '#609573'), (700, 350, 0.72, '#80ac83'),
                            (512, 225, 1.05, '#c0dc9f')]:
    draw.rounded_rectangle((x - 18, y + 325 * scale, x + 18, 820), radius=12, fill=color)
    for offset, width in [(0, 160), (125, 195), (255, 225)]:
        center = y + offset * scale
        draw.polygon([(x, center), (x - width * scale, center + 235 * scale),
                      (x + width * scale, center + 235 * scale)], fill=color)
image.resize((256, 256), Image.Resampling.LANCZOS).save(target / 'icon.png')
image.save(target / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64),
                                       (128, 128), (256, 256)])
