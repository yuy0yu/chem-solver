/* engine3d-parts.js —— Engine3D 的「通用部件模式」扩展（零依赖，ES5）
 * 为实验装置 / 晶体大分子 / 有机物结构三类场景提供：
 *   实体几何（box·cyl·cone·sphere）+ 四色明暗 + 画家算法深度排序
 *   剖切（setSection）/ 分解（setExplode）/ 分步播放（stepTo·stepNext）/ 点击拾取（onPick）
 * 深蓝灰科技风背景（#141d24），与 WorkBuddy 内燃机课件工艺一致。
 * 不改动原 engine3d.js：只在 prototype 上叠加，atom 模式原样走原 draw()。
 */
(function () {
  "use strict";
  var P = window.Engine3D && window.Engine3D.prototype;
  if (!P) return;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rgb(h) {
    h = String(h || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16); if (isNaN(n)) n = 0x888888;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function norm3(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function mix(c, t, a) {
    return "rgb(" + Math.round(c.r + (t.r - c.r) * a) + "," + Math.round(c.g + (t.g - c.g) * a) + "," + Math.round(c.b + (t.b - c.b) * a) + ")";
  }
  // 屏幕空间凸包（Andrew monotone chain）。玻璃件要用它算轮廓：
  // 按「围绕质心的角度」排序是错的——投影后的圆柱顶点分布在近、远两个椭圆上，
  // 角度排序会把它们交错连起来，得到一个锯齿王冠（实测锥形瓶变成星形）。
  // 凸包只关心真正的边界点，与顶点顺序无关，结果稳定。
  function hull2(pts) {
    var ps = pts.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y; });
    if (ps.length < 3) return ps;
    var cross = function (o, a, b) {
      return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    };
    var lower = [], i;
    for (i = 0; i < ps.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], ps[i]) <= 0) lower.pop();
      lower.push(ps[i]);
    }
    var upper = [];
    for (i = ps.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], ps[i]) <= 0) upper.pop();
      upper.push(ps[i]);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function hexA(hex, a) { var c = rgb(hex); return "rgba(" + c.r + "," + c.g + "," + c.b + "," + a + ")"; }
  function shade(hex, k) {
    var c = rgb(hex);
    return k >= 1 ? mix(c, { r: 255, g: 255, b: 255 }, (k - 1) * 0.55)
                  : mix(c, { r: 6, g: 11, b: 15 }, (1 - k) * 0.85);
  }
  // 光照方向：漫反射项写成 diff = max(0, -(n · LIGHT))，等价于光源方向 D = -LIGHT。
  // LIGHT 的 z 分量原本是 +0.58，即 D.z = -0.58 —— 光从「物体背后」打来，
  // 于是所有朝向镜头的面（n.z > 0）漫反射全为 0，只剩 0.46 的环境光，
  // 锥形瓶、试管这些圆润器物看起来就是一团发黑的实体（实测瓶身纯黑、瓶颈与瓶身像两块）。
  // 改成 -0.58 让光从前上方右侧打来（D = [0.48, 0.66, 0.58]），正对镜头的面才吃得到光。
  var LIGHT = norm3([-0.48, -0.66, -0.58]);

  // ---------- 本地几何：顶点 + 面索引 + 面法线 ----------
  function boxGeom(p) {
    var w = (p.size && p.size[0]) || 1, h = (p.size && p.size[1]) || 1, d = (p.size && p.size[2]) || 1;
    var x = w / 2, y = h / 2, z = d / 2;
    return {
      v: [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]],
      f: [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[4,5,1,0],[3,2,6,7]],
      n: [[0,0,-1],[0,0,1],[-1,0,0],[1,0,0],[0,-1,0],[0,1,0]]
    };
  }
  // (u, v, w) = (径向 x 分量, 高度, 径向 z 分量) 组装成世界坐标。
  // 高度必须落在 axis 指定的那一根轴上：早先三个分支把 v 分别塞到了 z / y / z，
  // 于是 axis:"y" 的圆柱高度跑到了 z 轴 —— 烧杯壁、试管、酒精灯火焰、玻璃棒
  // 全都横躺着画（实测烧杯渲染成一块斜插在球上的板子），axis:"x" 与 "z" 同样错。
  function axisMap(a, u, v, w) {
    if (a === "x") return [v, u, w];
    if (a === "z") return [u, w, v];
    return [u, v, w];
  }
  function cylGeom(p, cone) {
    var r = p.r || 0.5, h = p.h || 1.6, axis = p.axis || "y", N = 12;
    var v = [], f = [], n = [], i;
    for (i = 0; i < N; i++) {
      var t = i / N * Math.PI * 2, ct = Math.cos(t) * r, st = Math.sin(t) * r;
      v.push(axisMap(axis, ct, -h / 2, st));
    }
    if (cone) {
      // 圆台（截锥）而不是圆锥：锥形瓶、量筒这类器皿的口是圆的，必须接得上瓶颈。
      // 原来只有一个顶点，瓶身收到一个尖，瓶颈圆柱就悬在尖上方（实测锥形瓶
      // 瓶身是个三角锥、瓶颈浮在半空）。给了 rTop 就按上下两个圈连侧面。
      var rTop = (p.rTop == null ? 0 : p.rTop);
      if (rTop > 0.001) {
        for (i = 0; i < N; i++) {
          var t2 = i / N * Math.PI * 2;
          v.push(axisMap(axis, Math.cos(t2) * rTop, h / 2, Math.sin(t2) * rTop));
        }
        for (i = 0; i < N; i++) {
          f.push([i, (i + 1) % N, N + (i + 1) % N, N + i]);
          var md = (i + 0.5) / N * Math.PI * 2;
          var slope = (r - rTop) / Math.max(0.001, h);
          n.push(norm3(axisMap(axis, Math.cos(md), slope, Math.sin(md))));
        }
        var bot2 = [], top2 = [], kk;
        for (kk = 0; kk < N; kk++) { bot2.push(N - 1 - kk); top2.push(N + kk); }
        f.push(bot2); n.push(axisMap(axis, 0, -1, 0));
        f.push(top2); n.push(axisMap(axis, 0, 1, 0));
      } else {
        v.push(axisMap(axis, 0, h / 2, 0));
        for (i = 0; i < N; i++) {
          f.push([i, (i + 1) % N, N]);
          var mid = (i + 0.5) / N * Math.PI * 2;
          n.push(norm3(axisMap(axis, Math.cos(mid), 0.45, Math.sin(mid))));
        }
        f.push([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        n.push(axisMap(axis, 0, -1, 0));
      }
    } else {
      for (i = 0; i < N; i++) v.push(axisMap(axis, Math.cos(i / N * Math.PI * 2) * r, h / 2, Math.sin(i / N * Math.PI * 2) * r));
      for (i = 0; i < N; i++) {
        f.push([i, (i + 1) % N, N + (i + 1) % N, N + i]);
        var mid2 = (i + 0.5) / N * Math.PI * 2;
        n.push(axisMap(axis, Math.cos(mid2), 0, Math.sin(mid2)));
      }
      var bottom = [], top = [], k;
      for (k = 0; k < N; k++) { bottom.push(N - 1 - k); top.push(N + k); }
      f.push(bottom); n.push(axisMap(axis, 0, -1, 0));
      f.push(top); n.push(axisMap(axis, 0, 1, 0));
    }
    return { v: v, f: f, n: n };
  }
  function geometry(p) {
    if (p.kind === "box" || !p.kind) return boxGeom(p);
    if (p.kind === "cyl") return cylGeom(p, false);
    if (p.kind === "cone") return cylGeom(p, true);
    return null;
  }

  // ---------- 部件状态（剖切 / 分解 / 分步） ----------
  P._partState = function (p) {
    var scene = this.scene || {};
    var mode = this.section || 0;
    var hidden = (p.cut && mode >= 1) || (p.cut && p.group >= 2 && mode >= 2) || p.alpha === 0;
    // 分步播放是「逐步揭示」而不是「逐步高亮」：某个部件只要在任意一步的 show
    // 名单里出现过，就属于可分步显示的对象，只有轮到它（或更靠后的一步）才出现。
    // 早先只做了 st.show 的「取消隐藏」，于是第一步就能看见第④步才该出现的
    // 氢气云、全部气泡和火星 —— 分步条看上去像装饰，学生点「下一步」画面几乎不变。
    // 从未被任何一步 show 的部件（烧杯壁、集气瓶、台面…）始终可见。
    if (scene.steps && scene.steps.length && this.step >= 0 && !hidden) {
      var staged = false, reveal = false, si, sj, sl;
      for (si = 0; si < scene.steps.length; si++) {
        sl = (scene.steps[si] && scene.steps[si].show) || [];
        for (sj = 0; sj < sl.length; sj++) {
          if (sl[sj] === p.id) { staged = true; if (si <= this.step) reveal = true; break; }
        }
        if (staged && reveal) break;
      }
      if (staged && !reveal) hidden = true;
    }
    var pos = p.pos || [0, 0, 0], ex = this.explode || 0;
    var q = [pos[0] + (p.explode ? p.explode[0] * ex * 2.4 : 0),
             pos[1] + (p.explode ? p.explode[1] * ex * 2.4 : 0),
             pos[2] + (p.explode ? p.explode[2] * ex * 2.4 : 0)];
    var focus = false;
    if (scene.steps && scene.steps.length && this.step >= 0) {
      var s2 = scene.steps[this.step] || {};
      if (s2.move && s2.move[p.id]) { q[0] += s2.move[p.id][0]; q[1] += s2.move[p.id][1]; q[2] += s2.move[p.id][2]; }
      if (s2.focus && s2.focus.indexOf(p.id) >= 0) focus = true;
    }
    // alpha: 玻璃/液体/气泡这类半透明件靠它透出内部（0.32 的烧杯壁、0.62 的溶液…）
    var al = (typeof p.alpha === "number") ? clamp(p.alpha, 0.05, 1) : 1;
    return { pos: q, hidden: hidden, focus: focus, alpha: al };
  };

  // 部件场景没有 atoms：让公共 _fit()/_solveDist() 按部件包围盒求解相机距离，
  // 否则 _basePoints() 返回空数组，_fit() 直接退回固定 dist=17，
  // 跨度 ±8 的装置/晶格就会被裁掉半个（实测顶部截断）。
  P._basePointsForParts = function () {
    var pts = [], self = this;
    (this.scene && this.scene.parts ? this.scene.parts : []).forEach(function (p) {
      var pos = p.pos || [0, 0, 0];
      // 取景只框「未分解」时的部件：早先这里把 explode 方向的 ±2.4 位移也塞进
      // 包围盒，相机于是按「分解到底」的轮廓定距离，静态画面永远填不满
      // （实测烧杯 AABB y[-4.35,4.65] 而实际内容只有 y[-2.06,2.85]，填充率 26%）。
      // 分解时的外扩由 Engine3D._dist() 的 explode 系数负责拉远。
      var r = p.r || 0.5;
      var hs = p.size ? [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2] : [r, (p.h || r) / 2, r];
      if (p.kind === "box" || !p.kind) {
        // 长方体必须取 8 个角点：只取 6 个轴向极值点时，斜置的方盒在投影中
        // 会超出这 6 点（角点比轴向前出 cos45 倍），相机就按偏小的包围盒定距，
        // 台面底部被裁掉一截（实测烧杯台面下沿出画 29px）。
        [-1, 1].forEach(function (sx) {
          [-1, 1].forEach(function (sy) {
            [-1, 1].forEach(function (sz) {
              pts.push([pos[0] + hs[0] * sx, pos[1] + hs[1] * sy, pos[2] + hs[2] * sz]);
            });
          });
        });
      } else {
        // 圆柱 / 圆锥 / 球：取上下两圈各 8 个方位点，同一原因（圆周最外侧
        // 在斜视下不是轴向点）。
        // 12 个方位点与 cylGeom 的 N=12 一致：少采样（曾用 8 点）会让圆周实际
        // 最外沿落在包围盒外 cos(22.5°)=0.92 处，相机就靠得太近，器物边缘被切。
        var hh = hs[1], rr = Math.max(hs[0], hs[2]), ci, an, NSEG = 12;
        for (ci = 0; ci < NSEG; ci++) {
          an = ci / NSEG * Math.PI * 2;
          var cx = Math.cos(an) * rr, cz = Math.sin(an) * rr;
          if (p.kind === "cone") {
            pts.push([pos[0], pos[1] + hh, pos[2]]);
            pts.push([pos[0] + cx, pos[1] - hh, pos[2] + cz]);
          } else {
            pts.push([pos[0] + cx, pos[1] + hh, pos[2] + cz]);
            pts.push([pos[0] + cx, pos[1] - hh, pos[2] + cz]);
          }
        }
      }
    });
    (this.scene && this.scene.labels ? this.scene.labels : []).forEach(function (l) {
      if (l.pos) pts.push(l.pos);
    });
    return pts;
  };
  var origBasePoints = P._basePoints;
  P._basePoints = function () {
    if (this.scene && this.scene.parts && this.scene.parts.length) return this._basePointsForParts();
    return origBasePoints.apply(this, arguments);
  };

  // ---------- 部件模式绘制 ----------
  P._drawParts = function () {
    var self = this, ctx = this.ctx;
    if (!this.w || !this.h) return;
    ctx.clearRect(0, 0, this.w, this.h);
    var bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, "#18232c"); bg.addColorStop(1, "#0e161d");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, this.w, this.h);
    // 网格地面：只在「桌上摆着器物」的实验装置场景里画。它是屏幕空间的固定横带，
    // 不随相机走，有机物/晶体这种悬空的球棍模型下面并没有桌面，横线直接穿过分子
    // 就成了画面上的怪条纹（实测乙醇页有一条从碳球中间穿过去）。
    var hasTable = (this.scene.parts || []).some(function (q) {
      return q.kind === "box" && /table|bench|desk/i.test(q.id || "");
    });
    if (hasTable) {
      ctx.save(); ctx.globalAlpha = 0.10; ctx.strokeStyle = "#6f94a8"; ctx.lineWidth = 1;
      for (var gy = 0; gy < 7; gy++) {
        var yy = this.h * (0.72 + gy * gy * 0.007);
        ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(this.w, yy); ctx.stroke();
      }
      ctx.restore();
    }

    var parts = this.scene.parts || [], faces = [], spheres = [], hits = [], glassHulls = [];
    var cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    var dist = (this._dist ? this._dist() : (this.fitDist || this.dist || 17)) * (this.zoom || 1);
    function cam(pt) {
      var px = pt[0] - self.center[0], py = pt[1] - self.center[1], pz = pt[2] - self.center[2];
      var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
      return [x1, py * cp - z1 * sp, py * sp + z1 * cp];
    }
    function scr(c) {
      var zcam = dist - c[2] * (self.persp == null ? 1 : self.persp);
      if (zcam < 0.6) zcam = 0.6;
      var f = self.focal / zcam;
      return { x: self.w / 2 + (self.panX || 0) + c[0] * f, y: self.h / 2 + (self.panY || 0) - c[1] * f, s: f };
    }

    parts.forEach(function (p) {
      var st = self._partState(p);
      if (st.hidden) return;
      var g = geometry(p);
      if (!g) {
        var cs = scr(cam(st.pos));
        var csp = cam(st.pos);
        spheres.push({ p: p, x: cs.x, y: cs.y, r: Math.max(2, (p.r || 0.45) * cs.s),
                       z: csp[2], focus: st.focus, alpha: st.alpha });
        return;
      }
      var verts = g.v.map(function (lv) {
        var w = [st.pos[0] + lv[0], st.pos[1] + lv[1], st.pos[2] + lv[2]];
        var c = cam(w), s = scr(c);
        return { world: w, cam: c, s: s };
      });
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      verts.forEach(function (v) {
        if (v.s.x < x0) x0 = v.s.x; if (v.s.x > x1) x1 = v.s.x;
        if (v.s.y < y0) y0 = v.s.y; if (v.s.y > y1) y1 = v.s.y;
      });
      hits.push({ part: p, x0: x0, y0: y0, x1: x1, y1: y1 });
      // 玻璃件记一份投影顶点，等面画完后描一圈凸包当轮廓（见下方 hull 分支）
      if (st.alpha != null && st.alpha < 0.6) {
        // 用顶点平均深度，不能用最近点：玻璃是个大件，用 zmin（最近）会让它
        // 永远排在所有东西前面，实验台面这种「部分在瓶身后、部分在瓶身下」的
        // 长条面就会把整个瓶底盖住（实测台面横切过锥形瓶）。
        var zavg = 0;
        verts.forEach(function (v) { zavg += v.cam[2]; });
        zavg = verts.length ? zavg / verts.length : 0;
        var kind = p.kind || "cyl";
        var rings = [];
        var topRing = [], botRing = [], ri2;
        for (ri2 = 0; ri2 < 12 && ri2 < verts.length; ri2++) botRing.push(verts[ri2].s);
        for (ri2 = 12; ri2 < 24 && ri2 < verts.length; ri2++) topRing.push(verts[ri2].s);
        if (botRing.length >= 3) rings.push(botRing);
        if (topRing.length >= 3) rings.push(topRing);
        // 「薄板」玻璃（瓶底、瓶口磨砂环、集气瓶底）：高远小于直径。
        // 它们按整件凸包填色会变成一块挡住瓶身的大盘子（实测锥形瓶被自己的
        // 瓶底盖住了下半截），所以只描圈、几乎不填色。
        var flat = (p.h || 1) <= Math.max(0.28, 0.30 * 2 * (p.r || 1));
        glassHulls.push({ pid: p.id, pts: verts.map(function (v) { return v.s; }),
                          rings: rings, kind: kind, flat: flat,
                          alpha: st.alpha, color: p.color || "#9fb6c2",
                          focus: st.focus, z: zavg });
      }
      // 玻璃整件走 hull 通道（见下方 kind==="hull"）：逐面画半透明会在深色背景上
      // 越叠越暗（10 层 0.3 就是一团黑），12 条侧棱的接缝还会连成栅格纹。
      if (st.alpha != null && st.alpha < 0.6) return;
      g.f.forEach(function (fi, ix) {
        var nn = g.n[ix] || [0, 0, 1];
        var cn = cam([nn[0], nn[1], nn[2]]);
        var base = self.center || [0, 0, 0];
        // 法线只用旋转分量：cam() 已减 center，但法线是方向量，减 center 会引入平移误差，
        // 这里直接用手算旋转（与 cam 同 yaw/pitch）。
        var nx = nn[0] * cy - nn[2] * sy, nz1 = nn[0] * sy + nn[2] * cy;
        var ny2 = nn[1] * cp - nz1 * sp, nz2 = nn[1] * sp + nz1 * cp;
        if (nz2 <= 0.02) return; // 背面剔除
        var diff = Math.max(0, -(nx * LIGHT[0] + ny2 * LIGHT[1] + nz2 * LIGHT[2]));
        // 玻璃（alpha 低）不能用不透明件的明暗曲线：k = 0.46+0.54*diff 会把
        // 背光面压到 0.46，shade() 于是往 #060b0f 混 46%，得到一块比背景还深的
        // 灰黑面；十几层半透明叠起来就是一个又脏又暗的实心锥（实测锥形瓶瓶身）。
        // 玻璃只做「亮一点/暗一点」的微调，永远不往黑里掉，边缘自然发亮像玻璃反光。
        // 判定用 0.999 而不是 0.6：溶液（0.62）、液面（0.7）、气泡（0.85）这些
        // 也是「透光」件，落在 0.6 以上就走不透明件的明暗曲线，背光面被压到
        // 0.46 再叠上半透明，成了比背景还深的一大团（实测烧杯里那坨暗色液体）。
        // 只有真正不透光的部件才该用 0.46+0.54*diff。
        var glass = st.alpha != null && st.alpha < 0.999;
        var k = glass ? (0.94 + 0.40 * diff) : (0.46 + 0.54 * diff);
        var zsum = 0, ok = true;
        var pts = fi.map(function (vi) { if (!verts[vi]) { ok = false; return null; } zsum += verts[vi].cam[2]; return verts[vi].s; });
        if (!ok || pts.length < 3) return;
        faces.push({ pts: pts, z: zsum / pts.length, color: shade(p.color || "#8a9aa8", k),
                     focus: st.focus, part: p, alpha: st.alpha, pid: p.id, glass: glass });
      });
    });
    // 半透明件不能「每个面各画一层 alpha」：圆柱 12 个侧壁、圆锥的锥面在屏幕上
    // 互相重叠 5~7 层，每层 0.3 叠起来就是近乎不透明的深色块（实测锥形瓶里出现了
    // 一块比背景还深的实心三角）。这里按「一组面的累积不透明度等于目标值」反解单层
    // alpha：1-(1-a)^(1/n)，n 为该件最终可见面数。边缘只有一两层叠着，自然更透，
    // 玻璃口沿反而更亮，比一刀切的纯平涂更像玻璃。
    var fByPart = {};
    faces.forEach(function (f) {
      if (f.alpha == null || f.alpha >= 0.999) return;
      (fByPart[f.pid] || (fByPart[f.pid] = [])).push(f);
    });
    Object.keys(fByPart).forEach(function (id) {
      var grp = fByPart[id], n = grp.length;
      if (n <= 1) return;
      // 分母不是「可见面总数」而是「同一像素上真正叠了几层」：圆锥从正面看
      // 只有前后两层玻璃盖住同一点，用 6 去除只剩 0.056，玻璃薄到看不见
      // （实测锥形瓶整只剩一个淡影子）。按 2 层左右反解，视线穿过的地方才刚好
      // 达到作者给的 0.3，轮廓处自然更浓一点。
      var layers = Math.min(n, 1.6);
      grp.forEach(function (f) { f.alpha = 1 - Math.pow(1 - f.alpha, 1 / layers); });
    });
    // 统一深度排序：球、面、连接线放进同一个列表按相机 z 排。
    // 早先「先把所有球画完 → 再画所有面 → 最后画所有线」，于是线框永远压在球上
    // （实测 NaCl 晶格的白色棱把前后两排球都画成了透明玻璃球），
    // 靠前的球也压不住靠后的面。这里改成一次遍历、一次排序、一次绘制。
    // 两趟仍是必要的：先不透明（远→近），再半透明（远→近），
    // 否则玻璃壁会把同深度处的不透明零件擦掉，也做不到「透过玻璃看见溶液」。
    var items = [];
    spheres.forEach(function (sp) {
      hits.push({ part: sp.p, x0: sp.x - sp.r, y0: sp.y - sp.r, x1: sp.x + sp.r, y1: sp.y + sp.r });
      items.push({ z: sp.z, alpha: sp.alpha, kind: "sphere", s: sp });
    });
    faces.forEach(function (f) { items.push({ z: f.z, alpha: f.alpha, kind: "face", f: f }); });
    glassHulls.forEach(function (h) { items.push({ z: h.z, alpha: 1, kind: "hull", h: h }); });
    if (this.scene.bonds && this.scene.bonds.length) {
      var byId = {};
      parts.forEach(function (p) { var st = self._partState(p); if (!st.hidden) byId[p.id] = { pos: st.pos, r: p.r || 0.45 }; });
      this.scene.bonds.forEach(function (b) {
        var a = byId[b.a], c = byId[b.b]; if (!a || !c) return;
        var ca = cam(a.pos), cb = cam(c.pos);
        items.push({ z: Math.min(ca[2], cb[2]), alpha: 1, kind: "bond",
                     A: scr(ca), B: scr(cb), b: b,
                     rA: a.r * self.focal / Math.max(0.6, dist - ca[2] * (self.persp == null ? 1 : self.persp)),
                     rB: c.r * self.focal / Math.max(0.6, dist - cb[2] * (self.persp == null ? 1 : self.persp)) });
      });
    }
    // 每条键要绕开所有「挡在它前面」的球：球棍模型里键是细杆，
    // 但晶体中一条键常常从第三个球的后方穿过，画家算法按整条键只能二选一，
    // 结果就是白杆横跨在一颗明显更靠前的球上（实测 NaCl 中心那颗绿球）。
    // 这里把键按屏幕圆逐个裁掉被遮挡的区间，只画露出来的那几段。
    var occl = function (z, a, b) {
      // 返回 [t0,t1] 被挡住的区间列表（t 沿 A→B 归一化）
      var cuts = [];
      for (var si = 0; si < spheres.length; si++) {
        var sp = spheres[si];
        if (sp.z <= z) continue;                 // 不比自己近，不挡
        if (sp.alpha != null && sp.alpha < 0.92) continue; // 半透明件不算遮挡
        var cx = sp.x, cy = sp.y, rr = sp.r;
        var vx = b.x - a.x, vy = b.y - a.y;
        var wx = a.x - cx, wy = a.y - cy;
        var aa = vx * vx + vy * vy; if (aa < 0.001) continue;
        var bb = 2 * (wx * vx + wy * vy);
        var cc = wx * wx + wy * wy - rr * rr;
        var disc = bb * bb - 4 * aa * cc;
        if (disc <= 0) continue;
        var sq = Math.sqrt(disc);
        var t1 = (-bb - sq) / (2 * aa), t2 = (-bb + sq) / (2 * aa);
        if (t2 < 0 || t1 > 1) continue;
        cuts.push([Math.max(0, t1), Math.min(1, t2)]);
      }
      if (!cuts.length) return [[0, 1]];
      cuts.sort(function (m, n) { return m[0] - n[0]; });
      var keep = [], cur = 0;
      cuts.forEach(function (c) {
        if (c[0] > cur) keep.push([cur, c[0]]);
        if (c[1] > cur) cur = c[1];
      });
      if (cur < 1) keep.push([cur, 1]);
      return keep;
    };
    items.sort(function (m, n) {
      var ma = m.alpha == null ? 1 : m.alpha, na = n.alpha == null ? 1 : n.alpha;
      var mt = ma < 0.999 ? 1 : 0, nt = na < 0.999 ? 1 : 0;
      if (mt !== nt) return mt - nt;
      return m.z - n.z;
    });
    items.forEach(function (it) {
      if (it.kind === "sphere") {
        var sp = it.s, r = sp.r;
        ctx.globalAlpha = sp.alpha == null ? 1 : sp.alpha;
        var g2 = ctx.createRadialGradient(sp.x - r * 0.35, sp.y - r * 0.4, Math.max(0.5, r * 0.08), sp.x, sp.y, Math.max(1, r));
        g2.addColorStop(0, shade(sp.p.color || "#8a9aa8", 1.35));
        g2.addColorStop(0.55, shade(sp.p.color || "#8a9aa8", 0.85));
        g2.addColorStop(1, shade(sp.p.color || "#8a9aa8", 0.35));
        ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (sp.focus) { ctx.strokeStyle = "#5fe3d0"; ctx.lineWidth = 2.2; ctx.stroke(); }
        return;
      }
      if (it.kind === "bond") {
        // 球棍模型：键只画两球表面之间那一段，不能伸进球里。
        // 否则键会从球心穿过整个球，在球面上留一道横杠（实测乙醇的 C—O 键
        // 直接压在碳球上），而且按中点 z 排序时这条线还会盖住本该在前面的球。
        var ax = it.A.x, ay = it.A.y, bx = it.B.x, by = it.B.y;
        var dx = bx - ax, dy = by - ay;
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        var ux = dx / len, uy = dy / len;
        var t0 = Math.min(it.rA * 0.92, len * 0.45), t1 = Math.min(it.rB * 0.92, len * 0.45);
        // 两球几乎重叠时中段长度为负，直接不画
        if (len - t0 - t1 < 1) return;
        ctx.lineCap = "round";
        ctx.strokeStyle = it.b.color || "#7d96a6";
        ctx.lineWidth = Math.max(2.5, (it.b.r || 0.05) * (it.A.s + it.B.s));
        var tA = t0 / len, tB = 1 - t1 / len;
        if (tB <= tA) return;
        var segs = occl(it.z, it.A, it.B);
        segs.forEach(function (sg) {
          var s0 = Math.max(sg[0], tA), s1 = Math.min(sg[1], tB);
          if (s1 - s0 < 0.004) return;          // 露出来的太短，画了只会是一个点
          ctx.beginPath();
          ctx.moveTo(ax + ux * (s0 * len), ay + uy * (s0 * len));
          ctx.lineTo(ax + ux * (s1 * len), ay + uy * (s1 * len));
          ctx.stroke();
        });
        return;
      }
      if (it.kind === "hull") {
        // 玻璃的形体全靠这一圈轮廓：逐个面描亮边会把 12 条接缝连成网格，
        // 整个锥形瓶就变成一个线框（实测如此）；只描一次凸包，外面是干净的一圈玻璃边。
        var hp = it.h.pts;
        if (hp.length < 3) return;
        var cx2 = 0, cy2 = 0;
        hp.forEach(function (q) { cx2 += q.x; cy2 += q.y; });
        cx2 /= hp.length; cy2 /= hp.length;
        var sorted2 = hp.slice().sort(function (a, b) {
          return Math.atan2(a.y - cy2, a.x - cx2) - Math.atan2(b.y - cy2, b.x - cx2);
        });
        var hull = hull2(hp);
        if (hull.length >= 3) {
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.moveTo(hull[0].x, hull[0].y);
          for (var hj = 1; hj < hull.length; hj++) ctx.lineTo(hull[hj].x, hull[hj].y);
          ctx.closePath();
          // 玻璃底色：极淡的单层渐变，永远比背景亮一点点。
          // 不能用低 alpha 反复叠——那会越叠越暗，玻璃成了黑罩子。
          var hy0 = 1e9, hy1 = -1e9, hx0 = 1e9, hx1 = -1e9;
          hull.forEach(function (q) {
            if (q.y < hy0) hy0 = q.y; if (q.y > hy1) hy1 = q.y;
            if (q.x < hx0) hx0 = q.x; if (q.x > hx1) hx1 = q.x;
          });
          // 竖直渐变：上淡下浓。玻璃的关键不是「有多透」，而是「有厚度感」——
          // 均匀半透明会变成一层灰膜，只有沿高度变化才像玻璃。
          var gg = ctx.createLinearGradient(0, hy0, 0, hy1);
          var base = (it.h.alpha || 0.3);
          var topA = 0.10 + 0.14 * base, midA = 0.16 + 0.24 * base, botA = 0.24 + 0.34 * base;
          if (it.h.flat) { topA = 0.03; midA = 0.05; botA = 0.07; }
          gg.addColorStop(0, hexA(it.h.color, topA));
          gg.addColorStop(0.55, hexA(it.h.color, midA));
          gg.addColorStop(1, hexA(it.h.color, botA));
          ctx.fillStyle = gg;
          ctx.fill();
          // 左侧一道竖向高光：玻璃最像玻璃的地方就是这道反光
          if (!it.h.flat) {
          ctx.save();
          ctx.clip();
          var spike = ctx.createLinearGradient(hx0, 0, hx0 + (hx1 - hx0) * 0.42, 0);
          spike.addColorStop(0, "rgba(255,255,255,0)");
          spike.addColorStop(0.5, "rgba(238,250,255,0.13)");
          spike.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = spike;
          ctx.fillRect(hx0, hy0 - 4, (hx1 - hx0) * 0.42, (hy1 - hy0) + 8);
          ctx.restore();
          }
          ctx.strokeStyle = hexA(it.h.color, 0.42 + 0.42 * base);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        // 口沿 / 底口那一圈：玻璃器皿靠这两道椭圆才站得住
        (it.h.rings || []).forEach(function (ring) {
          if (ring.length < 3) return;
          ctx.beginPath();
          ctx.moveTo(ring[0].x, ring[0].y);
          for (var q2 = 1; q2 < ring.length; q2++) ctx.lineTo(ring[q2].x, ring[q2].y);
          ctx.closePath();
          ctx.strokeStyle = hexA(it.h.color, 0.5);
          ctx.lineWidth = 1.2;
          ctx.stroke();
        });
        if (it.h.focus) {
          ctx.save();
          ctx.shadowColor = "rgba(95,227,208,0.95)";
          ctx.shadowBlur = 14;
          ctx.strokeStyle = "rgba(95,227,208,0.95)";
          ctx.stroke();
          ctx.restore();
        }
        ctx.globalAlpha = 1;
        return;
      }
      var f = it.f;
      ctx.beginPath();
      ctx.moveTo(f.pts[0].x, f.pts[0].y);
      for (var i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y);
      ctx.closePath();
      var a = f.alpha == null ? 1 : f.alpha;
      ctx.globalAlpha = a;
      ctx.fillStyle = f.color; ctx.fill();
      // 半透明件不描深色边：接缝会在玻璃上叠成一堆黑线
      // 高亮不用硬描边：台面这种水平大面一旦每条棱都描 2.2px 青线，
      // 透视下就变成一块横穿画面的青色梯形。改用外发光，形体仍然清楚但不抢戏。
      if (f.glass) {
        // 玻璃面绝对不能逐面描边：12 个侧壁各描一条亮线，接缝连成网格，
        // 整个锥形瓶看起来就是一个线框（实测正是如此）。玻璃的形体交给
        // 面与面之间的明暗差 + 下面单独画的轮廓光，这里什么都不描。
      } else {
        ctx.strokeStyle = "rgba(6,12,17,0.35)";
        ctx.lineWidth = 0.8;
        if (a > 0.55) ctx.stroke();
      }
      if (f.focus && a > 0.55) {
        ctx.save();
        ctx.shadowColor = "rgba(95,227,208,0.95)";
        ctx.shadowBlur = 16;
        ctx.strokeStyle = "rgba(95,227,208,0.95)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    });
    ctx.globalAlpha = 1;

    // 标签
    (this.scene.labels || []).forEach(function (l) {
      var pos = l.pos || [0, 0, 0], s = scr(cam(pos));
      ctx.font = "bold " + (l.size || 13) + "px Microsoft YaHei, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      var tw = ctx.measureText(l.text).width + 14;
      ctx.fillStyle = "rgba(9,17,23,0.78)";
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(s.x - tw / 2, s.y - 11, tw, 22, 6); ctx.fill(); }
      else ctx.fillRect(s.x - tw / 2, s.y - 11, tw, 22);
      ctx.fillStyle = l.color || "#cfe3ee"; ctx.fillText(l.text, s.x, s.y);
    });

    // 分步说明（左上角）
    var step = (this.scene.steps || [])[this.step];
    ctx.save(); ctx.font = "12px Microsoft YaHei, sans-serif"; ctx.textAlign = "left";
    ctx.fillStyle = "#7fc7d4";
    ctx.fillText((step ? step.name : "自由观察") + " · 拖拽旋转 / 滚轮缩放 / 点击部件", 14, 20);
    if (step && step.desc) {
      ctx.fillStyle = "#a8bec9"; ctx.font = "11.5px Microsoft YaHei, sans-serif";
      var maxw = Math.min(this.w - 28, 640), txt = step.desc, line = "";
      var yy = 40;
      for (var ci = 0; ci < txt.length; ci++) {
        var test = line + txt[ci];
        if (ctx.measureText(test).width > maxw && line) { ctx.fillText(line, 14, yy); yy += 17; line = txt[ci]; }
        else line = test;
      }
      if (line) ctx.fillText(line, 14, yy);
    }
    ctx.restore();

    this._hitRegions = hits;
    if (!this._partsBound) {
      this._partsBound = true;
      var cv = this.canvas;
      cv.addEventListener("click", function (e) {
        var r = cv.getBoundingClientRect();
        var x = e.clientX - r.left, y = e.clientY - r.top;
        var best = null, bd = 1e9;
        (self._hitRegions || []).forEach(function (h) {
          if (x >= h.x0 - 4 && x <= h.x1 + 4 && y >= h.y0 - 4 && y <= h.y1 + 4) {
            var area = (h.x1 - h.x0 + 8) * (h.y1 - h.y0 + 8);
            if (area < bd) { bd = area; best = h.part; }
          }
        });
        if (best && typeof self.onPick === "function") self.onPick(best);
      });
    }
  };

  // 原 draw 只在 atom 模式生效
  var origDraw = P.draw;
  P.draw = function () {
    if (this.scene && this.scene.parts && this.scene.parts.length) { this._drawParts(); return; }
    return origDraw.apply(this, arguments);
  };

  // ---------- 部件模式 API ----------
  P._partsInit = function (scene) {
    this.section = 0; this.explode = 0; this.step = -1;
    // 部件场景（装置/晶体/有机物）默认俯视：台面、烧杯口、晶格顶面这些水平面
    // 只有从上往下看才有形状，仰视时它们只剩一条边、还会挡住主体。
    if (typeof (scene && scene.pitch) === "number") { this.basePitch = scene.pitch; }
    else if (this.basePitch === undefined || this.basePitch === -0.42) { this.basePitch = 0.42; }
    this.pitch = this.basePitch;
    this.scene = scene || this.scene;
    if (this.center == null) this.center = [0, 0, 0];
    this._fit();
    // 部件模式用 fitDist（_fit 新算出的），原 this.dist 是 scene.dist 的固定回退值。
    // 不覆盖会让 _drawParts 仍按固定 17 投影，模型被裁掉（实测顶部截断）。
    if (this.fitDist) this.dist = this.fitDist;
  };
  P.setSection = function (mode) { this.section = clamp(mode | 0, 0, 2); return this.section; };
  P.setExplode = function (v) { this.explode = clamp(v, 0, 1); return this.explode; };
  P.stepTo = function (i) {
    var n = (this.scene.steps || []).length;
    this.step = n ? clamp(i | 0, -1, n - 1) : -1;
    return this.step;
  };
  P.stepNext = function () {
    var n = (this.scene.steps || []).length;
    if (!n) return -1;
    this.step = (this.step + 1) % n; return this.step;
  };
  P.stepInfo = function () { return (this.scene.steps || [])[this.step] || null; };

  window.Engine3DParts = true;
})();
