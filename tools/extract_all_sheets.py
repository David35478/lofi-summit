from PIL import Image
from collections import deque
import os, math

ART = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/07d30b62-9e84-4d9a-831e-7f30e25827a0'
OUT_DIR = '/home/antigravity/lofi-summit/assets'

SHEETS = [
    ('lofi-attack', 'lofi_sheet_attack_1798553351908.jpg', 58),
    ('lofi-shield', 'lofi_sheet_shield_1798553352444.jpg', 56),
    ('lofi-hurt',   'lofi_sheet_hurt_1798553420942.jpg',   56),
    ('lofi-pickup', 'lofi_sheet_pickup_1798553350000.jpg', 58),
    ('pip-walk',    'char_pip_walk_1798553423490.jpg',     48),
    ('kael-walk',   'char_kael_walk_1798553423760.jpg',    48),
    ('mina-walk',   'char_mina_walk_1798553420195.jpg',    48),
]

def color_dist(a, b):
    return math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2)

def extract_sheet(name, filename, target_h):
    path = os.path.join(ART, filename)
    im = Image.open(path).convert('RGB')
    w, h = im.size
    px = im.load()

    # Sample exact flat background color from top corners
    samples = [px[10, 10], px[w-11, 10], px[10, h-11], px[w-11, h-11], px[w//2, 10]]
    bg = (
        round(sum(c[0] for c in samples)/len(samples)),
        round(sum(c[1] for c in samples)/len(samples)),
        round(sum(c[2] for c in samples)/len(samples)),
    )

    # Flood-fill from image border with forgiving distance to remove solid slate bg cleanly
    # (Preserves dark navy character outlines which are ~rgb(15,24,42), dist >= 22 from bg ~(40,57,73)!)
    bg_mask = [[False]*w for _ in range(h)]
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h-1))
        bg_mask[0][x] = True; bg_mask[h-1][x] = True
    for y in range(1, h-1):
        q.append((0, y)); q.append((w-1, y))
        bg_mask[y][0] = True; bg_mask[y][w-1] = True

    tol = 16.5
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
            nx, ny = cx+dx, cy+dy
            if 0 <= nx < w and 0 <= ny < h and not bg_mask[ny][nx]:
                if color_dist(px[nx, ny], bg) <= tol:
                    bg_mask[ny][nx] = True
                    q.append((nx, ny))

    # Also knock out enclosed background pockets inside arms/legs (exact match tol=10)
    for y in range(h):
        for x in range(w):
            if not bg_mask[y][x] and color_dist(px[x, y], bg) <= 10.5:
                bg_mask[y][x] = True

    # Find 6 horizontal sprite segments by column density
    col_has = [any(not bg_mask[y][x] for y in range(h)) for x in range(w)]
    segs = []
    in_seg = False
    start = 0
    for x in range(w):
        if col_has[x] and not in_seg:
            in_seg = True; start = x
        elif not col_has[x] and in_seg:
            if x - start >= 24:
                segs.append((start, x))
            in_seg = False
    if in_seg and w - start >= 24:
        segs.append((start, w))

    # If tiny sparkle detached on Kael, merge segments closer than 12px
    merged = []
    for s in segs:
        if merged and s[0] - merged[-1][1] < 16:
            merged[-1] = (merged[-1][0], s[1])
        else:
            merged.append(s)
    # Keep 6 largest segments by width (or split evenly if merged != 6)
    if len(merged) > 6:
        # Merge smallest sparkle segments into nearest neighbor
        while len(merged) > 6:
            widths = [b - a for a, b in merged]
            idx = widths.index(min(widths))
            if idx == 0:
                merged[1] = (merged[0][0], merged[1][1])
            elif idx == len(merged) - 1:
                merged[-2] = (merged[-2][0], merged[-1][1])
            else:
                dl = merged[idx][0] - merged[idx-1][1]
                dr = merged[idx+1][0] - merged[idx][1]
                if dl <= dr:
                    merged[idx-1] = (merged[idx-1][0], merged[idx][1])
                else:
                    merged[idx+1] = (merged[idx][0], merged[idx+1][1])
            merged.pop(idx)
    if len(merged) != 6:
        print(f'  WARN {name}: found {len(merged)} segs, falling back to equal 6 split')
        step = w / 6
        merged = [(int(i*step), int((i+1)*step)) for i in range(6)]

    # Measure vertical bounds per segment + global ground baseline
    boxes = []
    for x0, x1 in merged:
        miny, maxy = h, 0
        minx, maxx = x1, x0
        for y in range(h):
            for x in range(x0, x1):
                if not bg_mask[y][x]:
                    if y < miny: miny = y
                    if y > maxy: maxy = y
                    if x < minx: minx = x
                    if x > maxx: maxx = x
        boxes.append((minx, miny, maxx+1, maxy+1))

    # Ground line = 95th percentile max_y (so jumping frames keep their height above ground!)
    max_ys = sorted(b[3] for b in boxes)
    ground_y = max_ys[-1]
    min_top = min(b[1] for b in boxes)
    global_h = max(1, ground_y - min_top)
    max_frame_w = max(b[2] - b[0] for b in boxes)

    # Fit comfortably in 64x64 cell respecting both height and width
    scale = min(target_h / global_h, 60 / max_frame_w)

    sheet = Image.new('RGBA', (64 * 6, 64), (0, 0, 0, 0))
    for i, (x0, y0, x1, y1) in enumerate(boxes):
        fw, fh = x1 - x0, y1 - y0
        frame_rgba = Image.new('RGBA', (fw, fh), (0, 0, 0, 0))
        fpx = frame_rgba.load()
        for y in range(y0, y1):
            for x in range(x0, x1):
                if not bg_mask[y][x]:
                    r, g, b = px[x, y]
                    # Subtle despill: remove faint slate halo right next to background edge
                    is_edge = any(
                        0 <= x+dx < w and 0 <= y+dy < h and bg_mask[y+dy][x+dx]
                        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))
                    )
                    if is_edge and color_dist((r, g, b), bg) < 28:
                        continue
                    fpx[x - x0, y - y0] = (r, g, b, 255)
        nw = max(1, round(fw * scale))
        nh = max(1, round(fh * scale))
        resized = frame_rgba.resize((nw, nh), Image.Resampling.NEAREST)
        # Preserve jump elevation relative to shared ground_y!
        dist_above_ground = round((ground_y - y1) * scale)
        ox = i * 64 + max(0, min(64 - nw, 32 - nw // 2))
        oy = max(0, 62 - nh - dist_above_ground)
        sheet.paste(resized, (ox, oy), resized)

    out_path = os.path.join(OUT_DIR, f'{name}.png')
    sheet.save(out_path)
    print(f'Saved {name}.png (bg={bg}, segs={len(merged)}, scale={scale:.3f})')
    return sheet

sheets = []
for name, fn, th in SHEETS:
    sheets.append((name, extract_sheet(name, fn, th)))

# Save unified contact preview (2x scale, alternating dark navy / light sand rows to spot halos!)
pw, ph = 64*6*2, 64*len(sheets)*2
prev = Image.new('RGBA', (pw, ph), (28, 42, 58, 255))
for idx, (name, sh) in enumerate(sheets):
    y0 = idx * 64 * 2
    bg1 = (32, 46, 66, 255) if idx % 2 == 0 else (216, 210, 196, 255)
    bg2 = (24, 36, 52, 255) if idx % 2 == 0 else (200, 194, 180, 255)
    for y in range(y0, y0 + 128):
        for x in range(pw):
            prev.putpixel((x, y), bg1 if ((x//12)+(y//12))%2==0 else bg2)
    prev.alpha_composite(sh.resize((pw, 128), Image.Resampling.NEAREST), (0, y0))
prev_path = '/home/antigravity/lofi-summit/tools/all-sprites-preview.png'
prev.save(prev_path)
print('Saved preview:', prev_path)
