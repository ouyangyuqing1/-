/* 纯 JS 图像处理工具 —— 距离变换、分水岭、形态学、高斯模糊、trim、resize */

export async function loadImageData(src: string): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = reject;
    img.src = src;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export function imageDataToDataURL(data: ImageData): string {
  const canvas = document.createElement("canvas");
  canvas.width = data.width;
  canvas.height = data.height;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL("image/png");
}

/* ---------- 高斯模糊 ---------- */
export function gaussianBlur(src: ImageData, radius: number): ImageData {
  const { width, height, data } = src;
  const out = new ImageData(width, height);
  const kernel = makeGaussKernel(radius);
  const half = Math.floor(kernel.length / 2);

  // horizontal
  const tmp = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0, sum = 0;
      for (let k = -half; k <= half; k++) {
        const sx = Math.min(Math.max(x + k, 0), width - 1);
        const w = kernel[k + half];
        const i = (y * width + sx) * 4;
        r += data[i] * w; g += data[i + 1] * w; b += data[i + 2] * w; a += data[i + 3] * w;
        sum += w;
      }
      const j = (y * width + x) * 4;
      tmp[j] = r / sum; tmp[j + 1] = g / sum; tmp[j + 2] = b / sum; tmp[j + 3] = a / sum;
    }
  }
  // vertical
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0, sum = 0;
      for (let k = -half; k <= half; k++) {
        const sy = Math.min(Math.max(y + k, 0), height - 1);
        const w = kernel[k + half];
        const i = (sy * width + x) * 4;
        r += tmp[i] * w; g += tmp[i + 1] * w; b += tmp[i + 2] * w; a += tmp[i + 3] * w;
        sum += w;
      }
      const j = (y * width + x) * 4;
      out.data[j] = r / sum; out.data[j + 1] = g / sum; out.data[j + 2] = b / sum; out.data[j + 3] = a / sum;
    }
  }
  return out;
}

function makeGaussKernel(radius: number): number[] {
  const size = radius * 2 + 1;
  const kernel = new Array(size);
  const sigma = radius / 2;
  const twoSigma2 = 2 * sigma * sigma;
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    kernel[i] = Math.exp(-(x * x) / twoSigma2);
    sum += kernel[i];
  }
  return kernel;
}

/* ---------- 边缘羽化（仅对 alpha 边缘） ---------- */
export function applyEdgeFeather(src: ImageData, radius: number): ImageData {
  const { width, height, data } = src;
  // 只模糊 alpha 通道
  const alpha = new Float32Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const kernel = makeGaussKernel(radius);
  const half = Math.floor(kernel.length / 2);

  const tmp = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0, sum = 0;
      for (let k = -half; k <= half; k++) {
        const sx = Math.min(Math.max(x + k, 0), width - 1);
        const w = kernel[k + half];
        v += alpha[y * width + sx] * w; sum += w;
      }
      tmp[y * width + x] = v / sum;
    }
  }
  const out = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0, sum = 0;
      for (let k = -half; k <= half; k++) {
        const sy = Math.min(Math.max(y + k, 0), height - 1);
        const w = kernel[k + half];
        v += tmp[sy * width + x] * w; sum += w;
      }
      const i = (y * width + x) * 4;
      out.data[i] = data[i];
      out.data[i + 1] = data[i + 1];
      out.data[i + 2] = data[i + 2];
      out.data[i + 3] = Math.round(v / sum);
    }
  }
  return out;
}

/* ---------- 距离变换（BFS） ---------- */
export function distanceTransform(binary: Uint8Array, width: number, height: number): Float32Array {
  const dist = new Float32Array(width * height);
  const INF = 1e9;
  for (let i = 0; i < dist.length; i++) dist[i] = binary[i] ? 0 : INF;

  // 4-连通前向扫描
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (binary[i]) continue;
      let min = INF;
      if (x > 0) min = Math.min(min, dist[i - 1] + 1);
      if (y > 0) min = Math.min(min, dist[i - width] + 1);
      dist[i] = min;
    }
  }
  // 后向扫描
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (binary[i]) continue;
      let min = dist[i];
      if (x < width - 1) min = Math.min(min, dist[i + 1] + 1);
      if (y < height - 1) min = Math.min(min, dist[i + width] + 1);
      dist[i] = min;
    }
  }
  return dist;
}

