/* 猫卡 · 自定义绒布。只在换图时加工一次，独立保存成品，不进入牌图库。 */
(function (global) {
  'use strict';
  const SIZE = 1024;
  const STORE = 'cloth', KEY = 'current';

  // 不同尺度共用同一种随机场：大块绒向、小簇起伏、单根短纤维。
  function noise(width, height) {
    const values = new Float32Array(width * height);
    for (let i = 0; i < values.length; i++) values[i] = Math.random() * 2 - 1;
    return values;
  }

  function field(step) {
    const stride = Math.ceil(SIZE / step) + 1;
    const grid = noise(stride, stride);
    return function (x, y) {
      const u = x / step, v = y / step;
      const col = Math.floor(u), row = Math.floor(v);
      const a = u - col, b = v - row, i = row * stride + col;
      const top = grid[i] * (1 - a) + grid[i + 1] * a;
      const bottom = grid[i + stride] * (1 - a) + grid[i + stride + 1] * a;
      return top * (1 - b) + bottom * b;
    };
  }

  function render(source) {
    if (!source || !source.width || source.width !== source.height) {
      throw new Error('桌布需要正方形裁剪图');
    }
    const out = document.createElement('canvas');
    out.width = out.height = SIZE;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建桌布画布');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(source, 0, 0, SIZE, SIZE);

    // 半分辨率的柔化层只混入一部分，保留线条、轮廓和原画颜色。
    const soft = document.createElement('canvas');
    soft.width = soft.height = SIZE / 2;
    soft.getContext('2d').drawImage(out, 0, 0, soft.width, soft.height);
    ctx.globalAlpha = 0.48;
    ctx.drawImage(soft, 0, 0, SIZE, SIZE);
    ctx.globalAlpha = 1;

    const image = ctx.getImageData(0, 0, SIZE, SIZE), pixels = image.data;
    const nap = field(72), tuft = field(8);
    // 沿局部绒向插值取 5 个样点，预留右、下边界，不重复贴小块纹理。
    const stride = SIZE + 5, fibers = noise(stride, stride);
    let p = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++, p += 4) {
        const lay = nap(x, y), cluster = tuft(x, y);
        const slope = 0.45 + lay * 0.35 + cluster * 0.1;
        let strand = 0;
        for (let k = 0; k < 5; k++) {
          const dx = k * slope, offset = Math.floor(dx);
          const i = (y + k) * stride + x + offset;
          strand += fibers[i] + (fibers[i + 1] - fibers[i]) * (dx - offset);
        }
        // 同一束光作用于三通道，略抬暗部并给高光留余量，避免彩色噪点。
        const light = 9 + lay * 12 + cluster * 9 + strand * 9;
        pixels[p] = pixels[p] * 0.94 + light;
        pixels[p + 1] = pixels[p + 1] * 0.94 + light;
        pixels[p + 2] = pixels[p + 2] * 0.94 + light;
      }
    }
    ctx.putImageData(image, 0, 0);
    const url = out.toDataURL('image/jpeg', 0.94);
    if (!url || url === 'data:,') throw new Error('桌布生成失败');
    return url;
  }

  function open() {
    return new Promise((resolve, reject) => {
      const request = global.indexedDB.open('moka-velvet', 1);
      // 打开超时后即使迟到也只关闭连接，不执行已经向界面报错的写入。
      let expired = false;
      const timer = setTimeout(() => {
        expired = true;
        reject(new Error('打开桌布库超时'));
      }, 4000);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => { clearTimeout(timer); reject(request.error); };
      request.onsuccess = () => {
        clearTimeout(timer);
        if (expired) request.result.close();
        else resolve(request.result);
      };
    });
  }

  async function transact(mode, issue) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = issue(tx.objectStore(STORE));
        // 请求成功后仍可能因空间不足而回滚，以事务提交为准。
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error || new Error('桌布事务已中止'));
      });
    } finally {
      db.close();
    }
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.velvet = {
    async load() {
      const url = await transact('readonly', store => store.get(KEY));
      return url === undefined ? null : url;
    },
    async save(canvas) {
      // 先完整生成再用一次 put 覆盖，不预删旧图。
      const url = render(canvas);
      await transact('readwrite', store => store.put(url, KEY));
      return url;
    },
    clear() {
      return transact('readwrite', store => store.delete(KEY));
    }
  };
})(window);
