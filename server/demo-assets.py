import math
import os
import struct
import sys
import wave
import zlib

out_dir = sys.argv[1]


def write_png(path, width, height, rgb_fn):
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            r, g, b = rgb_fn(x, y, width, height)
            raw.extend(
                (
                    max(0, min(255, int(r))),
                    max(0, min(255, int(g))),
                    max(0, min(255, int(b))),
                )
            )

    def chunk(tag, data):
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 6)
    with open(path, "wb") as f:
        f.write(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", idat)
            + chunk(b"IEND", b"")
        )


# Image 1: Warm sunlit linen + terracotta ceramic shadows
def img_warm(x, y, w, h):
    nx, ny = x / w, y / h
    grain = ((math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1.0 - 0.5) * 9
    # base warm cream gradient
    r = 244 - ny * 20 - nx * 10 + grain
    g = 236 - ny * 26 - nx * 12 + grain
    b = 223 - ny * 32 - nx * 16 + grain
    # soft terracotta arch
    dx, dy = (nx - 0.52) / 0.30, (ny - 0.58) / 0.36
    if (dx * dx + dy * dy < 1.0 and ny < 0.78) or (
        abs(nx - 0.52) < 0.30 and 0.58 <= ny < 0.88
    ):
        shade = max(0.0, min(1.0, (nx - 0.22) / 0.6))
        r = 204 - shade * 42 + grain
        g = 112 - shade * 30 + grain
        b = 82 - shade * 24 + grain
    # deep espresso ceramic bowl band
    if 0.68 < ny < 0.74 and 0.20 < nx < 0.82:
        r, g, b = 46 + grain * 0.5, 39 + grain * 0.5, 36 + grain * 0.5
    # warm sunlit highlight circle
    hx, hy = (nx - 0.33) / 0.14, (ny - 0.30) / 0.14
    dist = math.sqrt(hx * hx + hy * hy)
    if dist < 1.0:
        blend = (1.0 - dist) * 0.55
        r = r * (1 - blend) + 255 * blend
        g = g * (1 - blend) + 245 * blend
        b = b * (1 - blend) + 225 * blend
    return (r, g, b)


# Image 2: Crisp Swiss Studio Grid + Cobalt Accent
def img_swiss(x, y, w, h):
    nx, ny = x / w, y / h
    r, g, b = 247, 247, 245
    # fine hairlines
    if x % 64 == 0 or y % 64 == 0:
        r, g, b = 224, 224, 220
    # deep ink card
    if 0.10 < nx < 0.62 and 0.14 < ny < 0.56:
        r, g, b = 22, 24, 28
        if 0.15 < nx < 0.44 and 0.22 < ny < 0.28:
            r, g, b = 247, 247, 245
        if 0.15 < nx < 0.54 and 0.34 < ny < 0.37:
            r, g, b = 152, 158, 168
    # electric cobalt accent block
    if 0.48 < nx < 0.88 and 0.46 < ny < 0.84:
        r, g, b = 36, 92, 245
        cx, cy = (nx - 0.68) / 0.11, (ny - 0.65) / 0.11
        if cx * cx + cy * cy < 1.0:
            r, g, b = 245, 248, 255
    # sage micro tag
    if 0.10 < nx < 0.38 and 0.68 < ny < 0.80:
        r, g, b = 216, 232, 220
    return (r, g, b)


# Image 3: Nocturnal Moss & Amber Glow
def img_nocturne(x, y, w, h):
    nx, ny = x / w, y / h
    grain = ((math.sin(x * 9.13 + y * 51.7) * 29311.2) % 1.0 - 0.5) * 8
    r = 18 + ny * 12 + grain
    g = 28 + ny * 18 + grain
    b = 24 + ny * 12 + grain
    # amber radial glow
    gx, gy = (nx - 0.58) / 0.42, (ny - 0.44) / 0.42
    d = math.sqrt(gx * gx + gy * gy)
    if d < 1.0:
        fall = (1.0 - d) ** 2.2
        r += 225 * fall
        g += 148 * fall
        b += 54 * fall
    # soft frosted glass card overlay
    if 0.14 < nx < 0.72 and 0.52 < ny < 0.86:
        r = r * 0.72 + 255 * 0.14
        g = g * 0.72 + 250 * 0.14
        b = b * 0.72 + 235 * 0.12
        if (
            abs(nx - 0.14) < 0.004
            or abs(nx - 0.72) < 0.004
            or abs(ny - 0.52) < 0.004
            or abs(ny - 0.86) < 0.004
        ):
            r, g, b = 232, 205, 160
    return (r, g, b)


write_png(os.path.join(out_dir, "demo-warm-terracotta.png"), 420, 520, img_warm)
write_png(os.path.join(out_dir, "demo-swiss-grid.png"), 480, 380, img_swiss)
write_png(os.path.join(out_dir, "demo-nocturne-amber.png"), 440, 480, img_nocturne)

# Audio 1: Crisp Tactile Wood Click (0.35s)
sr = 44100


def write_wav(path, samples):
    with wave.open(path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for s in samples:
            v = max(-1.0, min(1.0, s))
            frames.extend(struct.pack("<h", int(v * 32767)))
        wf.writeframes(bytes(frames))


click_samples = []
for i in range(int(sr * 0.42)):
    t = i / sr
    # double woody tap
    s1 = math.exp(-t * 48) * (
        0.7 * math.sin(2 * math.pi * (680 + 420 * math.exp(-t * 80)) * t)
        + 0.3 * math.sin(2 * math.pi * 1420 * t)
    )
    t2 = t - 0.14
    s2 = 0.0
    if t2 > 0:
        s2 = (
            0.55
            * math.exp(-t2 * 56)
            * math.sin(2 * math.pi * (920 + 260 * math.exp(-t2 * 90)) * t2)
        )
    click_samples.append((s1 + s2) * 0.85)
write_wav(os.path.join(out_dir, "demo-tactile-wood-click.wav"), click_samples)

# Audio 2: Warm Glass Chime Pad (2.4s)
chime_samples = []
freqs = [329.63, 415.30, 493.88, 659.25]
for i in range(int(sr * 2.4)):
    t = i / sr
    env = min(1.0, t / 0.06) * math.exp(-t * 1.45)
    val = 0.0
    for idx, f in enumerate(freqs):
        stagger = max(0.0, t - idx * 0.045)
        if stagger > 0:
            val += (
                (0.28 / (idx * 0.25 + 1))
                * math.sin(2 * math.pi * f * stagger)
                * math.exp(-stagger * (1.1 + idx * 0.2))
            )
    chime_samples.append(val * env * 1.4)
write_wav(os.path.join(out_dir, "demo-warm-chime.wav"), chime_samples)
