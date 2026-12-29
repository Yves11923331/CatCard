"""离线生成四款占卜桌共用的短绒平铺纹理。仅需 Pillow（支持 WebP）。"""
from math import cos, pi, sin
from pathlib import Path
from random import Random

from PIL import Image


def make_tile(size=384):
    rng = Random(360)

    def field(n):
        # 将噪声格平铺后再插值，中央裁片的四条边都有真实的周期邻域。
        grid = Image.frombytes('L', (n, n), bytes(rng.randrange(256) for _ in range(n * n)))
        repeat = Image.new('L', (3 * n, 3 * n))
        for u in range(3):
            for v in range(3):
                repeat.paste(grid, (n * u, n * v))
        return repeat.resize((3 * size, 3 * size), Image.Resampling.BICUBIC).crop(
            (size, size, 2 * size, 2 * size)).load()

    nap, tuft, dust = field(7), field(53), field(size)
    result = bytearray()
    for y in range(size):
        for x in range(size):
            # 同一簇绒毛大致同向。对底噪作短距离斜向取样，首尾使用模运算。
            angle = (0.45 + nap[x, y] / 510 + tuft[x, y] / 1600) * pi / 2
            dx, dy = cos(angle), sin(angle)
            strand = sum(weight * (dust[round(x + i*dx) % size, round(y + i*dy) % size] - 128)
                         for i, weight in [(-2, .11), (-1, .24), (0, .44), (1, .21), (2, .12)])
            value = 87 + strand + .17 * (tuft[x, y] - 128) + .08 * (nap[x, y] - 128)
            result.append(min(255, max(0, round(value))))
    return Image.frombytes('L', (size, size), bytes(result)).convert('RGB')


if __name__ == '__main__':
    output = Path(__file__).resolve().parents[1] / 'www/assets/velvet/nap.webp'
    output.parent.mkdir(parents=True, exist_ok=True)
    make_tile().save(output, quality=84, method=6)
    print(output, output.stat().st_size, 'bytes')
