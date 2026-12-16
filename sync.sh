#!/bin/sh
# Copy the published Emergence tool and add the embed layout on top.
# The tool is a React app built by its own repo (copolicy/emergence-external)
# and published to GitHub Pages; this takes that published build as it is, so
# there is nothing to install or build here.
set -e
SRC="${SRC:-https://copolicy.github.io/emergence-external}"
cd "$(dirname "$0")"

rm -rf assets && mkdir -p assets
curl -fsS "$SRC/" -o tool.html
# the page's own files: its script, styles and icon
for f in $(grep -o '\./assets/[^"]*' tool.html | sed 's#^\./##') ; do
  curl -fsS "$SRC/$f" -o "$f"
done
for f in favicon.svg copo-logo.png emergence-logo.png; do
  curl -fsS "$SRC/$f" -o "$f" || true
done
# and what the script loads next to itself (logos, the map's roads)
JS=$(ls assets/*.js)
for f in $(grep -o 'new URL("[^"]*",import\.meta\.url)' $JS | sed 's/new URL("//; s/",import\.meta\.url)//' | sort -u); do
  curl -fsS "$SRC/assets/$f" -o "assets/$f"
done

# four controls on every vertical: the tool lists only some of each piece's
# sliders, so add Stamp and Line Breaks where it shows just Seed and Line
# Weight, and Stamp where it adds Node Size (the map gets its View back in
# embed.js instead)
perl -pi -e 's/=\["seed","lineWidth"\]/=["seed","lineWidth","stamp","cutout"]/g; s/=\["seed","lineWidth","nodeSize"\]/=["seed","lineWidth","nodeSize","stamp"]/g' $JS

# the embed styles and script, added just before </head> and </body>, with a
# version on the links so browsers fetch the new embed files after a change
V=$(date +%Y%m%d%H%M)
perl -pe "s#(\./assets/[^\"]*\.js)#\$1?v=$V#; s#</head>#  <link rel=\"stylesheet\" href=\"embed.css?v=$V\" />\\n  </head>#; s#</body>#  <script src=\"embed.js?v=$V\"></script>\\n  </body>#" tool.html > index.html
rm tool.html

echo "Synced from $SRC ($(ls assets | tr '\n' ' '))"