/* ---------- 找局部最大值 ---------- */
export function findLocalMaxima(
  dist: Float32Array, width: number, height: number, minDist: number
): Array<[number, number]> {
  const markers: Array<[number, number]> = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = dist[i];
      if (v < minDist) continue;
      let isMax = true;
      for (let dy = -1; dy <= 1 && isMax; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (dist[(y + dy) * width + (x + dx)] > v) { isMax = false; break; }
        }
      }
      if (isMax) markers.push([x, y]);
    }
  }
  return markers;
}

/* ---------- 合并相近标记 ---------- */
export function mergeCloseMarkers(
  markers: Array<[number, number]>, threshold: number
): Array<[number, number]> {
  if (!markers.length) return [];
  const groups: Array<Array<[number, number]>> = [];
  const used = new Set<number>();
  for (let i = 0; i < markers.length; i++) {
    if (used.has(i)) continue;
    const group: Array<[number, number]> = [markers[i]];
    used.add(i);
    const queue = [i];
    while (queue.length) {
      const cur = queue.shift()!;
      for (let j = 0; j < markers.length; j++) {
        if (used.has(j)) continue;
        const dx = markers[cur][0] - markers[j][0];
        const dy = markers[cur][1] - markers[j][1];
        if (Math.hypot(dx, dy) <= threshold) {
          used.add(j);
          group.push(markers[j]);
          queue.push(j);
        }
      }
    }
    // 取质心
    const cx = Math.round(group.reduce((s, m) => s + m[0], 0) / group.length);
    const cy = Math.round(group.reduce((s, m) => s + m[1], 0) / group.length);
    groups.push([[cx, cy]]);
  }
  return groups.map((g) => g[0]);
}

/* ---------- 分水岭（泛洪填充） ---------- */
export function watershed(
  dist: Float32Array, markers: Array<[number, number]>, width: number, height: number
): Int32Array {
  const labels = new Int32Array(width * height).fill(-1);
  const pq: Array<{ x: number; y: number; label: number; dist: number }> = [];

  for (let i = 0; i < markers.length; i++) {
    const [x, y] = markers[i];
    const idx = y * width + x;
    labels[idx] = i;
    pq.push({ x, y, label: i, dist: dist[idx] });
  }
  // 按距离升序排序（简单冒泡，数据量小）
  pq.sort((a, b) => a.dist - b.dist);

  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  let head = 0;
  while (head < pq.length) {
    const cur = pq[head++];
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nidx = ny * width + nx;
      if (labels[nidx] >= 0) continue;
      labels[nidx] = cur.label;
      pq.push({ x: nx, y: ny, label: cur.label, dist: dist[nidx] });
    }
  }
  return labels;
}

/* ---------- 形态学：腐蚀 ---------- */
export function morphologyErode(
  binary: Uint8Array, width: number, height: number, radius: number
): Uint8Array {
  const out = new Uint8Array(binary.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let ok = true;
      for (let dy = -radius; dy <= radius && ok; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !binary[ny * width + nx]) {
            ok = false; break;
          }
        }
      }
      out[y * width + x] = ok ? 1 : 0;
    }
  }
  return out;
}

/* ---------- 形态学：膨胀 ---------- */
export function morphologyDilate(
  binary: Uint8Array, width: number, height: number, radius: number
): Uint8Array {
  const out = new Uint8Array(binary.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let ok = false;
      for (let dy = -radius; dy <= radius && !ok; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && binary[ny * width + nx]) {
            ok = true; break;
          }
        }
      }
      out[y * width + x] = ok ? 1 : 0;
    }
  }
  return out;
}

/* ---------- 连通区域检测 ---------- */
export function connectedComponents(
  binary: Uint8Array, width: number, height: number, minArea: number
): Array<{ left: number; top: number; right: number; bottom: number }> {
  const labels = new Int32Array(width * height).fill(0);
  let label = 0;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!binary[i] || labels[i]) continue;
      label++;
      const queue = [i];
      labels[i] = label;
      let minX = x, maxX = x, minY = y, maxY = y;
      let q = 0;
      while (q < queue.length) {
        const cur = queue[q++];
        const cx = cur % width, cy = Math.floor(cur / width);
        for (const [dx, dy] of dirs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (!binary[ni] || labels[ni]) continue;
          labels[ni] = label;
          queue.push(ni);
          minX = Math.min(minX, nx); maxX = Math.max(maxX, nx);
          minY = Math.min(minY, ny); maxY = Math.max(maxY, ny);
        }
      }
      const area = (maxX - minX + 1) * (maxY - minY + 1);
      if (area >= minArea) {
        // 只保留边界框
      } else {
        // 清除小区域标签
        for (let yy = minY; yy <= maxY; yy++) {
          for (let xx = minX; xx <= maxX; xx++) {
            if (labels[yy * width + xx] === label) labels[yy * width + xx] = -1;
          }
        }
      }
    }
  }

  // 收集有效区域
  const bounds = new Map<number, { left: number; top: number; right: number; bottom: number }>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const lab = labels[y * width + x];
      if (lab <= 0) continue;
      if (!bounds.has(lab)) {
        bounds.set(lab, { left: x, top: y, right: x, bottom: y });
      } else {
        const b = bounds.get(lab)!;
        b.left = Math.min(b.left, x); b.top = Math.min(b.top, y);
        b.right = Math.max(b.right, x); b.bottom = Math.max(b.bottom, y);
      }
    }
  }
  return Array.from(bounds.values());
}

