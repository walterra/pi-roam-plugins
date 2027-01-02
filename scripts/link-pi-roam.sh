#!/bin/sh
# Plugin tests that build a worker facet (`kindServer().giving`/`worker`, `testHarness`) fail with "a package's file,
# imported by path" while the Pi Roam package lies inside this repository's node_modules: the plugin build takes the
# repository as the plugin's root, and refuses the API files it finds inside it. This puts an install of Pi Roam outside
# the repository (~/.cache/pi-roam-test) and links node_modules to it. Run it after every `npm install`.
set -e
version="${1:-$(node -p 'require("./plugins/todos/package.json").devDependencies["@earendil-works/pi-roam"].replace(/^[^0-9]*/, "")')}"
cache="$HOME/.cache/pi-roam-test"
mkdir -p "$cache"
[ -f "$cache/package.json" ] || (cd "$cache" && npm init -y >/dev/null)
(cd "$cache" && npm install --ignore-scripts --no-audit --no-fund "@earendil-works/pi-roam@$version" @testing-library/dom@10.4.2)
rm -rf node_modules/@earendil-works/pi-roam
ln -s "$cache/node_modules/@earendil-works/pi-roam" node_modules/@earendil-works/pi-roam
echo "node_modules/@earendil-works/pi-roam -> $cache/node_modules/@earendil-works/pi-roam ($version)"
