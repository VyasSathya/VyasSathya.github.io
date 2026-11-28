// Toybox minimap: one file, no dependencies, any 2D or 3D game. A list of entities is enough for a good minimap:
//
//   const map = ToyboxMinimap(document.getElementById('map'));
//   map.set([{ id: 1, x: 120, y: 40, team: 0, facing: 90, icon: 'wren.png', self: true }]);   // call whenever things move
//
// An entity: { id, x, y, team, facing, icon, name, label, self, dead, hp, underAttack, visible (false: the viewer
// cannot see it; its place is then never read), kind: 'hero' (default) | 'creep' | 'structure' | 'objective' | 'ward' }.
// Faces with no work: option faces: 'folder/' gives a hero with name 'x' the picture folder/x.png; option stock: [urls]
// gives every other hero one of those.
// Everything else (territory, fog, objectives, pings, alerts, camera box, clicks) is opt-in. README.md has the contract,
// spec.json the sizes, colours and timings (check.py holds this file and the Unity element to it).
// World: x right, y up, facing in degrees counter-clockwise from +x. A screen-coordinate game passes yDown: true
// (y down, facing clockwise). The map owns no game state; it only remembers where it last saw a hidden hero.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.ToyboxMinimap = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const SPEC = {
    referenceSize: 244, largeSize: 300, largeGrow: 0.5, detailSize: 560,
    hero: 19, selfScale: 1.12, ringWidth: 2.3, tip: 1.58, crowdScale: 0.84, spread: 1.22,
    creep: 3.2, structure: 8.5, objective: 10, ward: 5,
    landSmooth: 2, otherGrow: 0.82,
    pingSeconds: 3, pingsPerSecond: 4, lastSeenSeconds: 8, alertSeconds: 2.4, deathSeconds: 3, misclickSeconds: 0.2,
    ally: '#74C8FF', enemy: '#E2343F', neutral: '#CFC8B8', self: '#FFFFFF',
    teams: ['#4FA3FF', '#FF5A4F', '#7BD88F', '#E0A3FF'],
    pings: { ping: '#FFE27A', danger: '#FF3B46', missing: '#FFC02E', omw: '#59C2FF', assist: '#6BE08A' },
    fogAlpha: 0.36, unexploredAlpha: 0.56, landAlpha: 0.56, landEdgeAlpha: 0.95,
    // bottom to top. Heroes sit over every marker; only the camera box and pings go over heroes.
    layers: ['terrain', 'land', 'fog', 'zones', 'structures', 'objectives', 'creeps', 'wards', 'lastSeen', 'heroes', 'marks', 'alerts', 'camera', 'pings']
  };
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Tight piles. Markers are first moved apart until their rings are clear of each other (the viewer's own hero never
  // moves), then any two points that would still reach into each other are shortened. After this no two marker shapes
  // overlap, whichever way they face. items: [{ x, y, R, angle (screen radians, or null), fixed }] in a stable order;
  // each gets a new x, y and its own `reach` (the point's length in ring radii, 1 to SPEC.tip). rect: { x, y, w, h }.
  function arrange(items, rect) {
    const n = items.length, home = items.map((a) => ({ x: a.x, y: a.y }));
    const need = (a, b) => (a.R + b.R) * SPEC.spread;
    const inside = (a, i) => {          // only a marker that was moved is held inside the map
      if (!rect || (a.x === home[i].x && a.y === home[i].y)) return;
      a.x = clamp(a.x, rect.x + a.R, Math.max(rect.x + a.R, rect.x + rect.w - a.R));
      a.y = clamp(a.y, rect.y + a.R, Math.max(rect.y + a.R, rect.y + rect.h - a.R));
    };
    for (let pass = 0; pass < 60; pass++) {
      let moved = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = items[i], b = items[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        const push = need(a, b) - d;
        if (push <= 0.05) continue;
        if (d < 0.01) { const t = j * 2.39996 + i; dx = Math.cos(t); dy = Math.sin(t); d = 1; }          // same spot: a fixed fan
        let wa = a.fixed ? 0 : 1; const wb = b.fixed ? 0 : 1;
        if (!wa && !wb) wa = 1;
        const ux = dx / d, uy = dy / d, each = push / (wa + wb);
        a.x -= ux * each * wa; a.y -= uy * each * wa; b.x += ux * each * wb; b.y += uy * each * wb;
        inside(a, i); inside(b, j); moved = true;
      }
      if (!moved) break;
    }
    // a very dense pile (or one against the map edge) can be left unsettled: seat those one by one on the nearest free spot
    const tight = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < (a.R + b.R) * (1 + (SPEC.spread - 1) / 2);
    if (items.some((a, i) => items.some((b, j) => j > i && tight(a, b)))) {
      const order = items.map((a, i) => i).sort((p, q) => (items[q].fixed ? 1 : 0) - (items[p].fixed ? 1 : 0) || q - p), seated = [];
      for (const i of order) {
        const a = items[i];
        if (seated.some((b) => tight(a, b))) {
          search: for (let ring = 1; ring <= 60; ring++) for (let s = 0; s < 24; s++) {
            const t = s * TAU / 24 + i, q = { x: home[i].x + Math.cos(t) * ring * a.R * 0.4, y: home[i].y + Math.sin(t) * ring * a.R * 0.4, R: a.R };
            if (rect && (q.x < rect.x + a.R || q.y < rect.y + a.R || q.x > rect.x + rect.w - a.R || q.y > rect.y + rect.h - a.R)) continue;
            if (!seated.some((b) => tight(q, b))) { a.x = q.x; a.y = q.y; break search; }
          }
        }
        seated.push(a);
      }
    }
    // the points: two convex shapes are apart when their reaches along the line between them fit inside that distance
    for (const a of items) a.reach = a.angle == null ? 1 : SPEC.tip;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = items[i], b = items[j], d = Math.hypot(b.x - a.x, b.y - a.y), to = Math.atan2(b.y - a.y, b.x - a.x);
      const ca = a.angle == null ? 0 : Math.cos(a.angle - to), cb = b.angle == null ? 0 : Math.cos(b.angle - to - Math.PI);
      const ea = Math.max(0, a.R * a.reach * ca - a.R), eb = Math.max(0, b.R * b.reach * cb - b.R), room = Math.max(0, d - a.R - b.R);
      if (ea + eb <= room) continue;
      const k = room / (ea + eb);
      if (ea > 0) a.reach = Math.max(1, (a.R + ea * k) / (a.R * ca));
      if (eb > 0) b.reach = Math.max(1, (b.R + eb * k) / (b.R * cb));
    }
    return items;
  }

  function ToyboxMinimap(target, options) {
    const o = Object.assign({
      size: 0, bounds: null, yDown: false, viewTeam: 0, colors: 'relation', teamColors: SPEC.teams, heroScale: 1,
      faces: null, stock: null, detail: 'auto', autoDraw: true, input: true, background: '#1d231f',
      onLook: null, onCommand: null, onPing: null, onSound: null, onHover: null, clock: null
    }, options || {});
    const cv = target.tagName === 'CANVAS' ? target : target.appendChild(document.createElement('canvas'));
    if (cv !== target) { cv.style.width = '100%'; cv.style.height = '100%'; cv.style.display = 'block'; }
    const ctx = cv.getContext('2d');
    const state = { entities: [], terrain: null, land: null, fog: null, camera: null, zones: [] };
    const pings = [], alerts = [], marks = [], memory = new Map(), images = new Map(), given = new Map(), spots = [], pingTimes = [];
    let lastPlaced = [];
    let bounds = o.bounds, auto = !o.bounds, W = 0, H = 0, css = 0, dpr = 1, K = 1, KM = 1, dead = false;
    let landCanvas = null, landKey = null, fogCanvas = null, fogKey = null, enteredAt = -1, drag = false, last = 0;
    const start = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const now = () => o.clock ? o.clock() : ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start) / 1000;

    function image(src) {
      if (!src) return null;
      if (typeof src !== 'string') return src;
      let i = images.get(src);
      if (!i) { i = new Image(); i.onload = () => { if (!o.autoDraw) draw(last); }; i.src = src; images.set(src, i); }
      return i.complete && i.naturalWidth ? i : null;
    }

    const hidden = (e) => e.visible !== undefined && !e.visible;          // false, 0 and null all hide

    function grow() {          // auto bounds: a square round everything seen so far, with room; it only ever grows
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const e of state.entities) { if (hidden(e)) continue; x0 = Math.min(x0, e.x); y0 = Math.min(y0, e.y); x1 = Math.max(x1, e.x); y1 = Math.max(y1, e.y); }
      if (!isFinite(x0)) return;
      if (bounds && x0 >= bounds.x && y0 >= bounds.y && x1 <= bounds.x + bounds.w && y1 <= bounds.y + bounds.h) return;
      if (bounds) { x0 = Math.min(x0, bounds.x); y0 = Math.min(y0, bounds.y); x1 = Math.max(x1, bounds.x + bounds.w); y1 = Math.max(y1, bounds.y + bounds.h); }
      const side = Math.max(x1 - x0, y1 - y0, 1) * 1.24, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      bounds = { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
    }

    // the world rect fitted inside the canvas without stretching
    function fit() {
      const s = Math.min(W / bounds.w, H / bounds.h);
      return { s, x: (W - bounds.w * s) / 2, y: (H - bounds.h * s) / 2, w: bounds.w * s, h: bounds.h * s };
    }
    function toPx(x, y) {
      const f = fit();
      return [f.x + (x - bounds.x) * f.s, o.yDown ? f.y + (y - bounds.y) * f.s : f.y + f.h - (y - bounds.y) * f.s];
    }
    function toWorld(px, py) {
      const f = fit(), u = clamp((px - f.x) / f.s, 0, bounds.w), v = clamp((py - f.y) / f.s, 0, bounds.h);
      return { x: bounds.x + u, y: o.yDown ? bounds.y + v : bounds.y + bounds.h - v };
    }

    function resize() {
      dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      css = o.size || cv.clientWidth || SPEC.referenceSize;
      const cssH = o.size || cv.clientHeight || css;
      const w = Math.round(css * dpr), h = Math.round(cssH * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; landKey = fogKey = null; }
      if (o.size && cv === target) { cv.style.width = o.size + 'px'; cv.style.height = o.size + 'px'; }
      W = w; H = h;
      // icons grow with the map, but slower once it is big, so a full-screen map is not covered by its own icons
      const small = Math.min(css, cssH);
      const k = small <= SPEC.largeSize ? small / SPEC.referenceSize
        : (SPEC.largeSize / SPEC.referenceSize) * Math.pow(small / SPEC.largeSize, SPEC.largeGrow);
      K = Math.max(0.72, k) * dpr;
      KM = K * (small > SPEC.referenceSize ? SPEC.otherGrow : 1);          // markers stay smaller than faces
    }

    const relation = (e) => e.self ? 'self' : e.team == null || e.team < 0 ? 'neutral' : o.viewTeam == null ? 'team' : e.team === o.viewTeam ? 'ally' : 'enemy';
    function colorOf(e) {
      if (e.color) return e.color;
      if (e.team == null || e.team < 0) return SPEC.neutral;
      if (o.colors === 'team' || o.viewTeam == null) return o.teamColors[e.team % o.teamColors.length];
      return e.team === o.viewTeam ? SPEC.ally : SPEC.enemy;
    }

    // ------------------------------------------------------------------ land and fog: grids drawn as smooth shapes
    function gridCanvas(have, w, h) {
      const c = have || document.createElement('canvas');
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      return c;
    }
    function soften(data, cols, rows, want) {          // each cell's share of `want` among its neighbours: ragged edges round off
      let a = new Float32Array(cols * rows);
      for (let i = 0; i < a.length; i++) a[i] = data[i] === want ? 1 : 0;
      for (let pass = 0; pass < SPEC.landSmooth; pass++) {
        const b = new Float32Array(a.length);
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          let s = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += a[clamp(y + dy, 0, rows - 1) * cols + clamp(x + dx, 0, cols - 1)];
          b[y * cols + x] = s / 9;
        }
        a = b;
      }
      return a;
    }
    function sample(data, cols, rows, u, v) {          // bilinear, so no cell edges show
      const x = clamp(u * cols - 0.5, 0, cols - 1), y = clamp(v * rows - 0.5, 0, rows - 1);
      const x0 = x | 0, y0 = y | 0, x1 = Math.min(cols - 1, x0 + 1), y1 = Math.min(rows - 1, y0 + 1), fx = x - x0, fy = y - y0;
      const a = data[y0 * cols + x0], b = data[y0 * cols + x1], c = data[y1 * cols + x0], d = data[y1 * cols + x1];
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }
    const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

    // land: { cols, rows, data (row 0 = top of the map picture), owners: { 1: '#hex' or {fill, edge} }, version }
    function paintLand(f) {
      const L = state.land, w = Math.min(640, Math.round(f.w)), h = Math.max(1, Math.round(w * f.h / f.w));
      const key = L.version != null ? L.version + ':' + w : null;
      if (key !== null && key === landKey) return;
      landKey = key; landCanvas = gridCanvas(landCanvas, w, h);
      const lc = landCanvas.getContext('2d'), img = lc.createImageData(w, h), px = img.data;
      const owners = Object.keys(L.owners).map((k) => {
        const c = L.owners[k]; const fill = typeof c === 'string' ? c : c.fill; const edge = typeof c === 'string' ? c : c.edge || c.fill;
        const share = soften(L.data, L.cols, L.rows, +k), field = new Float32Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) field[y * w + x] = sample(share, L.cols, L.rows, (x + 0.5) / w, (y + 0.5) / h);
        return { field, fill: rgb(fill), edge: rgb(edge) };
      });
      const t = Math.max(1, Math.round(w / 230));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        for (const ow of owners) {
          if (ow.field[i] < 0.5) continue;
          const border = (x >= t && ow.field[i - t] < 0.5) || (x < w - t && ow.field[i + t] < 0.5) ||
            (y >= t && ow.field[i - t * w] < 0.5) || (y < h - t && ow.field[i + t * w] < 0.5);
          const c = border ? ow.edge : ow.fill;
          px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2];
          px[i * 4 + 3] = 255 * (border ? SPEC.landEdgeAlpha : SPEC.landAlpha);
          break;
        }
      }
      lc.putImageData(img, 0, 0);
    }
    // fog: { cols, rows, data: 0 unexplored, 1 seen before, 2 in sight now, version }  (a game with no memory uses 1 and 2)
    function paintFog() {
      const F = state.fog, key = F.version != null ? F.version : null;
      if (key !== null && key === fogKey) return;
      fogKey = key; fogCanvas = gridCanvas(fogCanvas, F.cols, F.rows);
      const fc = fogCanvas.getContext('2d'), img = fc.createImageData(F.cols, F.rows);
      for (let i = 0; i < F.cols * F.rows; i++) {
        const v = F.data[i];
        img.data[i * 4] = 3; img.data[i * 4 + 1] = 5; img.data[i * 4 + 2] = 10;
        img.data[i * 4 + 3] = v === 2 ? 0 : Math.round(255 * (v === 1 ? SPEC.fogAlpha : SPEC.unexploredAlpha));
      }
      fc.putImageData(img, 0, 0);
    }

    // ------------------------------------------------------------------ shapes
    function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); }
    function stroke(color, width) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
    function fill(color) { ctx.fillStyle = color; ctx.fill(); }
    function poly(pts) { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); }
    function text(s, x, y, px, color, weight) {
      ctx.font = `${weight || 700} ${px}px Inter, Geist, "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(5,6,9,.9)'; ctx.lineWidth = Math.max(2, px * 0.28); ctx.strokeText(s, x, y);
      ctx.fillStyle = color; ctx.fillText(s, x, y);
    }
    function shape(kind, x, y, r) {
      if (kind === 'square') poly([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
      else if (kind === 'diamond') poly([[x, y - r * 1.25], [x + r, y], [x, y + r * 1.25], [x - r, y]]);
      else if (kind === 'tower') poly([[x - r * 0.9, y + r], [x - r * 0.65, y - r * 0.35], [x - r * 0.95, y - r], [x - r * 0.35, y - r], [x - r * 0.35, y - r * 0.6], [x + r * 0.35, y - r * 0.6], [x + r * 0.35, y - r], [x + r * 0.95, y - r], [x + r * 0.65, y - r * 0.35], [x + r * 0.9, y + r]]);
      else if (kind === 'star') { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.5 : r * 1.15; p.push([x + Math.cos(a) * q, y + Math.sin(a) * q]); } poly(p); }
      else if (kind === 'triangle') poly([[x, y - r * 1.15], [x + r, y + r * 0.75], [x - r, y + r * 0.75]]);
      else circle(x, y, r);
    }
    function marker(e, x, y, r, kind) {
      const pic = image(e.icon);
      if (pic) { ctx.drawImage(pic, x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4); return; }
      shape(e.shape || kind, x, y, r + 1.3 * dpr); fill('rgba(5,6,9,.85)');
      shape(e.shape || kind, x, y, r); fill(colorOf(e));
    }

    // facing: degrees in the world's own sense, to a screen angle (canvas y is down)
    const screenAngle = (deg) => (o.yDown ? 1 : -1) * deg * Math.PI / 180;
    // the hero marker's outline, as Dota draws it: the team ring itself is pulled into a point where the hero faces,
    // so the direction reads even when the marker is a few pixels wide. No facing, no point.
    function outline(x, y, R, angle, reach) {
      ctx.beginPath();
      const tip = reach == null ? SPEC.tip : reach;          // shorter than usual only in a tight pile
      if (angle == null || tip <= 1.001) { ctx.arc(x, y, R, 0, TAU); return; }
      const half = Math.acos(1 / tip);          // the flanks leave the ring as straight tangents
      ctx.moveTo(x + Math.cos(angle) * R * tip, y + Math.sin(angle) * R * tip);
      ctx.arc(x, y, R, angle + half, angle - half + TAU, false); ctx.closePath();
    }

    // a hero that brought no picture: its own by name, else one of the stock faces, the same one every frame
    function face(e) {
      if (e.icon) return image(e.icon);
      const own = o.faces && e.name ? image(o.faces + e.name + '.png') : null;
      if (own) return own;
      if (!o.stock || !o.stock.length) return null;
      const key = e.id != null ? e.id : e;
      if (!given.has(key)) given.set(key, given.size % o.stock.length);
      return image(o.stock[given.get(key)]);
    }

    const ringOf = (e) => SPEC.ringWidth * K * (relation(e) === 'self' ? 1.1 : 1);
    function hero(e, x, y, r, ghost, t, reach) {
      const rel = relation(e), col = rel === 'self' ? SPEC.self : colorOf(e), rw = ringOf(e), R = r + rw;
      const angle = e.facing != null && ghost == null ? screenAngle(e.facing) : null;
      ctx.save();
      if (ghost != null) ctx.globalAlpha = ghost;
      ctx.lineJoin = 'round';
      outline(x, y, R, angle, reach); stroke('rgba(5,6,9,.92)', 3.2 * dpr);
      outline(x, y, R, angle, reach); fill(ghost != null ? 'rgba(220,220,225,.85)' : col);
      ctx.save(); circle(x, y, r); ctx.clip();
      const pic = face(e);
      if (ghost != null) ctx.filter = 'grayscale(1) brightness(.75)';
      if (pic) ctx.drawImage(pic, x - r, y - r, r * 2, r * 2);
      else { fill(rel === 'self' ? SPEC.ally : colorOf(e)); ctx.filter = 'none'; text((e.label || '').slice(0, 1).toUpperCase(), x, y + r * 0.05, r * 1.15, '#fff'); }
      ctx.restore();
      circle(x, y, r); stroke(rel === 'self' ? SPEC.ally : 'rgba(5,6,9,.75)', (rel === 'self' ? 1.2 : 0.8) * K);
      if (ghost == null) {
        if (rel === 'enemy') {          // a second cue besides colour: enemy rings are notched in four
          ctx.lineCap = 'butt';
          for (let q = 0; q < 4; q++) {
            const n = Math.PI / 4 + q * Math.PI / 2;
            if (angle != null && Math.cos(n - angle) > Math.cos(0.7)) continue;          // never cut the point
            ctx.beginPath(); ctx.moveTo(x + Math.cos(n) * r, y + Math.sin(n) * r); ctx.lineTo(x + Math.cos(n) * R, y + Math.sin(n) * R); stroke('rgba(5,6,9,.92)', 1.6 * K);
          }
        }
      } else text('?', x + r * 0.9, y - r * 0.8, 10 * K, SPEC.pings.missing, 800);
      ctx.restore();
    }

    function drawPing(p, t) {
      const age = t - p.t, life = p.seconds || SPEC.pingSeconds, [x, y] = toPx(p.x, p.y), col = SPEC.pings[p.kind] || SPEC.pings.ping;
      const fade = clamp((life - age) / 0.6, 0, 1), pop = 1 + 0.9 * Math.max(0, 1 - age / 0.22);
      ctx.save(); ctx.globalAlpha = fade;
      for (let i = 0; i < 2; i++) {
        const q = ((age * 1.35) + i * 0.5) % 1;
        ctx.globalAlpha = fade * (1 - q); circle(x, y, (6 + q * 21) * K); stroke(col, 2.2 * K);
      }
      ctx.globalAlpha = fade;
      const r = 7 * K * pop;
      if (p.kind === 'danger') {
        ctx.lineCap = 'round';
        for (const [c, w] of [['rgba(5,6,9,.92)', 6.4], [col, 3.4]]) {
          ctx.beginPath(); ctx.moveTo(x - r * 0.7, y - r * 0.7); ctx.lineTo(x + r * 0.7, y + r * 0.7); ctx.moveTo(x + r * 0.7, y - r * 0.7); ctx.lineTo(x - r * 0.7, y + r * 0.7); stroke(c, w * K);
        }
      } else if (p.kind === 'omw') { poly([[x, y + r], [x - r, y - r * 0.5], [x, y - r * 0.05], [x + r, y - r * 0.5]]); stroke('rgba(5,6,9,.92)', 3 * K); fill(col); }
      else if (p.kind === 'assist') { poly([[x - r * 0.8, y - r * 0.8], [x + r * 0.8, y - r * 0.8], [x + r * 0.7, y + r * 0.2], [x, y + r], [x - r * 0.7, y + r * 0.2]]); stroke('rgba(5,6,9,.92)', 3 * K); fill(col); }
      else text(p.kind === 'missing' ? '?' : '!', x, y - 1 * K, 17 * K * pop, col, 900);
      ctx.restore();
    }

    function drawAlert(a, t) {          // Dota's "under attack": a square that closes in on the spot, then blinks
      const age = t - a.t, [x, y] = toPx(a.x, a.y), col = a.color || SPEC.enemy;
      if (age > 0.5 && Math.floor(age * 6) % 2) return;
      const r = (9 + 26 * Math.max(0, 1 - age / 0.45)) * K;
      ctx.save(); ctx.globalAlpha = clamp((a.seconds - age) / 0.4, 0, 1);
      ctx.translate(x, y); ctx.rotate(Math.max(0, 1 - age / 0.45) * 1.2);
      ctx.beginPath(); ctx.rect(-r, -r, r * 2, r * 2); stroke('rgba(5,6,9,.75)', 4 * K); stroke(col, 2 * K);
      ctx.restore();
    }

    // ------------------------------------------------------------------ one frame
    function draw(time) {
      if (dead) return;
      const t = time == null ? now() : time; last = t;
      resize();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = o.background; ctx.fillRect(0, 0, W, H);
      if (!bounds) return;
      const f = fit();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const terrain = image(state.terrain);
      if (terrain) ctx.drawImage(terrain, f.x, f.y, f.w, f.h);
      if (state.land) { paintLand(f); ctx.drawImage(landCanvas, f.x, f.y, f.w, f.h); }
      if (state.fog) { paintFog(); ctx.drawImage(fogCanvas, f.x, f.y, f.w, f.h); }

      for (const z of state.zones) {          // { x, y, r, color, dashed }
        const [x, y] = toPx(z.x, z.y); circle(x, y, z.r * f.s); ctx.save();
        if (z.dashed) ctx.setLineDash([4 * K, 3 * K]);
        stroke(z.color || 'rgba(255,255,255,.55)', 1.2 * K); ctx.restore();
      }

      spots.length = 0;
      const heroes = [], ghosts = [], by = { structure: [], objective: [], creep: [], ward: [], other: [] };
      for (const e of state.entities) {
        const kind = e.kind || 'hero', visible = !hidden(e), key = e.id != null ? e.id : e;
        if (kind !== 'hero') { if (visible) (by[kind] || by.other).push(e); continue; }
        let m = memory.get(key);
        if (!m) { m = { dead: !!e.dead, seen: null, diedAt: null }; memory.set(key, m); }
        if (e.dead) {
          if (!m.dead && m.seen) m.diedAt = t;
          m.dead = true; m.hidden = null;
          if (m.diedAt != null && t - m.diedAt < SPEC.deathSeconds) ghosts.push({ cross: true, e, x: m.seen.x, y: m.seen.y, a: 1 - (t - m.diedAt) / SPEC.deathSeconds });
          continue;
        }
        if (m.dead) { m.dead = false; m.seen = null; m.diedAt = null; }
        if (visible) { m.seen = { x: e.x, y: e.y }; m.hidden = null; heroes.push(e); }
        else if (m.seen) {          // never reads the hidden hero's real place: only where this map last drew it
          if (m.hidden == null) m.hidden = t;
          const age = t - m.hidden;
          if (age < SPEC.lastSeenSeconds) ghosts.push({ e, x: m.seen.x, y: m.seen.y, a: 0.9 - 0.6 * age / SPEC.lastSeenSeconds });
        }
      }

      for (const e of by.structure) {
        const [x, y] = toPx(e.x, e.y), r = (e.size || SPEC.structure) * KM / 2;
        ctx.save(); if (e.dead) ctx.globalAlpha = 0.28;
        marker(e, x, y, r, 'tower'); ctx.restore();
        if (e.hp != null && e.hp < 1 && !e.dead) { ctx.fillStyle = 'rgba(5,6,9,.85)'; ctx.fillRect(x - r, y + r + 2 * K, r * 2, 2.4 * K); ctx.fillStyle = colorOf(e); ctx.fillRect(x - r, y + r + 2 * K, r * 2 * clamp(e.hp, 0, 1), 2.4 * K); }
        if (e.underAttack) { circle(x, y, r + (3 + 2.5 * Math.abs(Math.sin(t * 7))) * K); stroke(SPEC.enemy, 1.8 * K); }
        spots.push({ e, x, y, r });
      }
      for (const e of by.objective) {
        const [x, y] = toPx(e.x, e.y), r = (e.size || SPEC.objective) * KM / 2, waiting = e.timer > 0;
        ctx.save(); if (waiting || e.dead) ctx.globalAlpha = 0.42;
        marker(e, x, y, r, 'diamond'); ctx.restore();
        if (e.progress > 0 && e.progress < 1) { ctx.beginPath(); ctx.arc(x, y, r + 3.5 * K, -Math.PI / 2, -Math.PI / 2 + TAU * e.progress); stroke(e.progressColor || '#fff', 2 * K); }
        if (waiting) text(e.timer >= 60 ? Math.floor(e.timer / 60) + ':' + String(Math.floor(e.timer % 60)).padStart(2, '0') : String(Math.ceil(e.timer)), x, y, 8.5 * K, '#fff');
        if (e.underAttack) { circle(x, y, r + (4 + 2.5 * Math.abs(Math.sin(t * 7))) * K); stroke(SPEC.enemy, 1.8 * K); }
        spots.push({ e, x, y, r });
      }
      for (const e of by.creep) { const [x, y] = toPx(e.x, e.y); marker(e, x, y, (e.size || SPEC.creep) * KM / 2, 'circle'); }
      for (const e of by.ward.concat(by.other)) {
        const [x, y] = toPx(e.x, e.y), r = (e.size || SPEC.ward) * KM / 2;
        marker(e, x, y, r, 'triangle');
        if (e.underAttack) { circle(x, y, r + (3 + 2 * Math.abs(Math.sin(t * 7))) * K); stroke(SPEC.enemy, 1.6 * K); }
        spots.push({ e, x, y, r: Math.max(r, 5 * dpr) });
      }

      for (const g of ghosts) {
        const [x, y] = toPx(g.x, g.y), r = SPEC.hero * K * o.heroScale / 2 * 0.92;
        if (g.cross) {
          ctx.save(); ctx.globalAlpha = clamp(g.a * 2, 0, 1); ctx.lineCap = 'round';
          for (const [c, w] of [['rgba(5,6,9,.9)', 5], [colorOf(g.e), 2.6]]) { ctx.beginPath(); ctx.moveTo(x - r * 0.6, y - r * 0.6); ctx.lineTo(x + r * 0.6, y + r * 0.6); ctx.moveTo(x + r * 0.6, y - r * 0.6); ctx.lineTo(x - r * 0.6, y + r * 0.6); stroke(c, w * K); }
          ctx.restore();
        } else hero(g.e, x, y, r, g.a, t);
      }

      // heroes last of all markers: allies under enemies (a gank is never hidden by a friend), your own on top
      const rank = (e) => e.priority != null ? e.priority : e.self ? 3 : relation(e) === 'enemy' ? 2 : 1;
      heroes.sort((a, b) => rank(a) - rank(b));
      const placed = heroes.map((e) => { const [x, y] = toPx(e.x, e.y); return { e, x, y, r: SPEC.hero * K * o.heroScale / 2 * (e.self ? SPEC.selfScale : 1) }; });
      for (const a of placed) a.crowded = placed.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.85);
      const detail = o.detail === 'full' || (o.detail === 'auto' && css >= SPEC.detailSize);
      for (const p of placed) {
        if (p.crowded && !p.e.self) p.r *= SPEC.crowdScale;
        p.R = p.r + ringOf(p.e); p.fixed = !!p.e.self; p.angle = p.e.facing != null ? screenAngle(p.e.facing) : null;
        p.at = [p.x, p.y];
      }
      arrange(placed, f);
      lastPlaced = placed;
      for (const p of placed) {          // a face that had to move keeps a thread back to the spot it stands on
        if (Math.hypot(p.x - p.at[0], p.y - p.at[1]) <= p.R * 0.6) continue;
        const col = p.e.self ? SPEC.self : colorOf(p.e);
        for (const [c, w] of [['rgba(5,6,9,.85)', 3], [col, 1.3]]) { ctx.beginPath(); ctx.moveTo(p.at[0], p.at[1]); ctx.lineTo(p.x, p.y); stroke(c, w * K); }
        circle(p.at[0], p.at[1], 2 * K); fill(col); stroke('rgba(5,6,9,.85)', 1 * K);
      }
      for (const p of placed) {          // the "under attack" halo goes under every face, so it never cuts a point
        if (p.e.underAttack) { circle(p.x, p.y, p.R + (3.2 + 2 * Math.abs(Math.sin(t * 7))) * K); stroke(SPEC.enemy, 1.8 * K); }
      }
      for (const p of placed) {
        hero(p.e, p.x, p.y, p.r, null, t, p.reach);
        spots.push({ e: p.e, x: p.x, y: p.y, r: p.r });
      }
      if (detail) {          // the large map: a name and health for each hero, put where nothing else is
        const taken = placed.map((p) => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
        const free = (b) => b[0] >= 0 && b[2] <= W && b[1] >= 0 && b[3] <= H && !taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
        for (const p of placed.slice().reverse()) {          // your own hero and enemies get the first places
          const size = 7.2 * K, bar = p.e.hp != null ? 2.4 * K : 0;
          ctx.font = `600 ${size}px Inter, Geist, "Segoe UI", sans-serif`;
          const w = Math.max(p.r * 1.7, p.e.label ? ctx.measureText(p.e.label).width + 4 * dpr : 0), h = bar + (p.e.label ? size * 1.15 : 0), gap = 3 * K;
          const around = [[p.x - w / 2, p.y + p.r + gap], [p.x - w / 2, p.y - p.r - gap - h], [p.x + p.r + gap, p.y - h / 2], [p.x - p.r - gap - w, p.y - h / 2],
            [p.x - w / 2, p.y + p.r + gap * 2 + h], [p.x - w / 2, p.y - p.r - gap * 2 - h * 2]];
          const box = around.map(([x, y]) => [x, y, x + w, y + h]).find(free);
          if (!box) continue;          // no clear place: the face alone says who it is
          taken.push(box);
          const mid = (box[0] + box[2]) / 2, bw = p.r * 1.7;
          if (bar) { ctx.fillStyle = 'rgba(5,6,9,.88)'; ctx.fillRect(mid - bw / 2 - dpr, box[1] - dpr, bw + 2 * dpr, bar + 2 * dpr); ctx.fillStyle = p.e.self ? SPEC.self : colorOf(p.e); ctx.fillRect(mid - bw / 2, box[1], bw * clamp(p.e.hp, 0, 1), bar); }
          if (p.e.label) text(p.e.label, mid, box[1] + bar + size * 0.7, size, '#F2F0EA', 600);
        }
      }

      for (let i = marks.length - 1; i >= 0; i--) {          // actions: a spell line, an area, a strike
        const m = marks[i], age = t - m.t;
        if (age > m.seconds) { marks.splice(i, 1); continue; }
        if (age < 0) continue;
        ctx.save(); ctx.globalAlpha = 1 - age / m.seconds;
        if (m.type === 'line') { const a = toPx(m.x, m.y), b = toPx(m.x2, m.y2); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); stroke(m.color || '#fff', (m.width || 1.8) * K); }
        else if (m.type === 'move') { const [x, y] = toPx(m.x, m.y); circle(x, y, (8 - 6 * age / m.seconds) * K); stroke(m.color || SPEC.ally, 2 * K); }
        else { const [x, y] = toPx(m.x, m.y); circle(x, y, Math.max(3 * K, (m.r || 0) * f.s) * (0.6 + 0.4 * Math.min(1, age / 0.2))); stroke(m.color || '#fff', 1.6 * K); }
        ctx.restore();
      }
      for (let i = alerts.length - 1; i >= 0; i--) { if (t - alerts[i].t > alerts[i].seconds) alerts.splice(i, 1); else if (t >= alerts[i].t) drawAlert(alerts[i], t); }

      if (state.camera) {          // [[x,y] x4] the ground the game camera really shows, or { x, y, w, h } centred on x, y
        const c = state.camera, pts = Array.isArray(c) ? c : [[c.x - c.w / 2, c.y - c.h / 2], [c.x + c.w / 2, c.y - c.h / 2], [c.x + c.w / 2, c.y + c.h / 2], [c.x - c.w / 2, c.y + c.h / 2]];
        ctx.save(); ctx.beginPath(); ctx.rect(f.x, f.y, f.w, f.h); ctx.clip();
        poly(pts.map((p) => toPx(p[0], p[1]))); ctx.lineJoin = 'round'; stroke('rgba(5,6,9,.7)', 3.4 * dpr); stroke('rgba(255,255,255,.95)', 1.4 * dpr); ctx.restore();
      }
      for (let i = pings.length - 1; i >= 0; i--) { if (t - pings[i].t > (pings[i].seconds || SPEC.pingSeconds)) pings.splice(i, 1); else if (t >= pings[i].t) drawPing(pings[i], t); }
    }

    // ------------------------------------------------------------------ mouse and touch
    const at = (ev) => {
      const r = cv.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * W, py = (ev.clientY - r.top) / r.height * H;
      return Object.assign(toWorld(px, py), { px, py });
    };
    function hit(px, py) {
      for (let i = spots.length - 1; i >= 0; i--) if (Math.hypot(spots[i].x - px, spots[i].y - py) <= spots[i].r + 2 * dpr) return spots[i].e;
      return null;
    }
    function sendPing(x, y, kind, extra) {
      const t = now();
      while (pingTimes.length && t - pingTimes[0] > 1) pingTimes.shift();
      if (pingTimes.length >= SPEC.pingsPerSecond) return null;
      pingTimes.push(t);
      const p = add(x, y, kind, extra);
      if (o.onPing) o.onPing(p);
      return p;
    }
    function add(x, y, kind, extra) {          // a ping that arrives (from a team-mate or the game): never rate limited
      const p = Object.assign({ x, y, kind: kind || 'ping', t: now() }, extra || {});
      pings.push(p);
      if (o.onSound) o.onSound(p.kind);
      return p;
    }
    const on = [];
    const listen = (el, name, fn, opt) => { el.addEventListener(name, fn, opt); on.push([el, name, fn, opt]); };
    if (o.input) {
      let press = null;
      cv.style.touchAction = 'none';
      listen(cv, 'contextmenu', (e) => e.preventDefault());
      listen(cv, 'auxclick', (e) => e.preventDefault());
      listen(cv, 'pointerenter', () => { enteredAt = now(); });
      listen(cv, 'pointerdown', (e) => {
        if (!bounds) return;
        const p = at(e); e.preventDefault();
        if (e.button === 1) { sendPing(p.x, p.y, e.altKey || e.ctrlKey ? 'danger' : 'ping'); return; }
        if (e.button === 0 && e.altKey) { sendPing(p.x, p.y, e.ctrlKey ? 'danger' : 'ping'); return; }
        if (e.button === 0) {
          drag = true; try { cv.setPointerCapture(e.pointerId); } catch (_) {}
          if (o.onLook) o.onLook(p.x, p.y);
          if (e.pointerType === 'touch') press = setTimeout(() => { drag = false; sendPing(p.x, p.y, 'ping'); }, 450);
        }
        if (e.button === 2) {
          if (e.pointerType === 'mouse' && enteredAt >= 0 && now() - enteredAt < SPEC.misclickSeconds) return;          // the cursor just flew in
          if (o.onCommand) o.onCommand(p.x, p.y, e.shiftKey, hit(p.px, p.py));
          marks.push({ type: 'move', x: p.x, y: p.y, t: now(), seconds: 0.6 });
        }
      });
      listen(cv, 'pointermove', (e) => {
        if (!bounds) return;
        const p = at(e);
        if (drag) { if (press && e.pointerType === 'touch' && Math.hypot(e.movementX, e.movementY) > 2) clearTimeout(press); if (o.onLook) o.onLook(p.x, p.y); }
        if (o.onHover) o.onHover(hit(p.px, p.py), p);
      });
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(cv, n, () => { drag = false; clearTimeout(press); });
    }

    let raf = 0;
    const loop = () => { draw(); raf = requestAnimationFrame(loop); };
    if (o.autoDraw) raf = requestAnimationFrame(loop);

    return {
      canvas: cv,
      // set(list) or set({ entities, terrain, land, fog, zones, camera }); anything left out stays as it was
      set(next) {
        if (Array.isArray(next)) state.entities = next; else Object.assign(state, next);
        if (auto) grow();
        return this;
      },
      setBounds(b) { bounds = b; auto = !b; landKey = null; return this; },
      option(k, v) { o[k] = v; landKey = fogKey = null; return this; },
      ping: sendPing,
      receivePing: add,
      alert(x, y, extra) {          // one alert per place at a time
        const t = now(), near = bounds ? bounds.w * 0.05 : 0;
        if (alerts.some((a) => Math.hypot(a.x - x, a.y - y) <= near && t - a.t < SPEC.alertSeconds)) return null;
        const a = Object.assign({ x, y, t, seconds: SPEC.alertSeconds }, extra || {}); alerts.push(a);
        if (o.onSound) o.onSound('alert');
        return a;
      },
      mark(m) { marks.push(Object.assign({ type: 'area', t: now(), seconds: 0.8 }, m)); return this; },
      draw, toPx: (x, y) => toPx(x, y), toWorld, hit,
      placed: () => lastPlaced,          // where each hero's marker was drawn last frame, in canvas pixels
      bounds: () => bounds,
      live: () => ({ pings: pings.length, alerts: alerts.length, marks: marks.length }),
      destroy() { dead = true; cancelAnimationFrame(raf); for (const [el, n, fn, opt] of on) el.removeEventListener(n, fn, opt); if (cv !== target) cv.remove(); }
    };
  }
  ToyboxMinimap.SPEC = SPEC;
  ToyboxMinimap.arrange = arrange;
  return ToyboxMinimap;
});