/* ---------- 从 labels 提取区域边界 ---------- */
export function extractRegionBounds(
  labels: Int32Array, width: number, height: number, minArea: number
): Array<{ left: number; top: number; right: number; bottom: number }> {
  const map = new Map<number, { left: number; top: number; right: number; bottom: number }>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const lab = labels[y * width + x];
      if (lab < 0) continue;
      if (!map.has(lab)) {
        map.set(lab, { left: x, top: y, right: x, bottom: y });
      } else {
        const b = map.get(lab)!;
        b.left = Math.min(b.left, x); b.top = Math.min(b.top, y);
        b.right = Math.max(b.right, x); b.bottom = Math.max(b.bottom, y);
      }
    }
  }
  return Array.from(map.values()).filter((b) =>
    (b.right - b.left + 1) * (b.bottom - b.top + 1) >= minArea
  );
}

/* ---------- 裁剪区域 ---------- */
export function cropRegion(
  src: ImageData, bounds: { left: number; top: number; right: number; bottom: number }
): ImageData {
  const w = bounds.right - bounds.left + 1;
  const h = bounds.bottom - bounds.top + 1;
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((bounds.top + y) * src.width + (bounds.left + x)) * 4;
      const di = (y * w + x) * 4;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = src.data[si + 3];
    }
  }
  return out;
}

/* ---------- 修剪透明边缘 ---------- */
export function trimTransparent(src: ImageData): { imageData: ImageData; offsetX: number; offsetY: number } {
  const { width, height, data } = src;
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
  }
  if (minX > maxX) return { imageData: new ImageData(1, 1), offsetX: 0, offsetY: 0 };
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((minY + y) * width + (minX + x)) * 4;
      const di = (y * w + x) * 4;
      out.data[di] = data[si]; out.data[di + 1] = data[si + 1];
      out.data[di + 2] = data[si + 2]; out.data[di + 3] = data[si + 3];
    }
  }
  return { imageData: out, offsetX: minX, offsetY: minY };
}

/* ---------- 双线性插值缩放 ---------- */
export function resizeImageData(src: ImageData, targetWidth: number, targetHeight: number): ImageData {
  const { width: sw, height: sh, data: s } = src;
  const out = new ImageData(targetWidth, targetHeight);
  const sx = sw / targetWidth, sy = sh / targetHeight;
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const fx = x * sx, fy = y * sy;
      const ix0 = Math.floor(fx), iy0 = Math.floor(fy);
      const ix1 = Math.min(ix0 + 1, sw - 1), iy1 = Math.min(iy0 + 1, sh - 1);
      const dx = fx - ix0, dy = fy - iy0;
      const i00 = (iy0 * sw + ix0) * 4, i10 = (iy0 * sw + ix1) * 4;
      const i01 = (iy1 * sw + ix0) * 4, i11 = (iy1 * sw + ix1) * 4;
      const di = (y * targetWidth + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v00 = s[i00 + c], v10 = s[i10 + c], v01 = s[i01 + c], v11 = s[i11 + c];
        out.data[di + c] = Math.round(
          v00 * (1 - dx) * (1 - dy) + v10 * dx * (1 - dy) +
          v01 * (1 - dx) * dy + v11 * dx * dy
        );
      }
    }
  }
  return out;
}

/* ---------- 批量裁剪并生成素材 ---------- */
export function cropRegionsToMaterials(
  src: ImageData,
  bounds: Array<{ left: number; top: number; right: number; bottom: number }>,
  baseName: string
): Array<{ name: string; src: string }> {
  return bounds.map((b, idx) => {
    const cropped = cropRegion(src, b);
    const trimmed = trimTransparent(cropped);
    const preview = resizeImageData(trimmed.imageData, 200, 200);
    return {
      name: `${baseName}-${idx + 1}`,
      src: imageDataToDataURL(preview)
    };
  });
}
