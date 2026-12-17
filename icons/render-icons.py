"""업권현황 앱 아이콘 렌더러 (Pillow, 2048px 슈퍼샘플 → 512/192/180 다운스케일).

- 배경: 대시보드 팔레트(--navy #12264e / --navy-2 #1c3d7a) 3-stop 그라디언트 + 좌상단 글로우
- 모티프: 상승 막대 3개(흰색 2 + teal 1) + 기준선 = 금융/차트 느낌
- 콘텐츠는 Android maskable 안전 영역(중앙 80% 원) 안에 들어오도록 93%로 축소 배치
"""
import numpy as np
from PIL import Image, ImageDraw

S = 2048          # 슈퍼샘플 캔버스
K = S / 1024      # 1024 기준 좌표 → 캔버스 배율
CONTENT_SCALE = 0.93


def sc(*v):
    return [x * K for x in v]


def lerp(c1, c2, t):
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2))


# ---------- 배경: 135도 3-stop 그라디언트 + 좌상단 글로우 ----------
W = H = S
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
t = (xx / W * 0.55 + yy / H * 0.45)
t = np.clip((t - 0.055) / 0.89, 0, 1)

stops = [(0.0, (0x1f, 0x45, 0x85)), (0.5, (0x16, 0x2f, 0x61)), (1.0, (0x0c, 0x1c, 0x3e))]
arr = np.zeros((H, W, 3), dtype=np.float32)
for i in range(len(stops) - 1):
    p0, c0 = stops[i]
    p1, c1 = stops[i + 1]
    m = (t >= p0) & (t <= p1)
    f = np.zeros_like(t)
    f[m] = (t[m] - p0) / (p1 - p0)
    for ch in range(3):
        arr[..., ch][m] = c0[ch] + (c1[ch] - c0[ch]) * f[m]

# 글로우 (cx 0.32, cy 0.10, r 0.85)
dist = np.sqrt((xx / W - 0.32) ** 2 + (yy / H - 0.10) ** 2) / 0.85
glow = np.clip(1 - dist, 0, 1) ** 2.0 * 0.45
for ch, c in enumerate((0x4a, 0x7f, 0xdc)):
    arr[..., ch] = arr[..., ch] * (1 - glow) + c * glow

img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

# ---------- 콘텐츠 레이어(투명) ----------
content = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(content, "RGBA")

# 기준선
x0, y0, x1, y1 = sc(208, 792, 816, 806)
d.rounded_rectangle([x0, y0, x1, y1], radius=7 * K, fill=(255, 255, 255, 84))


def vgrad_bar(box, top_rgb, bot_rgb, alpha):
    bx0, by0, bx1, by1 = box
    w, h = int(round(bx1 - bx0)), int(round(by1 - by0))
    grad = np.zeros((h, w, 3), dtype=np.float32)
    for j in range(h):
        c = lerp(top_rgb, bot_rgb, j / max(h - 1, 1))  # 위가 top_rgb
        grad[j, :, :] = c
    bar = Image.fromarray(grad.astype(np.uint8), "RGB").convert("RGBA")
    bar.putalpha(alpha)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=44 * K, fill=255)
    content.paste(bar, (int(round(bx0)), int(round(by0))), mask)


# 상승 막대 3개
vgrad_bar(sc(248, 556, 376, 792), (0xff, 0xff, 0xff), (0xd9, 0xe4, 0xf7), 165)
vgrad_bar(sc(448, 440, 576, 792), (0xff, 0xff, 0xff), (0xd9, 0xe4, 0xf7), 224)
vgrad_bar(sc(648, 284, 776, 792), (0x4f, 0xe0, 0xd4), (0x0d, 0x7f, 0x86), 255)

# 콘텐츠를 93%로 축소해 중앙 배치 (maskable 안전 영역)
cw = int(round(S * CONTENT_SCALE))
content = content.resize((cw, cw), Image.LANCZOS)
off = (S - cw) // 2
img.paste(content, (off, off), content)

# ---------- 저장 ----------
master = img.resize((512, 512), Image.LANCZOS)
master.save("icons/icon-512.png", "PNG", optimize=True)
for size, path in ((192, "icons/icon-192.png"), (180, "icons/apple-touch-icon.png")):
    master.resize((size, size), Image.LANCZOS).save(path, "PNG", optimize=True)
    print("wrote", path, size)
print("wrote icons/icon-512.png 512")
