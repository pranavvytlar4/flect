/**
 * Vesperam-matched Dashboard background (consistent across Dark & Light themes):
 * - Dark mode: pure #000 sky + pinpoint white stars + glowing additive lime particle sphere
 * - Light mode: pure #FFF canvas + subtle speck field + high-contrast lime/teal particle sphere
 */
(function () {
  var container = document.querySelector('.bg-canvas');
  if (!container) return;

  container.innerHTML = '';

  var canvas = document.createElement('canvas');
  canvas.className = 'bg-particles';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var width = 0;
  var height = 0;
  var dpr = 1;
  var mouse = { x: 0.5, y: 0.5, px: -9999, py: -9999, sx: 0.5, sy: 0.5 };
  var rafId = null;

  function makeDotSprite(innerColor, midColor, outerColor) {
    var c = document.createElement('canvas');
    c.width = 28;
    c.height = 28;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(14, 14, 0.6, 14, 14, 14);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.32, midColor);
    grad.addColorStop(0.62, outerColor || 'rgba(255, 102, 0, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 28, 28);
    return c;
  }

  function makeCrispSprite(coreColor, edgeColor) {
    var c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(12, 12, 2.5, 12, 12, 12);
    grad.addColorStop(0, coreColor);
    grad.addColorStop(0.5, coreColor);
    grad.addColorStop(0.75, edgeColor);
    grad.addColorStop(1, 'rgba(255, 106, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 24, 24);
    return c;
  }

  var limeSprite = makeDotSprite('rgba(255, 255, 255, 1)', 'rgba(255, 165, 65, 0.96)', 'rgba(255, 102, 0, 0.48)');
  var deepSprite = makeDotSprite('rgba(255, 232, 200, 1)', 'rgba(255, 132, 36, 0.9)', 'rgba(234, 88, 12, 0.4)');
  var lightLimeSprite = makeCrispSprite('rgba(217, 72, 0, 1)', 'rgba(255, 106, 0, 0.52)');
  var lightTealSprite = makeCrispSprite('rgba(255, 85, 0, 0.96)', 'rgba(255, 130, 30, 0.45)');

  var stars = [];
  var particles = [];
  var P_COUNT = 1500;

  function rotPt(p, rx, ry) {
    var cx = Math.cos(rx), sx = Math.sin(rx);
    var cy = Math.cos(ry), sy = Math.sin(ry);
    var y1 = p[1] * cx - p[2] * sx;
    var z1 = p[1] * sx + p[2] * cx;
    return [p[0] * cy + z1 * sy, y1, -p[0] * sy + z1 * cy];
  }

  var CUBE_EDGES = [
    [[-1,-1,-1],[1,-1,-1]], [[1,-1,-1],[1,1,-1]], [[1,1,-1],[-1,1,-1]], [[-1,1,-1],[-1,-1,-1]],
    [[-1,-1,1],[1,-1,1]],   [[1,-1,1],[1,1,1]],   [[1,1,1],[-1,1,1]],   [[-1,1,1],[-1,-1,1]],
    [[-1,-1,-1],[-1,-1,1]], [[1,-1,-1],[1,-1,1]], [[1,1,-1],[1,1,1]],   [[-1,1,-1],[-1,1,1]]
  ];

  function initData() {
    stars = [];
    for (var i = 0; i < 90; i += 1) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.6 + Math.random() * 1.0,
        alpha: 0.28 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
      });
    }

    particles = [];
    for (var j = 0; j < P_COUNT; j += 1) {
      var frac = j / P_COUNT;

      // Shape 0: Sphere Dome
      var u = Math.random();
      var v = Math.random();
      var theta = u * Math.PI * 2;
      var cosPhi = 1 - 2 * v;
      var sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      var jit = 0.96 + Math.random() * 0.055;
      var s0 = [sinPhi * Math.cos(theta) * jit, cosPhi * jit, sinPhi * Math.sin(theta) * jit];

      // Shape 1: Saturn Gyroscope Rings
      var s1;
      if (frac < 0.28) {
        var cu = Math.random() * Math.PI * 2;
        var cv = 1 - 2 * Math.random();
        var cs = Math.sqrt(Math.max(0, 1 - cv * cv));
        var cr = 0.32 + Math.random() * 0.04;
        s1 = [cs * Math.cos(cu) * cr, cv * cr, cs * Math.sin(cu) * cr];
      } else {
        var ri = j % 3;
        var ra = Math.random() * Math.PI * 2;
        var rr = (ri === 0 ? 0.95 : ri === 1 ? 0.78 : 0.62) + (Math.random() - 0.5) * 0.05;
        var ring = [Math.cos(ra) * rr, (Math.random() - 0.5) * 0.03, Math.sin(ra) * rr];
        s1 = ri === 0 ? rotPt(ring, 0.42, 0.15) : ri === 1 ? rotPt(ring, -0.88, 0.55) : rotPt(ring, 1.15, -0.75);
      }

      // Shape 2: Double Helix
      var hAng = frac * Math.PI * 5;
      var hY = frac * 1.8 - 0.9;
      var s2;
      if (j % 10 === 0) {
        var rl = Math.random() * 2 - 1;
        s2 = [Math.cos(hAng) * 0.54 * rl, hY, Math.sin(hAng) * 0.54 * rl];
      } else {
        var st = j % 2 === 0 ? 0 : Math.PI;
        s2 = [Math.cos(hAng + st) * 0.56, hY, Math.sin(hAng + st) * 0.56];
      }

      // Shape 3: Wireframe Cube
      var ce = CUBE_EDGES[j % CUBE_EDGES.length];
      var ct = Math.random();
      var s3 = [
        (ce[0][0] + (ce[1][0] - ce[0][0]) * ct) * 0.64,
        (ce[0][1] + (ce[1][1] - ce[0][1]) * ct) * 0.64,
        (ce[0][2] + (ce[1][2] - ce[0][2]) * ct) * 0.64
      ];

      // Shape 4: 3D Trefoil Torus Knot
      var ku = frac * Math.PI * 2;
      var kt = ((j % 16) / 16) * Math.PI * 2;
      var kr = 0.6 + 0.24 * Math.cos(ku * 3) + 0.07 * Math.cos(kt);
      var s4 = [kr * Math.cos(ku * 2), 0.3 * Math.sin(ku * 3) + 0.07 * Math.sin(kt), kr * Math.sin(ku * 2)];

      particles.push({
        shapes: [s0, s1, s2, s3, s4],
        sz: 0.75 + Math.random() * 0.85,
        bright: Math.random() > 0.38,
        seed: Math.random() * Math.PI * 2,
      });
    }
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawDome(t, isLight) {
    // Minimal star/speck field
    var parX = (mouse.sx - 0.5) * 14;
    var parY = (mouse.sy - 0.5) * 10;

    for (var i = 0; i < stars.length; i += 1) {
      var s = stars[i];
      var sx = ((s.x * width - parX) % width + width) % width;
      var sy = ((s.y * height - parY) % height + height) % height;
      var tw = 0.65 + 0.35 * Math.sin(t * 1.15 + s.phase);
      if (isLight) {
        ctx.fillStyle = 'rgba(0, 0, 0, ' + (s.alpha * tw * 0.36).toFixed(3) + ')';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, ' + (s.alpha * tw).toFixed(3) + ')';
      }
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Smoothly auto-cycle across 5 sculptural shapes with long calm holds
    var shapeCount = 5;
    var cycleSec = 8.5;
    var pos = (t / cycleSec) % shapeCount;
    var idxA = Math.floor(pos);
    var idxB = (idxA + 1) % shapeCount;
    var rawT = pos - idxA;
    var morphT = Math.min(1, Math.max(0, (rawT - 0.68) / 0.32));
    morphT = morphT * morphT * (3 - 2 * morphT);

    // Centered cleanly in the viewport
    var fov = 3.8;
    var radius = Math.min(width * 0.36, height * 0.46);
    var centerX = width * 0.5 + (mouse.sx - 0.5) * 24;
    var centerY = height * 0.5 + (mouse.sy - 0.5) * 18;

    var rotY = t * 0.18 + (mouse.sx - 0.5) * 0.35;
    var rotX = 0.3 + (mouse.sy - 0.5) * 0.18;
    var cosY = Math.cos(rotY);
    var sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX);
    var sinX = Math.sin(rotX);

    ctx.save();
    ctx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';

    var spriteA = isLight ? lightLimeSprite : limeSprite;
    var spriteB = isLight ? lightTealSprite : deepSprite;

    for (var j = 0; j < particles.length; j += 1) {
      var pt = particles[j];
      var a = pt.shapes[idxA];
      var b = pt.shapes[idxB];
      var px0 = a[0] + (b[0] - a[0]) * morphT;
      var py0 = a[1] + (b[1] - a[1]) * morphT;
      var pz0 = a[2] + (b[2] - a[2]) * morphT;

      var x1 = px0 * cosY - pz0 * sinY;
      var z1 = px0 * sinY + pz0 * cosY;
      var y2 = py0 * cosX - z1 * sinX;
      var z2 = py0 * sinX + z1 * cosX;

      var scale = fov / (fov + z2 + 1.15);
      var px = centerX + x1 * radius * scale;
      var py = centerY + y2 * radius * scale;
      if (px < -20 || px > width + 20 || py < -20 || py > height + 20) continue;

      var r2d = Math.sqrt(x1 * x1 + y2 * y2);
      var rim = 0.3 + 0.7 * Math.pow(Math.min(1, r2d), 1.5);
      var depth = Math.min(1, Math.max(0.18, 0.88 - z2 * 0.34));
      var twinkle = 0.82 + 0.18 * Math.sin(t * 1.6 + pt.seed);
      var alpha = isLight
        ? Math.min(0.95, (0.35 + rim * 0.75) * depth * twinkle)
        : Math.min(0.98, rim * depth * twinkle * 0.9);

      var size = (isLight ? 4.4 + pt.sz * 2.8 : 7.8 + pt.sz * 5.0) * scale;
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        pt.bright ? spriteA : spriteB,
        px - size * 0.5,
        py - size * 0.5,
        size,
        size
      );
    }

    ctx.restore();
  }

  function render(time) {
    if (document.body.classList.contains('in-dashboard')) {
      ctx.clearRect(0, 0, width, height);
      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(render);
      }
      return;
    }
    var t = (time || 0) * 0.001;
    mouse.sx += (mouse.x - mouse.sx) * 0.05;
    mouse.sy += (mouse.y - mouse.sy) * 0.05;

    ctx.clearRect(0, 0, width, height);
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    drawDome(t, isLight);

    if (!reducedMotion && !document.hidden) {
      rafId = requestAnimationFrame(render);
    }
  }

  function start() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(render);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener(
    'mousemove',
    function (e) {
      mouse.px = e.clientX;
      mouse.py = e.clientY;
      mouse.x = e.clientX / Math.max(width, 1);
      mouse.y = e.clientY / Math.max(height, 1);
    },
    { passive: true }
  );
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!document.hidden && !reducedMotion) {
      start();
    }
  });

  if (typeof MutationObserver !== 'undefined') {
    var themeObserver = new MutationObserver(function () {
      if (reducedMotion) render(0);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }

  initData();
  resize();
  if (reducedMotion) render(0);
  else start();
})();
