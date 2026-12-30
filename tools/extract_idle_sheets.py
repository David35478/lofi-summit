from PIL import Image
from collections import deque
import os, math

ART = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/07d30b62-9e84-4d9a-831e-7f30e25827a0'
OUT_DIR = '/home/antigravity/lofi-summit/assets'

SHEETS = [
    ('lofi-waterbend', 'lofi_sheet_waterbend_1798558766150.jpg', 56, 10),
    ('pip-idle',       'char_pip_idle_1798558772712.jpg',         44, 14),
    ('kael-idle',      'char_kael_idle_1798558771226.jpg',        46, 22),
    ('mina-idle',      'char_mina_idle_1798558781656.jpg',        46, 14),
]

def color_dist(a, b):
    return math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2)

def extract_sheet(name, filename, target_h, merge_gap):
    path = os.path.join(ART, filename)
    im = Image.open(path).convert('RGB')
    w, h = im.size
    px = im.load()

    # Sample flat background from corners & top edge
    samples = [px[10, 10], px[w-11, 10], px[10, h-11], px[w-11, h-11], px[w//2, 10], px[w//3, 10]]
    bg = (
        round(sum(c[0] for c in samples)/len(samples)),
        round(sum(c[1] for c in samples)/len(samples)),
        round(sum(c[2] for c in samples)/len(samples)),
    )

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

    # Remove enclosed flat slate pockets inside arms/water ring/legs
    for y in range(h):
        for x in range(w):
            if not bg_mask[y][x] and color_dist(px[x, y], bg) <= 10.5:
                bg_mask[y][x] = True

    # Find horizontal character segments (keeping water droplets/sparkles!)
    col_has = [any(not bg_mask[y][x] for y in range(h)) for x in range(w)]
    segs = []
    in_seg = False
    start = 0
    for x in range(w):
        if col_has[x] and not in_seg:
            in_seg = True; start = x
        elif not col_has[x] and in_seg:
            segs.append((start, x))
            in_seg = False
    if in_seg:
        segs.append((start, w))

    # Merge nearby droplets/sparkles within merge_gap px
    merged = []
    for s in segs:
        if merged and s[0] - merged[-1][1] <= merge_gap:
            merged[-1] = (merged[-1][0], s[1])
        else:
            merged.append(s)

    # Collapse any remaining tiny sparkle fragment into closest neighbor until 6 left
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
        print(f'  WARN {name}: got {len(merged)} segs, using equal 6 split')
        step = w / 6
        merged = [(int(i*step), int((i+1)*step)) for i in range(6)]

    # Compute boxes + character body X centroid (using opaque lower-half pixels so feet stay rock-steady!)
    boxes = []
    foot_centers = []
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
        # Center on the lowest 20% rows (feet!) so standing still NEVER jitters horizontally!
        foot_y0 = max(miny, maxy - max(10, round((maxy - miny) * 0.16)))
        fxs = [x for y in range(foot_y0, maxy+1) for x in range(minx, maxx+1) if not bg_mask[y][x]]
        fc = (min(fxs) + max(fxs)) / 2 if fxs else (minx + maxx) / 2
        foot_centers.append(fc)

    ground_y = max(b[3] for b in boxes)
    min_top = min(b[1] for b in boxes)
    global_h = max(1, ground_y - min_top)
    max_frame_w = max(b[2] - b[0] for b in boxes)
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
                    # Despill tiny dark-slate edge halo without touching cyan water glow!
                    is_edge = any(
                        0 <= x+dx < w and 0 <= y+dy < h and bg_mask[y+dy][x+dx]
                        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))
                    )
                    if is_edge and color_dist((r, g, b), bg) < 23 and (b - r) < 42:
                        continue
                    fpx[x - x0, y - y0] = (r, g, b, 255)
        nw = max(1, round(fw * scale))
        nh = max(1, round(fh * scale))
        resized = frame_rgba.resize((nw, nh), Image.Resampling.NEAREST)
        # Anchor strictly on feet center at x=32, feet bottom at y=62!
        fc_local = (foot_centers[i] - x0) * scale
        ox = i * 64 + max(0, min(64 - nw, round(32 - fc_local)))
        dist_above_ground = round((ground_y - y1) * scale)
        oy = max(0, 62 - nh - dist_above_ground)
        sheet.paste(resized, (ox, oy), resized)

    out_path = os.path.join(OUT_DIR, f'{name}.png')
    spx = sheet.load()
    for fi in range(6):
        bx0 = fi * 64
        vis = set()
        for yy in range(64):
            for xx in range(bx0, bx0 + 64):
                if spx[xx, yy][3] > 0 and (xx, yy) not in vis:
                    qq = deque([(xx, yy)]); vis.add((xx, yy)); comp = [(xx, yy)]
                    while qq:
                        cx, cy = qq.popleft()
                        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                            nx, ny = cx+dx, cy+dy
                            if bx0 <= nx < bx0+64 and 0 <= ny < 64 and spx[nx, ny][3] > 0 and (nx, ny) not in vis:
                                vis.add((nx, ny)); qq.append((nx, ny)); comp.append((nx, ny))
                    # Only strip specks touching the far cell border (from neighbor frame bleed)
                    touches_border = any(cx <= bx0 or cx >= bx0 + 63 for cx, cy in comp)
                    if len(comp) < 20 and touches_border:
                        for cx, cy in comp: spx[cx, cy] = (0, 0, 0, 0)
    sheet.save(out_path)
    print(f'Saved {name}.png (bg={bg}, segs={len(merged)}, scale={scale:.3f})')
    return sheet

sheets = [(n, extract_sheet(n, fn, th, gap)) for n, fn, th, gap in SHEETS]

# Preview on alternating dark/light checkerboard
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
prev.save('/home/antigravity/lofi-summit/tools/idle-sprites-preview.png')
print('Saved preview: tools/idle-sprites-preview.png')
