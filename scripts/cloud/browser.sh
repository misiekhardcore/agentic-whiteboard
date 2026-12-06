#!/usr/bin/env bash
# Installs a headless Chromium for UI checks in a Cloud sandbox, without root.
#
#   scripts/cloud/browser.sh
#   eval "$(scripts/cloud/browser.sh --env)"   # just the variables, for a script
#
# Chromium comes from @sparticuz/chromium, which needs the Debian NSS libraries
# and fonts that the sandbox image omits. Both are downloaded and unpacked into
# .tmp-cloud/browser/root rather than installed system-wide (there is no root).
# Without the fonts the DOM has text but `innerText` is empty and screenshots
# show only layout boxes - a font problem, not an app bug.
#
# The libraries are picked from the Debian pool's current listing, so the
# versions do not go stale when the pool rotates.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

state=".tmp-cloud/browser"
lib_path="$root/${state}/root/usr/lib/x86_64-linux-gnu"
font_path="$root/${state}/root/usr/share/fonts"
pool="https://deb.debian.org/debian/pool/main"

if [ ! -d "$state/node_modules/@sparticuz/chromium" ]; then
  echo "[cloud-browser] installing @sparticuz/chromium and puppeteer-core"
  npm install --prefix "$state" --no-save --no-package-lock @sparticuz/chromium puppeteer-core
fi

latest() {
  local directory="$1" pattern="$2"
  curl -fsSL "${pool}/${directory}/" | grep -oE "${pattern}" | sort -V | tail -1
}

fetch() {
  local directory="$1" pattern="$2" file
  file="$(latest "$directory" "$pattern")"

  if [ -z "$file" ]; then
    echo "[cloud-browser] no package matching ${pattern} in ${pool}/${directory}/" >&2
    return 1
  fi

  echo "[cloud-browser] downloading ${file}"
  curl -fsSL -o "${state}/${file}" "${pool}/${directory}/${file}"
  dpkg-deb -x "${state}/${file}" "${state}/root"
  rm -f "${state}/${file}"
}

if [ ! -f "${lib_path}/libnss3.so" ]; then
  fetch n/nspr 'libnspr4_[^_]+_amd64\.deb'
  fetch n/nss 'libnss3_[^_]+_amd64\.deb'
fi

if [ ! -d "${font_path}/truetype/dejavu" ]; then
  fetch f/fonts-dejavu 'fonts-dejavu-core_[^_]+_all\.deb'
  fetch f/fonts-liberation 'fonts-liberation_[^_]+_all\.deb'
fi

cat >"${state}/fonts.conf" <<CONF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>${font_path}</dir>
  <cachedir>${state}/font-cache</cachedir>
</fontconfig>
CONF

mkdir -p "${state}/font-cache"

if [ "${1:-}" = "--env" ]; then
  cat <<ENV
export LD_LIBRARY_PATH="${lib_path}"
export FONTCONFIG_FILE="${root}/${state}/fonts.conf"
export NODE_PATH="${root}/${state}/node_modules"
ENV
  exit 0
fi

echo "[cloud-browser] ready; use @sparticuz/chromium with puppeteer-core:"
echo
cat <<USAGE
  # with the variables below in the environment:
  #   import chromium from "@sparticuz/chromium";
  #   import puppeteer from "puppeteer-core";
  #   const browser = await puppeteer.launch({
  #     executablePath: await chromium.executablePath(),
  #     args: chromium.args,
  #     headless: true,
  #   });
  #   const page = await browser.newPage();
  #   await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  #   await page.goto("http://localhost:3003", { waitUntil: "networkidle2" });
  #
  # @sparticuz/chromium extracts its binary to /tmp/chromium; remove it with
  # scripts/cloud/down.sh --purge.

$(bash "$0" --env)
USAGE
