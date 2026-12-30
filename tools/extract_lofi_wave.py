from PIL import Image
from collections import deque

src_path = '/home/antigravity/upload/ed55ed12-261c-4ebe-b8dc-465ffcb43e12/448157277_1798518156613873.jpg'
out_path = '/home/antigravity/lofi-summit/assets/lofi-wave.png'
preview_path = '/home/antigravity/lofi-summit/tools/wave-preview.png'

src = Image.open(src_path).convert('RGB')
# Exact inner bounds of the 6 panels (strictly excluding dividers x=50..55, 366..371, 681..686, 997..1002, 1313..1317, 1628..1633, 1944..1949)
panels = [(60, 362), (376, 677), (691, 992), (1007, 1308), (1322, 1624), (1638, 1940)]
y0, y1 = 338, 780

def is_lofi_interior(r, g, b):
    if r > 195 and g > 200 and b > 205:
        return True
    if (b - r) >= 48 and b >= 95:
        return True
    if (r + g + b) >= 415 and b >= r:
        return True
    if r > b + 20 and r > 85 and g < 110:
        return True
    return False

def is_dark_outline(r, g, b):
    lum = 0.299*r + 0.587*g + 0.114*b
    return lum < 40 and b >= r - 2

def extract_panel(x_start, x_end):
    crop = src.crop((x_start, y0, x_end, y1))
    cw, ch = crop.size
    px = crop.load()

    fg = [[False]*cw for _ in range(ch)]
    for y in range(ch):
        if y > 426:
            continue
        for x in range(cw):
            r, g, b = px[x, y]
            if is_lofi_interior(r, g, b):
                fg[y][x] = True

    visited = [[False]*cw for _ in range(ch)]
    keep = [[False]*cw for _ in range(ch)]
    for y in range(ch):
        for x in range(cw):
            if fg[y][x] and not visited[y][x]:
                q = deque([(x, y)])
                visited[y][x] = True
                comp = [(x, y)]
                while q:
                    cx, cy = q.popleft()
                    for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                        nx, ny = cx+dx, cy+dy
                        if 0 <= nx < cw and 0 <= ny < ch and fg[ny][nx] and not visited[ny][nx]:
                            visited[ny][nx] = True
                            q.append((nx, ny))
                            comp.append((nx, ny))
                # Reject very thin vertical divider lines
                xs_c = [p[0] for p in comp]
                if len(comp) >= 180 and (max(xs_c) - min(xs_c)) > 12:
                    for cx, cy in comp:
                        keep[cy][cx] = True

    outline_mask = [[keep[y][x] for x in range(cw)] for y in range(ch)]
    q = deque()
    dist = [[999]*cw for _ in range(ch)]
    for y in range(ch):
        for x in range(cw):
            if keep[y][x]:
                q.append((x, y))
                dist[y][x] = 0
    while q:
        cx, cy = q.popleft()
        d = dist[cy][cx]
        if d >= 9:
            continue
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,1),(1,-1),(-1,-1)):
            nx, ny = cx+dx, cy+dy
            if 0 <= nx < cw and 0 <= ny < ch and dist[ny][nx] > d + 1:
                r, g, b = px[nx, ny]
                if is_dark_outline(r, g, b) or (d <= 2 and (b - r) >= 28 and r < 140):
                    dist[ny][nx] = d + 1
                    outline_mask[ny][nx] = True
                    q.append((nx, ny))

    minx, miny, maxx, maxy = cw, ch, 0, 0
    for y in range(ch):
        for x in range(cw):
            if outline_mask[y][x]:
                if x < minx: minx = x
                if y < miny: miny = y
                if x > maxx: maxx = x
                if y > maxy: maxy = y

    out = Image.new('RGBA', (maxx - minx + 1, maxy - miny + 1), (0, 0, 0, 0))
    opx = out.load()
    for y in range(miny, maxy + 1):
        for x in range(minx, maxx + 1):
            if outline_mask[y][x]:
                r, g, b = px[x, y]
                opx[x - minx, y - miny] = (r, g, b, 255)
    return out

raw_frames = [extract_panel(a, b) for a, b in panels]
print('Raw extracted sizes:', [im.size for im in raw_frames])
# Frame 0 height ~350 matches walk frame 0 height 58
scale = 57.5 / max(im.size[1] for im in raw_frames)

sheet = Image.new('RGBA', (64 * 6, 64), (0, 0, 0, 0))
for i, raw in enumerate(raw_frames):
    nw = max(1, round(raw.size[0] * scale))
    nh = max(1, round(raw.size[1] * scale))
    resized = raw.resize((nw, nh), Image.Resampling.NEAREST)
    ox = i * 64 + max(0, min(64 - nw, 31 - nw // 2))
    oy = 63 - nh
    sheet.paste(resized, (ox, oy), resized)

sheet.save(out_path)
print('Saved:', out_path, sheet.size)

walk = Image.open('/home/antigravity/lofi-summit/assets/lofi-walk.png').convert('RGBA')
prev = Image.new('RGBA', (64*6*3, 64*2*3), (28, 42, 60, 255))
for x in range(prev.width):
    for y in range(prev.height):
        if y >= 64*3:
            c = (218, 212, 198, 255) if ((x//12)+(y//12))%2==0 else (200, 194, 180, 255)
        else:
            c = (32, 46, 66, 255) if ((x//12)+(y//12))%2==0 else (24, 36, 52, 255)
        prev.putpixel((x, y), c)
prev.alpha_composite(walk.resize((64*6*3, 64*3), Image.Resampling.NEAREST), (0, 0))
prev.alpha_composite(sheet.resize((64*6*3, 64*3), Image.Resampling.NEAREST), (0, 64*3))
prev.save(preview_path)
