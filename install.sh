#!/bin/sh
# Installs the latest Deck on a Mac, or updates it: https://github.com/paulxg12/deck-app
# It downloads the disk image from GitHub and copies Deck into Applications.
# It never asks for your password, and an older Deck goes to the Trash.
set -eu

main() {
  fail() { echo "Deck was not installed: $1" >&2; exit 1; }

  [ "$(uname -s)" = Darwin ] || fail "this script is for macOS. Other downloads: https://paulxg12.github.io/deck-app/#download"
  # Asks the hardware, because uname says x86_64 in a Rosetta terminal.
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arch=arm64; else arch=x64; fi

  dir=${DECK_DIR:-/Applications}
  [ -w "$dir" ] || { dir="$HOME/Applications"; mkdir -p "$dir"; }
  app="$dir/Deck.app"
  if pgrep -f "^$app/Contents/MacOS/Deck" >/dev/null; then fail "Deck is open. Quit it, then run this again."; fi

  tmp=$(mktemp -d)
  clean() {
    [ ! -d "$tmp/disk/Deck.app" ] || hdiutil detach -quiet "$tmp/disk" || true
    rm -f "$tmp/Deck.dmg"
  }
  trap clean EXIT
  trap 'exit 1' INT TERM

  echo "Downloading Deck ($arch)..."
  curl -fL --proto '=https' --retry 3 --progress-bar -o "$tmp/Deck.dmg" \
    "https://github.com/paulxg12/deck-app/releases/latest/download/Deck-$arch.dmg" || fail "the download did not finish."

  mkdir "$tmp/disk"
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$tmp/disk" "$tmp/Deck.dmg" || fail "the disk image did not open."
  ditto "$tmp/disk/Deck.app" "$tmp/Deck.app" || fail "Deck could not be copied."
  codesign --verify --deep --strict "$tmp/Deck.app" 2>/dev/null || fail "the download is damaged. Run this again."

  old=
  if [ -d "$app" ]; then
    old="$HOME/.Trash/Deck $(date +%Y-%m-%d-%H%M%S).app"
    mv "$app" "$old" || fail "the old Deck could not be moved to the Trash."
  fi
  if ! mv "$tmp/Deck.app" "$app"; then
    [ -z "$old" ] || mv "$old" "$app"
    fail "Deck could not be moved to $dir."
  fi

  echo "Deck $(defaults read "$app/Contents/Info" CFBundleShortVersionString) is in $dir. To open it now: open \"$app\""
}

# Runs only once the whole script has arrived.
main
