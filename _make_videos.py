# -*- coding: utf-8 -*-
"""Genera los preview videos de Drift One-Tap (landscape 1920x1080 y portrait
1080x1620) para CrazyGames. Usa la FÍSICA REAL del juego (derrape cenital de
1 dedo, con turbo) y un autopiloto de pura persecución que toma las curvas
derrapando. Render neón con bloom: ciudad cenital, rejilla de suelo, pista con
bordes neón y luces que fluyen, orbes, marcas de derrape, humo, llamas de escape,
estela y viñeta. Sin sonido, ~18 s.
Expone simulate()/render_frame()/build_track() para que _make_assets.py haga covers.
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

ROOT = os.path.dirname(os.path.abspath(__file__))
RS = Image.LANCZOS
FPS = 30
DUR = 18
NF = FPS * DUR

# ---- física (idéntica al juego) ----
BASE_SPEED = 4.7; STEER = 0.0408; GRIP = 0.165; CARR = 15
SAMPLE_DS = 16; CURV_EPS = 0.0016; LOOK_MIN = 2; LOOK_MAX = 11
REFH = 580.0  # altura de mundo visible (encuadre cinematográfico)
ORB_STEP = 18

SKIN = (54, 224, 160); SKIN_G = (124, 255, 196)
DANGER = (255, 93, 108)


def angnorm(a):
    while a > math.pi: a -= 2 * math.pi
    while a < -math.pi: a += 2 * math.pi
    return a
def angdiff(a, b): return angnorm(a - b)
def clamp(v, a, b): return a if v < a else b if v > b else v
def hash2(x, y):
    n = (int(x) * 374761393 + int(y) * 668265263) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffffffff) / 0xffffffff


def build_track(seed=7, count=900):
    rng = np.random.RandomState(seed)
    x = y = h = k = 0.0; left = 240.0; bias = 0.0
    cl = [(0.0, 0.0)]
    for _ in range(count):
        if left <= 0:
            if rng.rand() < 0.4:
                k = 0.0; left = rng.uniform(170, 360)
            else:
                R = rng.uniform(140, 250)
                d = 1 if rng.rand() < (0.32 if bias > 0 else 0.68) else -1
                k = d / R; left = rng.uniform(0.6, 1.5) * R; bias += d
        h += k * SAMPLE_DS; x += math.cos(h) * SAMPLE_DS; y += math.sin(h) * SAMPLE_DS
        left -= SAMPLE_DS; cl.append((x, y))
    t = compute_meta(cl)
    t["orbs"] = build_orbs(t)
    return t

def compute_meta(cl):
    n = len(cl); tang = [0.0] * n; curv = [0.0] * n
    for i in range(n):
        p = cl[max(0, i - 1)]; q = cl[min(n - 1, i + 1)]
        tang[i] = math.atan2(q[1] - p[1], q[0] - p[0])
    raw = [0.0] * n
    for i in range(n):
        j = min(n - 1, i + 1); a = cl[i]; b = cl[j]
        ds = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        raw[i] = angdiff(tang[j], tang[i]) / ds
    for i in range(n):
        s = c = 0
        for kk in range(-2, 3):
            idx = clamp(i + kk, 0, n - 1); s += raw[idx]; c += 1
        curv[i] = s / c
    return {"cl": cl, "tang": tang, "curv": curv, "n": n, "halfW": 100}

def build_orbs(t):
    cl = t["cl"]; tang = t["tang"]; curv = t["curv"]; n = t["n"]; hw = t["halfW"]
    orbs = []
    for i in range(10, n - 2, ORB_STEP):
        off = clamp(curv[i] / 0.011, -1, 1) * hw * 0.42
        a = tang[i]
        orbs.append({"x": cl[i][0] + math.cos(a + math.pi / 2) * off,
                     "y": cl[i][1] + math.sin(a + math.pi / 2) * off, "i": i, "cf": 10 ** 9})
    return orbs


def simulate(track, nf=NF):
    cl = track["cl"]; tang = track["tang"]; curv = track["curv"]; n = track["n"]; halfW = track["halfW"]
    orbs = track["orbs"]
    pi = 4; last_sign = 1
    for kk in range(1, n):
        if abs(curv[kk]) > CURV_EPS: last_sign = (1 if curv[kk] > 0 else -1); break
    x, y = cl[pi]; d_ir = tang[pi]; vdir = d_ir; speed = BASE_SPEED
    combo = 0; drift_f = 0; boost = 0.0; orb_cursor = 0
    skidL = []; skidR = []; trail = []; smoke = []; embers = []; sparks = []
    frames = []; LA = 7
    rng = np.random.RandomState(99)

    def cs_ahead(pi, last_sign):
        for kk in range(LOOK_MIN, LOOK_MAX + 1):
            i = min(n - 1, pi + kk)
            if abs(curv[i]) > CURV_EPS: return (1 if curv[i] > 0 else -1)
        return last_sign

    def nearest(pi, x, y):
        best = pi; bd = 1e18
        for kk in range(-3, 27):
            i = pi + kk
            if i < 0 or i >= n: continue
            dx = cl[i][0] - x; dy = cl[i][1] - y; dd = dx * dx + dy * dy
            if dd < bd: bd = dd; best = i
        return best, math.sqrt(bd)

    for f in range(nf):
        cs = cs_ahead(pi, last_sign); last_sign = cs
        la = cl[min(n - 1, pi + LA)]
        head_err = angdiff(math.atan2(la[1] - y, la[0] - x), d_ir)
        hold = ((1 if head_err > 0 else -1) == cs) and abs(head_err) > 0.01
        turning = False
        steer_now = STEER * (speed / BASE_SPEED)
        if hold and cs != 0:
            d_ir += steer_now * cs; turning = True
        vdir += angdiff(d_ir, vdir) * GRIP
        slip = angdiff(d_ir, vdir)
        speed += (BASE_SPEED * (1 + min(combo, 18) * 0.013 + boost * 0.55) - speed) * 0.05
        x += math.cos(vdir) * speed; y += math.sin(vdir) * speed
        trail.append((x, y)); trail = trail[-18:]
        pi, d = nearest(pi, x, y)

        is_drift = hold and turning and abs(slip) > 0.10 and d < halfW
        if is_drift:
            drift_f += 1; boost = min(1, boost + 0.011)
            bx = x - math.cos(vdir) * 13; by = y - math.sin(vdir) * 13
            px = math.cos(vdir + math.pi / 2); py = math.sin(vdir + math.pi / 2)
            skidL.append((bx + px * 8, by + py * 8)); skidR.append((bx - px * 8, by - py * 8))
            if f % 2 == 0:
                col = (120, 255, 200) if combo >= 4 else (180, 230, 255) if combo >= 2 else (200, 206, 228)
                smoke.append([x - math.cos(vdir) * 12 + rng.uniform(-4, 4), y - math.sin(vdir) * 12 + rng.uniform(-4, 4),
                              -math.cos(vdir) * rng.uniform(.4, 1.2) + rng.uniform(-.5, .5),
                              -math.sin(vdir) * rng.uniform(.4, 1.2) + rng.uniform(-.5, .5),
                              rng.uniform(5, 9), rng.uniform(.5, 1.0), 1.0, rng.uniform(.016, .028), col])
        else:
            if drift_f >= 20:
                combo += 1; boost = min(1, boost + 0.18)
                for _ in range(10):
                    a = rng.rand() * 6.283; v = rng.rand() * 5 + 1
                    sparks.append([x, y, math.cos(a) * v, math.sin(a) * v - 1, 1.0, (255, 207, 92) if combo >= 5 else SKIN])
            drift_f = 0; boost = max(0, boost - 0.0045)
            if skidL and skidL[-1] is not None: skidL.append(None); skidR.append(None)

        if (boost > 0.45 or combo >= 4) and f % 2 == 0:
            hot = boost > 0.6
            embers.append([x - math.cos(vdir) * 16, y - math.sin(vdir) * 16,
                           -math.cos(vdir) * rng.uniform(1.5, 3.2) + rng.uniform(-.6, .6),
                           -math.sin(vdir) * rng.uniform(1.5, 3.2) + rng.uniform(-.6, .6),
                           rng.uniform(2.5, 5), 1.0, rng.uniform(.04, .07),
                           (124, 217, 255) if hot else (255, 207, 92)])

        # orbes
        while orb_cursor < len(orbs) and orbs[orb_cursor]["i"] < pi - 4: orb_cursor += 1
        for kk in range(orb_cursor, min(len(orbs), orb_cursor + 34)):
            o = orbs[kk]
            if o["cf"] <= f: continue
            if (o["x"] - x) ** 2 + (o["y"] - y) ** 2 < (CARR + 22) ** 2:
                o["cf"] = f; boost = min(1, boost + 0.05)
                for _ in range(8):
                    a = rng.rand() * 6.283; v = rng.rand() * 4 + 1
                    sparks.append([o["x"], o["y"], math.cos(a) * v, math.sin(a) * v - 1, 1.0, (255, 207, 92)])

        for s in smoke:
            s[0] += s[2]; s[1] += s[3]; s[2] *= .94; s[3] *= .94; s[4] += s[5]; s[6] -= s[7]
        smoke = [s for s in smoke if s[6] > 0]
        for e in embers:
            e[0] += e[2]; e[1] += e[3]; e[2] *= .9; e[3] *= .9; e[5] -= e[6]
        embers = [e for e in embers if e[5] > 0]
        for s in sparks:
            s[0] += s[2]; s[1] += s[3]; s[3] += 0.16; s[4] -= 0.028
        sparks = [s for s in sparks if s[4] > 0]

        frames.append(dict(x=x, y=y, dir=d_ir, vdir=vdir, slip=slip, pi=pi, combo=combo, boost=boost,
                           drift=is_drift, skidN=len(skidL), trail=trail[:],
                           smoke=[s[:] for s in smoke], embers=[e[:] for e in embers], sparks=[s[:] for s in sparks]))
    return frames, skidL, skidR


def build_bg(VW, VH):
    stops = [(0, (6, 9, 18)), (0.55, (8, 8, 15)), (1, (4, 5, 9))]
    rows = np.zeros((VH, 3), np.float32)
    for yy in range(VH):
        t = yy / (VH - 1)
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]; t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                fr = (t - t0) / (t1 - t0)
                rows[yy] = [c0[k] + (c1[k] - c0[k]) * fr for k in range(3)]; break
    return np.repeat(rows[:, None, :], VW, axis=1).astype(np.uint8)


def make_vignette(VW, VH):
    vig = Image.new("L", (VW, VH), 0); vd = ImageDraw.Draw(vig)
    for r in range(0, 100, 2):
        a = int((r / 100) ** 2 * 155)
        vd.ellipse([-VW * r / 100, -VH * r / 100, VW * (1 + r / 100), VH * (1 + r / 100)], outline=a)
    return vig.filter(ImageFilter.GaussianBlur(45))
def _vig_layer(vig):
    dark = Image.new("RGBA", vig.size, (0, 0, 0, 0)); dark.putalpha(vig); return dark


def render_frame(track, st, skidL, skidR, VW, VH, scale, bg_base, vig, lead=70.0):
    cl = track["cl"]; tang = track["tang"]; n = track["n"]; halfW = track["halfW"]; orbs = track["orbs"]
    f = st.get("f", 0)
    camX = st["x"] - VW * 0.5 / scale + math.cos(st["vdir"]) * lead
    camY = st["y"] - VH * 0.5 / scale + math.sin(st["vdir"]) * lead
    def S(wx, wy): return ((wx - camX) * scale, (wy - camY) * scale)

    img = Image.fromarray(bg_base.copy())
    dr = ImageDraw.Draw(img, "RGBA")

    # luces lejanas
    ox = camX * 0.3; oy = camY * 0.3
    for i in range(54):
        gx = ((i * 167.3 - ox) % (VW + 80) + VW + 80) % (VW + 80) - 40
        gy = ((i * 113.7 - oy) % (VH + 80) + VH + 80) % (VH + 80) - 40
        c = (255, 207, 92) if i % 5 == 0 else (176, 120, 255) if i % 3 == 0 else (90, 150, 255)
        dr.ellipse([gx - 1.7, gy - 1.7, gx + 1.7, gy + 1.7], fill=c + (80,))

    # rejilla de suelo
    g = 128 * scale
    gx0 = (math.floor((camX - 40) / 128) * 128 - camX) * scale
    x = gx0
    while x < VW:
        dr.line([(x, 0), (x, VH)], fill=(48, 86, 150, 26), width=1); x += g
    gy0 = (math.floor((camY - 40) / 128) * 128 - camY) * scale
    yv = gy0
    while yv < VH:
        dr.line([(0, yv), (VW, yv)], fill=(48, 86, 150, 26), width=1); yv += g

    # tejados
    cs = 240
    x0 = int((camX - 160) // cs); x1 = int((camX + VW / scale + 160) // cs)
    y0 = int((camY - 160) // cs); y1 = int((camY + VH / scale + 160) // cs)
    edges = [(54, 224, 160), (176, 120, 255), (255, 207, 92), (92, 150, 255)]
    for gx in range(x0, x1 + 1):
        for gy in range(y0, y1 + 1):
            if hash2(gx, gy) < 0.34: continue
            bx = gx * cs + 22 + hash2(gx + 9, gy) * 64; by = gy * cs + 22 + hash2(gx, gy + 9) * 64
            bw = 86 + hash2(gx + 3, gy + 7) * 116; bh = 86 + hash2(gx + 7, gy + 3) * 116
            sx, sy = S(bx, by); sx2, sy2 = S(bx + bw, by + bh)
            if sx2 < -20 or sx > VW + 20 or sy2 < -20 or sy > VH + 20: continue
            dr.rectangle([sx, sy, sx2, sy2], fill=(15, 22, 48, 255))
            ec = edges[(gx * 7 + gy * 13) & 3]
            dr.rectangle([sx, sy, sx2, sy2], outline=ec + (86,), width=2)
            wx = bx + 10
            while wx < bx + bw - 8:
                wy = by + 10
                while wy < bh + by - 8:
                    if hash2(round(wx) * 3 + 1, round(wy) * 5 + 2) > 0.74:
                        wsx, wsy = S(wx, wy)
                        dr.rectangle([wsx, wsy, wsx + 5 * scale, wsy + 5 * scale], fill=ec + (140,))
                    wy += 18
                wx += 18

    # marcas de derrape (debajo de la pista, como en el juego)
    lo = max(0, st["pi"] - 170); hi = min(n - 1, st["pi"] + 340)
    for arr in (skidL[:st["skidN"]], skidR[:st["skidN"]]):
        run = []
        for p in arr:
            if p is None:
                if len(run) >= 2: dr.line(run, fill=(6, 7, 12, 130), width=max(2, int(5.5 * scale)), joint="curve")
                run = []
            else:
                run.append(S(p[0], p[1]))
        if len(run) >= 2: dr.line(run, fill=(6, 7, 12, 130), width=max(2, int(5.5 * scale)), joint="curve")

    # pista
    pts = [S(cl[i][0], cl[i][1]) for i in range(lo, hi + 1)]
    if len(pts) >= 2:
        dr.line(pts, fill=(54, 224, 160, 22), width=max(2, int(halfW * 2 * scale + 52 * scale)), joint="curve")
        dr.line(pts, fill=(12, 19, 34, 255), width=max(2, int(halfW * 2 * scale + 8 * scale)), joint="curve")
        dr.line(pts, fill=(23, 29, 46, 255), width=max(2, int(halfW * 2 * scale)), joint="curve")
        # bordes neón + luces que fluyen
        eL = []; eR = []
        for i in range(lo, hi + 1):
            a = tang[i]; nx = math.cos(a + math.pi / 2); ny = math.sin(a + math.pi / 2)
            eL.append(S(cl[i][0] + nx * halfW, cl[i][1] + ny * halfW))
            eR.append(S(cl[i][0] - nx * halfW, cl[i][1] - ny * halfW))
        for e in (eL, eR):
            dr.line(e, fill=(54, 224, 160, 120), width=max(2, int(9 * scale)), joint="curve")
            dr.line(e, fill=(130, 255, 210, 235), width=max(1, int(3 * scale)), joint="curve")
        period = 11; ph = (f >> 1) % period
        for e in (eL, eR):
            for j in range(ph, len(e), period):
                p = e[j]; r = 3.2 * scale
                dr.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=(255, 255, 255, 220))
        # línea central
        for i in range(lo, hi, 1):
            if (i // 3) % 2 == 0:
                a = S(cl[i][0], cl[i][1]); b = S(cl[i + 1][0], cl[i + 1][1])
                dr.line([a, b], fill=(255, 207, 92, 110), width=max(1, int(3.5 * scale)))

    # orbes
    for o in orbs:
        if o["cf"] <= f: continue
        sx, sy = S(o["x"], o["y"])
        if sx < -30 or sx > VW + 30 or sy < -30 or sy > VH + 30: continue
        pulse = 0.6 + 0.4 * math.sin(f * 0.13 + o["i"]); r = 17 * scale
        dr.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 214, 120, int((0.4 + pulse * 0.3) * 255)))
        rr = (4 + pulse * 1.6) * scale
        dr.ellipse([sx - rr, sy - rr, sx + rr, sy + rr], fill=(255, 242, 205, 235))

    # humo
    for s in st["smoke"]:
        sx, sy = S(s[0], s[1]); r = s[4] * scale
        dr.ellipse([sx - r, sy - r, sx + r, sy + r], fill=tuple(int(c) for c in s[8]) + (int(max(0, s[6]) * 0.5 * 255),))
    # embers
    for e in st["embers"]:
        sx, sy = S(e[0], e[1]); r = e[4] * (0.4 + e[5] * 0.8) * scale
        dr.ellipse([sx - r, sy - r, sx + r, sy + r], fill=tuple(e[7]) + (int(max(0, e[5]) * 255),))
    # estela
    tr = st["trail"]
    for i, (tx, ty) in enumerate(tr):
        t = i / max(1, len(tr)); sx, sy = S(tx, ty); r = CARR * scale * t * 0.85
        if r > 0.6: dr.ellipse([sx - r, sy - r, sx + r, sy + r], fill=SKIN + (int(60 * t),))
    # chispas (combo / orbes)
    for s in st["sparks"]:
        sx, sy = S(s[0], s[1]); r = (2 + s[4] * 2) * scale
        dr.ellipse([sx - r, sy - r, sx + r, sy + r], fill=tuple(s[5]) + (int(max(0, s[4]) * 255),))
    # coche
    draw_car(dr, S(st["x"], st["y"]), st["dir"], scale, st["boost"], st["combo"], f)

    img = Image.alpha_composite(img.convert("RGBA"), _vig_layer(vig)).convert("RGB")
    # bloom (downscale → blur → add)
    small = img.resize((max(1, VW // 3), max(1, VH // 3)), RS).filter(ImageFilter.GaussianBlur(2)).resize((VW, VH), RS)
    img = ImageChops.add(img, small.point(lambda p: int(p * 0.6)))
    return img


def draw_car(dr, center, ang, scale, boost, combo, f):
    sx, sy = center; L = 36 * scale; Wd = 21 * scale
    ca, sa = math.cos(ang), math.sin(ang)
    def R(lx, ly): return (sx + lx * ca - ly * sa, sy + lx * sa + ly * ca)
    # bajos iluminados
    ur = (24 + boost * 26) * scale
    uc = (124, 217, 255) if boost > 0.6 else SKIN
    dr.ellipse([sx - ur, sy - ur, sx + ur, sy + ur], fill=uc + (70,))
    # llama de escape
    if boost > 0.25 or combo >= 3:
        fl = (12 + boost * 30 + (8 if combo >= 3 else 0)) * scale
        fw = (6.5 + math.sin(f * 0.7) * 2) * scale
        col = (160, 225, 255) if boost > 0.6 else (255, 210, 130)
        dr.polygon([R(-L / 2 + 2 * scale, -fw), (sx - ca * (L / 2 + fl), sy - sa * (L / 2 + fl)), R(-L / 2 + 2 * scale, fw)],
                   fill=col + (180,))
    # faros
    dr.polygon([R(16 * scale, -6 * scale), R(70 * scale, -28 * scale), R(70 * scale, 28 * scale), R(16 * scale, 6 * scale)],
               fill=(255, 245, 200, 45))
    # carrocería
    dr.polygon([R(-L / 2, -Wd / 2), R(L / 2, -Wd / 2), R(L / 2, Wd / 2), R(-L / 2, Wd / 2)], fill=(28, 36, 64, 255))
    dr.line([R(-L / 2 + 5 * scale, 0), R(L / 2 - 5 * scale, 0)], fill=SKIN + (255,), width=max(2, int(6 * scale)))
    dr.polygon([R(3 * scale, -Wd / 2 + 4 * scale), R(13 * scale, -Wd / 2 + 4 * scale), R(13 * scale, Wd / 2 - 4 * scale), R(3 * scale, Wd / 2 - 4 * scale)],
               fill=(150, 220, 255, 160))
    mx, my = R(L / 2 - 4 * scale, 0); rr = 3 * scale
    dr.ellipse([mx - rr, my - rr, mx + rr, my + rr], fill=SKIN_G + (255,))
    for off in (-Wd / 2 + 4 * scale, Wd / 2 - 4 * scale):
        tx, ty = R(-L / 2 + 2 * scale, off); dr.ellipse([tx - 2 * scale, ty - 2 * scale, tx + 2 * scale, ty + 2 * scale], fill=DANGER + (255,))


def render(orientation):
    if orientation == "land":
        VW, VH = 1920, 1080; out = os.path.join(ROOT, "preview_landscape_1920x1080.mp4")
    else:
        VW, VH = 1080, 1620; out = os.path.join(ROOT, "preview_portrait_1080x1620.mp4")
    scale = VH / REFH
    track = build_track(seed=7)
    frames, skidL, skidR = simulate(track, NF)
    for i, st in enumerate(frames): st["f"] = i
    bg = build_bg(VW, VH); vig = make_vignette(VW, VH)
    import imageio
    writer = imageio.get_writer(out, fps=FPS, codec="libx264", quality=7,
                                macro_block_size=None, pixelformat="yuv420p")
    for st in frames:
        writer.append_data(np.asarray(render_frame(track, st, skidL, skidR, VW, VH, scale, bg, vig)))
    writer.close()
    print("OK", out, os.path.getsize(out) // 1024, "KB")


if __name__ == "__main__":
    render("land")
    render("port")
