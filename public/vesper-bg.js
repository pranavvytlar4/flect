/**
 * Vesperam-matched 3D particle dome & wireframe footer system:
 * 1. Crisp pinpoint white starfield in pure #000 sky
 * 2. Organic, dense glowing chartreuse-lime sphere dome using pre-rendered additive glow sprites
 *    - Matches Image 1 silhouette: true circular dome (~70% viewport width) with bright clustered rim
 *    - Smoothly morphs on scroll into orbiting Signal Wave Ring -> 3D Torus Knot
 * 3. Dense sculptural 3D wireframe terrain wave in footer
 * 4. Word-by-word scroll-scrub reveal on #bridge + frosted navbar switch
 */
(function () {
  var reducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var mouse = { x: 0.5, y: 0.5, px: -9999, py: -9999, sx: 0.5, sy: 0.5 };
  var scrollY = window.scrollY || 0;

  window.addEventListener(
    'mousemove',
    function (e) {
      mouse.px = e.clientX;
      mouse.py = e.clientY;
      mouse.x = e.clientX / Math.max(window.innerWidth, 1);
      mouse.y = e.clientY / Math.max(window.innerHeight, 1);
    },
    { passive: true }
  );

  // Split bridge statement into word spans for scroll-scrubbed reveal
  var bridgeEl = document.getElementById('bridge-text');
  var bridgeWords = [];
  if (bridgeEl) {
    var words = bridgeEl.textContent.trim().split(/\s+/);
    bridgeEl.textContent = '';
    words.forEach(function (w, idx) {
      var sp = document.createElement('span');
      sp.className = 'scrub-word';
      sp.textContent = w + (idx < words.length - 1 ? ' ' : '');
      bridgeEl.appendChild(sp);
      bridgeWords.push(sp);
    });
  }

  var progressBar = document.getElementById('scroll-progress');
  var nav = document.getElementById('v-nav');
  var bridgeSection = document.getElementById('bridge');

  function updateScrollUI() {
    scrollY = window.scrollY || 0;
    var docH = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    if (progressBar) {
      progressBar.style.width = Math.min(100, (scrollY / docH) * 100).toFixed(2) + '%';
    }
    if (nav) {
      nav.classList.toggle('is-scrolled', scrollY > 40);
      if (bridgeSection) {
        nav.classList.toggle('on-light', bridgeSection.getBoundingClientRect().top <= 84);
      }
    }

    if (bridgeSection && bridgeWords.length > 0 && !reducedMotion) {
      var rect = bridgeSection.getBoundingClientRect();
      var vh = window.innerHeight;
      var progress = Math.min(1, Math.max(0, (vh * 0.82 - rect.top) / (vh * 0.72)));
      for (var i = 0; i < bridgeWords.length; i += 1) {
        var threshold = i / bridgeWords.length;
        var wAlpha = Math.min(1, Math.max(0.16, 0.16 + (progress - threshold) * 5.2));
        bridgeWords[i].style.opacity = wAlpha.toFixed(2);
      }
    }
  }
  window.addEventListener('scroll', updateScrollUI, { passive: true });
  updateScrollUI();

  // Reveal animations
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reducedMotion) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  // Pre-render soft glowing round dot sprites for silky 60fps additive rendering
  function makeDotSprite(innerColor, midColor, outerColor) {
    var c = document.createElement('canvas');
    c.width = 28;
    c.height = 28;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(14, 14, 0.6, 14, 14, 14);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.32, midColor);
    grad.addColorStop(0.62, outerColor || 'rgba(255, 106, 0, 0.28)');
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

  var limeSprite = makeCrispSprite('rgba(255, 138, 46, 1)', 'rgba(255, 102, 0, 0.42)');
  var deepLimeSprite = makeCrispSprite('rgba(255, 98, 0, 0.96)', 'rgba(234, 88, 12, 0.36)');

  // Canvases
  var nebulaCanvas = document.getElementById('nebula-canvas');
  var nCtx = nebulaCanvas ? nebulaCanvas.getContext('2d') : null;
  var pCanvas = document.getElementById('particle-canvas');
  var pCtx = pCanvas ? pCanvas.getContext('2d') : null;
  var fCanvas = document.getElementById('footer-wave-canvas');
  var fCtx = fCanvas ? fCanvas.getContext('2d') : null;

  var vw = 0;
  var vh = 0;
  var dpr = 1;
  var fDpr = Math.min(window.devicePixelRatio || 1, 1.5);
  var stars = [];
  var particles = [];
  var P_COUNT = 2200;
  var darkStage = document.getElementById('dark-stage');
  var rafId = null;

  function initStars() {
    stars = [];
    for (var i = 0; i < 95; i += 1) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.7 + Math.random() * 1.1,
        alpha: 0.25 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function rotatePt(p, rx, ry) {
    var cosX = Math.cos(rx), sinX = Math.sin(rx);
    var cosY = Math.cos(ry), sinY = Math.sin(ry);
    var y1 = p[1] * cosX - p[2] * sinX;
    var z1 = p[1] * sinX + p[2] * cosX;
    return [p[0] * cosY + z1 * sinY, y1, -p[0] * sinY + z1 * cosY];
  }

  var CUBE_EDGES = [
    [[-1,-1,-1],[1,-1,-1]], [[1,-1,-1],[1,1,-1]], [[1,1,-1],[-1,1,-1]], [[-1,1,-1],[-1,-1,-1]],
    [[-1,-1,1],[1,-1,1]],   [[1,-1,1],[1,1,1]],   [[1,1,1],[-1,1,1]],   [[-1,1,1],[-1,-1,1]],
    [[-1,-1,-1],[-1,-1,1]], [[1,-1,-1],[1,-1,1]], [[1,1,-1],[1,1,1]],   [[-1,1,-1],[-1,1,1]]
  ];
  var OCTA_EDGES = [
    [[0,1,0],[1,0,0]], [[0,1,0],[-1,0,0]], [[0,1,0],[0,0,1]], [[0,1,0],[0,0,-1]],
    [[0,-1,0],[1,0,0]], [[0,-1,0],[-1,0,0]], [[0,-1,0],[0,0,1]], [[0,-1,0],[0,0,-1]],
    [[1,0,0],[0,0,1]], [[0,0,1],[-1,0,0]], [[-1,0,0],[0,0,-1]], [[0,0,-1],[1,0,0]]
  ];

  function initParticles() {
    particles = [];
    for (var i = 0; i < P_COUNT; i += 1) {
      var frac = i / P_COUNT;

      // Shape 0: Hero Sphere Dome
      var uRand = Math.random();
      var vRand = Math.random();
      var theta = uRand * Math.PI * 2;
      var cosPhi = 1 - 2 * vRand;
      var sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      var radJitter = 0.96 + Math.random() * 0.055;
      var s0 = [
        sinPhi * Math.cos(theta) * radJitter,
        cosPhi * radJitter,
        sinPhi * Math.sin(theta) * radJitter
      ];

      // Shape 1: Double Helix DNA Spiral + Rungs
      var hAng = frac * Math.PI * 5;
      var hY = frac * 1.86 - 0.93;
      var s1;
      if (i % 10 === 0) {
        var rLerp = Math.random() * 2 - 1;
        s1 = [
          Math.cos(hAng) * 0.56 * rLerp,
          hY,
          Math.sin(hAng) * 0.56 * rLerp
        ];
      } else {
        var strand = i % 2 === 0 ? 0 : Math.PI;
        var hJit = 0.54 + Math.random() * 0.06;
        s1 = [
          Math.cos(hAng + strand) * hJit,
          hY + (Math.random() - 0.5) * 0.04,
          Math.sin(hAng + strand) * hJit
        ];
      }

      // Shape 2: Saturn Gyroscope (Core + 3 Tilted Orbital Rings)
      var s2;
      if (frac < 0.28) {
        var cu = Math.random() * Math.PI * 2;
        var cv = 1 - 2 * Math.random();
        var cs = Math.sqrt(Math.max(0, 1 - cv * cv));
        var cr = 0.34 + Math.random() * 0.04;
        s2 = [cs * Math.cos(cu) * cr, cv * cr, cs * Math.sin(cu) * cr];
      } else {
        var ringIdx = i % 3;
        var ra = Math.random() * Math.PI * 2;
        var rr = (ringIdx === 0 ? 0.98 : ringIdx === 1 ? 0.82 : 0.68) + (Math.random() - 0.5) * 0.05;
        var baseRing = [Math.cos(ra) * rr, (Math.random() - 0.5) * 0.03, Math.sin(ra) * rr];
        if (ringIdx === 0) s2 = rotatePt(baseRing, 0.42, 0.15);
        else if (ringIdx === 1) s2 = rotatePt(baseRing, -0.88, 0.55);
        else s2 = rotatePt(baseRing, 1.15, -0.75);
      }

      // Shape 3: 3D Infinity Ribbon (Lemniscate / Figure-8)
      var lt = frac * Math.PI * 2;
      var sinT = Math.sin(lt);
      var cosT = Math.cos(lt);
      var denom = 1 + sinT * sinT * 0.55;
      var widthOff = (Math.random() - 0.5) * 0.16;
      var s3 = [
        (1.12 * cosT) / denom,
        (0.86 * sinT * cosT) / (1 + sinT * sinT * 0.45) + widthOff * Math.sin(lt * 2),
        0.28 * Math.sin(lt * 2) + widthOff * Math.cos(lt * 2)
      ];

      // Shape 4: Wireframe Cube + Inner Octahedron Lattice
      var s4;
      if (frac < 0.72) {
        var e = CUBE_EDGES[i % CUBE_EDGES.length];
        var et = Math.random();
        var csScale = 0.66;
        s4 = [
          (e[0][0] + (e[1][0] - e[0][0]) * et) * csScale + (Math.random() - 0.5) * 0.025,
          (e[0][1] + (e[1][1] - e[0][1]) * et) * csScale + (Math.random() - 0.5) * 0.025,
          (e[0][2] + (e[1][2] - e[0][2]) * et) * csScale + (Math.random() - 0.5) * 0.025
        ];
      } else {
        var oe = OCTA_EDGES[i % OCTA_EDGES.length];
        var oet = Math.random();
        var osScale = 0.58;
        s4 = [
          (oe[0][0] + (oe[1][0] - oe[0][0]) * oet) * osScale + (Math.random() - 0.5) * 0.02,
          (oe[0][1] + (oe[1][1] - oe[0][1]) * oet) * osScale + (Math.random() - 0.5) * 0.02,
          (oe[0][2] + (oe[1][2] - oe[0][2]) * oet) * osScale + (Math.random() - 0.5) * 0.02
        ];
      }

      // Shape 5: 3D Trefoil Torus Knot (2, 3)
      var ku = frac * Math.PI * 2;
      var kTube = ((i % 18) / 18) * Math.PI * 2;
      var kR = 0.62 + 0.25 * Math.cos(ku * 3) + 0.08 * Math.cos(kTube);
      var s5 = [
        kR * Math.cos(ku * 2),
        0.32 * Math.sin(ku * 3) + 0.08 * Math.sin(kTube),
        kR * Math.sin(ku * 2)
      ];

      particles.push({
        shapes: [s0, s1, s2, s3, s4, s5],
        sz: 0.75 + Math.random() * 0.85,
        bright: Math.random() > 0.35,
        seed: Math.random() * Math.PI * 2,
      });
    }
  }

  function resize() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    if (nebulaCanvas && nCtx) {
      nebulaCanvas.width = Math.floor(vw * dpr);
      nebulaCanvas.height = Math.floor(vh * dpr);
      nCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (pCanvas && pCtx) {
      pCanvas.width = Math.floor(vw * dpr);
      pCanvas.height = Math.floor(vh * dpr);
      pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (fCanvas && fCtx) {
      var fw = window.innerWidth;
      var fh = fCanvas.clientHeight || 420;
      fCanvas.width = Math.floor(fw * fDpr);
      fCanvas.height = Math.floor(fh * fDpr);
      fCtx.setTransform(fDpr, 0, 0, fDpr, 0, 0);
    }
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function drawStars(t) {
    if (!nCtx) return;
    nCtx.clearRect(0, 0, vw, vh);
    var parX = (mouse.sx - 0.5) * 14;
    var parY = (mouse.sy - 0.5) * 10;

    for (var i = 0; i < stars.length; i += 1) {
      var s = stars[i];
      var sx = ((s.x * vw - parX) % vw + vw) % vw;
      var sy = ((s.y * vh - parY - scrollY * 0.025) % vh + vh) % vh;
      var tw = 0.6 + 0.4 * Math.sin(t * 1.2 + s.phase);
      nCtx.fillStyle = 'rgba(255, 255, 255, ' + (s.alpha * tw).toFixed(3) + ')';
      nCtx.beginPath();
      nCtx.arc(sx, sy, s.r, 0, Math.PI * 2);
      nCtx.fill();
    }
  }

  function drawParticles(t, stageRect) {
    if (!pCtx) return;
    pCtx.clearRect(0, 0, vw, vh);

    if (!darkStage || !stageRect || stageRect.bottom <= 0) return;

    var fadeOut = Math.min(1, Math.max(0, stageRect.bottom / (vh * 0.45)));
    var stageScroll = Math.max(darkStage.offsetHeight - vh, 1);
    var p = Math.min(1, Math.max(0, scrollY / stageScroll));

    // Smooth 6-shape sequence with crisp hold zones so every shape reads clearly
    var shapeCount = 6;
    var scaled = p * (shapeCount - 1);
    var idxA = Math.min(shapeCount - 2, Math.floor(scaled));
    var idxB = idxA + 1;
    var rawT = scaled - idxA;
    // Hold each shape at the start/end of its segment, transition cleanly across the middle 55%
    var morphT = Math.min(1, Math.max(0, (rawT - 0.22) / 0.56));
    morphT = morphT * morphT * (3 - 2 * morphT);

    // TRUE circular dome at hero -> centered sculptural showcase across scroll phases
    var fov = 3.9;
    var heroShift = Math.min(1, p * 4.5);
    var heroEase = 1 - Math.pow(1 - heroShift, 2.2);
    var heroRadius = Math.min(vw * 0.72, vh * 1.38);
    var radius = lerp(heroRadius, Math.min(vw, vh) * 0.36, heroEase);
    var phaseSide = 0;
    if (vw >= 1000 && p > 0.16) {
      // Gently place the sculpture opposite the active phase text ([01] left, [02] right, [03] left)
      phaseSide = Math.sin((p - 0.18) * Math.PI * 3.1) * 0.18;
    }
    var centerX = vw * (0.5 + lerp(0, phaseSide, heroEase)) + (mouse.sx - 0.5) * 18;
    var heroVisR = heroRadius * (fov / (fov + 1.15));
    var centerY = lerp(vh * 0.67 + heroVisR, vh * 0.5, heroEase);

    var rotY = t * 0.18 + (mouse.sx - 0.5) * 0.36 + p * 3.1;
    var rotX = 0.28 + (mouse.sy - 0.5) * 0.2 + Math.sin(t * 0.25) * 0.08;
    var cosY = Math.cos(rotY);
    var sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX);
    var sinX = Math.sin(rotX);

    pCtx.save();
    pCtx.globalCompositeOperation = 'source-over';

    for (var i = 0; i < particles.length; i += 1) {
      var pt = particles[i];
      var a = pt.shapes[idxA];
      var b = pt.shapes[idxB];
      var x = a[0] + (b[0] - a[0]) * morphT;
      var y = a[1] + (b[1] - a[1]) * morphT;
      var z = a[2] + (b[2] - a[2]) * morphT;

      var x1 = x * cosY - z * sinY;
      var z1 = x * sinY + z * cosY;
      var y2 = y * cosX - z1 * sinX;
      var z2 = y * sinX + z1 * cosX;

      var scale = fov / (fov + z2 + 1.15);
      var sx = centerX + x1 * radius * scale;
      var sy = centerY + y2 * radius * scale;
      if (sx < -20 || sx > vw + 20 || sy < -20 || sy > vh + 20) continue;

      // Dense crisp glowing rim + additive bottom-center polar convergence just like Image 1
      var r2d = Math.sqrt(x1 * x1 + y2 * y2);
      var rimBoost = 0.35 + 0.65 * Math.pow(Math.min(1, r2d), 1.6);
      var depthAlpha = Math.min(1, Math.max(0.22, 0.92 - z2 * 0.32));
      var twinkle = 0.8 + 0.2 * Math.sin(t * 1.8 + pt.seed);
      var alpha = Math.min(1, rimBoost * depthAlpha * twinkle * 0.95 * fadeOut);

      var spriteSize = (4.2 + pt.sz * 2.6) * scale;
      pCtx.globalAlpha = alpha;
      pCtx.drawImage(
        pt.bright ? limeSprite : deepLimeSprite,
        sx - spriteSize * 0.5,
        sy - spriteSize * 0.5,
        spriteSize,
        spriteSize
      );
    }

    pCtx.restore();
  }

  function drawFooterWave(t) {
    if (!fCtx || !fCanvas) return;
    var fRect = fCanvas.getBoundingClientRect();
    if (fRect.top > vh || fRect.bottom < 0) return;

    var fw = window.innerWidth;
    var fh = fRect.height || 420;
    fCtx.clearRect(0, 0, fw, fh);

    var cols = 56;
    var rows = 18;
    var hasMouse = mouse.px > 0;
    var lmx = mouse.px - fRect.left;
    var lmy = mouse.py - fRect.top;
    fCtx.lineWidth = 0.75;

    function project(c, r) {
      var nx = c / (cols - 1) - 0.5;
      var nz = r / (rows - 1);
      var edgeHill = Math.pow(Math.abs(nx) * 2.0, 2.2) * 86;
      var depth = 0.42 + nz * 1.12;
      var wave =
        Math.sin(nx * 11.5 + t * 0.72) * 22 +
        Math.cos(nz * 8.0 - t * 0.55 + nx * 3.8) * 16 +
        edgeHill;

      var sx = fw * 0.5 + (nx * fw * 1.38) / depth;
      var sy = 76 + nz * (fh - 36) - wave / depth;

      if (hasMouse) {
        var dx = sx - lmx;
        var dy = sy - lmy;
        var distSq = dx * dx + dy * dy;
        if (distSq < 32400) {
          sy -= (1 - Math.sqrt(distSq) / 180) * 34;
        }
      }
      return [sx, sy];
    }

    for (var r = 0; r < rows; r += 1) {
      var rowAlpha = 0.05 + (r / rows) * 0.14;
      fCtx.strokeStyle = 'rgba(0, 0, 0, ' + rowAlpha.toFixed(3) + ')';
      fCtx.beginPath();
      for (var c = 0; c < cols; c += 1) {
        var pt = project(c, r);
        if (c === 0) fCtx.moveTo(pt[0], pt[1]);
        else fCtx.lineTo(pt[0], pt[1]);
      }
      fCtx.stroke();
    }
    fCtx.strokeStyle = 'rgba(0, 0, 0, 0.11)';
    for (var c2 = 0; c2 < cols; c2 += 2) {
      fCtx.beginPath();
      for (var r2 = 0; r2 < rows; r2 += 1) {
        var pt2 = project(c2, r2);
        if (r2 === 0) fCtx.moveTo(pt2[0], pt2[1]);
        else fCtx.lineTo(pt2[0], pt2[1]);
      }
      fCtx.stroke();
    }
  }

  function frame(time) {
    var t = (time || 0) * 0.001;
    mouse.sx += (mouse.x - mouse.sx) * 0.05;
    mouse.sy += (mouse.y - mouse.sy) * 0.05;

    var stageRect = darkStage ? darkStage.getBoundingClientRect() : null;
    if (stageRect && stageRect.bottom > 0) {
      drawStars(t);
      drawParticles(t, stageRect);
    } else {
      if (nCtx) nCtx.clearRect(0, 0, vw, vh);
      if (pCtx) pCtx.clearRect(0, 0, vw, vh);
    }
    drawFooterWave(t);

    if (!reducedMotion && !document.hidden) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function start() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!document.hidden && !reducedMotion) {
      start();
    }
  });

  initStars();
  initParticles();
  resize();
  if (reducedMotion) frame(0);
  else start();
})();
