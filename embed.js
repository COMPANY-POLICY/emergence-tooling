// Emergence, set up to sit in a case study page.
//
// The tool is a React app; this script runs before it and leaves its code
// alone. It changes the page around it:
//  - each piece fills the frame, drawn in the window's shape; the controls
//    are a small card over it
//  - a bar at the foot picks the piece (the core brand, then each vertical)
//    and plays or pauses
//  - each piece grows by itself, holds, changes colours and grows again
//  - pause really pauses: the growth stops where it is and carries on from
//    there
(() => {
  /* ---------- the stamp in browsers without canvas filters ---------- */
  // The Stamp pass fattens the lines by blurring them and cutting the blur at
  // a level. Where the browser can't filter a canvas (Safari), the tool falls
  // back to ctx.filter = "blur(…px)", which such a browser ignores, so the
  // lines came out thin and clean. Here that blur is done by hand: the
  // drawing is made on a spare canvas, its alpha blurred (three box blurs,
  // close to a Gaussian), and the result drawn where it was going.
  // ?canvasblur=js uses this even where the browser has filters, to test it.
  const P2D = CanvasRenderingContext2D.prototype;
  const hasFilter = (() => {
    if (!("filter" in P2D)) return false;
    const g = document.createElement("canvas").getContext("2d");
    g.filter = "blur(1px)";
    return g.filter === "blur(1px)";
  })();
  if (!hasFilter || new URLSearchParams(location.search).get("canvasblur") === "js") {
    const filters = new WeakMap();
    Object.defineProperty(P2D, "filter", {
      configurable: true,
      get() { return filters.get(this) || "none"; },
      set(v) { filters.set(this, String(v)); },
    });
    const drawImage = P2D.drawImage;
    let spare = null;
    // the widths of three box blurs that together come close to a Gaussian
    const boxes = (sigma) => {
      const ideal = Math.sqrt(12 * sigma * sigma / 3 + 1);
      let lo = Math.floor(ideal); if (lo % 2 === 0) lo--;
      const m = Math.round((12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9) / (-4 * lo - 4));
      return [0, 1, 2].map((i) => ((i < m ? lo : lo + 2) - 1) / 2);
    };
    // one box blur of radius r along rows (step 1) or columns (step w)
    const pass = (src, dst, w, h, r, along) => {
      const [n, lines, step, gap] = along ? [w, h, 1, w] : [h, w, w, 1];
      const k = 1 / (r + r + 1);
      for (let l = 0; l < lines; l++) {
        const o = l * gap, first = src[o];
        let sum = (r + 1) * first;
        for (let j = 0; j < r; j++) sum += src[o + Math.min(j, n - 1) * step];
        for (let i = 0; i < n; i++) {
          sum += src[o + Math.min(i + r, n - 1) * step] - (i - r - 1 >= 0 ? src[o + (i - r - 1) * step] : first);
          dst[o + i * step] = sum * k;
        }
      }
    };
    P2D.drawImage = function (...args) {
      const m = /^blur\(([\d.]+)px\)$/.exec(filters.get(this) || "");
      const sigma = m ? +m[1] : 0;
      if (!(sigma > 0.3)) return drawImage.apply(this, args);
      // a wide blur is done on a smaller copy: the same look, far less work
      const c = this.canvas, s = Math.max(1, Math.min(4, Math.floor(sigma / 2)));
      const w = Math.ceil(c.width / s), h = Math.ceil(c.height / s);
      spare = spare || document.createElement("canvas");
      if (spare.width !== w || spare.height !== h) { spare.width = w; spare.height = h; }
      const g = spare.getContext("2d", { willReadFrequently: true });
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.setTransform(new DOMMatrix().scale(1 / s).multiply(this.getTransform()));
      drawImage.apply(g, args);
      g.setTransform(1, 0, 0, 1, 0, 0);
      const img = g.getImageData(0, 0, w, h), px = img.data;
      let a = new Float32Array(w * h), b = new Float32Array(w * h);
      for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
      for (const r of boxes(sigma / s)) {
        if (r < 1) continue;
        pass(a, b, w, h, r, true);
        pass(b, a, w, h, r, false);
      }
      for (let i = 0; i < a.length; i++) px[i * 4 + 3] = a[i];
      g.putImageData(img, 0, 0);
      this.save();
      this.setTransform(1, 0, 0, 1, 0, 0);
      drawImage.call(this, spare, 0, 0, w, h, 0, 0, w * s, h * s);
      this.restore();
    };
  }

  /* ---------- pause: a clock the page can stop ---------- */
  // The tool animates with requestAnimationFrame and times each step from the
  // time it is handed. Here that time leaves out the paused stretches, and
  // while paused the steps wait, so the growth picks up exactly where it was.
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  let paused = false, pausedAt = 0, offset = 0, ids = 0;
  const live = new Map(); // our id → the browser's id, or the waiting step
  const waiting = new Map();
  const run = (id, cb) => {
    live.set(id, raf((t) => {
      live.delete(id);
      if (paused) waiting.set(id, cb);
      else cb(t - offset);
    }));
  };
  window.requestAnimationFrame = (cb) => {
    const id = ++ids;
    if (paused) waiting.set(id, cb);
    else run(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    waiting.delete(id);
    if (live.has(id)) { caf(live.get(id)); live.delete(id); }
  };
  const setPaused = (on) => {
    if (on === paused) return;
    paused = on;
    if (on) { pausedAt = performance.now(); return; }
    offset += performance.now() - pausedAt;
    const steps = [...waiting];
    waiting.clear();
    for (const [id, cb] of steps) run(id, cb);
  };
  // the page's own waits (the hold between rounds) go by the same clock
  const now = () => (paused ? pausedAt : performance.now()) - offset;

  /* ---------- the pieces ---------- */
  const PIECES = [
    { id: "core", name: "Core Brand" },
    { id: "healthcare", name: "Healthcare" },
    { id: "supply-chain", name: "Supply Chain" },
    { id: "automotive", name: "Automotive" },
    { id: "fintech", name: "FinTech" },
    { id: "financial-services", name: "Financial Services" },
    { id: "telecom", name: "Telecom" },
    { id: "education", name: "Education" },
    { id: "infrastructure", name: "Infrastructure" },
  ];
  // Colours, round by round: each piece starts in its own, then goes to gold
  // on mid green, then to gold on dark green, and round again.
  const ROUNDS = [
    null, // the piece's own colours
    { bg: "#195519", ink: "#E5DA8E" }, // mid green, light gold
    { bg: "#00280E", ink: "#C0B663" }, // dark green, gold
  ];
  const HOLD_MS = 2500; // how long a finished piece stays before it goes again
  const FADE_MS = 700;

  const q = new URLSearchParams(location.search);
  const $ = (s, root = document) => root.querySelector(s);
  const CANVAS = ".app-main canvas"; // the work (the map's canvas has no class)
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const byText = (s, text) => $$(s).find((b) => b.textContent.trim() === text);

  /* ---------- once the tool is up ---------- */
  const ready = () => $(".mode-rail__tool-controls .specimen-tree__group") && $(CANVAS);
  const wait = setInterval(() => { if (ready()) { clearInterval(wait); start(); } }, 50);

  /* fewer controls */
  // The canvas size, uploads, export and play rows are the embed's to run.
  const trim = () => {
    for (const g of $$(".mode-rail__tool-controls > *")) {
      const title = $(".specimen-tree__group-title", g)?.textContent.trim();
      // the map's search, framing and road count too
      const off = ["Canvas", "Grow Around Image", "Location", "View"].includes(title) ||
        g.matches(".specimen-tree__actions") || /^[\d,]+ of [\d,]+ roads$/.test(g.textContent.trim()) ||
        // the colours are shown at the top of the card instead (below)
        (g.querySelector(".palette-row") &&
          [...g.children].every((k) => k.matches(".palette-row, .specimen-tree__group-title")));
      g.classList.toggle("emb-off", off);
    }
    // the first one left starts the card: no divider above it
    const first = $$(".mode-rail__tool-controls > :not(.emb-off)")[0];
    for (const g of $$(".mode-rail__tool-controls > .emb-first")) if (g !== first) g.classList.remove("emb-first");
    if (first && !first.classList.contains("emb-first")) first.classList.add("emb-first");
  };

  /* the work fills the window, drawn in the window's shape: the short side
     keeps the tool's own 1080, so the lines keep their weight and a wider or
     taller window shows more of the piece rather than a closer view */
  // React keeps the value of its inputs; set it the way typing would
  const setInput = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  let sizing = false;
  const fit = () => {
    const [w, h] = $$(".aspect-size__custom input");
    if (!w || !h || sizing) return;
    const s = 1080 / Math.min(innerWidth, innerHeight);
    const W = Math.min(4096, Math.max(320, Math.round(innerWidth * s)));
    const H = Math.min(4096, Math.max(320, Math.round(innerHeight * s)));
    if (+w.value === W && +h.value === H) return;
    sizing = true;
    setInput(w, W);
    setInput(h, H);
    // the tool takes the new size on Enter, once it has both numbers
    setTimeout(() => {
      h.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      setTimeout(() => { sizing = false; }, 100);
      // the map keeps its zoom: frame the roads to the new shape
      setTimeout(() => byText(".specimen-tree__canvas-wrap button", "Fit")?.click(), 400);
    }, 50);
  };

  /* ---------- colours ---------- */
  // the map calls its background colour just "Color"
  const palette = (label) => $(`button[aria-label^="${label}:"]`) ||
    (label === "Background" ? $(`button[aria-label^="Color:"]`) : null);
  const colourOf = (label) => palette(label)?.querySelector(".palette-row__trigger-swatch")?.style.background;
  const pickColour = (label, hex) => {
    const t = palette(label);
    if (!t) return;
    if (t.getAttribute("aria-expanded") !== "true") t.click();
    // the menu opens on React's next render
    const tryPick = (n) => {
      const sw = $$(".palette-row__menu .palette-row__swatch").find(
        (b) => b.closest(".palette-row") === t.closest(".palette-row") &&
          rgbHex(b.style.background) === hex.toLowerCase());
      if (sw) sw.click();
      else if (n < 20) setTimeout(() => tryPick(n + 1), 16);
    };
    tryPick(0);
  };
  const rgbHex = (c) => {
    const m = String(c).match(/\d+/g);
    return m ? "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("") : String(c).toLowerCase();
  };
  let own = null; // the piece's own colours, as it opened
  let cycling = true; // picking a colour by hand stops the cycle

  // the change is a cross-fade: a picture of the frame in the old colours is
  // laid over it and fades out once the piece has redrawn under it
  const veil = document.createElement("canvas");
  veil.id = "embVeil";
  const recolour = (round, then) => {
    const r = ROUNDS[round % ROUNDS.length] || own;
    if (!r || (rgbHex(colourOf("Background")) === r.bg.toLowerCase() &&
        rgbHex(colourOf("Stroke Color")) === r.ink.toLowerCase())) return then();
    const c = $(CANVAS);
    const dpr = devicePixelRatio || 1;
    veil.width = Math.round(innerWidth * dpr);
    veil.height = Math.round(innerHeight * dpr);
    const g = veil.getContext("2d");
    g.fillStyle = getComputedStyle(document.body).backgroundColor; // the frame around it
    g.fillRect(0, 0, veil.width, veil.height);
    const b = c.getBoundingClientRect();
    g.drawImage(c, b.left * dpr, b.top * dpr, b.width * dpr, b.height * dpr);
    Object.assign(veil.style, { transition: "none", opacity: "1", display: "block" });
    pickColour("Background", r.bg);
    setTimeout(() => {
      pickColour("Stroke Color", r.ink);
      setTimeout(() => {
        veil.style.transition = `opacity ${FADE_MS}ms ease`;
        veil.style.opacity = "0";
        setTimeout(then, FADE_MS);
      }, 120);
    }, 120);
  };
  veil.addEventListener("transitionend", () => { if (veil.style.opacity === "0") veil.style.display = "none"; });

  // the colours at the top of the card, every option showing: the tool's
  // own colour pickers are hidden and these set them
  const COLOURS = [
    ["White", "#ffffff"], ["Cream", "#f8f5ec"], ["Pale Green", "#ebfadc"], ["Pale Brown", "#fcebd7"],
    ["Light Gold", "#e5da8e"], ["Gold", "#c0b663"], ["Light Green", "#509137"], ["Light Brown", "#8a6b4b"],
    ["Mid Green", "#195519"], ["Mid Brown", "#513727"], ["Text Green", "#0f3214"], ["Text Brown", "#371e14"],
    ["Dark Green", "#00280e"], ["Light Gray", "#a6a6a6"], ["Dark Gray", "#595959"], ["Black", "#000000"],
  ];
  const colours = document.createElement("div");
  colours.id = "embColours";
  const swatchRows = {};
  for (const [label, shown] of [["Stroke Color", "Stroke Color"], ["Background", "Background"]]) {
    const row = document.createElement("div");
    row.className = "emb-colour";
    const head = document.createElement("div");
    head.className = "emb-colour__head";
    const name = document.createElement("span");
    name.className = "emb-colour__name";
    head.append(Object.assign(document.createElement("span"), { textContent: shown }), name);
    const grid = document.createElement("div");
    grid.className = "emb-colour__grid";
    grid.setAttribute("role", "radiogroup");
    grid.ariaLabel = shown;
    for (const [n, hex] of COLOURS) {
      const b = document.createElement("button");
      b.type = "button";
      b.title = b.ariaLabel = n;
      b.setAttribute("role", "radio");
      b.dataset.hex = hex;
      b.style.background = hex;
      b.addEventListener("click", () => { cycling = false; pickColour(label, hex); });
      grid.append(b);
    }
    row.append(head, grid);
    colours.append(row);
    swatchRows[label] = { row, name, grid };
  }
  // keep the ticks on the colours in use, and only rows the piece has
  const showColours = () => {
    for (const [label, { row, name, grid }] of Object.entries(swatchRows)) {
      const c = colourOf(label);
      row.hidden = !c;
      if (!c) continue;
      const hex = rgbHex(c);
      name.textContent = (COLOURS.find(([, h]) => h === hex) || [""])[0];
      for (const b of grid.children) b.setAttribute("aria-checked", b.dataset.hex === hex);
    }
  };

  /* ---------- the loop: grow, hold, change colour, grow again ---------- */
  // the tool's Play (Grow on the core brand): first in its last row of buttons
  const playBtn = () => $(".mode-rail__tool-controls .specimen-tree__actions:not(.specimen-tree__actions--export) .btn");
  const growing = () => playBtn()?.classList.contains("is-active");
  let round = 0, phase = "start", heldSince = 0, token = 0;
  const grow = () => {
    const b = playBtn();
    if (b && !growing()) b.click();
    phase = "growing";
  };
  // the frame around the piece takes its background colour
  const frame = () => {
    const bg = colourOf("Background");
    if (bg) document.documentElement.style.setProperty("--emb-bg", bg);
  };
  const tick = () => {
    if (!ready()) return;
    frame();
    showColours();
    if (paused) return;
    if (phase === "start") {
      own = { bg: rgbHex(colourOf("Background")), ink: rgbHex(colourOf("Stroke Color")) };
      round = 0;
      grow();
    } else if (phase === "growing" && !growing()) {
      phase = "held";
      heldSince = now();
      icon(current);
    } else if (phase === "held" && now() - heldSince > HOLD_MS) {
      phase = "recolouring";
      const t = token;
      const go = () => { if (t === token) grow(); };
      if (cycling) recolour(++round, go);
      else go();
    }
  };

  /* ---------- the bar ---------- */
  const bar = document.createElement("nav");
  bar.id = "embSwitch";
  bar.setAttribute("aria-label", "Pieces");
  const play = document.createElement("button");
  play.id = "embPlay";
  play.type = "button";
  const label = () => {
    play.dataset.paused = paused;
    play.setAttribute("aria-label", paused ? "Play" : "Pause");
    play.title = paused ? "Play" : "Pause";
  };
  play.addEventListener("click", () => { setPaused(!paused); label(); });
  label();
  const sep = document.createElement("span");
  sep.className = "emb-sep";
  bar.append(play, sep);
  let current = q.get("piece") || "core";
  const buttons = {};
  for (const p of PIECES) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = b.ariaLabel = p.name;
    b.dataset.piece = p.id;
    b.style.backgroundImage = `url("icons/${p.id}.jpg")`;
    b.addEventListener("click", () => open(p.id));
    buttons[p.id] = b;
    bar.append(b);
  }
  const mark = () => { for (const [id, b] of Object.entries(buttons)) b.setAttribute("aria-current", id === current); };

  // a picture of each piece for its button, cut from the work once grown,
  // where there isn't one in icons/ already
  const icon = (id) => {
    const b = buttons[id];
    if (b.dataset.icon) return;
    const img = new Image();
    img.onload = () => { b.dataset.icon = "file"; };
    img.onerror = () => {
      const c = $(CANVAS), s = Math.min(c.width, c.height) * 0.5;
      const t = document.createElement("canvas");
      t.width = t.height = 96;
      t.getContext("2d").drawImage(c, (c.width - s) / 2, (c.height - s) / 2, s, s, 0, 0, 96, 96);
      b.style.backgroundImage = `url(${t.toDataURL()})`;
      b.dataset.icon = "cut";
    };
    img.src = `icons/${id}.jpg`;
  };

  // opening a piece: the tool's own Core Brand / Verticals and vertical buttons
  const open = (id) => {
    if (paused) { setPaused(false); label(); }
    current = id;
    token++;
    if (id === "core") byText(".mode-rail .seg__opt", "Core Brand")?.click();
    else {
      byText(".mode-rail .seg__opt", "Verticals")?.click();
      const name = PIECES.find((p) => p.id === id).name;
      setTimeout(() => byText(".mode-rail .seg__opt", name)?.click());
    }
    phase = "settling";
    mark();
  };

  /* ---------- the card's close and open ---------- */
  const hide = document.createElement("button");
  hide.id = "embHide";
  hide.type = "button";
  hide.textContent = "×";
  hide.ariaLabel = hide.title = "Hide controls";
  const show = document.createElement("button");
  show.id = "embShow";
  show.type = "button";
  show.textContent = "Controls";
  hide.addEventListener("click", () => document.body.classList.add("emb-closed"));
  show.addEventListener("click", () => document.body.classList.remove("emb-closed"));
  // closed to start with when asked, and on a phone, where it would cover the work
  if (q.get("panel") === "closed" || (q.get("panel") !== "open" && innerWidth < 640))
    document.body.classList.add("emb-closed");

  /* ---------- start ---------- */
  function start() {
    document.body.append(bar, show, veil);
    $(".mode-rail__panel").prepend(hide, colours);
    // the tool re-renders its controls on every change: keep them trimmed,
    // the canvas the frame's shape, and a new piece starting its loop
    let lastCanvas = null;
    new MutationObserver(() => {
      trim();
      const c = $(CANVAS);
      if (c && c !== lastCanvas) { lastCanvas = c; phase = "start"; fit(); }
    }).observe($(".app-shell"), { childList: true, subtree: true });
    // hand-picked colours stay
    document.addEventListener("click", (e) => {
      if (e.isTrusted && e.target.closest?.(".palette-row__menu")) cycling = false;
    }, true);
    trim();
    mark();
    if (current !== "core") open(current);
    fit();
    // a new window shape: redrawn to it, growing again from the start
    addEventListener("resize", () => {
      clearTimeout(fit.t);
      fit.t = setTimeout(() => { fit(); phase = "start"; }, 300);
    });
    setInterval(tick, 100);
  }
})();
