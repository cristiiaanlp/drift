# -*- coding: utf-8 -*-
"""Genera los 3 covers de CrazyGames de Drift One-Tap (rotulados con el título)
y el favicon. Las portadas usan un fotograma "héroe" del propio juego (física
real de derrape) renderizado por _make_videos.py — sin arte externo."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import _make_videos as MV

ROOT = os.path.dirname(os.path.abspath(__file__))
STORE = os.path.join(ROOT, "store_covers")
os.makedirs(STORE, exist_ok=True)
RS = Image.LANCZOS

GREEN = (90, 255, 200); GOLD = (255, 199, 77); DARK = (6, 10, 24)


def font(sz):
    for p in ("C:/Windows/Fonts/ariblk.ttf", "C:/Windows/Fonts/impact.ttf",
              "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/segoeuib.ttf"):
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()

def lerp(a, b, f): return tuple(int(a[i] + (b[i] - a[i]) * f) for i in range(3))

def vgrad(w, h, c0, c1):
    base = Image.new("RGB", (1, h))
    for y in range(h): base.putpixel((0, y), lerp(c0, c1, y / max(1, h - 1)))
    return base.resize((w, h), RS)

def title_img(text="DRIFT ONE-TAP", sz=210):
    f = font(sz)
    tmp = Image.new("L", (4, 4)); d = ImageDraw.Draw(tmp)
    sw = max(2, sz // 16)
    l, t, r, b = d.textbbox((0, 0), text, font=f, stroke_width=sw)
    tw, th = r - l, b - t; pad = sz // 2
    W, H = tw + pad * 2, th + pad * 2; ox, oy = pad - l, pad - t
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).text((ox, oy), text, fill=255, font=f, stroke_width=sw, stroke_fill=255)
    grad = vgrad(W, H, GREEN, GOLD).convert("RGBA"); grad.putalpha(mask)
    outline = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(outline).text((ox, oy), text, fill=DARK + (255,), font=f,
                                 stroke_width=int(sw * 1.9), stroke_fill=DARK + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).text((ox, oy), text, fill=(54, 224, 160, 255), font=f,
                              stroke_width=sw, stroke_fill=(54, 224, 160, 255))
    glow = glow.filter(ImageFilter.GaussianBlur(sz // 5))
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    for layer in (glow, glow, outline, grad): out = Image.alpha_composite(out, layer)
    return out

TITLE = title_img()

def place_title(cover, w_frac, cy_frac):
    tw = int(cover.width * w_frac); th = int(TITLE.height * tw / TITLE.width)
    t = TITLE.resize((tw, th), RS)
    cover.alpha_composite(t, ((cover.width - tw) // 2, int(cover.height * cy_frac - th / 2)))

def bottom_scrim(w, h, start=0.45, a_max=215):
    s = Image.new("L", (1, h), 0)
    for y in range(h):
        f = (y / (h - 1) - start) / (1 - start)
        s.putpixel((0, y), int(max(0, min(1, f)) * a_max))
    dark = Image.new("RGBA", (w, h), DARK + (255,)); dark.putalpha(s.resize((w, h), RS))
    return dark


# ---- elige un fotograma "héroe" (en pleno derrape) ----
def hero_state(frames):
    best = None; bestv = -1
    for i, st in enumerate(frames):
        if i < 60: continue
        v = abs(st["slip"]) * (1 + st["combo"]) + st["skidN"] * 0.002
        if st["drift"] and v > bestv: bestv = v; best = st
    return best or frames[len(frames) // 2]

def render_hero(VW, VH, lead=40.0):
    track = MV.build_track(seed=7)
    frames, skidL, skidR = MV.simulate(track, MV.NF)
    st = hero_state(frames)
    scale = VH / MV.REFH
    bg = MV.build_bg(VW, VH); vig = MV.make_vignette(VW, VH)
    img = MV.render_frame(track, st, skidL, skidR, VW, VH, scale, bg, vig, lead=lead)
    return img.convert("RGBA")


# ---------- 1) LANDSCAPE 1920x1080 ----------
land = render_hero(1920, 1080)
land.alpha_composite(bottom_scrim(1920, 1080, start=0.5, a_max=200))
place_title(land, 0.66, 0.84)
land.convert("RGB").save(os.path.join(STORE, "cover_landscape_1920x1080.png"))

# ---------- 2) SQUARE 800x800 ----------
sq = render_hero(800, 800, lead=20.0)
sq.alpha_composite(bottom_scrim(800, 800, start=0.55, a_max=210))
place_title(sq, 0.88, 0.87)
sq.convert("RGB").save(os.path.join(STORE, "cover_square_800x800.png"))

# ---------- 3) PORTRAIT 800x1200 (2:3) ----------
port = render_hero(800, 1200, lead=10.0)
port.alpha_composite(bottom_scrim(800, 1200, start=0.6, a_max=218))
place_title(port, 0.84, 0.9)
port.convert("RGB").save(os.path.join(STORE, "cover_portrait_800x1200.png"))

# ---------- Favicon (icono.png) desde el cuadrado ----------
ic = render_hero(512, 512, lead=0.0)
ic.convert("RGB").resize((256, 256), RS).save(os.path.join(ROOT, "icono.png"), optimize=True)

print("OK")
for f in ["store_covers/cover_landscape_1920x1080.png",
          "store_covers/cover_portrait_800x1200.png",
          "store_covers/cover_square_800x800.png", "icono.png"]:
    p = os.path.join(ROOT, f)
    print(f, os.path.getsize(p) // 1024, "KB", Image.open(p).size)
