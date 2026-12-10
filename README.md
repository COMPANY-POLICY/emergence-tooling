# Emergence embed

The Emergence tooling, set up to sit in a case study page: the work fills the
frame, a few controls sit in a card over it, and a bar at the foot switches
between the pieces and plays or pauses.

Live at https://company-policy.github.io/emergence-tooling/ — to embed it:

```html
<iframe src="https://company-policy.github.io/emergence-tooling/" width="100%" height="720"
  style="border:0" loading="lazy" title="Emergence"></iframe>
```

- `?piece=` opens on a piece: `core`, `healthcare`, `supply-chain`,
  `automotive`, `fintech`, `financial-services`, `telecom`, `education`,
  `infrastructure`.
- `?panel=closed` starts with the controls hidden (they start hidden on a phone
  anyway; `?panel=open` shows them there too).

## What it does

- Each piece grows by itself, holds, changes colours and grows again. The
  colours go round three pairings: the piece's own, light gold on mid green,
  gold on dark green. Picking a colour by hand stops the cycle.
- Pause stops the growth where it is; play carries on from there.
- The controls are the piece's own sliders and colours. Canvas size, uploads,
  export and the tool's play buttons are hidden. Each piece fills the window,
  drawn in the window's own shape, and redraws when the window changes.

## How it's made

The tool itself lives in
[copolicy/emergence-external](https://github.com/copolicy/emergence-external),
a React app that builds itself to GitHub Pages. This repo doesn't build it: it
takes that published build as it is and adds two files on top.

- `embed.css` — the layout
- `embed.js` — the bar, the loop, the colours and pause
- `icons/` — a picture of each piece for the bar

To pick up a new version of the tool, run:

```bash
./sync.sh
```

It downloads the published tool into `index.html` and `assets/`, adds the
embed files, and stamps their links so browsers fetch the new ones. Then
commit and push.

Run it after changing `embed.js` or `embed.css` too: the new stamp is what
makes browsers drop the old copies they have saved.

## Publishing

In the repo on GitHub: Settings → Pages → Build and deployment → Source:
"Deploy from a branch", branch `main`, folder `/ (root)`.
