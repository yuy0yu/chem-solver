/* engine3d.js —— 轻量 3D 软件渲染引擎（零外部依赖，离线自包含 · 拆解再组合动画版）
 * 能力：Phong 光照球体 / 双色化学键 / 透视投影 / 拖拽旋转 / 滚轮缩放 / 自动摆动
 * 化学反应动画（拆解再组合，原子全程不透明）：
 *   反应物稳定 → 化学键收缩断裂、原子飞散成自由态 → 原子重新排列 →
 *   原子飞向生成物位置、新键伸长形成 → 生成物稳定。
 *   键用几何收缩/伸长表现断裂与形成，电子沿路径发光迁移，可播放/暂停/变速/重播/拖动。
 */
(function () {
  "use strict";
  function hex2rgb(h) {
    h = String(h || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16); if (isNaN(n)) n = 0x888888;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function mix(c, t, a) {
    return "rgb(" + Math.round(c.r + (t.r - c.r) * a) + "," + Math.round(c.g + (t.g - c.g) * a) + "," + Math.round(c.b + (t.b - c.b) * a) + ")";
  }
  function lighten(hex, a) { return mix(hex2rgb(hex), { r: 255, g: 255, b: 255 }, a); }
  function darken(hex, a) { return mix(hex2rgb(hex), { r: 0, g: 0, b: 0 }, a); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  // 标签的「阶段透明度」：反应物一侧的标注只在反应物阶段有意义，
  // 生成物一侧的标注只在生成物阶段有意义。全程常显会让 24 个编号同时挤在
  // 自由原子的小团上（实测压字 52 对），也会让「生成物」标注悬在空画布上。
  function arrowAlpha(mt) {
    var a = 1;
    if (mt > 0.16) a = 1 - smooth((mt - 0.16) / 0.12);
    if (mt > 0.80) a = Math.max(a, smooth((mt - 0.80) / 0.12));
    return clamp(a, 0, 1);
  }
  function labelAlpha(l, mt) {
    if (l.fade === "react") {          // 反应物标题 / 反应物编号：0.30 起淡出，之后不再出现
      if (mt <= 0.30) return 1;
      return clamp(1 - smooth((mt - 0.30) / 0.14), 0, 1);
    }
    if (l.fade === "prod") {           // 生成物标题 / 生成物编号：0.58 起淡入
      if (mt <= 0.58) return 0;
      return clamp(smooth((mt - 0.58) / 0.14), 0, 1);
    }
    if (l.fade === "arrow") {
      // 「转移 N 个电子」说的是电子迁移这件事：只在电子真的在飞的窗口里显示。
      // 画布上并没有画箭头线（取景是分阶段的，箭头那段常整段在画布外），
      // 生成物阶段单独留着这句话等于给了一句没有指向的说明。
      return clamp(Math.min(arrowAlpha(mt),
                            smooth((mt - 0.04) / 0.06), 1 - smooth((mt - 0.52) / 0.10)), 0, 1);
    }
    return 1;
  }

  // —— Phong 光照球体精灵缓存（离屏预渲染一次，逐帧 drawImage 复用）——
  var _spriteCache = {}, SPRITE = 96;
  function norm3(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function sphereSprite(color) {
    if (_spriteCache[color]) return _spriteCache[color];
    var c = (typeof document !== "undefined") ? document.createElement("canvas") : null;
    if (!c) return null;
    c.width = c.height = SPRITE;
    var cx = SPRITE / 2, cy = SPRITE / 2, R = SPRITE / 2 - 2;
    var ctx = c.getContext("2d"), img = ctx.createImageData(SPRITE, SPRITE), d = img.data;
    var base = hex2rgb(color);
    var L1 = norm3([-0.55, -0.62, 0.72]), L2 = norm3([0.6, 0.5, 0.35]), V = [0, 0, 1];
    var H1 = norm3([L1[0] + V[0], L1[1] + V[1], L1[2] + V[2]]);
    for (var y = 0; y < SPRITE; y++) for (var x = 0; x < SPRITE; x++) {
      var nx = (x - cx) / R, ny = (y - cy) / R, r2 = nx * nx + ny * ny, idx = (y * SPRITE + x) * 4;
      if (r2 > 1) { d[idx + 3] = 0; continue; }
      var nz = Math.sqrt(1 - r2), N = [nx, ny, nz];
      var diff1 = Math.max(0, dot3(N, L1)), diff2 = Math.max(0, dot3(N, L2));
      var spec = Math.pow(Math.max(0, dot3(N, H1)), 34), rim = Math.pow(1 - nz, 3);
      var lum = 0.24 + 0.68 * diff1 + 0.18 * diff2;
      var rr = base.r * lum + 255 * spec * 0.92 + base.r * rim * 0.30;
      var gg = base.g * lum + 255 * spec * 0.92 + base.g * rim * 0.30;
      var bb = base.b * lum + 255 * spec * 0.92 + base.b * rim * 0.30;
      var edge = Math.min(1, (1 - Math.sqrt(r2)) * R * 0.9);
      d[idx] = clamp(rr, 0, 255); d[idx + 1] = clamp(gg, 0, 255); d[idx + 2] = clamp(bb, 0, 255);
      d[idx + 3] = clamp(edge * 255, 0, 255);
    }
    ctx.putImageData(img, 0, 0);
    _spriteCache[color] = c;
    return c;
  }

  function Engine3D(canvas, scene) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.scene = scene || {};
    this.baseYaw = typeof scene.baseYaw === "number" ? scene.baseYaw : -0.35;
    this.swing = typeof scene.swing === "number" ? scene.swing : 0.35;
    this.persp = typeof scene.persp === "number" ? scene.persp : 1;
    // pitch 符号决定「从上往下看」还是「从下往上看」：投影里 y2 = py*cos(p) - z1*sin(p)，
    // p 为负时 +z（靠近相机）反而在屏幕上更高，等于相机在物体下方仰视 ——
    // 分子场景里只是轻微仰视，但实验台面会被看成一块从杯底斜穿出去的板子（实测）。
    // parts 场景在 _partsInit 里把 basePitch 改成 +0.42 俯视，这里只负责留出入口。
    this.basePitch = typeof scene.pitch === "number" ? scene.pitch : -0.42;
    this.yaw = this.baseYaw; this.pitch = this.basePitch;
    this.dist = scene.dist || 17; this.center = scene.center || [0, 0, 0];
    this.focal = 560; this.autoRotate = (this.scene.autorotate !== false); this.phase = 0;
    this.fitSwing = 1; this.fitFull = 1; this.fitK = 1;
    this.fitDist = this.dist; this.fitDistFull = this.dist;
    this.zoom = 1; this.panX = 0; this.panY = 0;
    this.w = 0; this.h = 0; this._needResize = true;
    this.dragging = false; this.lastX = 0; this.lastY = 0;

    this.anim = this.scene.animation || null;
    this.atoms = (this.anim && this.anim.atoms) || [];
    this.playing = !!this.anim;
    this.mt = 0;          // 反应进程 0..1
    this.drift = 0;       // 自由态漂动相位
    this.elapsed = 0;     // 电子流时间(ms)
    this.speed = 1; this.lastTs = 0;

    // —— 分子页交互扩展 ——
    // sectionMode：0 关闭 / 1 半剖（切掉靠近观察者的一半）/ 2 深剖（切得更深）
    // explode：0~1 的分解程度，沿「内容中心 → 原子」方向整体外推
    // pickCb：点击原子或化学键时的回调；_hit 保存本帧可拾取区域
    this.sectionMode = 0;
    this.explode = 0;
    this.explodeTarget = 0;
    this.pickCb = null;
    this._hit = [];
    this.picked = null;
    this._ov = null; this._ovAt = 0;   // DOM 覆盖层矩形缓存（分步条/工具条/图例/徽章）
    this._downX = 0; this._downY = 0; this._moved = 0;

    this._bind(); this.resize(); this._watch();
    var self = this;
    window.addEventListener("resize", function () { self.resize(); });
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // 量尺寸：优先 getBoundingClientRect（含亚像素），再退回 clientWidth/Height，
  // 最后才用父容器兜底。绝不回退成固定 640×460 —— 旧代码就是在这里静默回退，
  // 结果位图被定死 640×460、CSS 却拉到 812×1063，画面被纵向压扁到 0.43 倍。
  Engine3D.prototype._measure = function () {
    var el = this.canvas, w = 0, h = 0;
    if (el && el.getBoundingClientRect) {
      var r = el.getBoundingClientRect();
      w = Math.round(r.width); h = Math.round(r.height);
    }
    if (!w && el) w = Math.round(el.clientWidth || 0);
    if (!h && el) h = Math.round(el.clientHeight || 0);
    if (!w && el && el.parentElement) w = Math.round(el.parentElement.clientWidth || 0);
    if (!h && el && el.parentElement) h = Math.round(el.parentElement.clientHeight || 0);
    return [w, h];
  };
  // 幂等：尺寸没变直接返回，避免 ResizeObserver 反复触发 _fit()。
  // 0 保护：量不到就只标记待重试，由 loop() 在下一帧补量。
  Engine3D.prototype.resize = function () {
    var wh = this._measure(), w = wh[0], h = wh[1];
    if (!w || !h) { this._needResize = true; return false; }
    var dpr = window.devicePixelRatio || 1;
    var bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
    if (w === this.w && h === this.h && bw === this.canvas.width && bh === this.canvas.height) {
      this._needResize = false; return true;
    }
    this.canvas.width = bw; this.canvas.height = bh;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h; this._needResize = false; this._fit();
    return true;
  };
  // iframe 被父页面改高/改宽时，iframe 内部的 window.resize 不一定触发
  // （父页面只改 iframe 的 style.height，不改自身窗口尺寸）。
  // 必须直接观察画布的父容器 —— 也就是 .stage —— 才能真正响应高度变化。
  Engine3D.prototype._watch = function () {
    var self = this;
    if (typeof ResizeObserver === "undefined") return;
    var target = (this.canvas && this.canvas.parentElement) || this.canvas;
    if (!target) return;
    try {
      this._ro = new ResizeObserver(function () { self.resize(); });
      this._ro.observe(target);
      if (target !== this.canvas) this._ro.observe(this.canvas);
    } catch (e) { this._ro = null; }
  };

  // DOM 覆盖层安全区：分步条、工具按钮、图例、验真徽章、说明卡都浮在画布上。
  // 画布内的文字（「反应物」「生成物」「转移 N 个电子」）原先不知道它们的存在，
  // 于是「反应物」被 ① 分步条压住、「生成物」被图例上沿压住（1440 与 390 实测）。
  // 这里把父容器里真正显示、且与画布相交的兄弟元素量成画布坐标系矩形，供标签让位。
  // 窄屏断点下分步条/工具条改成了 position:static（占位而非叠加），它们的矩形
  // 与画布不相交，自然被过滤掉，不会白白挤走标签。
  Engine3D.prototype._overlayRects = function () {
    var now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    if (this._ov && now - this._ovAt < 400) return this._ov;
    this._ovAt = now;
    var out = [];
    var stage = this.canvas && this.canvas.parentElement;
    var cv = (this.canvas && this.canvas.getBoundingClientRect) ? this.canvas.getBoundingClientRect() : null;
    if (!stage || !cv || !cv.width || !cv.height) { this._ov = out; return out; }
    var kids = stage.children || [];
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (!el || el === this.canvas || !el.getBoundingClientRect) continue;
      var cs = (typeof getComputedStyle === "function") ? getComputedStyle(el) : null;
      if (cs && (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") < 0.15)) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      var x = r.left - cv.left, y = r.top - cv.top;
      if (x >= cv.width || y >= cv.height || x + r.width <= 0 || y + r.height <= 0) continue;
      out.push({ x: x, y: y, w: r.width, h: r.height });
    }
    this._ov = out;
    return out;
  };

  // 取景用点：原子三个关键位置 + 静态标签
  Engine3D.prototype._basePoints = function () {
    var pts = [];
    // 取景必须把「球的半径」也算进去：只取球心会让画面边缘的球被切掉半个。
    this.atoms.forEach(function (a) {
      var r = a.r || 0;
      [a.start, a.pool, a.end].forEach(function (p) {
        if (!p) return;
        pts.push([p[0] + r, p[1], p[2]], [p[0] - r, p[1], p[2]],
                 [p[0], p[1] + r, p[2]], [p[0], p[1] - r, p[2]],
                 [p[0], p[1], p[2] + r], [p[0], p[1], p[2] - r]);
      });
    });
    (this.scene.labelPoints || []).forEach(function (p) { pts.push(p); });
    return pts;
  };
  // 反应动画的三组取景点：反应物位 / 自由原子位 / 生成物位。
  // 旧版只算一个「全程并集」的取景框，而动画任意一帧只占并集的约三分之一 ——
  // Zn+2H⁺ 时并集纵跨 8.7 个世界单位、单块只有 2.9，于是每帧填充率只有 2%~28%，
  // 分子缩成画布中间一小团。这里改成三套取景，按 mt 混合（见 _frame）。
  Engine3D.prototype._stageSets = function () {
    if (!this.atoms.length) return null;
    var sets = [[], [], []];
    var P = [[0, 1, 2], [3, 4, 5]];
    this.atoms.forEach(function (a) {
      var r = a.r || 0;
      // 自由态有 ±0.28 的漂动 + 0.035 呼吸，取景点要按漂移量外扩，
      // 否则 0.30~0.70 段原子会荡出画面边缘。
      [a.start, a.pool, a.end].forEach(function (p, k) {
        if (!p) return;
        var e = (k === 1) ? 0.34 : 0;
        var arr = sets[k];
        arr.push([p[0] + r + e, p[1], p[2]], [p[0] - r - e, p[1], p[2]],
                 [p[0], p[1] + r + e, p[2]], [p[0], p[1] - r - e, p[2]],
                 [p[0], p[1], p[2] + r + e], [p[0], p[1], p[2] - r - e]);
      });
    });
    return [sets[0].length ? sets[0] : null,
            sets[1].length ? sets[1] : null,
            sets[2].length ? sets[2] : null];
  };
  // 对一组点求「刚好装下」的取景：中心、距离、全周距离、居中补偿
  Engine3D.prototype._fitPoints = function (pts) {
    if (!pts || !pts.length || !this.w || !this.h) return null;
    var mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p[0] < mnx) mnx = p[0]; if (p[0] > mxx) mxx = p[0];
      if (p[1] < mny) mny = p[1]; if (p[1] > mxy) mxy = p[1];
      if (p[2] < mnz) mnz = p[2]; if (p[2] > mxz) mxz = p[2];
    }
    var center = [(mnx + mxx) / 2, (mny + mxy) / 2, (mnz + mxz) / 2];
    var d = this._solveDist(this.baseYaw - this.swing, this.baseYaw + this.swing, 12, pts, center);
    var dFull = this._solveDist(-Math.PI, Math.PI, 16, pts, center);
    var px = 0, py = 0;
    var bb = this._projBox(this.baseYaw - this.swing, this.baseYaw + this.swing, 12, d, pts, center);
    if (bb) {
      px = clamp(-(bb.x0 + bb.x1) / 2, -0.12 * this.w, 0.12 * this.w);
      py = clamp(-(bb.y0 + bb.y1) / 2, -0.12 * this.h, 0.12 * this.h);
    }
    return { center: center, dist: d, distFull: dFull, panX: px, panY: py,
             cRad: Math.max(1, Math.sqrt((mxx - mnx) * (mxx - mnx) + (mxy - mny) * (mxy - mny)) / 2) };
  };
  // 在投影空间里二分解出「刚好装下」的相机距离。
  // 旧版是先在 scene3d 里按 nominal=[1240,780] 估一個 dist，再用 _k() 按真实画布
  // 缩一次（0.88w/0.80h）—— 两套基准混用，且 nominal 与实际画布宽高比差得很远
  // （1.59 vs 0.89），于是横向被箭头撑满、纵向只剩 9%~37%。这里改成只用真实画布一套基准。
  Engine3D.prototype._solveDist = function (yawFrom, yawTo, steps, ptsArg, centerArg) {
    var pts = ptsArg || this._basePoints();
    if (!pts.length || !this.w || !this.h) return this.dist || 17;
    var c = centerArg || this.center, cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    var persp = this.persp, focal = this.focal;
    var tx = 0.92 * this.w / 2, ty = 0.86 * this.h / 2;
    var cs = [];
    for (var k = 0; k <= steps; k++) {
      var yy = yawFrom + (yawTo - yawFrom) * k / steps;
      cs.push([Math.cos(yy), Math.sin(yy)]);
    }
    function fits(d) {
      for (var yi = 0; yi < cs.length; yi++) {
        var cy = cs[yi][0], sy = cs[yi][1];
        for (var i = 0; i < pts.length; i++) {
          var px = pts[i][0] - c[0], py = pts[i][1] - c[1], pz = pts[i][2] - c[2];
          var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
          var y2 = py * cp - z1 * sp, z2 = py * sp + z1 * cp;
          var zcam = d - z2 * persp; if (zcam < 1) zcam = 1;
          var f = focal / zcam;
          if (Math.abs(x1 * f) > tx || Math.abs(y2 * f) > ty) return false;
        }
      }
      return true;
    }
    var lo = 4, hi = 600;
    if (!fits(hi)) return hi;
    for (var it = 0; it < 40; it++) { var mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    return hi;
  };
  Engine3D.prototype._projBox = function (yawFrom, yawTo, steps, d, ptsArg, centerArg) {
    var pts = ptsArg || this._basePoints();
    if (!pts.length || !this.w || !this.h) return null;
    var c = centerArg || this.center, cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    var persp = this.persp, focal = this.focal;
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (var k = 0; k <= steps; k++) {
      var yy = yawFrom + (yawTo - yawFrom) * k / steps, cy = Math.cos(yy), sy = Math.sin(yy);
      for (var i = 0; i < pts.length; i++) {
        var px = pts[i][0] - c[0], py = pts[i][1] - c[1], pz = pts[i][2] - c[2];
        var a1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
        var y2 = py * cp - z1 * sp, z2 = py * sp + z1 * cp;
        var zcam = d - z2 * persp; if (zcam < 1) zcam = 1;
        var f = focal / zcam, X = a1 * f, Y = -y2 * f;
        if (X < x0) x0 = X; if (X > x1) x1 = X;
        if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      }
    }
    return { x0: x0, x1: x1, y0: y0, y1: y1 };
  };
  Engine3D.prototype._fit = function () {
    this.fitSwing = 1; this.fitFull = 1; this.fitK = 1;   // 保留字段：单套取景后恒为 1
    this.panX = 0; this.panY = 0;
    if (!this.zoom) this.zoom = 1;
    this.stages = null; this._fr = null; this._frMt = -1;
    var pts = this._basePoints();
    if (!pts.length || !this.w || !this.h) {
      this.dist = this.scene.dist || 17; this.fitDist = this.dist; this.fitDistFull = this.dist;
      return;
    }
    // 三套阶段取景（反应物 / 自由原子 / 生成物）。动画任意一帧只落在其中一套上，
    // 用并集取景会永远填不满（见 _stageSets 注释）。
    var sets = this._stageSets();
    if (sets) {
      var s = [null, null, null];
      for (var sk = 0; sk < 3; sk++) if (sets[sk]) s[sk] = this._fitPoints(sets[sk]);
      // 某一阶段没有点（例如无 pool）就沿用相邻阶段，别让混合权重落到 null 上
      if (!s[0]) s[0] = s[1] || s[2];
      if (!s[1]) s[1] = s[0] || s[2];
      if (!s[2]) s[2] = s[1] || s[0];
      if (s[0] && s[1] && s[2]) this.stages = s;
    }
    // 并集取景保留为兜底 + 「转到背面」时的拉远基准 + 分解位移的尺度基准
    var mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p[0] < mnx) mnx = p[0]; if (p[0] > mxx) mxx = p[0];
      if (p[1] < mny) mny = p[1]; if (p[1] > mxy) mxy = p[1];
      if (p[2] < mnz) mnz = p[2]; if (p[2] > mxz) mxz = p[2];
    }
    this.center = [(mnx + mxx) / 2, (mny + mxy) / 2, (mnz + mxz) / 2];
    // 内容大致半径：分解位移的尺度基准（大分子推得多，小分子推得少）
    this._cRad = Math.max(1, Math.sqrt((mxx - mnx) * (mxx - mnx) + (mxy - mny) * (mxy - mny)) / 2);
    var uni = this._fitPoints(pts);
    if (uni) {
      this.fitDist = uni.dist; this.fitDistFull = uni.distFull;
      this.dist = this.fitDist;
      this.panX = uni.panX; this.panY = uni.panY;
    } else {
      this.fitDist = this._solveDist(this.baseYaw - this.swing, this.baseYaw + this.swing, 12);
      this.fitDistFull = this._solveDist(-Math.PI, Math.PI, 16);
      this.dist = this.fitDist;
      var bb = this._projBox(this.baseYaw - this.swing, this.baseYaw + this.swing, 12, this.fitDist);
      if (bb) {
        this.panX = clamp(-(bb.x0 + bb.x1) / 2, -0.12 * this.w, 0.12 * this.w);
        this.panY = clamp(-(bb.y0 + bb.y1) / 2, -0.12 * this.h, 0.12 * this.h);
      }
    }
  };
  // 当前帧的取景：按 mt 在「反应物 / 自由原子 / 生成物」三套取景之间混合，
  // 权重与 _atomPos 的位置插值完全一致（同一套时间函数），所以相机和原子同步移动，
  // 每一帧都框住当前那一团，而不是永远框住整段动画的并集。
  Engine3D.prototype._frame = function () {
    if (this._fr && this._frMt === this.mt) return this._fr;
    var s = this.stages;
    if (!s) return null;
    var m = this.mt, w = [0, 0, 0], t;
    if (m < 0.22) { w[0] = 1; }
    else if (m < 0.40) { t = smooth((m - 0.22) / 0.18); w[0] = 1 - t; w[1] = t; }
    else if (m < 0.60) { w[1] = 1; }
    else if (m < 0.78) { t = smooth((m - 0.60) / 0.18); w[1] = 1 - t; w[2] = t; }
    else { w[2] = 1; }
    var fr = { center: [0, 0, 0], panX: 0, panY: 0, dist: 0, distFull: 0 };
    for (var k = 0; k < 3; k++) {
      var st = s[k], wk = w[k];
      if (!st || wk <= 0) continue;
      fr.center[0] += st.center[0] * wk; fr.center[1] += st.center[1] * wk; fr.center[2] += st.center[2] * wk;
      fr.panX += st.panX * wk; fr.panY += st.panY * wk;
      fr.dist += st.dist * wk; fr.distFull += st.distFull * wk;
    }
    // 过渡段的实际外轮廓比两端插值出来的略大（两端形状不同），补 4%
    if (!(w[0] === 1 || w[1] === 1 || w[2] === 1) && fr.dist > 0) { fr.dist *= 1.04; fr.distFull *= 1.04; }
    this._fr = fr; this._frMt = this.mt;
    return fr;
  };
  // 拖动到摆动范围之外时逐步拉远，避免转到侧面被裁掉（原 _k() 的等价物，现在作用在 dist 上）
  Engine3D.prototype._dist = function () {
    var fr = this._frame();
    var base = (fr ? fr.dist : (this.fitDist || this.dist || 17)) || 17;
    var dev = Math.abs(this.yaw - this.baseYaw);
    if (dev > this.swing) {
      var full = (fr ? fr.distFull : (this.fitDistFull || base)) || base;
      var t = Math.min(1, (dev - this.swing) / 0.5);
      base = base + (full - base) * t;
    }
    // 分解视图把所有原子往外推，相机同步拉远一点，避免推到画布外
    if (this.explode > 0.001) base *= 1 + this.explode * 0.30;
    return base;
  };

  Engine3D.prototype._bind = function () {
    var self = this;
    function loc(e) {
      var r = self.canvas.getBoundingClientRect ? self.canvas.getBoundingClientRect() : { left: 0, top: 0 };
      return [(e.clientX - r.left) * (self.w / (r.width || 1)), (e.clientY - r.top) * (self.h / (r.height || 1))];
    }
    this.canvas.addEventListener("mousedown", function (e) {
      self.dragging = true; self.autoRotate = false;
      self.lastX = e.clientX; self.lastY = e.clientY;
      var q = loc(e); self._downX = q[0]; self._downY = q[1]; self._moved = 0;
    });
    // 松手时位移很小才算"点击"，否则是拖拽旋转 —— 不区分的话每次转视角都会弹说明卡。
    window.addEventListener("mouseup", function (e) {
      if (self.dragging && self._moved < 5) {
        var q = loc(e); self._firePick(q[0], q[1]);
      }
      self.dragging = false;
    });
    window.addEventListener("mousemove", function (e) {
      if (!self.dragging) return;
      var dx = e.clientX - self.lastX, dy = e.clientY - self.lastY;
      self.lastX = e.clientX; self.lastY = e.clientY;
      self._moved += Math.abs(dx) + Math.abs(dy);
      self.yaw += dx * 0.01; self.pitch += dy * 0.01;
      self.pitch = clamp(self.pitch, -1.45, 1.45);
    });
    this.canvas.addEventListener("wheel", function (e) {
      e.preventDefault(); self.zoomBy(e.deltaY > 0 ? 1.1 : 0.9);
    }, { passive: false });
    this.canvas.addEventListener("touchstart", function (e) {
      if (e.touches.length === 1) { self.dragging = true; self.autoRotate = false; self.lastX = e.touches[0].clientX; self.lastY = e.touches[0].clientY; }
    }, { passive: true });
    this.canvas.addEventListener("touchmove", function (e) {
      if (self.dragging && e.touches.length === 1) {
        var dx = e.touches[0].clientX - self.lastX, dy = e.touches[0].clientY - self.lastY;
        self.lastX = e.touches[0].clientX; self.lastY = e.touches[0].clientY;
        self.yaw += dx * 0.01; self.pitch += dy * 0.01;
        self.pitch = clamp(self.pitch, -1.45, 1.45);
      }
    }, { passive: true });
    this.canvas.addEventListener("touchend", function () { self.dragging = false; });
  };

  Engine3D.prototype.zoomBy = function (k) { this.zoom = clamp((this.zoom || 1) * k, 0.4, 3.5); return this.zoom; };

  // —— 剖切 ——
  // 剖切面取「过内容中心、正对观察者」的平面（相机空间 z=0）。
  // 半剖把靠前的一半画成半透明（能看见后面的键与核），深剖直接不画，
  // 露出内部结构；两种模式都保留靠后的一半，画面不会整个空掉。
  Engine3D.prototype.sectionAlpha = function (z) {
    var m = this.sectionMode || 0;
    if (!m) return 1;
    if (z <= 0) return 1;
    return m === 1 ? 0.26 : 0;
  };
  Engine3D.prototype.setSection = function (mode) {
    this.sectionMode = clamp(Math.round(mode || 0), 0, 2) || 0;
    return this.sectionMode;
  };
  Engine3D.prototype.cycleSection = function () { return this.setSection(((this.sectionMode || 0) + 1) % 3); };
  Engine3D.prototype.setExplode = function (v) {
    this.explodeTarget = clamp(Number(v) || 0, 0, 1);
    return this.explodeTarget;
  };
  // 分步播放：把 0..1 的进程切成 5 段，每段对应一个化学反应阶段。
  Engine3D.prototype.stepTo = function (i) {
    var n = 5, k = clamp(Math.round(i), 0, n - 1);
    this.mt = k / (n - 1) >= 1 ? 0.9999 : k / (n - 1);   // 末段留一点，别正好落在循环边界
    this.playing = false;
    return k;
  };
  Engine3D.prototype.stepNext = function () {
    var cur = Math.round(this.mt * 4);
    return this.stepTo(cur + 1 > 4 ? 0 : cur + 1);
  };
  Engine3D.prototype.setPickHandler = function (fn) { this.pickCb = typeof fn === "function" ? fn : null; };

  // 点到线段的距离（键的拾取用）
  function distToSeg(px, py, a, b) {
    var vx = b[0] - a[0], vy = b[1] - a[1];
    var wx = px - a[0], wy = py - a[1];
    var L2 = vx * vx + vy * vy;
    var t = L2 ? clamp((wx * vx + wy * vy) / L2, 0, 1) : 0;
    var dx = px - (a[0] + vx * t), dy = py - (a[1] + vy * t);
    return Math.sqrt(dx * dx + dy * dy);
  }
  // 拾取：原子与键放在同一个尺度上比"离命中面有多近"。
  //   score = 到边界的距离（负数表示已经在里面），取最小的那个。
  // 两个恰好相切的球，中点离球心 ≈ 半径（score≈0），而键的 score = -w*0.6 < 0，
  // 于是点击短键中点会正确地选中键，而不是被两端原子抢走。
  Engine3D.prototype.pickAt = function (x, y) {
    var best = null, bestS = 1e9, i, h, d, sc;
    for (i = 0; i < this._hit.length; i++) {
      h = this._hit[i];
      if (h.kind === "atom") {
        d = Math.sqrt((h.x - x) * (h.x - x) + (h.y - y) * (h.y - y));
        sc = d - h.r - 1.5;                     // 只给 1.5px 宽容，别把贴着的化学键整个吃掉
        if (sc < bestS) { bestS = sc; best = h; }
      } else if (h.kind === "bond") {
        d = distToSeg(x, y, h.a, h.b);
        sc = d - Math.max(5, h.w * 0.7);
        if (sc < bestS) { bestS = sc; best = h; }
      }
    }
    return bestS <= 0 ? best : null;
  };
  Engine3D.prototype._firePick = function (x, y) {
    var hit = this.pickAt(x, y);
    this.picked = hit;
    if (this.pickCb) { try { this.pickCb(hit); } catch (e) { } }
    return hit;
  };
  Engine3D.prototype.project = function (p) {
    // 取景中心/居中补偿随动画阶段变化（见 _frame）：直接读 this.center 会让
    // 相机换了焦点而投影还按并集中心算，画面就会一边偏一边缩放。
    var fr = this._frame();
    var c = fr ? fr.center : this.center;
    var pX = fr ? fr.panX : (this.panX || 0), pY = fr ? fr.panY : (this.panY || 0);
    var px = p[0] - c[0], py = p[1] - c[1], pz = p[2] - c[2];
    var cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy, y1 = py;
    var y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
    var zcam = this._dist() * (this.zoom || 1) - z2 * this.persp; if (zcam < 0.5) zcam = 0.5;
    var f = this.focal / zcam;
    return { x: this.w / 2 + pX + x1 * f,
             y: this.h / 2 + pY - y2 * f,
             z: z2, s: f };
  };

  // —— 动画控制 API ——
  Engine3D.prototype.setPlaying = function (v) { this.playing = !!v; return this.playing; };
  Engine3D.prototype.togglePlay = function () { this.playing = !this.playing; return this.playing; };
  Engine3D.prototype.setSpeed = function (s) { this.speed = clamp(s, 0.25, 3); return this.speed; };
  Engine3D.prototype.rewind = function () { this.mt = 0; this.drift = 0; this.elapsed = 0; this.playing = true; };
  Engine3D.prototype.seek = function (t) { this.mt = clamp(t, 0, 1); };
  Engine3D.prototype.progress = function () { return this.mt; };
  Engine3D.prototype.stage = function () {
    var m = this.mt;
    if (m < 0.22) return "反应物";
    if (m < 0.40) return "拆解中 · 断键飞散";
    if (m < 0.60) return "自由原子 · 重新排列";
    if (m < 0.78) return "组合中 · 形成新键";
    return "生成物";
  };

  /* 画布被隐藏时（切到别的页签、iframe 换成说明占位）尺寸会变成 0。
   * 早先这种情况下依旧每帧全量重绘：粒子、化学键、标签让位、覆盖层测量都照跑，
   * 峰值时一个 3D 页空转能占掉 10% 以上的 CPU。这里直接跳过整帧工作，
   * 但 rAF 链本身不断（否则切回来就再也画不出来了）。 */
  Engine3D.prototype._visible = function () {
    var el = this.canvas;
    if (!el || !el.getBoundingClientRect) return true;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  Engine3D.prototype.loop = function (ts) {
    if (this._needResize) this.resize();   // 0 保护：等到能量到尺寸的那一帧再初始化
    if (!this._visible()) {
      this.lastTs = 0;                     // 不给"暂停期间"累计时间，切回来不会跳帧
      requestAnimationFrame(this.loop);
      return;
    }
    if (this.autoRotate) {
      this.phase += 0.006;
      this.yaw = this.baseYaw + this.swing * Math.sin(this.phase);
    }
    if (this.anim && this.playing) {
      if (!this.lastTs) this.lastTs = ts;
      var dt = (ts - this.lastTs) / 1000; this.lastTs = ts;
      if (dt > 0.1) dt = 0.1;
      var period = this.anim.period || 7600;
      this.mt += dt * 1000 / period * this.speed;
      if (this.mt > 1) this.mt -= 1;              // 循环播放
      this.drift += dt * 1.6 * this.speed;        // 自由态漂动
      this.elapsed += dt * 1000 * this.speed;     // 电子流
    } else { this.lastTs = 0; }
    // 分解程度平滑趋近目标值：开关一下不该"跳"过去，学生要能看清结构是怎么散开的
    if (this.explodeTarget != null && Math.abs(this.explode - this.explodeTarget) > 0.002) {
      var tgt = this.explodeTarget;
      this.explode += (tgt - this.explode) * 0.12;
      if (Math.abs(tgt - this.explode) < 0.004) this.explode = tgt;
    } else if (this.explodeTarget != null) {
      this.explode = this.explodeTarget;
    }
    this.draw();
    requestAnimationFrame(this.loop);
  };

  // 原子在阶段中的当前位置（全程不透明，只移动）
  Engine3D.prototype._atomPos = function (a, i) {
    var m = this.mt;
    var p;
    if (m < 0.22) {
      p = a.start.slice();
    } else if (m < 0.40) {
      p = lerp3(a.start, a.pool, smooth((m - 0.22) / 0.18));
    } else if (m < 0.60) {
      p = a.pool.slice();
    } else if (m < 0.78) {
      p = lerp3(a.pool, a.end, smooth((m - 0.60) / 0.18));
    } else {
      p = a.end.slice();
    }
    // 自由态（拆解/重排）加正弦漂动，让"散开"更明显
    if (m >= 0.30 && m <= 0.70) {
      var amp = Math.sin(clamp((m - 0.30) / 0.10, 0, 1) * Math.PI) * 0.28;
      p = [p[0] + Math.sin(this.drift + i * 1.7) * amp,
           p[1] + Math.cos(this.drift * 1.3 + i * 2.1) * amp,
           p[2] + Math.sin(this.drift * 0.8 + i) * amp];
    }
    // 稳定态轻微呼吸
    else {
      var br = Math.sin(this.phase * 1.5 + i) * 0.035;
      p = [p[0], p[1] + br, p[2]];
    }
    // 分解视图：沿「内容中心 → 该原子」的方向整体外推，键跟着一起拉伸
    // （键端点在投影前算，位置一改就自然被拉开）。外推量按内容尺度封顶，
    // 否则大分子一分解就顶出画布 —— 取景留白只有 8%/14%。
    if (this.explode > 0.001) {
      var c0 = this.center || [0, 0, 0];
      var dx = p[0] - c0[0], dy = p[1] - c0[1], dz = p[2] - c0[2];
      var dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dd < 0.35) { dx = 0; dy = 1; dz = 0; dd = 1; }   // 正中心的原子给个默认方向，别原地不动
      var magic = Math.max(0.7, Math.min(2.2, (this._cRad || 12) * 0.13));
      var push = this.explode * (magic + Math.min(0.5, dd * 0.045));
      p = [p[0] + dx / dd * push, p[1] + dy / dd * push, p[2] + dz / dd * push];
    }
    return p;
  };

  // 原子当前显示半径。反应物侧与生成物侧的"近邻约束"常常不同：
  // Zn → H⁺ 时 H 是孤立单原子（半径 0.55），到生成物 H₂ 里两球必须让位给键（0.31）。
  // 直接用某一侧的半径都会出错，所以在重组段（0.60→0.78）里平滑过渡。
  Engine3D.prototype._atomR = function (a) {
    var r0 = a.r, r1 = (a.rEnd == null ? a.r : a.rEnd);
    if (r1 === r0) return r0;
    var m = this.mt;
    if (m <= 0.60) return r0;
    if (m >= 0.78) return r1;
    return r0 + (r1 - r0) * smooth((m - 0.60) / 0.18);
  };

  // 键的当前长度比例：反应物键在拆解段收缩到0，生成物键在组合段从0伸长到1
  Engine3D.prototype._bondScale = function (kind) {
    var m = this.mt;
    if (kind === "react") {
      if (m < 0.22) return 1;
      if (m < 0.40) return 1 - smooth((m - 0.22) / 0.18);
      return 0;
    } else {
      if (m < 0.60) return 0;
      if (m < 0.78) return smooth((m - 0.60) / 0.18);
      return 1;
    }
  };

  Engine3D.prototype.draw = function () {
    var ctx = this.ctx, self = this;
    ctx.clearRect(0, 0, this.w, this.h);
    var bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, "#f8f9f8"); bg.addColorStop(1, "#eef0ef");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, this.w, this.h);
    this._hit = [];      // 每帧重建可拾取区域（位置随动画变化）

    var items = [], posCache = [];
    var hasAtoms = this.atoms.length > 0;
    if (hasAtoms) {
      this.atoms.forEach(function (a, i) { posCache[i] = self._atomPos(a, i); });

      // 化学键（按当前原子位置 + 阶段长度比例，向中点收缩/伸长）
      function pushBonds(bonds, kind) {
        var scale = self._bondScale(kind);
        if (scale < 0.02) return;
        bonds.forEach(function (pair) {
          var pa = posCache[pair[0]], pb = posCache[pair[1]];
          if (!pa || !pb) return;
          var mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
          var a2 = lerp3(mid, pa, scale), b2 = lerp3(mid, pb, scale);
          var A = self.project(a2), B = self.project(b2);
          var ea = self.atoms[pair[0]].el, eb = self.atoms[pair[1]].el;
          items.push({ d: (A.z + B.z) / 2, kind: "stick", a: A, b: B,
            ca: self.atoms[pair[0]].color, cb: self.atoms[pair[1]].color, r: 0.075, bond: true,
            bondText: ea + "—" + eb, bondKind: kind });
        });
      }
      if (this.anim.reactBonds) pushBonds(this.anim.reactBonds, "react");
      if (this.anim.prodBonds) pushBonds(this.anim.prodBonds, "prod");

      // 原子（全程不透明）
      this.atoms.forEach(function (a, i) {
        var p = self.project(posCache[i]);
        items.push({ d: p.z, kind: "sphere", p: p, r: self._atomR(a) * p.s, color: a.color, label: a.el });
      });
    } else {
      // 回退：无动画数据时静态绘制 scene.spheres/sticks（兼容旧数据）
      (this.scene.spheres || []).forEach(function (s) {
        var p = self.project([s.x, s.y, s.z]);
        items.push({ d: p.z, kind: "sphere", p: p, r: (s.r || 0.5) * p.s, color: s.color || "#888", label: s.label || "" });
      });
      (this.scene.sticks || []).forEach(function (st) {
        var A = self.project(st.a), B = self.project(st.b);
        items.push({ d: (A.z + B.z) / 2, kind: "stick", a: A, b: B, color: st.color, r: st.r, bond: false, ca: st.ca, cb: st.cb });
      });
    }

    // 覆盖层矩形每帧取一次（内部有 400ms 缓存）
    var overlays = this._overlayRects();

    // 静态文字标签（反应物/生成物/电子数/编号）
    // bind: [原子下标…] 的标签跟着这组原子的屏幕位置走；编号贴在分子正上方固定偏移。
    // 旧版把编号写死在世界坐标 (it.cx, it.cy+hw+1.0) 上，原子一路从 start 飞到 end
    // 而标签原地不动 —— 实测自由原子阶段 23/24 个编号离自己分子超过 60px。
    (this.scene.labels || []).forEach(function (l) {
      var al = labelAlpha(l, self.mt);
      if (al <= 0.02) return;
      var p, zz;
      if (l.bind && l.bind.length) {
        var sx = 0, sy = 0, top = 1e9, bot = -1e9, cnt = 0;
        for (var bi = 0; bi < l.bind.length; bi++) {
          var idx = l.bind[bi], q0 = posCache[idx];
          if (!q0) continue;
          var qp = self.project(q0);
          sx += qp.x; sy += qp.y; cnt++;
          if (zz === undefined) zz = qp.z;
          var rr = (self.atoms[idx] ? self._atomR(self.atoms[idx]) : 0) * qp.s;
          if (qp.y - rr < top) top = qp.y - rr;
          if (qp.y + rr > bot) bot = qp.y + rr;
        }
        if (!cnt) return;
        // anchor：top 贴整簇的上沿（编号用在分子正上方），bottom 贴下沿（「生成物」用在
        // 生成物整块下方），缺省落在簇中心。簇的上下沿都按球半径算，不能只看球心。
        p = { x: sx / cnt,
              y: (l.anchor === "top" ? top - 9 : (l.anchor === "bottom" ? bot + 15 : sy)) };
      } else {
        var pp = self.project([l.x, l.y, l.z]);
        // 区域标签（反应物/生成物/转移电子数）钉在世界坐标上，而相机是分阶段取景的：
        // 「转移 2 个电子」的锚点常整体落在画布外（竖排下投影 y=585~952，画布只有 440 高），
        // 夹回可见区后就成了贴在画布底边上的一句孤零零的文字，看不出它在标什么。
        // 锚点不在画布内就不画 —— 该阶段本来也没有箭头可标，硬夹回可见区只会
        // 在画布边上留一句没有指向的孤字。
        if (pp.x < 0 || pp.x > self.w || pp.y < 0 || pp.y > self.h) return;
        p = { x: pp.x, y: pp.y }; zz = pp.z;
      }
      items.push({ d: zz + 0.002, kind: "label", p: p, text: l.text, color: l.color || "#232827",
                   size: l.size || 14, mark: !!l.mark, alpha: al });
    });
    items.sort(function (a, b) { return a.d - b.d; });

    // 文字标签互斥区："生成物"与"转移 5 个电子"这类标签在窄画布上会重叠成一团，
    // 重叠时把后画的往上挪；挪出画布再夹回可见区。
    var labelRects = [];

    items.forEach(function (it) {
      if (it.kind === "stick") {
        var sw = Math.max(2.5, it.r * 2 * (it.a.s + it.b.s) / 2);
        // 剖切：键按中点深度判断前后（半剖变淡、深剖不画）
        var sal = self.sectionAlpha(it.d);
        if (sal <= 0.02) return;
        ctx.save(); ctx.globalAlpha = sal;
        var grad2 = ctx.createLinearGradient(it.a.x, it.a.y, it.b.x, it.b.y);
        if (it.bond && it.ca && it.cb) { grad2.addColorStop(0, darken(it.ca, 0.15)); grad2.addColorStop(0.5, "#9a9f9b"); grad2.addColorStop(1, darken(it.cb, 0.15)); }
        else { grad2.addColorStop(0, darken(it.color || "#888", 0.25)); grad2.addColorStop(1, lighten(it.color || "#888", 0.1)); }
        ctx.strokeStyle = grad2; ctx.lineWidth = sw; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(it.a.x, it.a.y); ctx.lineTo(it.b.x, it.b.y); ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.lineWidth = Math.max(0.8, sw * 0.22);
        var nx = -(it.b.y - it.a.y), ny = (it.b.x - it.a.x), nl = Math.sqrt(nx * nx + ny * ny) || 1;
        var off = sw * 0.2; nx = nx / nl * off; ny = ny / nl * off;
        ctx.beginPath(); ctx.moveTo(it.a.x + nx, it.a.y + ny); ctx.lineTo(it.b.x + nx, it.b.y + ny); ctx.stroke();
        ctx.restore();
        // 拾取区：屏幕上一段粗线（整段剖掉的键不再可点）
        if (sal > 0.4) self._hit.push({ kind: "bond", text: it.bondText || "化学键",
                         color: it.color, a: [it.a.x, it.a.y], b: [it.b.x, it.b.y], w: Math.max(6, sw) });
      } else if (it.kind === "sphere") {
        var r = Math.max(2, it.r), spr = sphereSprite(it.color);
        var sag = self.sectionAlpha(it.p.z);
        if (sag <= 0.02) return;
        ctx.save(); ctx.globalAlpha = sag;
        if (sag <= 0.999) {
          // 被剖开的球给一道细描边，读起来像"切口"而不是"变淡了"
          ctx.strokeStyle = "rgba(32,37,36,0.45)"; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(it.p.x, it.p.y, r * 0.98, 0, Math.PI * 2); ctx.stroke();
        }
        if (spr) ctx.drawImage(spr, it.p.x - r, it.p.y - r, r * 2, r * 2);
        else { ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it.p.x, it.p.y, r, 0, Math.PI * 2); ctx.fill(); }
        if (it.label) {
          ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.max(10, Math.min(16, r * 0.95)) + "px Microsoft YaHei, sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 2;
          ctx.fillText(it.label, it.p.x, it.p.y); ctx.shadowBlur = 0;
        }
        ctx.restore();
        // 拾取区：圆心 + 半径（整颗剖掉的球不再可点）
        if (sag > 0.4) self._hit.push({ kind: "atom", text: it.label || "原子", color: it.color,
                         x: it.p.x, y: it.p.y, r: r, el: it.label, z: it.p.z });
      } else if (it.kind === "label") {
        ctx.save();
        ctx.globalAlpha = it.alpha == null ? 1 : it.alpha;
        ctx.font = "bold " + it.size + "px Microsoft YaHei, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        var tw = ctx.measureText(it.text).width + (it.mark ? 10 : 12);
        var hgt = it.size * 1.35;
        var lx = it.p.x, ly = it.p.y, placed = true;
        var halfW = tw / 2;
        // 让位时既躲已画的标签，也躲 DOM 覆盖层（分步条/工具/图例/徽章/说明卡）。
        // 后者是浮在画布上的普通元素，画布本身看不见它们，所以必须显式排开。
        var blockers = labelRects.concat(overlays);
        function clash(x, y) {
          for (var bi = 0; bi < blockers.length; bi++) {
            var R2 = blockers[bi];
            // 覆盖层留 4px 呼吸；标签之间留 2px，够区分又不至于把标签推得离锚点太远
            var pd = (bi < labelRects.length) ? 2 : 4;
            if (x - halfW < R2.x + R2.w + pd && x + halfW > R2.x - pd &&
                y - hgt / 2 < R2.y + R2.h + pd && y + hgt / 2 > R2.y - pd) return true;
          }
          return false;
        }
        // 候选位：原位 → 上下 → 斜角 → 更外一跳；编号标签只做小幅位移，
        // 因为它必须贴着自己那颗球，挪太远就读不出指的是哪个原子。
        var CAND = it.mark
          ? [[0, 0], [0, -1], [0, 1], [1, 0], [-1, 0], [0, -2], [0, 2]]
          : [[0, 0], [0, -1], [0, 1], [0.78, -1.5], [-0.78, -1.5], [0, -2.4],
             [0.78, 1.5], [-0.78, 1.5], [0, -3.4], [0, 3.4]];
        placed = false;
        for (var ci = 0; ci < CAND.length; ci++) {
          var cx2 = it.p.x + CAND[ci][0] * (tw / 2 + 10);
          var cy2 = it.p.y + CAND[ci][1] * (hgt + 6);
          // 先夹回可见区再判碰，否则「夹回来」会把刚让开的位置又推回覆盖层底下
          if (cx2 - halfW < 4) cx2 = 4 + halfW;
          if (cx2 + halfW > self.w - 4) cx2 = self.w - 4 - halfW;
          if (cy2 - hgt / 2 < 4) cy2 = 4 + hgt / 2;
          if (cy2 + hgt / 2 > self.h - 4) cy2 = self.h - 4 - hgt / 2;
          if (!clash(cx2, cy2)) { lx = cx2; ly = cy2; placed = true; break; }
        }
        if (!placed) {
          // 候选位全撞满：做一次就近网格搜索。
          // 锚点常常落在画布外（「转移 N 个电子」的世界 y 在竖排下远低于画布底，
          // 投影后 y=450 而画布只有 300 高），夹回可见区后所有候选都被压到同一条
          // 底边上，正撞验真徽章 —— 单纯上下挪已经无效，只有换个方向找空位。
          var bestD = Infinity, bx = lx, by = ly;
          var stepY = Math.max(10, hgt * 0.9), stepX = Math.max(14, tw * 0.45);
          var maxR = Math.min(self.w, self.h) * 0.42;
          for (var gx = -maxR; gx <= maxR; gx += stepX) {
            for (var gy = -maxR; gy <= maxR; gy += stepY) {
              var tx2 = it.p.x + gx, ty2 = it.p.y + gy;
              if (tx2 - halfW < 4) tx2 = 4 + halfW;
              if (tx2 + halfW > self.w - 4) tx2 = self.w - 4 - halfW;
              if (ty2 - hgt / 2 < 4) ty2 = 4 + hgt / 2;
              if (ty2 + hgt / 2 > self.h - 4) ty2 = self.h - 4 - hgt / 2;
              var dd2 = (tx2 - it.p.x) * (tx2 - it.p.x) + (ty2 - it.p.y) * (ty2 - it.p.y);
              if (dd2 >= bestD) continue;
              if (clash(tx2, ty2)) continue;
              bestD = dd2; bx = tx2; by = ty2;
            }
          }
          if (bestD < Infinity) { lx = bx; ly = by; }
          else {
            // 真的没有空位（画布极窄又满是覆盖层）：退回原位并降透明度，不抢视线
            ctx.globalAlpha *= 0.55;
            lx = it.p.x; ly = it.p.y;
            if (lx - halfW < 4) lx = 4 + halfW;
            if (lx + halfW > self.w - 4) lx = self.w - 4 - halfW;
            if (ly - hgt / 2 < 4) ly = 4 + hgt / 2;
            if (ly + hgt / 2 > self.h - 4) ly = self.h - 4 - hgt / 2;
          }
        }
        // 让位后离锚点远了：画一条 1px 引导线，说明它指向哪
        // （只要挪过就画，不只是「彻底让不开」时才画 —— 挪开 30px 的标签同样会失去归属感）
        if (Math.abs(lx - it.p.x) > 8 || Math.abs(ly - it.p.y) > 8) {
          ctx.save(); ctx.globalAlpha *= 0.5;
          ctx.strokeStyle = "#7a827f"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(it.p.x, it.p.y); ctx.lineTo(lx, ly + hgt / 2); ctx.stroke();
          ctx.restore();
        }
        labelRects.push({ x: lx - halfW, y: ly - hgt / 2, w: tw, h: hgt, t: it.text });
        ctx.fillStyle = "rgba(255,255,255,0.82)"; ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lx - halfW, ly - hgt / 2, tw, hgt, 6);
        else ctx.rect(lx - halfW, ly - hgt / 2, tw, hgt);
        ctx.fill(); ctx.fillStyle = it.color; ctx.fillText(it.text, lx, ly);
        ctx.restore();
      }
    });

    // —— 电子迁移动画：发光小球沿路径流动 ——
    if (this.anim && this.anim.electronPath && this.anim.electronPath.length > 1) {
      var path = this.anim.electronPath, nE = this.anim.electrons || 2, ep = this.anim.electronPeriod || 3000;
      // 电子只在「转移」窗口里流：0.10 淡入、0.55 之前淡出。
      // 旧版让电子从 0 流到 1，到「成键/生成物」阶段电子早已迁完还在飞，
      // 加上分阶段取景后箭头那段路径已移出画布，只剩几颗灰球贴在画布顶边。
      var eVis = smooth((this.mt - 0.10) / 0.08) * (1 - smooth((this.mt - 0.55) / 0.10));
      if (eVis <= 0.02) eVis = 0;
      var flow = (0.45 + 0.55 * (this.mt > 0.2 && this.mt < 0.85 ? 1 : 0.4)) * eVis;
      for (var e = 0; e < nE; e++) {
        var u = ((this.elapsed / ep) + e / nE) % 1;
        var fi = u * (path.length - 1), i0 = Math.min(path.length - 2, Math.floor(fi)), a = fi - i0;
        var pp = lerp3(path[i0], path[i0 + 1], a);
        var P = self.project(pp), er = Math.max(4, 0.22 * P.s);
        // 电子沿「反应物→生成物」的世界路径流，而相机是分阶段取景的：
        // 到了生成物阶段镜头已经聚焦在下面那一团，箭头那段路径整体跑到画布上方
        // （实测 1440 下投影 y=-157~-12），电子还在画 —— 画布顶边就挂着一颗被切掉
        // 一半的灰球，像个渲染残影。中心一离开可见区就不画（不留半个球）。
        if (P.x < er || P.x > self.w - er || P.y < er || P.y > self.h - er) continue;
        ctx.save(); ctx.globalAlpha = flow; ctx.shadowColor = "rgba(60,65,62,0.7)"; ctx.shadowBlur = 14;
        var g = ctx.createRadialGradient(P.x - er * 0.3, P.y - er * 0.3, er * 0.1, P.x, P.y, er);
        g.addColorStop(0, "#f2f3f1"); g.addColorStop(0.5, "#9ea39e"); g.addColorStop(1, "#4a504c");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(P.x, P.y, er, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      var mid = path[Math.floor(path.length / 2)], M = self.project(mid);
      // 「e⁻ 转移」与静态标签「转移 N 个电子」落在同一位置会叠字，
      // 这里复用上面的互斥矩形：撞上就挪到电子路径下方。
      var etw = 13 * 6 + 12, ely = M.y - 12;
      var eBlockers = labelRects.concat(overlays);
      for (var ea = 0; ea < 4; ea++) {
        var eh = false;
        for (var ej = 0; ej < eBlockers.length; ej++) {
          var ER = eBlockers[ej];
          if (M.x - etw / 2 < ER.x + ER.w && M.x + etw / 2 > ER.x &&
              ely - 14 < ER.y + ER.h && ely + 14 > ER.y) { eh = true; break; }
        }
        if (!eh) break;
        ely += 30;
      }
      if (ely + 14 > self.h - 8) ely = M.y + 26;
      // 「转移 N 个电子」与「e⁻ 转移」说的是同一件事，旧版两句同时画在电子路径上，
      // 实测直接压字。这里交叉淡入淡出：静止期看静态标注，迁移期看流动标注。
      var eAl = (1 - arrowAlpha(self.mt)) * Math.min(1, eVis * 1.6);
      var mOnCanvas = M.x > 20 && M.x < self.w - 20 && M.y > 16 && M.y < self.h - 16;
      if (eAl > 0.05 && mOnCanvas) {
        ctx.save(); ctx.globalAlpha = eAl;
        ctx.font = "bold 13px Microsoft YaHei, sans-serif"; ctx.textAlign = "center";
        // 电子小球会从这行字上穿过，给它垫一层和标签一致的半透明白底，
        // 否则灰球叠灰字直接读不出来（实测 mt≈0.45 时压成一团）。
        var etw2 = ctx.measureText("e⁻ 转移").width + 12;
        ctx.fillStyle = "rgba(255,255,255,0.86)"; ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(M.x - etw2 / 2, ely - 11, etw2, 22, 6);
        else ctx.rect(M.x - etw2 / 2, ely - 11, etw2, 22);
        ctx.fill();
        ctx.fillStyle = "#4a504c"; ctx.fillText("e⁻ 转移", M.x, ely); ctx.restore();
      }
    }

    // 供自测读取：本帧标签的最终矩形与覆盖层矩形（只赋值，不参与渲染）
    this._labelRects = labelRects; this._overlayBoxes = overlays;

    // 阶段提示不再画在画布上：画布里四个角都被占满了（左上分步条、右上工具、
    // 左下编号对照、右下验真徽章），任何位置都会压住其中一块。同样的信息
    // 下方进度条已经用「反应进程 NN% · 阶段」显示了，画布内重复一遍只会更挤。
  };

  Engine3D.prototype.reset = function () {
    this.yaw = this.baseYaw; this.pitch = this.basePitch; this.zoom = 1;
    this.phase = 0; this.mt = 0; this.drift = 0; this.elapsed = 0;
    this.playing = !!this.anim; this._fit(); this.autoRotate = (this.scene.autorotate !== false);
  };
  // 只复位视角（相机），不动播放进度与剖切/分解状态 ——
  // 学生调到一半想看正视图时，不该把动画也重置回开头。
  Engine3D.prototype.resetCamera = function () {
    this.yaw = this.baseYaw; this.pitch = this.basePitch; this.zoom = 1;
    this.panX = 0; this.panY = 0;
    return this;
  };

  window.Engine3D = Engine3D;
})();
