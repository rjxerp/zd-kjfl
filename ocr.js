/* 会计分录 Web 版 · 本地 OCR 增强引擎（ocr.js）
 * 纯本地、零第三方依赖：
 *   1) 像素预处理：去红章/彩底（取 RGB 最大通道）、深底反相、放大/缩小、光照归一（背景估计除法）、
 *      对比度拉伸、锐化（反锐化掩模）、中值去噪、Sauvola 自适应二值化、倾斜校正（投影法）
 *   2) 版面分析：文本行带、双栏检测（竖直白沟）、表格线检测、列边界聚类
 *   3) 文本重建：按词框合并视觉行、中文去多余空格、粘连字符拼接、段落折行合并、标题层级、列表项、
 *      表格列对齐（全角/半角空格按显示宽度补齐）
 *   只做排版层面的整理（换行/空格/对齐），不改写、不替换任何识别出的文字内容
 * 浏览器端：OcrEnhance.run(worker, file, opts) 完成整条流水线；Node 端可 require 做纯函数回归
 */
(function (global) {
  'use strict';

  /* ============================ 基础工具 ============================ */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function odd(n) { n = Math.round(n); return (n % 2 === 0) ? n + 1 : n; }

  /* ============================ 1. 像素预处理 ============================ */

  // RGBA → 灰度（取 R/G/B 最大值：红章、蓝章、浅色彩底被淡化到接近白，黑字保持为黑）
  // 透明像素按白底处理；整图偏暗（深色模式截图/白字黑底）自动反相
  function toGray(img) {
    const w = img.width, h = img.height, src = img.data;
    const out = new Uint8Array(w * h);
    let sum = 0;
    for (let i = 0, j = 0; i < src.length; i += 4, j++) {
      const r = src[i], g = src[i + 1], b = src[i + 2], a = src[i + 3];
      let v = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (a < 255) v = Math.round(v * (a / 255) + 255 * (1 - a / 255));
      out[j] = v; sum += v;
    }
    let inverted = false;
    if (sum / (w * h) < 110) {
      for (let j = 0; j < out.length; j++) out[j] = 255 - out[j];
      inverted = true;
    }
    return { w, h, data: out, inverted };
  }

  function histogram(data) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i++) hist[data[i]]++;
    return hist;
  }
  // 直方图分位数（p: 0–100）
  function percentile(hist, total, p) {
    const target = total * p / 100;
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
    return 255;
  }

  // 对比度拉伸：把 [loPct, hiPct] 分位区间线性拉满到 0–255；区间过窄（纯白页）不动
  function contrastStretch(g, loPct, hiPct) {
    loPct = loPct == null ? 0.5 : loPct; hiPct = hiPct == null ? 99.5 : hiPct;
    const hist = histogram(g.data), total = g.data.length;
    const lo = percentile(hist, total, loPct), hi = percentile(hist, total, hiPct);
    if (hi - lo < 20) return g;
    const out = new Uint8Array(g.data.length), k = 255 / (hi - lo);
    for (let i = 0; i < g.data.length; i++) out[i] = clamp(Math.round((g.data[i] - lo) * k), 0, 255);
    return { w: g.w, h: g.h, data: out };
  }

  // 光照归一：g / 局部背景均值 × 255，消除阴影、渐变、暗角、低对比度底色
  function backgroundNormalize(g, radius) {
    const w = g.w, h = g.h, d = g.data, W1 = w + 1;
    radius = Math.max(4, radius | 0);
    const integ = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0; const ro = (y + 1) * W1, ro0 = y * W1, go = y * w;
      for (let x = 0; x < w; x++) { rs += d[go + x]; integ[ro + x + 1] = integ[ro0 + x + 1] + rs; }
    }
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = y - radius < 0 ? 0 : y - radius, y1 = y + radius >= h ? h - 1 : y + radius;
      const r1 = (y1 + 1) * W1, r0 = y0 * W1, go = y * w;
      for (let x = 0; x < w; x++) {
        const x0 = x - radius < 0 ? 0 : x - radius, x1 = x + radius >= w ? w - 1 : x + radius;
        const sum = integ[r1 + x1 + 1] - integ[r0 + x1 + 1] - integ[r1 + x0] + integ[r0 + x0];
        const bg = sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
        out[go + x] = clamp(Math.round(d[go + x] * 255 / (bg < 8 ? 8 : bg)), 0, 255);
      }
    }
    return { w, h, data: out };
  }

  // 反锐化掩模：g + amount × (g − 模糊)，补偿模糊、改善细笔画粘连
  function unsharp(g, amount) {
    const w = g.w, h = g.h, d = g.data;
    const blur = boxBlur3(g);
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = clamp(Math.round(d[i] + amount * (d[i] - blur[i])), 0, 255);
    return { w, h, data: out };
  }
  // 3×3 近似高斯（1-2-1 可分离）
  function boxBlur3(g) {
    const w = g.w, h = g.h, d = g.data;
    const tmp = new Uint16Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const off = y * w;
      for (let x = 0; x < w; x++) {
        const a = d[off + (x > 0 ? x - 1 : x)], b = d[off + x], c = d[off + (x < w - 1 ? x + 1 : x)];
        tmp[off + x] = a + 2 * b + c;
      }
    }
    for (let y = 0; y < h; y++) {
      const up = (y > 0 ? y - 1 : y) * w, mid = y * w, dn = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++) out[mid + x] = (tmp[up + x] + 2 * tmp[mid + x] + tmp[dn + x] + 8) >> 4;
    }
    return out;
  }

  // 3×3 中值滤波：去椒盐噪点与孤立污点
  function median3(g) {
    const w = g.w, h = g.h, d = g.data, out = new Uint8Array(w * h);
    const v = new Uint8Array(9);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = clamp(y + dy, 0, h - 1) * w;
          for (let dx = -1; dx <= 1; dx++) v[n++] = d[yy + clamp(x + dx, 0, w - 1)];
        }
        // 9 元素插入排序取中位
        for (let i = 1; i < 9; i++) { const t = v[i]; let j = i - 1; while (j >= 0 && v[j] > t) { v[j + 1] = v[j]; j--; } v[j + 1] = t; }
        out[y * w + x] = v[4];
      }
    }
    return { w, h, data: out };
  }

  // Sauvola 自适应二值化：局部均值 ± 局部标准差，对阴影、低对比度、渐变背景稳定
  function sauvola(g, win, k) {
    const w = g.w, h = g.h, d = g.data, W1 = w + 1;
    k = k == null ? 0.2 : k;
    win = odd(Math.max(3, Math.min(win || 31, Math.min(w, h) | 1)));
    const r = (win - 1) >> 1;
    const integ = new Float64Array(W1 * (h + 1)), integ2 = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0, rs2 = 0; const ro = (y + 1) * W1, ro0 = y * W1, go = y * w;
      for (let x = 0; x < w; x++) {
        const v = d[go + x]; rs += v; rs2 += v * v;
        integ[ro + x + 1] = integ[ro0 + x + 1] + rs;
        integ2[ro + x + 1] = integ2[ro0 + x + 1] + rs2;
      }
    }
    const out = new Uint8Array(w * h), R = 128;
    for (let y = 0; y < h; y++) {
      const y0 = y - r < 0 ? 0 : y - r, y1 = y + r >= h ? h - 1 : y + r;
      const r1 = (y1 + 1) * W1, r0 = y0 * W1, go = y * w, area = (y1 - y0 + 1);
      for (let x = 0; x < w; x++) {
        const x0 = x - r < 0 ? 0 : x - r, x1 = x + r >= w ? w - 1 : x + r;
        const n = area * (x1 - x0 + 1);
        const s = integ[r1 + x1 + 1] - integ[r0 + x1 + 1] - integ[r1 + x0] + integ[r0 + x0];
        const s2 = integ2[r1 + x1 + 1] - integ2[r0 + x1 + 1] - integ2[r1 + x0] + integ2[r0 + x0];
        const mean = s / n;
        const varr = s2 / n - mean * mean;
        const std = varr > 0 ? Math.sqrt(varr) : 0;
        const T = mean * (1 + k * (std / R - 1));
        out[go + x] = d[go + x] > T ? 255 : 0;
      }
    }
    return { w, h, data: out };
  }

  // Otsu 全局阈值（用于清晰双峰图与兜底）
  function otsu(g) {
    const hist = histogram(g.data), total = g.data.length;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = t; }
    }
    return thr;
  }

  // 图像质量评估：对比度（p98−p2）、高频噪声、锐度（拉普拉斯方差）
  function analyzeQuality(g) {
    const d = g.data, hist = histogram(d), total = d.length;
    const p2 = percentile(hist, total, 2), p98 = percentile(hist, total, 98);
    const w = g.w, h = g.h;
    let sum = 0, sum2 = 0, lapSum = 0, lap2 = 0, n = 0, ln = 0;
    for (let y = 1; y < h - 1; y++) {
      const o = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = o + x, c = d[i];
        sum += c; sum2 += c * c; n++;
        const lap = 4 * c - d[i - 1] - d[i + 1] - d[i - w] - d[i + w];
        lapSum += Math.abs(lap); lap2 += lap * lap; ln++;
      }
    }
    const mean = n ? sum / n : 0;
    const lapVar = ln ? (lap2 / ln - Math.pow(lapSum / ln, 2)) : 0;
    return { contrast: p98 - p2, mean: Math.round(mean), lapVar: Math.round(lapVar) };
  }

  /* ============================ 2. 几何：缩放 / 旋转 / 纠偏 ============================ */

  // 双线性缩放（灰度）
  function resizeGray(g, scale) {
    const sw = g.w, sh = g.h, sd = g.data;
    const dw = Math.max(1, Math.round(sw * scale)), dh = Math.max(1, Math.round(sh * scale));
    const out = new Uint8Array(dw * dh), fx = sw / dw, fy = sh / dh;
    for (let y = 0; y < dh; y++) {
      const sy = (y + 0.5) * fy - 0.5, y0 = clamp(Math.floor(sy), 0, sh - 1), y1 = clamp(y0 + 1, 0, sh - 1), wy = clamp(sy - y0, 0, 1);
      for (let x = 0; x < dw; x++) {
        const sx = (x + 0.5) * fx - 0.5, x0 = clamp(Math.floor(sx), 0, sw - 1), x1 = clamp(x0 + 1, 0, sw - 1), wx = clamp(sx - x0, 0, 1);
        const a = sd[y0 * sw + x0] * (1 - wx) + sd[y0 * sw + x1] * wx;
        const b = sd[y1 * sw + x0] * (1 - wx) + sd[y1 * sw + x1] * wx;
        out[y * dw + x] = Math.round(a * (1 - wy) + b * wy);
      }
    }
    return { w: dw, h: dh, data: out };
  }

  // 顺时针旋转 deg 度（双线性、扩边不裁切、空白填 bg）
  function rotate(g, deg, bg) {
    if (!deg) return g;
    bg = bg == null ? 255 : bg;
    const sw = g.w, sh = g.h, sd = g.data;
    const rad = deg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    const dw = Math.ceil(Math.abs(sw * c) + Math.abs(sh * s) - 1e-6), dh = Math.ceil(Math.abs(sw * s) + Math.abs(sh * c) - 1e-6);
    const out = new Uint8Array(dw * dh), cx = sw / 2, cy = sh / 2, cx2 = dw / 2, cy2 = dh / 2;
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const dx = x - cx2, dy = y - cy2;
        // 逆旋转（屏坐标顺时针正向：x' = x·c − y·s, y' = x·s + y·c）
        const sx = dx * c + dy * s + cx, sy = -dx * s + dy * c + cy;
        if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) { out[y * dw + x] = bg; continue; }
        const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1);
        const wx = sx - x0, wy = sy - y0;
        const a = sd[y0 * sw + x0] * (1 - wx) + sd[y0 * sw + x1] * wx;
        const b = sd[y1 * sw + x0] * (1 - wx) + sd[y1 * sw + x1] * wx;
        out[y * dw + x] = Math.round(a * (1 - wy) + b * wy);
      }
    }
    return { w: dw, h: dh, data: out };
  }

  // 倾斜角估计（投影法）：返回使文本行最水平的"顺时针旋转角"（度）；由粗到细搜索
  function deskewAngle(bin, w, h, maxAngle) {
    maxAngle = maxAngle == null ? 8 : maxAngle;
    // 隔行全扫（保留整行笔画，避免二维稀疏采样漏掉细笔画）；点数过多时再等距抽稀
    const yStep = Math.max(1, Math.round(h / 450));
    let xs = [], ys = [];
    for (let y = 0; y < h; y += yStep) {
      const off = y * w;
      for (let x = 0; x < w; x++) if (bin[off + x] < 128) { xs.push(x); ys.push(y); }
    }
    let n = xs.length;
    if (n < 150) return 0;
    if (n > 90000) {
      const k = Math.ceil(n / 90000), xs2 = [], ys2 = [];
      for (let i = 0; i < n; i += k) { xs2.push(xs[i]); ys2.push(ys[i]); }
      xs = xs2; ys = ys2; n = xs.length;
    }
    function score(deg) {
      const rad = deg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
      const offset = Math.ceil(w * Math.abs(s)) + 2, binW = 2;
      const nb = Math.ceil((h + 2 * offset) / binW) + 1;
      const hist = new Int32Array(nb);
      for (let i = 0; i < n; i++) {
        const y2 = xs[i] * s + ys[i] * c + offset; // 顺时针旋转 deg 后的纵坐标
        hist[(y2 / binW) | 0]++;
      }
      let sum = 0; for (let i = 0; i < nb; i++) sum += hist[i] * hist[i];
      return sum;
    }
    let best = 0, bestScore = -1;
    for (let d = -maxAngle; d <= maxAngle + 1e-9; d += 0.5) {
      const sc = score(d);
      if (sc > bestScore) { bestScore = sc; best = d; }
    }
    const coarse = best;
    for (let d = coarse - 0.5; d <= coarse + 0.5 + 1e-9; d += 0.1) {
      const sc = score(d);
      if (sc > bestScore) { bestScore = sc; best = d; }
    }
    best = Math.round(best * 10) / 10;
    if (Math.abs(best) < 0.25) return 0;
    return best;
  }

  /* ============================ 3. 版面分析 ============================ */

  function analyzeLayout(bin, w, h) {
    const d = bin.data || bin;
    // 先识别"竖向长直线"所在列（表格边框、分栏细分隔线）：这些列不参与栏间空白沟判定，也不计入行投影
    const lineCol = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      let run = 0, best = 0, gap = 0;
      for (let y = 0; y < h; y++) {
        if (d[y * w + x] < 128) { run++; gap = 0; if (run > best) best = run; }
        else if (run > 0 && ++gap <= 2) { /* 允许断裂 */ }
        else { run = 0; gap = 0; }
      }
      if (best >= h * 0.35) lineCol[x] = 1;
    }
    // 直线列向两侧膨胀 ±2 列（吃掉抗锯齿/加粗的边缘列），投影时排除
    const lineColD = new Uint8Array(w);
    for (let x = 0; x < w; x++) if (lineCol[x]) for (let k = -2; k <= 2; k++) { const xx = x + k; if (xx >= 0 && xx < w) lineColD[xx] = 1; }
    // 行投影与列投影（剔除竖向直线列）
    const rowInk = new Int32Array(h), colInk = new Int32Array(w);
    let totalInk = 0;
    for (let y = 0; y < h; y++) {
      const off = y * w;
      for (let x = 0; x < w; x++) if (!lineColD[x] && d[off + x] < 128) { rowInk[y]++; colInk[x]++; totalInk++; }
    }
    // 文本行带
    const bands = [];
    let s = -1;
    for (let y = 0; y <= h; y++) {
      const ink = y < h ? rowInk[y] : 0;
      if (ink > 0 && s < 0) s = y; else if (ink === 0 && s >= 0) { bands.push({ y0: s, y1: y }); s = -1; }
    }
    const hsAll = bands.map(b => b.y1 - b.y0).sort((a, b) => a - b);
    // 行高取"文字行"（厚度 >4px，排除表格横线/下划线这类细带）的中位数；没有文字行时退回全部带的中位数
    const hs = hsAll.filter(v => v > 4);
    const lineH = hs.length ? hs[Math.floor(hs.length / 2)] : (hsAll.length ? hsAll[Math.floor(hsAll.length / 2)] : 0);

    // 横线 / 竖线（表格边框）：细长直线段（允许 2px 断裂；厚度 ≤ 4px 才算线，避免把整行文字当成线）
    let hLines = 0, contentW = 0;
    for (let x = 0; x < w; x++) if (colInk[x] > 0) contentW++;
    const spanInk = (yy, s, e) => {
      if (yy < 0 || yy >= h) return 0;
      let c = 0; const off = yy * w;
      for (let x = s; x <= e; x++) if (d[off + x] < 128) c++;
      return c / (e - s + 1);
    };
    let prevLine = -10;
    const hLineYs = [];
    for (let y = 0; y < h; y++) {
      const off = y * w; let run = 0, best = 0, gap = 0, bs = 0, be = 0, rs = 0;
      for (let x = 0; x < w; x++) {
        if (d[off + x] < 128) { if (run === 0) rs = x; run++; gap = 0; if (run > best) { best = run; bs = rs; be = x; } }
        else if (run > 0 && ++gap <= 2) { /* 允许 2px 断裂 */ }
        else { run = 0; gap = 0; }
      }
      if (best >= contentW * 0.5) {
        let thick = 1;
        for (let k = 1; k <= 6; k++) if (spanInk(y - k, bs, be) >= 0.8) thick++; else break;
        for (let k = 1; k <= 6; k++) if (spanInk(y + k, bs, be) >= 0.8) thick++; else break;
        if (thick <= 4) { if (y - prevLine > 3) { hLines++; hLineYs.push(y); } prevLine = y; }
      }
    }
    let vLineCount = 0, inLine = false;
    for (let x = 0; x < w; x++) { if (lineCol[x] && !inLine) { vLineCount++; inLine = true; } else if (!lineCol[x]) inLine = false; }
    const hasTable = (hLines >= 2 && vLineCount >= 1) || hLines >= 3 || vLineCount >= 3;

    // 双栏检测：页面中部是否存在"纵向长空白带"（标题等通栏行可横跨其上——只要求该列在大部分内容高度上无墨迹）
    let splitX = null;
    if (!hasTable && totalInk > 0) {
      let top = 0, bot = h - 1;
      while (top < h && rowInk[top] === 0) top++;
      while (bot > top && rowInk[bot] === 0) bot--;
      const contentH = bot - top + 1;
      const minRun = Math.max(40, Math.round(contentH * 0.45));
      const blankCol = new Uint8Array(w);
      for (let x = 0; x < w; x++) {
        if (lineColD[x]) { blankCol[x] = 1; continue; }
        let run = 0, best = 0;
        for (let y = top; y <= bot; y++) {
          if (d[y * w + x] >= 128) { run++; if (run > best) best = run; } else run = 0;
        }
        if (best >= minRun) blankCol[x] = 1;   // 纵向至少 45% 高度为空白
      }
      let best = null, x = 0;
      while (x < w) {
        if (blankCol[x]) {
          const a = x; while (x < w && blankCol[x]) x++;
          const b = x, width = b - a, center = (a + b) / 2;
          if (width >= Math.max(16, w * 0.022) && center > w * 0.22 && center < w * 0.78) {
            let left = 0, right = 0;
            for (let i = 0; i < a; i++) left += colInk[i];
            for (let i = b; i < w; i++) right += colInk[i];
            if (left >= totalInk * 0.15 && right >= totalInk * 0.15 && (!best || width > best.width)) best = { a, b, width };
          }
        } else x++;
      }
      if (best) splitX = Math.round((best.a + best.b) / 2);
    }
    // 表格纵向区间：首条横线到末条横线之间（仅当同时检测到竖线/多条横线）
    let tableBands = null;
    if (hasTable && hLineYs.length >= 2) {
      // 横线按间距聚成簇：同一张表的横线间距不超过 max(3*行高, 64px)；标题下划线等孤立横线与表格相距较远，单独成簇被丢弃，
      // 避免"标题装饰线 + 底部表格线"把中间的正文段落一并圈进表格区间
      const gapMax = lineH > 4 ? Math.max(lineH * 4, 64) : Math.max(Math.round(h * 0.25), 64);
      const out = [];
      let st = 0;
      for (let i = 1; i <= hLineYs.length; i++) {
        if (i === hLineYs.length || hLineYs[i] - hLineYs[i - 1] > gapMax) {
          if (i - st >= 2 && hLineYs[i - 1] - hLineYs[st] >= 8) out.push([Math.max(0, hLineYs[st] - 3), Math.min(h - 1, hLineYs[i - 1] + 3)]);
          st = i;
        }
      }
      if (out.length) tableBands = out;
    }
    return { bands, lineH, splitX, hasTable, hLines, vLines: vLineCount, hLineYs, tableBands };
  }

  /* ============================ 4. 文本重建 ============================ */

  // 全角/CJK 判定（汉字、全角标点、假名、韩文）
  function isCJK(ch) {
    if (!ch) return false;
    const c = ch.codePointAt(0);
    return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef) ||
      (c >= 0x3000 && c <= 0x303f) || (c >= 0x20000 && c <= 0x2faff) || (c >= 0xac00 && c <= 0xd7af);
  }
  // 终端显示宽度：CJK/全角 2，其他 1
  function displayWidth(str) {
    let w = 0;
    for (const ch of String(str)) w += isCJK(ch) ? 2 : 1;
    return w;
  }
  // 按显示宽度右侧补齐：优先全角空格（宽 2）+ 半角空格（宽 1），任意中文等宽/非等宽字体下都能对齐
  function padToWidth(str, width) {
    let d = width - displayWidth(str);
    if (d <= 0) return str;
    let s = str;
    while (d >= 2) { s += '\u3000'; d -= 2; }
    if (d === 1) s += ' ';
    return s;
  }

  // 词间拼接：无空格中文直接相连、粘连字符直接拼、英文/数字保留单空格、明显列间隙保留双空格
  function joinWords(words) {
    if (!words || !words.length) return '';
    const ws = words.slice().sort((a, b) => a.x0 - b.x0);
    let s = ws[0].t;
    for (let i = 1; i < ws.length; i++) {
      const a = ws[i - 1], b = ws[i];
      const gap = b.x0 - a.x1;
      const chW = Math.max(4, Math.min((a.x1 - a.x0) / Math.max(1, a.t.length), (b.x1 - b.x0) / Math.max(1, b.t.length)));
      const last = s[s.length - 1], first = b.t[0];
      let sep;
      if (gap < 0.12 * chW) sep = '';
      else if (isCJK(last) || isCJK(first)) sep = '';
      else sep = ' ';
      s += sep + b.t;
    }
    return s;
  }

  // 段落折行拼接：两侧均为西文字母数字时补一个空格，其余直接相连
  function joinPara(a, b) {
    if (!a) return b; if (!b) return a;
    const last = a[a.length - 1], first = b[0];
    const west = ch => /[A-Za-z0-9]/.test(ch || '');
    return (west(last) && west(first)) ? a + ' ' + b : a + b;
  }

  function confOf(words) {
    let s = 0, n = 0;
    for (const w of words) { const l = Math.max(1, w.t.length); s += w.conf * l; n += l; }
    return n ? s / n : 0;
  }

  function collectLines(blocks) {
    const lines = [];
    (blocks || []).forEach((blk, bi) => {
      (blk.paragraphs || []).forEach((p, pi) => {
        (p.lines || []).forEach(ln => {
          const words = (ln.words || []).map(wd => {
            const b = wd.bbox || {};
            return {
              t: String(wd.text == null ? '' : wd.text).replace(/\s+/g, ' ').trim(),
              conf: typeof wd.confidence === 'number' ? wd.confidence : 0,
              x0: b.x0 || 0, y0: b.y0 || 0, x1: b.x1 || 0, y1: b.y1 || 0
            };
          }).filter(w => w.t && w.x1 > w.x0);
          if (!words.length) return;
          lines.push({
            words, block: bi, para: pi,
            x0: Math.min.apply(null, words.map(w => w.x0)), x1: Math.max.apply(null, words.map(w => w.x1)),
            y0: Math.min.apply(null, words.map(w => w.y0)), y1: Math.max.apply(null, words.map(w => w.y1))
          });
        });
      });
    });
    return lines;
  }

  // 视觉行聚类：同行的不同片段（不同 block / 栏内左右两段）合并为一行
  function clusterRows(lines) {
    const sorted = lines.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const rows = [];
    sorted.forEach(ln => {
      const lh = Math.max(1, ln.y1 - ln.y0);
      let target = null;
      for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
        const r = rows[i];
        const rh = Math.max(1, r.y1 - r.y0), minH = Math.min(rh, lh);
        const ov = Math.min(r.y1, ln.y1) - Math.max(r.y0, ln.y0);
        const cy = Math.abs((r.y0 + r.y1) / 2 - (ln.y0 + ln.y1) / 2);
        if (ov >= 0.55 * minH && cy <= 0.75 * Math.max(rh, lh)) {
          if (ln.x0 >= r.x1 - 2 || ln.x1 <= r.x0 + 2 || ov >= 0.8 * minH) { target = r; break; }
        }
      }
      if (target) {
        target.parts.push(ln);
        target.x0 = Math.min(target.x0, ln.x0); target.x1 = Math.max(target.x1, ln.x1);
        target.y0 = Math.min(target.y0, ln.y0); target.y1 = Math.max(target.y1, ln.y1);
      } else rows.push({ parts: [ln], x0: ln.x0, x1: ln.x1, y0: ln.y0, y1: ln.y1 });
    });
    rows.forEach(r => {
      const words = [];
      r.parts.forEach(p => { for (const w of p.words) words.push(w); });
      r.words = words.sort((a, b) => a.x0 - b.x0);
    });
    rows.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2 || a.x0 - b.x0);
    return rows;
  }

  // 密文/口令区字符判定：发票密码区是一串 20~40 位的数字与符号混合编码（如 039-2+6+17<-7+/48482</3x1>x<）。
  // 纯数字（税号、账号、机器编号）、含单个连字符的号码（电话）不算密文。
  function isCipherWord(t) {
    const s = String(t || '');
    if (s.length < 10) return false;
    const digits = (s.match(/\d/g) || []).length;
    if (digits < 4) return false;
    const hardSym = (s.match(/[<>+*/\\=~^]/g) || []).length;   // 密文特有的运算/尖括号符号
    const odd = (s.match(/[^0-9A-Za-z\u4e00-\u9fa5\s]/g) || []).length;
    return hardSym >= 2 || (hardSym >= 1 && odd >= 3) || (odd >= 4 && odd / s.length >= 0.15);
  }

  // 表格列边界：跨行稳定出现的大间隙中点；需 ≥2 行共享才算列结构
  function detectColumns(rows, bodyH) {
    const minGap = Math.max(2.2 * bodyH, 28);
    const cands = [];
    rows.forEach(r => {
      for (let i = 0; i + 1 < r.words.length; i++) {
        const gap = r.words[i + 1].x0 - r.words[i].x1;
        if (gap >= minGap) cands.push((r.words[i].x1 + r.words[i + 1].x0) / 2);
      }
    });
    if (cands.length < 2) return null;
    cands.sort((a, b) => a - b);
    const clusters = [[cands[0]]];
    for (let i = 1; i < cands.length; i++) {
      const c = clusters[clusters.length - 1];
      if (cands[i] - c[c.length - 1] <= 1.2 * bodyH) c.push(cands[i]); else clusters.push([cands[i]]);
    }
    const bounds = clusters.filter(c => c.length >= 2).map(c => c[Math.floor(c.length / 2)]).sort((a, b) => a - b);
    return bounds.length ? bounds : null;
  }

  const LIST_RE = /^([•·●▪◦※◆■□▶►]|[-–—*]\s*|\d{1,3}[.、)）]|[（(]\d{1,3}[)）]|[①-⑳]|[a-zA-Z][.)])\s*(.*)$/;
  const SENT_END = /[。！？；：.!?;:…]$/;

  // 文本重建主函数
  // blocks：Tesseract.js data.blocks；opts：{ }（预留）
  // 返回 { text, items, stats }
  function rebuild(blocks, opts) {
    opts = opts || {};
    const lines = collectLines(blocks);
    const rows = clusterRows(lines);
    const empty = { text: '', items: [], stats: { lines: 0, chars: 0, conf: 0, headings: 0, lists: 0, tables: 0 } };
    if (!rows.length) return empty;

    const hs = rows.map(r => r.y1 - r.y0).sort((a, b) => a - b);
    let bodyH = hs[Math.floor(hs.length * 0.4)] || hs[Math.floor(hs.length / 2)] || 16;
    if (bodyH < 6) bodyH = 16;
    rows.forEach(r => { r.h = r.y1 - r.y0; r.text = joinWords(r.words); r.conf = confOf(r.words); });

    // —— 表格列结构 ——
    // tableBands：由版面分析给出的表格纵向区间（像素坐标）。给了就只允许区间内的行参与列对齐，
    // 避免把跨列的普通段落行误当成表格行（段落仍然保持整行文本）；没给则用"过半行都跨列"的严格启发。
    const bands = Array.isArray(opts.tableBands) && opts.tableBands.length ? opts.tableBands : null;
    const inBand = r => { const c = (r.y0 + r.y1) / 2; return bands.some(b => c >= b[0] && c <= b[1]); };
    let bounds = detectColumns(bands ? rows.filter(inBand) : rows, bodyH);
    // —— 密文列锁定 ——
    // 发票密码区是一串右置的等宽编码，正常表格补空格是预期行为，不应视为异常；
    // 但密文长度每行略有差异时，按"词中心"归列可能让个别行跨过相邻列边界而漂移。
    // 这里不改动列边界，只在识别出的列结构里统计密文词最常落入的那一列（众数），
    // 然后把所有密文词统一锁到该列，使密文列与左侧标签列、右侧金额列稳定对应。
    let cipherCol = -1;
    function colByMid(w) {
      const c = (w.x0 + w.x1) / 2; let idx = 0;
      while (idx < bounds.length && c >= bounds[idx]) idx++;
      return idx;
    }
    if (bounds) {
      const scope = bands ? rows.filter(inBand) : rows;
      const tally = new Map();
      scope.forEach(r => r.words.forEach(w => { if (isCipherWord(w.t)) { const k = colByMid(w); tally.set(k, (tally.get(k) || 0) + 1); } }));
      let bestN = 0;
      tally.forEach((n, k) => { if (n > bestN) { bestN = n; cipherCol = k; } });
    }
    let tableFlags = new Array(rows.length).fill(false);
    if (bounds) {
      rows.forEach((r, i) => {
        if (bands && !inBand(r)) return;
        tableFlags[i] = bounds.some(b => r.words.some(w => (w.x0 + w.x1) / 2 < b) && r.words.some(w => (w.x0 + w.x1) / 2 >= b));
      });
      const flagged = tableFlags.filter(Boolean).length;
      const valid = bands ? flagged >= 2 : (flagged >= 2 && flagged / rows.length >= 0.5);
      if (!valid) { tableFlags.fill(false); bounds = null; }
    }
    function cellsOf(r) {
      const k = bounds.length + 1, cells = Array.from({ length: k }, () => []);
      r.words.forEach(w => {
        // 密文词锁定到众数列（长度变化不改变归属）；其余词仍按中心归列
        const idx = (cipherCol >= 0 && isCipherWord(w.t)) ? cipherCol : colByMid(w);
        cells[idx].push(w);
      });
      return cells.map(cw => joinWords(cw));
    }
    function tableText(cellRows) {
      const k = bounds.length + 1, widths = new Array(k).fill(0);
      cellRows.forEach(cs => cs.forEach((c, i) => { const w = displayWidth(c); if (w > widths[i]) widths[i] = w; }));
      return cellRows.map(cs => {
        let lastCol = k - 1; while (lastCol > 0 && !cs[lastCol]) lastCol--;
        let s = '';
        for (let i = 0; i <= lastCol; i++) s += i < lastCol ? padToWidth(cs[i], widths[i] + 2) : cs[i];
        return s.replace(/\s+$/, '');
      }).join('\n');
    }

    // 正文列右边界（用于判断"上一行写到行尾 → 折行"）
    let colRight = 0;
    const nonTable = rows.filter((r, i) => !tableFlags[i]);
    nonTable.forEach(r => { if (r.x1 > colRight) colRight = r.x1; });

    const items = [];
    let curPara = null, curItem = null, tableRun = null;

    function flushPara() {
      if (curPara) { items.push({ type: 'p', text: curPara.text, x0: curPara.x0, x1: curPara.x1 }); curPara = null; }
    }
    function flushItem() {
      if (curItem) { items.push({ type: 'li', marker: curItem.marker, text: curItem.text, x0: curItem.x0 }); curItem = null; }
    }
    function flushTable() {
      if (tableRun) { items.push({ type: 'table', rows: tableRun, text: tableText(tableRun) }); tableRun = null; }
    }
    function flushAll() { flushPara(); flushItem(); flushTable(); }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (tableFlags[i]) {
        flushPara(); flushItem();
        if (!tableRun) tableRun = [];
        tableRun.push(cellsOf(r));
        continue;
      }
      if (tableRun) flushTable();

      const ratio = r.h / bodyH;
      const isTitle = r.text.length > 0 && r.text.length <= 40 && r.conf >= 55 && ratio >= 1.2;
      if (isTitle) {
        flushAll();
        const level = ratio >= 1.7 ? 1 : ratio >= 1.38 ? 2 : 3;
        items.push({ type: 'h' + level, text: r.text, x0: r.x0 });
        continue;
      }

      const m = LIST_RE.exec(r.text);
      // 列表项：标记后必须还有内容，且标记不是整行（避免把纯数字金额行当列表）
      const isList = !!m && m[2].length > 0;
      if (isList) {
        flushPara(); flushItem();
        curItem = { marker: m[1].trim(), text: m[2].trim(), x0: r.x0, y1: r.y1 };
        continue;
      }
      if (curItem) {
        // 列表续行：缩进且未到句末
        const gapY = r.y0 - curItem.y1;
        if (r.x0 >= curItem.x0 + 0.4 * bodyH && gapY <= 1.0 * bodyH && !SENT_END.test(curItem.text)) {
          curItem.text = joinPara(curItem.text, r.text); curItem.y1 = r.y1;
          continue;
        }
        flushItem();
      }
      // 段落折行合并
      if (curPara) {
        const prev = curPara.last;
        const gapY = r.y0 - prev.y1;
        const aligned = Math.abs(r.x0 - prev.x0) <= 0.75 * bodyH || Math.abs(r.x0 - curPara.x0) <= 0.75 * bodyH;
        const normalGap = gapY <= 0.95 * bodyH && gapY >= -0.3 * bodyH;
        const prevFull = prev.x1 >= colRight - Math.max(1.8 * bodyH, 36);
        const noEnd = !SENT_END.test(prev.text);
        if (aligned && normalGap && prevFull && noEnd) {
          curPara.text = joinPara(curPara.text, r.text); curPara.last = r;
          curPara.x1 = Math.max(curPara.x1, r.x1); curPara.y1 = r.y1;
          continue;
        }
        flushPara();
      }
      curPara = { text: r.text, x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, last: r };
    }
    flushAll();

    // 组装纯文本：标题与段落以空行分隔；列表逐行；表格块前后空行
    let out = '';
    items.forEach(it => {
      if (it.type === 'table') {
        if (out && !/\n\n$/.test(out)) out += '\n';
        out += it.text + '\n\n';
      } else if (it.type === 'li') {
        out += it.marker + ' ' + it.text + '\n';
      } else if (it.type[0] === 'h') {
        out += it.text + '\n\n';
      } else {
        out += it.text + '\n\n';
      }
    });
    let text = out.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();

    let confSum = 0, confN = 0, chars = 0;
    rows.forEach(r => { r.words.forEach(w => { const l = Math.max(1, w.t.length); confSum += w.conf * l; confN += l; }); });
    chars = text.replace(/\s/g, '').length;
    const stats = {
      lines: rows.length, chars,
      conf: confN ? Math.round(confSum / confN * 10) / 10 : 0,
      headings: items.filter(it => it.type[0] === 'h').length,
      lists: items.filter(it => it.type === 'li').length,
      tables: items.filter(it => it.type === 'table').length
    };
    return { text, items, stats };
  }

  // 安全转义并渲染排版预览（标题/段落/列表/等宽表格），只呈现、不改字
  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toPreviewHtml(model) {
    if (!model || !model.items || !model.items.length) return '<p class="op-empty">（未识别到文字）</p>';
    let html = '', inList = false;
    const closeList = () => { if (inList) { html += '</ul>'; inList = false; } };
    model.items.forEach(it => {
      if (it.type === 'gap') { closeList(); return; }
      if (it.type === 'li') {
        if (!inList) { html += '<ul class="op-list">'; inList = true; }
        html += '<li><span class="op-mk">' + escHtml(it.marker) + '</span><span class="op-li-t">' + escHtml(it.text) + '</span></li>';
        return;
      }
      closeList();
      if (it.type === 'table') html += '<pre class="op-table">' + escHtml(it.text) + '</pre>';
      else if (it.type[0] === 'h') html += '<div class="op-h op-' + it.type + '">' + escHtml(it.text) + '</div>';
      else html += '<p class="op-p">' + escHtml(it.text) + '</p>';
    });
    closeList();
    return html;
  }

  // 多路识别结果择优评分：置信度平方 × 有效字符数（低置信噪声会被平方压低）
  function scoreCandidate(model) {
    if (!model || !model.stats) return -1;
    const c = Math.max(0, Math.min(100, model.stats.conf));
    return model.stats.chars * Math.pow(c / 100, 2);
  }

  /* ============================ 5. 浏览器端流水线 ============================ */

  function makeCanvas(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function grayToCanvas(g) {
    const c = makeCanvas(g.w, g.h), ctx = c.getContext('2d');
    const im = ctx.createImageData(g.w, g.h), out = im.data, d = g.data;
    for (let i = 0, j = 0; i < d.length; i++, j += 4) { out[j] = out[j + 1] = out[j + 2] = d[i]; out[j + 3] = 255; }
    ctx.putImageData(im, 0, 0);
    return c;
  }
  function cropGray(g, x0, y0, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const src = (y + y0) * g.w + x0;
      out.set(g.data.subarray(src, src + w), y * w);
    }
    return { w, h, data: out };
  }
  function grayFromCanvas(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return toGray({ width: canvas.width, height: canvas.height, data: im.data });
  }

  // 文件/位图 → 原始灰度（限制解码像素总量，超大图先按比例降采样再交给预处理放大/缩小）
  async function fileToGray(file) {
    let bmp;
    if (typeof createImageBitmap === 'function') {
      try { bmp = await createImageBitmap(file); } catch (e) { bmp = null; }
    }
    if (!bmp) {
      bmp = await new Promise((res, rej) => {
        const img = new Image(), url = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(url); res(img); };
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('图片解码失败')); };
        img.src = url;
      });
    }
    const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
    if (!w0 || !h0) throw new Error('图片尺寸无效');
    const MAXPIX = 24e6;
    let k = 1;
    if (w0 * h0 > MAXPIX) k = Math.sqrt(MAXPIX / (w0 * h0));
    const cw = Math.max(1, Math.round(w0 * k)), ch = Math.max(1, Math.round(h0 * k));
    const c = makeCanvas(cw, ch), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(bmp, 0, 0, cw, ch);
    if (bmp.close) { try { bmp.close(); } catch (e) { /* 忽略 */ } }
    return grayFromCanvas(c);
  }

  // 预处理：返回 { A: 灰度增强图, B: 二值图, info, layout }
  function preprocess(gray, opts) {
    opts = opts || {};
    const info = { inverted: !!gray.inverted };
    let g = { w: gray.w, h: gray.h, data: gray.data };
    // 尺寸归一：小图放大（字符高度过小时 LSTM 准确率明显下降），超大图缩小
    let scale = 1;
    if (g.w < 1000) scale = Math.min(3, 1900 / g.w);
    else if (g.w > 2400) scale = 2400 / g.w;
    if (Math.abs(scale - 1) > 0.02) g = resizeGray(g, scale);
    info.scale = Math.round(scale * 100) / 100;
    if (!opts.enhance) return { A: g, B: null, R: g, info, layout: null, tableBands: null };
    let R = g;   // 未增强的原始灰度（缩放一致），作为分栏裁剪的对照候选

    const q = analyzeQuality(g);
    info.quality = q;
    const noiseRaw = estimateNoise(g);   // 在归一化/锐化之前估计原始高频噪声，避免被后续处理放大或掩盖
    info.noiseRaw = Math.round(noiseRaw * 100) / 100;
    // 1) 光照归一（消除阴影、渐变、暗角，同时拉平低对比度底色）
    g = backgroundNormalize(g, Math.max(12, Math.round(Math.min(g.w, g.h) / 18)));
    // 2) 对比度拉伸（低对比度时）
    if (q.contrast < 200) g = contrastStretch(g, 0.5, 99.5);
    // 3) 锐化（模糊图加强）
    g = unsharp(g, q.lapVar < 180 ? 0.9 : 0.25);
    // 4) 去噪（原始图高频噪声明显时做 3×3 中值，压椒盐/颗粒噪点而不糊笔画）
    if (noiseRaw > 1.5) g = median3(g);
    const A = g;
    // 5) Sauvola 自适应二值化（备选路 + 版面/倾角分析底图）
    const win = odd(Math.max(21, Math.min(51, Math.round(g.w / 45))));
    let B = sauvola(g, win, 0.2);
    // 6) 倾斜校正：用 Otsu 二值图估计倾角（比 Sauvola 对倾斜边缘更稳）
    const otsuThr = otsu(g);
    const inkMap = new Uint8Array(g.w * g.h);
    for (let i = 0; i < inkMap.length; i++) inkMap[i] = g.data[i] <= otsuThr ? 0 : 255;
    const angle = deskewAngle(inkMap, g.w, g.h, 8);
    info.angle = angle;
    info.otsuThr = otsuThr;
    let A2 = A, B2 = B;
    if (angle) { A2 = rotate(A, angle, 255); B2 = rotate(B, angle, 255); R = rotate(R, angle, 255); }
    // 7) 版面分析
    const layout = analyzeLayout(B2.data, B2.w, B2.h);
    info.layout = { splitX: layout.splitX, hasTable: layout.hasTable, lineH: layout.lineH, bands: layout.bands.length, tableBands: layout.tableBands };
    return { A: A2, B: B2, R, info, layout, tableBands: layout.tableBands };
  }
  function estimateNoise(g) {
    // 用 3×3 均值模糊之差估计高频能量（仅在平坦区统计，避免文字边缘干扰）
    const w = g.w, h = g.h, d = g.data; let sum = 0, n = 0;
    for (let y = 2; y < h - 2; y += 2) {
      for (let x = 2; x < w - 2; x += 2) {
        const i = y * w + x, c = d[i];
        const local = [d[i - 1], d[i + 1], d[i - w], d[i + w]];
        if (local.every(v => Math.abs(v - c) < 40) && c > 40) { sum += Math.abs(c - (local[0] + local[1] + local[2] + local[3]) / 4); n++; }
      }
    }
    return n > 200 ? sum / n * 2 : 0;
  }

  async function recognizeCanvas(worker, gray, psm, tableBands) {
    await worker.setParameters({ tessedit_pageseg_mode: String(psm), preserve_interword_spaces: '1', user_defined_dpi: '300' });
    const canvas = grayToCanvas(gray);
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true, hocr: false, tsv: false });
    return rebuild(data && data.blocks, { tableBands: tableBands || null });
  }

  // 双栏页顶部通栏区（标题）下边界：splitX 两侧 ±14px 内有墨迹的行视为通栏行。
  // 返回通栏区底部 y；无通栏内容返回 0；通栏内容深入正文（>45% 页高）返回 -1（不是干净双栏，放弃分栏）
  function findHeaderBottom(bin, w, h, splitX) {
    const x0 = Math.max(0, splitX - 14), x1 = Math.min(w - 1, splitX + 14);
    let last = -1;
    for (let y = 0; y < h; y++) {
      const off = y * w; let c = 0;
      for (let x = x0; x <= x1; x++) if (bin[off + x] < 128) { c++; if (c >= 2) break; }
      if (c >= 2) last = y;
    }
    if (last < 0) return 0;
    if (last > h * 0.45) return -1;
    return Math.min(h - 1, last + Math.round(h * 0.012) + 4);
  }

  // 主入口：worker 由 ui.js 创建（复用、可终止）；file 为图片 File/Blob
  // opts: { enhance: boolean, psm: number, onStage: fn(text), isCancelled: fn }
  // 返回 { text, html, model, info, textRaw }
  async function run(worker, file, opts) {
    opts = opts || {};
    const stage = opts.onStage || function () {};
    const cancelled = () => !!(opts.isCancelled && opts.isCancelled());
    const enhance = opts.enhance !== false;
    if (!enhance) {
      stage('本地 OCR 识别中');
      await worker.setParameters({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '1', user_defined_dpi: '300' });
      const { data } = await worker.recognize(file, {}, { blocks: true, text: true, hocr: false, tsv: false });
      const model = rebuild(data && data.blocks, {});
      const raw = (data && data.text) || '';
      return { text: raw ? raw.trim() : model.text, html: toPreviewHtml(model), model, info: { mode: 'plain', stats: model.stats, conf: model.stats.conf, chosen: '直接识别原图' }, textRaw: raw };
    }
    stage('正在读取图片并预处理…');
    const gray = await fileToGray(file);           // 原始灰度（仅去彩底/反相）
    if (cancelled()) throw new Error('OCR_CANCELLED');
    stage('正在预处理（去红章 / 光照归一 / 锐化 / 纠偏）…');
    const pre = preprocess(gray, { enhance: true });
    if (cancelled()) throw new Error('OCR_CANCELLED');
    const info = pre.info;
    info.mode = 'enhanced';
    const psm = opts.psm || 3;   // 整页用 PSM 3 自动版面（带表格线/多块混排更稳）
    info.candidates = [];
    const tb = pre.tableBands || null;

    // 双栏：在空白带中线处切分；顶部通栏（标题）单独识别，正文左右栏分别识别后按「先左后右」合并
    let colPlan = null;
    if (pre.layout && pre.layout.splitX && !pre.layout.hasTable) {
      const sx = pre.layout.splitX, W = pre.A.w, H = pre.A.h;
      if (sx > W * 0.2 && sx < W * 0.8) {
        const hb = findHeaderBottom(pre.B.data, W, H, sx);
        if (hb >= 0) colPlan = { sx, W, H, hb };
        else info.splitAborted = true;
      }
    }

    let baseModel = null;
    if (!colPlan) {
      // 候选对照：原图灰度的整页直识别（PSM 3、不增强），在增强结果明显更差时回退
      stage('正在识别（原图直识别 · 对照基线）…');
      baseModel = await recognizeCanvas(worker, pre.R, 3, tb);
      info.candidates.push({ name: '原图直识别', conf: baseModel.stats.conf, chars: baseModel.stats.chars, score: Math.round(scoreCandidate(baseModel)) });
      baseModel.tag = '原图直识别';
      if (cancelled()) throw new Error('OCR_CANCELLED');
    } else {
      info.columns = 2;
      const { sx, W, H, hb } = colPlan;
      const segs = [];
      if (hb > 12) segs.push({ x: 0, y: 0, w: W, h: hb, tag: '通栏标题' });
      segs.push({ x: 0, y: hb, w: sx, h: H - hb, tag: '左栏' });
      segs.push({ x: sx, y: hb, w: W - sx, h: H - hb, tag: '右栏' });
      const parts = [];
      for (const seg of segs) {
        stage('正在识别（' + seg.tag + '）…');
        const cands = [{ g: cropGray(pre.A, seg.x, seg.y, seg.w, seg.h), tag: seg.tag + '·增强灰度' }];
        cands.push({ g: cropGray(pre.R, seg.x, seg.y, seg.w, seg.h), tag: seg.tag + '·原图灰度' });
        cands.push({ g: cropGray(pre.B, seg.x, seg.y, seg.w, seg.h), tag: seg.tag + '·自适应二值', weakOnly: true });
        const best = await pickBlock(worker, cands, 6, info, null);   // 分栏/标题块用 PSM 6（单一文本块）最稳
        if (cancelled()) throw new Error('OCR_CANCELLED');
        best.title = seg.tag === '通栏标题';
        parts.push(best);
      }
      // 合并：通栏标题 + 左栏 + 右栏
      const header = parts.length === 3 ? parts[0] : null;
      const cols = header ? [parts[1], parts[2]] : [parts[0], parts[1]];
      const style = parts.map(p => (p.tag.split('·')[1] || '')).filter(Boolean);
      info.chosen = style.join(' + ') + (header ? '（含通栏标题）' : '');
      return mergeParts(header ? [header].concat(cols) : cols, info);
    }

    stage('正在识别（增强 · 整页）…');
    const best = await pickBest(worker, pre.A, pre.B, psm, info, tb);
    if (cancelled()) throw new Error('OCR_CANCELLED');
    const enhResult = finish(best, info);
    return chooseFinal(baseModel, enhResult, info);
  }

  // 单块择优（整页）：增强灰度 → 质量不理想时再试自适应二值
  async function pickBest(worker, gA, gB, psm, info, tableBands) {
    const a = await recognizeCanvas(worker, gA, psm, tableBands);
    let best = a, tag = '灰度增强';
    info.candidates.push({ name: '灰度增强', conf: a.stats.conf, chars: a.stats.chars, score: Math.round(scoreCandidate(a)) });
    if (gB && (a.stats.conf < 86 || a.stats.chars < 25)) {
      const b = await recognizeCanvas(worker, gB, psm, tableBands);
      info.candidates.push({ name: '自适应二值', conf: b.stats.conf, chars: b.stats.chars, score: Math.round(scoreCandidate(b)) });
      if (scoreCandidate(b) > scoreCandidate(a)) { best = b; tag = '自适应二值'; }
    }
    best.tag = tag;
    return best;
  }

  // 分块择优（双栏/标题）：逐个候选通道识别，按 scoreCandidate 取最高；weakOnly 通道仅在当前最佳置信度 < 86 时补测
  async function pickBlock(worker, cands, psm, info, tableBands) {
    let best = null;
    for (const c of cands) {
      if (c.weakOnly && best && best.stats.conf >= 86) continue;
      const m = await recognizeCanvas(worker, c.g, psm, tableBands);
      info.candidates.push({ name: c.tag, conf: m.stats.conf, chars: m.stats.chars, score: Math.round(scoreCandidate(m)) });
      if (!best || scoreCandidate(m) > scoreCandidate(best)) { best = m; best.tag = c.tag; }
    }
    return best;
  }

  function finish(best, info) {
    info.chosen = best.tag || '灰度增强';
    info.conf = best.stats.conf;
    info.stats = best.stats;
    return { text: best.text, html: toPreviewHtml(best), model: best, info, textRaw: best.text };
  }

  // 最终择优：增强候选默认优先；只有"原图直识别"明显更可信（置信度高出阈值且字符量不缩水）时才回退基线
  function chooseFinal(base, enh, info) {
    if (!base) return enh;
    const b = base.stats, e = enh.model.stats;
    const diff = b.conf - e.conf;
    const useBase = b.chars >= e.chars * 0.9 && ((diff >= 2.5 && b.conf >= 80) || (diff >= 8 && b.conf >= 70));
    if (useBase) {
      info.fallback = true;
      info.enhChosen = info.chosen;
      info.chosen = '原图直识别（增强候选置信度不足，已回退基线）';
      info.conf = b.conf; info.stats = b;
      return { text: base.text, html: toPreviewHtml(base), model: base, info, textRaw: base.text };
    }
    return enh;
  }

  function mergeParts(parts, info) {
    const items = [];
    parts.forEach((p, i) => {
      if (i > 0 && p.items.length) items.push({ type: 'gap' });
      p.items.forEach(it => items.push(it));
    });
    const text = parts.map(p => p.text).filter(Boolean).join('\n\n');
    const stats = { lines: 0, chars: text.replace(/\s/g, '').length, conf: 0, headings: 0, lists: 0, tables: 0 };
    let cs = 0, cn = 0;
    parts.forEach(p => {
      stats.lines += p.stats.lines; stats.headings += p.stats.headings;
      stats.lists += p.stats.lists; stats.tables += p.stats.tables;
      cs += p.stats.conf * p.stats.chars; cn += p.stats.chars;
    });
    stats.conf = cn ? Math.round(cs / cn * 10) / 10 : 0;
    const model = { text, items, stats };
    info.conf = stats.conf; info.stats = stats;
    return { text: text, html: toPreviewHtml(model), model, info, textRaw: text };
  }

  const api = {
    // 像素
    toGray, histogram, percentile, contrastStretch, backgroundNormalize, unsharp, boxBlur3, median3, sauvola, otsu, analyzeQuality,
    // 几何
    resizeGray, rotate, deskewAngle,
    // 版面
    analyzeLayout, detectColumns,
    // 文本
    isCJK, displayWidth, padToWidth, joinWords, joinPara, isCipherWord, clusterRows, collectLines, rebuild, toPreviewHtml, escHtml, scoreCandidate,
    // 浏览器
    preprocess, preprocessFile: async function (file, opts) { const g = await fileToGray(file); return preprocess(g, opts); },
    fileToGray, grayToCanvas, run
  };

  global.OcrEnhance = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
