(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const opening = $("birthdayOpening");
  const canvas = $("galaxyCanvas");
  const ctx = canvas?.getContext("2d", { alpha: true });
  const intro = $("galaxyIntro");
  const hint = $("openingHint");
  const controls = $("cakeControls");
  const lightButton = $("lightCandlesBtn");
  const blowButton = $("blowCandlesBtn");
  const greeting = $("birthdayGreeting");
  const wish = $("birthdayWish");
  const garden = $("garden");

  if (![opening, canvas, ctx, intro, hint, controls, lightButton, blowButton, greeting, wish, garden].every(Boolean)) {
    console.error("Birthday website: required HTML elements or Canvas are missing.");
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COLORS = ["245,221,191", "229,241,223", "184,213,173", "255,250,235", "239,207,203"];
  const rand = (min, max) => Math.random() * (max - min) + min;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const lerp = (a, b, t) => a + (b - a) * t;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let galaxyParticles = [];
  let stars = [];
  let cakeParticles = [];
  let cakeTargets = [];
  let sparkles = [];
  let progress = 0;
  let flameOpacity = 0;
  let state = "waiting";
  let raf = 0;
  let lastTime = 0;
  let resizeTimer = 0;
  let petalsStarted = false;

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    createGalaxy();
    createCake();
    drawScene(performance.now());
  }

  // A dense field of green and white dust, with gentle drift and twinkling.
  function createGalaxy() {
    const areaFactor = (width * height) / (390 * 844);
    const particleCount = Math.round(clamp(440 * areaFactor, 420, 1050));
    const starCount = Math.round(clamp(75 * areaFactor, 70, 150));

    galaxyParticles = Array.from({ length: particleCount }, () => ({
      x: rand(0, width), y: rand(0, height),
      r: rand(0.35, 1.45),
      alpha: rand(0.18, 0.78),
      phase: rand(0, Math.PI * 2),
      speed: rand(0.12, 0.55),
      drift: rand(5, 22),
      color: ["229,241,223", "245,221,191", "255,250,235", "184,213,173"][Math.floor(Math.random() * 4)]
    }));

    stars = Array.from({ length: starCount }, () => ({
      x: rand(0, width), y: rand(0, height),
      r: rand(1.0, 2.2), alpha: rand(0.45, 0.95),
      phase: rand(0, Math.PI * 2), speed: rand(0.55, 1.5),
      color: Math.random() < 0.55 ? "245,221,191" : "255,250,235"
    }));
  }

  function createCake() {
    // Draw the cake silhouette on a small offscreen canvas to keep memory use low.
    const scale = Math.min(width / 650, height / 650, 1);
    const maskScale = Math.min(1, 520 / Math.max(width, height));
    const mw = Math.max(1, Math.ceil(width * maskScale));
    const mh = Math.max(1, Math.ceil(height * maskScale));
    const mask = document.createElement("canvas");
    mask.width = mw;
    mask.height = mh;
    const mctx = mask.getContext("2d", { willReadFrequently: true });
    const cx = width / 2;
    const baseY = height * 0.47;
    const bw = 300 * scale, mwid = 240 * scale, tw = 180 * scale;
    const bh = 72 * scale, midh = 62 * scale, th = 54 * scale;

    mctx.scale(maskScale, maskScale);
    mctx.fillStyle = "#fff";
    mctx.beginPath();
    mctx.roundRect(cx - bw / 2, baseY - bh, bw, bh, 14 * scale);
    mctx.roundRect(cx - mwid / 2, baseY - bh - midh, mwid, midh, 13 * scale);
    mctx.roundRect(cx - tw / 2, baseY - bh - midh - th, tw, th, 12 * scale);
    mctx.fill();
    const topY = baseY - bh - midh - th;
    for (const offset of [-40, 0, 40]) {
      mctx.fillRect(cx + offset * scale - 2.5 * scale, topY - 38 * scale, 5 * scale, 38 * scale);
    }

    const pixels = mctx.getImageData(0, 0, mw, mh).data;
    const targets = [];
    const step = Math.max(2, Math.round(2.7 * maskScale));
    for (let y = 0; y < mh; y += step) {
      for (let x = 0; x < mw; x += step) {
        if (pixels[(y * mw + x) * 4 + 3] > 80) {
          targets.push({ x: x / maskScale + rand(-1.1, 1.1), y: y / maskScale + rand(-1.1, 1.1) });
        }
      }
    }
    cakeTargets = targets;
    const count = Math.min(1250, Math.max(620, targets.length));
    cakeParticles = Array.from({ length: count }, (_, i) => {
      const target = targets[i % targets.length] || { x: cx, y: baseY };
      return {
        sx: rand(0, width), sy: rand(0, height),
        tx: target.x, ty: target.y,
        x: rand(0, width), y: rand(0, height),
        r: rand(0.75, 1.75), alpha: rand(0.62, 1),
        phase: rand(0, Math.PI * 2),
        color: COLORS[Math.floor(Math.random() * COLORS.length)]
      };
    });

    sparkles = Array.from({ length: 95 }, () => ({
      angle: rand(0, Math.PI * 2), orbit: rand(0.55, 1.28),
      phase: rand(0, Math.PI * 2), r: rand(0.7, 2.1),
      color: Math.random() < 0.7 ? "210,255,178" : "255,255,235"
    }));
  }

  function drawNebula(time) {
    // Slow-moving translucent clouds create depth behind the star field.
    const t = reducedMotion ? 0 : time * 0.00012;
    const breathe = reducedMotion ? 0 : Math.sin(time * 0.00035) * 0.025;

    const clouds = [
      {
        x: width * (0.28 + Math.sin(t) * 0.10),
        y: height * (0.36 + Math.cos(t * 0.8) * 0.08),
        radius: Math.max(width, height) * 0.72,
        inner: `rgba(184,213,173,${0.17 + breathe})`,
        middle: "rgba(245,221,191,0.10)"
      },
      {
        x: width * (0.76 + Math.cos(t * 0.72) * 0.11),
        y: height * (0.68 + Math.sin(t * 0.9) * 0.09),
        radius: Math.max(width, height) * 0.62,
        inner: "rgba(239,207,203,0.10)",
        middle: "rgba(184,213,173,0.08)"
      },
      {
        x: width * (0.55 + Math.sin(t * 0.55 + 2) * 0.13),
        y: height * (0.12 + Math.cos(t * 0.65 + 1) * 0.08),
        radius: Math.max(width, height) * 0.48,
        inner: "rgba(255,247,232,0.12)",
        middle: "rgba(245,221,191,0.055)"
      }
    ];

    for (const cloud of clouds) {
      const gradient = ctx.createRadialGradient(
        cloud.x, cloud.y, 0,
        cloud.x, cloud.y, cloud.radius
      );
      gradient.addColorStop(0, cloud.inner);
      gradient.addColorStop(0.48, cloud.middle);
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
    }
  }

  function drawGalaxy(time) {
    for (const p of galaxyParticles) {
      const t = time * 0.00032 * p.speed;
      const twinkle = reducedMotion ? 0 : Math.sin(time * 0.0017 + p.phase) * 0.27;
      const x = (p.x + Math.sin(t + p.phase) * p.drift + width) % width;
      const y = (p.y + Math.cos(t * 0.8 + p.phase) * p.drift * 0.7 + height) % height;
      const alpha = clamp(p.alpha + twinkle, 0.08, 0.95);
      ctx.beginPath();
      ctx.fillStyle = `rgba(${p.color},${alpha})`;
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const s of stars) {
      const pulse = reducedMotion ? 0 : Math.sin(time * 0.0015 * s.speed + s.phase) * 0.40;
      const alpha = clamp(s.alpha + pulse, 0.15, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = `rgba(${s.color},0.95)`;
      ctx.shadowBlur = 7;
      ctx.fillStyle = `rgba(${s.color},1)`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.r > 1.65) {
        ctx.globalAlpha *= 0.55;
        ctx.fillRect(s.x - 0.45, s.y - 5, 0.9, 10);
        ctx.fillRect(s.x - 5, s.y - 0.45, 10, 0.9);
      }
      ctx.restore();
    }
  }

  function drawCakeParticles(time) {
    if (progress <= 0.001) return;
    const eased = progress * progress * (3 - 2 * progress);
    for (const p of cakeParticles) {
      const drift = reducedMotion ? 0 : Math.sin(time * 0.0014 + p.phase) * 1.15 * (1 - eased);
      p.x = lerp(p.sx, p.tx, eased) + drift;
      p.y = lerp(p.sy, p.ty, eased) + Math.cos(time * 0.0012 + p.phase) * 1.1 * (1 - eased);
      const shimmer = reducedMotion ? 0 : (Math.sin(time * 0.002 + p.phase) + 1) * 0.19;
      const alpha = clamp(p.alpha + shimmer * eased, 0.12, 1);
      ctx.beginPath();
      ctx.fillStyle = `rgba(${p.color},${alpha})`;
      ctx.arc(p.x, p.y, p.r + shimmer * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    if (eased > 0.72) drawCakeSparkles(time, eased);
  }

  function drawCakeSparkles(time, eased) {
    const cx = width / 2;
    const baseY = height * 0.47;
    const scale = Math.min(width / 650, height / 650, 1);
    const cakeW = 340 * scale;
    const cakeH = 230 * scale;
    const intensity = (eased - 0.72) / 0.28;

    for (const s of sparkles) {
      const phase = time * (reducedMotion ? 0 : 0.00045) + s.phase;
      const orbit = s.orbit + Math.sin(phase) * 0.045;
      const x = cx + Math.cos(s.angle + phase * 0.18) * cakeW * orbit * 0.62;
      const y = baseY - cakeH * 0.52 + Math.sin(s.angle + phase * 0.18) * cakeH * orbit * 0.52;
      const blink = reducedMotion ? 0.7 : (Math.sin(time * 0.003 + s.phase) + 1) * 0.5;
      const alpha = intensity * (0.18 + blink * 0.75);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = `rgba(${s.color},0.9)`;
      ctx.shadowBlur = 8;
      ctx.fillStyle = `rgba(${s.color},1)`;
      ctx.beginPath();
      ctx.arc(x, y, s.r * (0.65 + blink * 0.65), 0, Math.PI * 2);
      ctx.fill();
      if (blink > 0.82) {
        ctx.fillRect(x - 0.45, y - 4, 0.9, 8);
        ctx.fillRect(x - 4, y - 0.45, 8, 0.9);
      }
      ctx.restore();
    }
  }

  function drawCandles(time) {
    if (progress < 0.97) return;
    const scale = Math.min(width / 650, height / 650, 1);
    const cx = width / 2;
    const topY = height * 0.47 - (72 + 62 + 54) * scale;
    for (const offset of [-40, 0, 40]) {
      const x = cx + offset * scale;
      ctx.fillStyle = "#fff3cf";
      ctx.fillRect(x - 2.4 * scale, topY - 37 * scale, 4.8 * scale, 37 * scale);
      ctx.fillStyle = "rgba(255,255,255,.72)";
      ctx.fillRect(x - 1.2 * scale, topY - 35 * scale, 1 * scale, 33 * scale);
      if (flameOpacity > 0.01) {
        const flicker = reducedMotion ? 1 : 0.88 + Math.sin(time * 0.018 + offset) * 0.12;
        ctx.save();
        ctx.globalAlpha = flameOpacity;
        const fy = topY - 42 * scale;
        const radius = 13 * scale * flicker;
        const flame = ctx.createRadialGradient(x, fy, 1, x, fy, radius);
        flame.addColorStop(0, "rgba(255,255,230,1)");
        flame.addColorStop(0.35, "rgba(245,221,191,.95)");
        flame.addColorStop(1, "rgba(239,207,203,0)");
        ctx.fillStyle = flame;
        ctx.beginPath();
        ctx.arc(x, fy, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff4bd";
        ctx.beginPath();
        ctx.ellipse(x, fy - 3 * scale, 3 * scale, 6 * scale * flicker, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawScene(time = 0) {
    ctx.clearRect(0, 0, width, height);
    drawNebula(time);
    drawGalaxy(time);
    drawCakeParticles(time);
    drawCandles(time);
  }

  function loop(time) {
    raf = 0;
    const delta = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
    lastTime = time;

    if (state === "forming") {
      progress = clamp(progress + delta * (reducedMotion ? 3.5 : 0.62), 0, 1);
      if (progress >= 1) {
        state = "ready";
        controls.classList.remove("hidden");
        hint.classList.add("hidden");
      }
    } else if (state === "lighting") {
      flameOpacity = clamp(flameOpacity + delta * 2.4, 0, 1);
      if (flameOpacity >= 1) state = "lit";
    } else if (state === "blowing") {
      flameOpacity = clamp(flameOpacity - delta * (reducedMotion ? 10 : 1.45), 0, 1);
      if (flameOpacity <= 0) {
        enterGarden();
        return;
      }
    }

    drawScene(time);
    if (state !== "finished" && !document.hidden) raf = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!raf && state !== "finished" && !document.hidden) {
      lastTime = 0;
      raf = requestAnimationFrame(loop);
    }
  }

  function startCake(event) {
    if (state !== "waiting") return;
    if (event.target.closest("button, .cake-controls")) return;
    state = "forming";
    intro.style.opacity = "0";
    intro.style.transform = "translate(-50%, -15px)";
    hint.classList.add("hidden");
    startLoop();
  }

  opening.addEventListener("pointerdown", startCake);

  lightButton.addEventListener("click", () => {
    if (state !== "ready") return;
    state = "lighting";
    lightButton.classList.add("hidden");
    greeting.classList.remove("hidden");
    wish.classList.remove("hidden");
    blowButton.classList.remove("hidden");
    startLoop();
  });

  function enterGarden() {
    if (state === "finished") return;
    state = "finished";
    flameOpacity = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    drawScene(performance.now());
    opening.classList.add("fade-out");
    garden.classList.add("visible");
    window.setTimeout(() => {
      opening.style.display = "none";
      window.scrollTo(0, 0);
    }, 1050);
    startPortalDust();
  }

  blowButton.addEventListener("click", () => {
    if (state !== "lit") return;
    state = "blowing";
    startLoop();
  });

  function startPetals() {
    if (petalsStarted || reducedMotion) return;
    petalsStarted = true;
    const symbols = ["✿", "❀", "✧", "🌿"];
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 10; i++) {
      const petal = document.createElement("span");
      petal.className = "petal";
      petal.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      petal.style.left = `${rand(3, 95)}%`;
      petal.style.top = `${rand(4, 90)}%`;
      petal.style.fontSize = `${rand(13, 22)}px`;
      fragment.appendChild(petal);
      petal.animate([
        { transform: "translate3d(0,-12px,0) rotate(0deg)", opacity: 0 },
        { transform: "translate3d(12px,25px,0) rotate(35deg)", opacity: 0.65, offset: 0.45 },
        { transform: "translate3d(-10px,60px,0) rotate(75deg)", opacity: 0 }
      ], { duration: rand(5000, 9000), delay: rand(0, 3000), iterations: Infinity });
    }
    garden.appendChild(fragment);
  }

  document.querySelectorAll(".memory-photo img").forEach((img) => {
    const wrapper = img.closest(".memory-photo");
    const check = () => {
      if (img.complete && img.naturalWidth > 0) {
        img.style.display = "block";
        wrapper.classList.add("has-image");
      } else {
        img.style.display = "none";
        wrapper.classList.remove("has-image");
      }
    };
    img.addEventListener("load", check);
    img.addEventListener("error", check);
    check();
  });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeCanvas();
      if (state !== "finished") startLoop();
    }, 160);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else if (!document.hidden && state !== "finished") {
      startLoop();
    }
  });

  // Portal dust gathers into a softly glowing doorway.
  const portalScene = $("portalScene");
  const portalCanvas = $("portalCanvas");
  const portalStage = $("portalStage");
  const openPortalBtn = $("openPortalBtn");
  const gardenContent = $("gardenContent");
  const wishForm = $("wishForm");
  const wishInput = $("wishInput");
  const wishCount = $("wishCount");
  const wishCard = $("wishCard");
  const wishPostcard = $("wishPostcard");
  const wishResult = $("wishResult");
  const writeAgainBtn = $("writeAgainBtn");
  let portalFrame = 0;
  let portalDust = [];

  function startPortalDust() {
    if (!portalCanvas || !portalStage) return;
    const box = portalStage.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    portalCanvas.width = Math.round(box.width * ratio);
    portalCanvas.height = Math.round(box.height * ratio);
    const pctx = portalCanvas.getContext("2d");
    pctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    portalDust = Array.from({ length: 230 }, () => ({
      x: rand(0, box.width), y: rand(0, box.height),
      tx: box.width / 2 + rand(-box.width * .19, box.width * .19),
      ty: box.height * rand(.12, .92), r: rand(.5, 2), phase: rand(0, 7),
      color: Math.random() > .5 ? "245,221,191" : "184,213,173"
    }));
    const draw = (t) => {
      pctx.clearRect(0, 0, box.width, box.height);
      portalDust.forEach((d) => {
        const pulse = reducedMotion ? .65 : .35 + (Math.sin(t * .001 + d.phase) + 1) * .25;
        const x = d.x + Math.sin(t * .00025 + d.phase) * 9;
        const y = d.y + Math.cos(t * .0003 + d.phase) * 10;
        pctx.beginPath(); pctx.fillStyle = `rgba(${d.color},${pulse})`;
        pctx.shadowColor = `rgba(${d.color},.8)`; pctx.shadowBlur = 9;
        pctx.arc(x, y, d.r, 0, Math.PI * 2); pctx.fill();
      });
      portalFrame = requestAnimationFrame(draw);
    };
    if (portalFrame) cancelAnimationFrame(portalFrame);
    draw(performance.now());
  }

  function openSecretGarden() {
    if (!portalScene || portalScene.classList.contains("opened")) return;
    portalScene.classList.add("opened");
    if (openPortalBtn) openPortalBtn.disabled = true;
    window.setTimeout(() => {
      if (portalFrame) cancelAnimationFrame(portalFrame);
      portalFrame = 0;
      portalScene.style.display = "none";
      gardenContent?.classList.add("visible");
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      startPetals();
    }, reducedMotion ? 30 : 1900);
  }
  openPortalBtn?.addEventListener("click", openSecretGarden);
  portalStage?.addEventListener("click", openSecretGarden);

  wishInput?.addEventListener("input", () => {
    if (wishCount) wishCount.textContent = `${wishInput.value.length}/500`;
  });
  wishForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = wishInput.value.trim();
    if (!message) { wishInput.focus(); return; }
    wishResult.textContent = message;
    wishCard.classList.add("hidden");
    wishPostcard.classList.remove("hidden");
    wishPostcard.animate([
      { opacity: 0, transform: "translateY(18px) scale(.97)" },
      { opacity: 1, transform: "translateY(0) scale(1)" }
    ], { duration: reducedMotion ? 1 : 650, easing: "ease-out" });
    const section = document.querySelector(".wish-section");
    for (let i = 0; i < 18; i++) {
      const spark = document.createElement("span");
      spark.textContent = i % 3 === 0 ? "✧" : "·";
      spark.style.cssText = `position:absolute;left:${rand(8,92)}%;top:${rand(12,88)}%;color:${i%2 ? '#b8d5ad' : '#d8b77e'};font-size:${rand(12,24)}px;pointer-events:none;animation:floatPetal ${rand(1.8,3.2)}s ease-out forwards`;
      section.appendChild(spark);
      window.setTimeout(() => spark.remove(), 3300);
    }
  });
  writeAgainBtn?.addEventListener("click", () => {
    wishPostcard.classList.add("hidden");
    wishCard.classList.remove("hidden");
    wishInput.value = "";
    if (wishCount) wishCount.textContent = "0/500";
    wishInput.focus();
  });

  controls.classList.add("hidden");
  blowButton.classList.add("hidden");
  greeting.classList.add("hidden");
  wish.classList.add("hidden");
  garden.classList.remove("visible");
  resizeCanvas();
  startLoop();
})();
