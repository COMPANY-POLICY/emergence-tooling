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
  // The Stamp pass fattens the lines into ink: it blurs them and cuts the
  // blur at a level, a few times over. The tool does that with an SVG filter
  // on a canvas (ctx.filter = "url(#…)") or, where that isn't to be had, with
  // ctx.filter = "blur(…px)" and its own cut. Safari has no canvas filters at
  // all, so there the blur did nothing and the lines came out thin and clean.
  // Here the canvas gets filters: the SVG filter is run on the GPU (WebGL),
  // so Safari takes the same path as Chrome at much the same speed; without
  // WebGL, a blur done by hand serves the tool's other path.
  // ?canvasblur=js uses this even where the browser has filters, to test it.
  const P2D = CanvasRenderingContext2D.prototype;
  const hasFilter = (() => {
    // a dot blurred: does any of it reach the next pixel?
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 5;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.filter = "blur(1px)";
      g.fillRect(2, 2, 1, 1);
      return g.getImageData(1, 2, 1, 1).data[3] > 0;
    } catch { return false; }
  })();
  if (!hasFilter || new URLSearchParams(location.search).get("canvasblur") === "js") {
    const filters = new WeakMap();
    Object.defineProperty(P2D, "filter", {
      configurable: true,
      get() { return filters.get(this) || "none"; },
      set(v) { filters.set(this, String(v)); },
    });
    const drawImage = P2D.drawImage;

    /* the SVG filter, on the GPU */
    // The tool's filters are a chain of Gaussian blurs, each followed by a cut
    // on the alpha (feFuncA, linear), and end by filling what's left with one
    // colour (feFlood + feComposite in). Each blur is two passes, across then
    // down; the cut rides on the second.
    const GL = (() => {
      const cv = document.createElement("canvas");
      const gl = cv.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
      if (!gl) return null;
      const sh = (type, src) => {
        const o = gl.createShader(type);
        gl.shaderSource(o, src);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
        return o;
      };
      const prog = (frag) => {
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER,
          "attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }"));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "precision highp float; varying vec2 uv;" + frag));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const u = {};
        for (const n of ["t", "src", "dir", "sigma", "cut", "flood", "useFlood"]) u[n] = gl.getUniformLocation(p, n);
        return { p, u };
      };
      try {
        // the blur: alpha only, clear beyond the edges (as SVG's blur is)
        const blur = prog(`
          uniform sampler2D t; uniform vec2 dir; uniform float sigma; uniform vec2 cut;
          void main(){
            float sum = 0.0, wsum = 0.0;
            float r = ceil(sigma * 3.0);
            for (int k = 0; k <= 192; k++) {
              float i = float(k) - r;
              if (i > r) break;
              float w = exp(-i * i / (2.0 * sigma * sigma));
              vec2 q = uv + dir * i;
              float a = (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) ? 0.0 : texture2D(t, q).a;
              sum += a * w; wsum += w;
            }
            float a = sum / wsum;
            if (cut.x != 0.0) a = clamp(cut.x * a + cut.y, 0.0, 1.0);
            gl_FragColor = vec4(a);
          }`);
        // a cut alone (a stage with no blur)
        const only = prog(`
          uniform sampler2D t; uniform vec2 cut;
          void main(){ gl_FragColor = vec4(clamp(cut.x * texture2D(t, uv).a + cut.y, 0.0, 1.0)); }`);
        // the end: the colour, or the drawing's own where there's no flood
        const fin = prog(`
          uniform sampler2D t; uniform sampler2D src; uniform vec3 flood; uniform float useFlood;
          void main(){
            float a = texture2D(t, uv).a;
            vec4 s = texture2D(src, uv);
            vec3 c = useFlood > 0.5 ? flood : (s.a > 0.0 ? s.rgb : vec3(0.0));
            gl_FragColor = vec4(c * a, a);
          }`);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const tex = () => {
          const t = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, t);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
            [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          return t;
        };
        const src = tex(), ping = [tex(), tex()];
        const fbs = ping.map((t) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); return f; });
        let W = 0, H = 0;
        const size = (w, h) => {
          if (w === W && h === H) return;
          W = cv.width = w; H = cv.height = h;
          ping.forEach((t, i) => {
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[i]);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
          });
        };
        const use = ({ p }, into) => {
          gl.useProgram(p);
          gl.bindFramebuffer(gl.FRAMEBUFFER, into);
          gl.viewport(0, 0, W, H);
          const loc = gl.getAttribLocation(p, "p");
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        };
        const read = (u, t, unit = 0) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.uniform1i(u, unit);
        };
        const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        // run the chain on an image (a canvas); the result is the GL canvas
        return (img, steps, flood) => {
          const w = img.width, h = img.height;
          if (!w || !h || w > max || h > max) return null;
          size(w, h);
          gl.disable(gl.BLEND);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, src);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          let from = src, n = 0;
          for (const st of steps) {
            const cut = st.cut || [0, 0];
            if (st.blur > 0) {
              const sg = Math.min(st.blur, 32); // the shader reaches 3 sigma, 96 pixels
              use(blur, fbs[n % 2]);
              read(blur.u.t, from);
              gl.uniform1f(blur.u.sigma, sg);
              gl.uniform2f(blur.u.dir, 1 / w, 0);
              gl.uniform2f(blur.u.cut, 0, 0);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
              from = ping[n++ % 2];
              use(blur, fbs[n % 2]);
              read(blur.u.t, from);
              gl.uniform2f(blur.u.dir, 0, 1 / h);
              gl.uniform2f(blur.u.cut, cut[0], cut[1]);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
              from = ping[n++ % 2];
            } else if (st.cut) {
              use(only, fbs[n % 2]);
              read(only.u.t, from);
              gl.uniform2f(only.u.cut, cut[0], cut[1]);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
              from = ping[n++ % 2];
            }
          }
          use(fin, null);
          read(fin.u.t, from, 0);
          read(fin.u.src, src, 1);
          gl.uniform3f(fin.u.flood, ...(flood || [0, 0, 0]));
          gl.uniform1f(fin.u.useFlood, flood ? 1 : 0);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          return cv;
        };
      } catch { return null; }
    })();
    // the filter's steps, read from its SVG
    const colour = (c) => {
      const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      g.fillStyle = c;
      g.fillRect(0, 0, 1, 1);
      const d = g.getImageData(0, 0, 1, 1).data;
      return [d[0] / 255, d[1] / 255, d[2] / 255];
    };
    const chain = (id) => {
      const f = document.getElementById(id);
      if (!f) return null;
      const steps = [];
      let flood = null;
      for (const el of f.children) {
        const tag = el.localName;
        if (tag === "feGaussianBlur") steps.push({ blur: +el.getAttribute("stdDeviation") || 0 });
        else if (tag === "feComponentTransfer") {
          const fa = el.querySelector("feFuncA");
          const cut = fa && fa.getAttribute("type") === "linear"
            ? [+(fa.getAttribute("slope") ?? 1), +(fa.getAttribute("intercept") ?? 0)] : null;
          const last = steps[steps.length - 1];
          if (last && !last.cut && last.blur > 0) last.cut = cut;
          else steps.push({ blur: 0, cut });
        } else if (tag === "feFlood") flood = colour(el.getAttribute("flood-color") || "#000");
      }
      return { steps, flood };
    };
    let spare = null;
    const blurred = new Map(); // the last few blurs, by what was blurred
    // one Gaussian blur pass along rows (step 1) or columns (step w); the
    // edges fade to clear, as the browser's own blur does
    const kernels = new Map();
    const pass = (src, dst, w, h, sigma, along) => {
      let K = kernels.get(sigma);
      if (!K) {
        const R = Math.ceil(sigma * 3);
        K = new Float32Array(R * 2 + 1);
        let t = 0;
        for (let i = -R; i <= R; i++) t += (K[i + R] = Math.exp(-i * i / (2 * sigma * sigma)));
        for (let i = 0; i < K.length; i++) K[i] /= t;
        kernels.set(sigma, K);
      }
      const R = (K.length - 1) / 2;
      const [n, lines, step, gap] = along ? [w, h, 1, w] : [h, w, w, 1];
      for (let l = 0; l < lines; l++) {
        const o = l * gap;
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let j = Math.max(-R, -i), hi = Math.min(R, n - 1 - i); j <= hi; j++) sum += src[o + (i + j) * step] * K[j + R];
          dst[o + i * step] = sum;
        }
      }
    };
    P2D.drawImage = function (...args) {
      const f = filters.get(this) || "";
      const u = GL && /^url\(#([^)]+)\)$/.exec(f);
      if (u) {
        const ch = chain(u[1]);
        const out = ch && GL(args[0], ch.steps, ch.flood);
        if (out) return drawImage.call(this, out, ...args.slice(1));
        return drawImage.apply(this, args);
      }
      const m = /^blur\(([\d.]+)px\)$/.exec(f);
      const sigma = m ? +m[1] : 0;
      if (!(sigma > 0.3)) return drawImage.apply(this, args);
      // a wide blur is done on a half-size copy: the same look (the halving
      // and doubling blur a little themselves, so the blur here is that much
      // less), a quarter of the work
      const c = this.canvas, s = sigma >= 4 ? 2 : 1;
      const sig = Math.round(Math.sqrt(Math.max(0.01, (sigma / s) ** 2 - (s > 1 ? 0.25 : 0))) * 100) / 100;
      const w = Math.ceil(c.width / s), h = Math.ceil(c.height / s);
      spare = spare || document.createElement("canvas");
      if (spare.width !== w || spare.height !== h) { spare.width = w; spare.height = h; }
      const g = spare.getContext("2d", { willReadFrequently: true });
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.imageSmoothingQuality = "high";
      g.setTransform(new DOMMatrix().scale(1 / s).multiply(this.getTransform()));
      drawImage.apply(g, args);
      g.setTransform(1, 0, 0, 1, 0, 0);
      const img = g.getImageData(0, 0, w, h), px = img.data;
      // the tool stamps the same drawing more than once (to grow through,
      // then when it's done): a drawing already blurred is taken as it was
      let hash = 2166136261;
      for (let i = 3; i < px.length; i += 4) hash = Math.imul(hash ^ px[i], 16777619);
      const key = `${sigma}|${w}x${h}|${hash}`;
      let out = blurred.get(key);
      if (!out) {
        const a = new Float32Array(w * h), b = new Float32Array(w * h);
        for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
        pass(a, b, w, h, sig, true);
        pass(b, a, w, h, sig, false);
        for (let i = 0; i < a.length; i++) px[i * 4 + 3] = a[i];
        out = document.createElement("canvas");
        out.width = w; out.height = h;
        out.getContext("2d").putImageData(img, 0, 0);
        blurred.set(key, out);
        if (blurred.size > 6) blurred.delete(blurred.keys().next().value);
      }
      this.save();
      this.setTransform(1, 0, 0, 1, 0, 0);
      drawImage.call(this, out, 0, 0, w, h, 0, 0, w * s, h * s);
      this.restore();
    };
  }

  /* ---------- the verticals drawn at the size they are shown ---------- */
  // Each vertical draws at a fixed working size (about 680 by 580, reshaped to
  // the canvas) times the screen's pixel ratio, and the page stretches that to
  // fill the window, so on a big window it is blown up and soft. The tool
  // reads the pixel ratio every time it draws and scales its drawing by it,
  // so report the ratio that makes the canvas as many pixels as it is shown
  // at: the piece looks the same, only sharper.
  const ratio = Object.getOwnPropertyDescriptor(window, "devicePixelRatio") ||
    Object.getOwnPropertyDescriptor(Window.prototype, "devicePixelRatio");
  const screenRatio = () => (ratio?.get ? ratio.get.call(window) : 1) || 1;
  let stretch = 1, measured = 0;
  const measureStretch = () => {
    const c = document.querySelector(".app-main canvas");
    const work = c && parseFloat(c.style.getPropertyValue("--canvas-ar-w"));
    const shown = c && c.getBoundingClientRect().width;
    // only ever up, and not past twice the working size
    stretch = work > 0 && shown > 0 ? Math.min(2, Math.max(1, shown / work)) : 1;
    if (stretch < 1.05) stretch = 1;
  };
  if (ratio?.get && !/[?&]sharp=0\b/.test(location.search)) {
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      get() {
        const t = performance.now();
        if (t - measured > 250) { measured = t; measureStretch(); }
        return screenRatio() * stretch;
      },
    });
  }

  /* ---------- smooth edges on the stamp ---------- */
  // The stamp's last step turns its blurred ink back into solid ink with a
  // near-infinite contrast (slope 30000), so every edge pixel is all ink or all
  // paper and the lines stair-step. Lower that last contrast so the edge fades
  // over about one screen pixel, around the same 50% midpoint, so the lines
  // keep their weight. The softness follows the last blur and the size the
  // stamp is drawn at. This runs in every browser: Chrome reads the filter
  // itself, and the stand-in above reads the same element.
  const smooth = () => {
    for (const f of document.querySelectorAll('filter[id^="stamp-ink"]')) {
      const steps = [...f.children];
      const last = steps.map((n) => n.querySelector?.("feFuncA")).filter(Boolean).pop();
      if (!last) continue;
      const set = `${last.getAttribute("slope")},${last.getAttribute("intercept")}`;
      if (last.dataset.smooth === set) continue;
      const blur = steps.filter((n) => n.tagName === "feGaussianBlur").pop();
      const sigma = +blur?.getAttribute("stdDeviation") || 3;
      const shown = document.querySelector(".app-main canvas");
      const scale = shown && +f.getAttribute("width") ? +f.getAttribute("width") / shown.width : 1;
      // React may set just one of the two again: if the slope is still ours,
      // the tool's own is the one we took over
      let slope = +last.getAttribute("slope");
      if (last.dataset.smooth && String(slope) === last.dataset.smooth.split(",")[0]) slope = +last.dataset.slope;
      const intercept = +last.getAttribute("intercept");
      const ours = last.dataset.smooth && String(intercept) === last.dataset.smooth.split(",")[1];
      const mid = ours ? +last.dataset.mid : (0.5 - intercept) / slope;
      // across a blurred edge alpha climbs 1/(√(2π)σ) a pixel; reach 0 to 1
      // over one shown pixel, which is `scale` of the stamp's own pixels
      const soft = Math.min(slope, Math.max(2, Math.sqrt(2 * Math.PI) * sigma / Math.max(scale, 0.5)));
      last.setAttribute("slope", soft);
      last.setAttribute("intercept", 0.5 - soft * mid);
      last.dataset.slope = slope;
      last.dataset.mid = mid;
      last.dataset.smooth = `${last.getAttribute("slope")},${last.getAttribute("intercept")}`;
    }
  };
  new MutationObserver(smooth).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["slope", "intercept", "stdDeviation", "width"],
  });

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
    const dpr = screenRatio();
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
  let round = 0, phase = "start", heldSince = 0, token = 0, startedAt = performance.now();
  const restart = () => { phase = "start"; startedAt = performance.now(); };
  const fitted = () => {
    const c = $(CANVAS);
    return !sizing && c && Math.abs(c.width / c.height - innerWidth / innerHeight) < 0.02;
  };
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
      // a new piece starts square and is then sized to the window, which
      // restarts its drawing: grow once it has the window's shape (or has
      // had long enough to take it)
      if (!fitted() && performance.now() - startedAt < 2000) { fit(); return; }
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
    b.style.backgroundImage = `url("icons/${p.id}.jpg?v=2")`;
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
    img.src = `icons/${id}.jpg?v=2`;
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
      if (c && c !== lastCanvas) { lastCanvas = c; restart(); fit(); }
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
      fit.t = setTimeout(() => { fit(); restart(); }, 300);
    });
    setInterval(tick, 100);
  }
})();
