// Emergence, set up to sit in a case study page.
//
// The tool is a React app; this script runs before it and leaves its code
// alone. It changes the page around it:
//  - the work fills the frame; the controls are a small card over it
//  - a bar at the foot picks the piece (the core brand, then each vertical)
//    and plays or pauses
//  - each piece grows by itself, holds, changes colours and grows again
//  - pause really pauses: the growth stops where it is and carries on from
//    there
(() => {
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

  // React keeps the value of its inputs; set it the way typing would
  const setInput = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  /* fewer controls */
  // The canvas size, uploads, export and play rows are the embed's to run.
  const trim = () => {
    for (const g of $$(".mode-rail__tool-controls > *")) {
      const title = $(".specimen-tree__group-title", g)?.textContent.trim();
      // the map's search, framing and road count too
      const off = ["Canvas", "Grow Around Image", "Location", "View"].includes(title) ||
        g.matches(".specimen-tree__actions") || /^[\d,]+ of [\d,]+ roads$/.test(g.textContent.trim());
      g.classList.toggle("emb-off", off);
    }
  };

  /* the work fills the frame: the canvas is made the frame's shape */
  let sizing = false;
  const fit = () => {
    const [w, h] = $$(".aspect-size__custom input");
    const c = $(CANVAS);
    if (!w || !h || !c || sizing) return;
    if (Math.abs(c.width / c.height - innerWidth / innerHeight) < 0.01) return;
    // the frame's shape at a size the tool takes (320 to 4096 a side)
    const s = Math.min(4096 / innerWidth, 4096 / innerHeight, Math.max(1080 / innerWidth, 1080 / innerHeight));
    const W = Math.max(320, Math.round(innerWidth * s)), H = Math.max(320, Math.round(innerHeight * s));
    sizing = true;
    setInput(w, W);
    setInput(h, H);
    // the tool takes the new size on Enter, once it has both numbers
    setTimeout(() => {
      h.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      setTimeout(() => { sizing = false; }, 100);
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
  const tick = () => {
    if (paused || !ready()) return;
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
  if (q.get("panel") === "closed") document.body.classList.add("emb-closed");

  /* ---------- start ---------- */
  function start() {
    document.body.append(bar, show, veil);
    $(".mode-rail__panel").prepend(hide);
    // the tool re-renders its controls on every change: keep them trimmed,
    // the canvas the frame's shape, and a new piece starting its loop
    let lastCanvas = null;
    new MutationObserver(() => {
      trim();
      fit();
      const c = $(CANVAS);
      if (c && c !== lastCanvas) { lastCanvas = c; phase = "start"; }
    }).observe($(".app-shell"), { childList: true, subtree: true });
    // hand-picked colours stay
    document.addEventListener("click", (e) => {
      if (e.isTrusted && e.target.closest?.(".palette-row__menu")) cycling = false;
    }, true);
    addEventListener("resize", () => { clearTimeout(fit.t); fit.t = setTimeout(fit, 200); });
    trim();
    fit();
    mark();
    if (current !== "core") open(current);
    setInterval(tick, 100);
  }
})();
