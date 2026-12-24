/* Christmas snow: December only (visitor's date); off from 1 Jan. No libraries. */
(function () {
  if (typeof window === 'undefined' || window.__whaSnow) return;
  var m = new Date().getMonth();
  if (m !== 11) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  window.__whaSnow = true;

  function start() {
    // 1. Falling snow layer (all devices)
    var layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:2147483000';
    var css = document.createElement('style');
    css.textContent = '@keyframes wha-fall{from{transform:translate3d(0,-10vh,0)}to{transform:translate3d(var(--dx),110vh,0)}}' +
      '.wha-flake{position:absolute;top:0;color:#8fb8ea;text-shadow:0 0 2px #3b6fb6,0 0 6px rgba(59,130,246,.6);user-select:none;animation:wha-fall linear infinite;will-change:transform}';
    document.head.appendChild(css);
    for (var i = 0; i < 40; i++) {
      var f = document.createElement('span');
      f.className = 'wha-flake';
      f.textContent = '\u2744';
      var dur = 9 + Math.random() * 12;
      f.style.left = Math.random() * 100 + 'vw';
      f.style.fontSize = (12 + Math.random() * 14) + 'px';
      f.style.opacity = (0.7 + Math.random() * 0.3).toFixed(2);
      f.style.setProperty('--dx', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
      f.style.animationDuration = dur + 's';
      f.style.animationDelay = (-Math.random() * dur) + 's';
      layer.appendChild(f);
    }
    document.body.appendChild(layer);

    // 2. Collecting snow (mouse devices, width >= 700)
    var fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!fine) return;

    var H = 160, COL = 4, MAXH = 28, MAXP = 400, REACH = 34;
    var cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;left:0;bottom:0;width:100%;height:' + H + 'px;pointer-events:none;z-index:2147483001';
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    var W = 0, dpr = 1, cols = [], drops = [], parts = [];
    var mouse = { x: -1, y: -1, vx: 0, vy: 0, in: false, t: 0 };

    function resize() {
      W = window.innerWidth;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.ceil(W / COL) + 1, old = cols;
      cols = new Array(n);
      for (var k = 0; k < n; k++) cols[k] = old[k] || 0;
      cv.style.display = W < 700 ? 'none' : 'block';
    }
    resize();
    window.addEventListener('resize', resize);

    window.addEventListener('mousemove', function (e) {
      var now = performance.now(), dt = Math.max(16, now - mouse.t);
      var y = e.clientY - (window.innerHeight - H);
      if (mouse.in) { mouse.vx = (e.clientX - mouse.x) / dt * 16; mouse.vy = (y - mouse.y) / dt * 16; }
      mouse.x = e.clientX; mouse.y = y; mouse.t = now; mouse.in = true;
    }, { passive: true });
    document.addEventListener('mouseleave', function () { mouse.in = false; });
    window.addEventListener('blur', function () { mouse.in = false; });

    function add(c, h) { if (c >= 0 && c < cols.length) cols[c] = Math.min(MAXH, cols[c] + h); }

    function step() {
      requestAnimationFrame(step);
      if (W < 700 || document.hidden) return;
      ctx.clearRect(0, 0, W, H);

      // spawn and land small flakes
      if (drops.length < 60 && Math.random() < 0.5) drops.push({ x: Math.random() * W, y: -4, r: 1 + Math.random() * 1.6, v: 0.6 + Math.random() * 0.9, s: (Math.random() - 0.5) * 0.4 });
      ctx.fillStyle = 'rgba(147,190,240,0.95)';
      for (var i = drops.length - 1; i >= 0; i--) {
        var p = drops[i]; p.y += p.v; p.x += p.s;
        var c = Math.floor(p.x / COL);
        if (c < 0 || c >= cols.length) { drops.splice(i, 1); continue; }
        if (p.y >= H - cols[c]) { add(c, 0.9); add(c - 1, 0.45); add(c + 1, 0.45); add(c - 2, 0.15); add(c + 2, 0.15); drops.splice(i, 1); continue; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }

      // smooth peaks
      for (var k = 1; k < cols.length - 1; k++) {
        var avg = (cols[k - 1] + cols[k + 1]) / 2;
        if (cols[k] - avg > 2) cols[k] -= (cols[k] - avg) * 0.08;
      }

      // throw snow with the mouse
      if (mouse.in && mouse.y > H - MAXH - REACH && mouse.y < H + 4) {
        var c0 = Math.floor((mouse.x - REACH) / COL), c1 = Math.floor((mouse.x + REACH) / COL);
        var sp = Math.hypot(mouse.vx, mouse.vy);
        for (var j = Math.max(0, c0); j <= Math.min(cols.length - 1, c1); j++) {
          var top = H - cols[j], dist = Math.hypot(j * COL - mouse.x, top - mouse.y);
          if (cols[j] < 0.5 || dist > REACH || sp < 0.5) continue;
          var take = Math.min(cols[j], 1.5 + sp * 0.3);
          cols[j] -= take;
          for (var q = 0; q < Math.ceil(take) && parts.length < MAXP; q++) {
            parts.push({ x: j * COL + Math.random() * COL, y: top + Math.random() * 3,
              vx: mouse.vx * 0.5 + (Math.random() - 0.5) * 2.5, vy: mouse.vy * 0.5 - 1.5 - Math.random() * 2.5,
              r: 1 + Math.random() * 1.5, a: 1 });
          }
        }
      }
      mouse.vx *= 0.85; mouse.vy *= 0.85;

      // particles
      for (var n = parts.length - 1; n >= 0; n--) {
        var t = parts[n]; t.vy += 0.15; t.vx *= 0.99; t.x += t.vx; t.y += t.vy; t.a -= 0.015;
        if (t.a <= 0 || t.y > H + 5 || t.x < -10 || t.x > W + 10) { parts.splice(n, 1); continue; }
        ctx.fillStyle = 'rgba(120,170,230,' + t.a.toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, 6.283); ctx.fill();
      }

      // snow layer
      ctx.beginPath(); ctx.moveTo(0, H);
      for (var z = 0; z < cols.length; z++) ctx.lineTo(z * COL, H - cols[z]);
      ctx.lineTo(W, H); ctx.closePath();
      ctx.save(); ctx.shadowColor = 'rgba(59,130,246,0.9)'; ctx.shadowBlur = 14;
      ctx.fillStyle = '#f4f8ff'; ctx.fill(); ctx.restore(); ctx.strokeStyle = '#9cc0ec'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    requestAnimationFrame(step);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
