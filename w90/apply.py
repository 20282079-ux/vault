import base64, gzip, hashlib, pathlib, re, sys

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
parts = []
for i in range(5):
    raw = (src / f'b{i}').read_bytes()
    txt = raw.decode('latin-1')
    # a part stored as text is base64; one the API decoded on the way in is binary
    if re.search(r'[^A-Za-z0-9+/=\s]', txt):
        s = base64.b64encode(raw).decode()
    else:
        s = re.sub(r'\s+', '', txt)
    parts.append(s)
want = None
for line in (src / 'fix').read_text().splitlines():
    f = line.split()
    if not f:
        continue
    if f[0] == 'sub':
        i, pos, ch = int(f[1]), int(f[2]), f[3]
        parts[i] = parts[i][:pos] + ch + parts[i][pos + 1:]
    elif f[0] == 'ins':
        i, pos, ch = int(f[1]), int(f[2]), f[3]
        parts[i] = parts[i][:pos] + ch + parts[i][pos:]
    elif f[0] == 'sha':
        want = f[1]
b64 = ''.join(parts)
assert len(b64) % 4 == 0, f'base64 length {len(b64)} is not a multiple of 4'
patch = gzip.decompress(base64.b64decode(b64))
got = hashlib.sha256(patch).hexdigest()
print(f'patch {len(patch)} bytes, sha256 {got}')
if want and got != want:
    sys.exit(f'SHA MISMATCH: want {want}')
out.write_bytes(patch)
print('OK')
