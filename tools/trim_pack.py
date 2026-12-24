"""puts the four renders of trim.py together. usage: python trim_pack.py dir assets_dir"""
import os, sys, cv2, numpy as np
from PIL import Image
D, A = sys.argv[1:3]
rd = lambda n: cv2.imread(f'{D}/_{n}.png', cv2.IMREAD_UNCHANGED)[..., ::-1].astype('f8') / 65535
c, n, a, l = rd('col'), rd('nrm'), rd('ao')[..., :1], rd('lit')[..., :1]
a = np.clip(a, 0, 1); c = c * (.30 + .70 * a ** 1.2)                                   # what lies deep between the boards stays dark in any light
s = np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - .055)
Image.fromarray((np.clip(s, 0, 1) * 255 + .5).astype('u1')).save(f'{A}/trim_c.webp', quality=88, method=6)
m = n * 2 - 1; m[..., :2] /= np.maximum(np.linalg.norm(m, axis=-1, keepdims=True), 1e-6); o = np.concatenate([np.clip(m[..., :2], -1, 1) * .5 + .5, np.clip(l, 0, 1)], -1)
Image.fromarray((o * 255 + .5).astype('u1')).save(f'{A}/trim_n.webp', quality=90, method=6)
print([(f, os.path.getsize(f'{A}/{f}') // 1024) for f in ('trim_c.webp', 'trim_n.webp')])
