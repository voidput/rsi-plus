#!/usr/bin/env bash
# Verify a published RSI+ release without trusting the maintainer's machine: download the zips from the GitHub
# release, check SHA256SUMS, verify the SLSA build-provenance attestation (this repo's release.yml built them on main),
# then rebuild the tag from source and diff the unpacked Chrome zip against it byte for byte. Any failed check exits
# non-zero; only releases before 0.6.1 (no SHA256SUMS, no attestations) get warnings for the missing ones instead.
# Every zip must also be named for, and carry in its manifest.json (package.json for the sources zip), the requested
# version: the attestation binds a zip to release.yml on main, not to a version, so this stops a renamed older build.
# Prereleases (X.Y.Z-devNNNN, prerelease.yml) are neither attested nor checksummed: they fail here by design.
#   scripts/verify-release.sh 0.28.0            # everything
#   scripts/verify-release.sh 0.28.0 --no-rebuild
# Needs gh (logged in or not — public repo), node 22+, npm, unzip. SECURITY.md / docs/ci.md.
set -euo pipefail
VERSION="${1:?usage: verify-release.sh <version> [--no-rebuild]}"
REBUILD=1; [ "${2:-}" = "--no-rebuild" ] && REBUILD=0
REPO="${REPO:-voidput/rsi-plus}"
TAG="v$VERSION"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
ok() { echo "✔ $*"; }; warn() { echo "⚠ $*" >&2; }; fail() { echo "✖ $*" >&2; exit 1; }

echo "== $REPO $TAG → $WORK"
mkdir -p "$WORK/release" && cd "$WORK/release"
gh release download "$TAG" -R "$REPO" -p '*.zip' -p 'SHA256SUMS' 2>/dev/null || gh release download "$TAG" -R "$REPO" -p '*.zip'
ls -1

# Releases before 0.6.1 shipped neither SHA256SUMS nor attestations: only for those is a missing one a warning.
# Everything is fatal otherwise — the assets are mutable, so whoever could swap a zip could also drop the checks.
LEGACY=0; [ "$(printf '%s\n' "$VERSION" 0.6.1 | sort -V | head -1)" != 0.6.1 ] && LEGACY=1

if [ -f SHA256SUMS ]; then
  # An explicit if: a failing left side of `&&` does not trip set -e.
  # --strict: a malformed line is an error, not a warning that still exits 0 when another line checks out.
  if sha256sum -c --strict --quiet SHA256SUMS; then ok "SHA256SUMS match"; else fail "SHA256SUMS mismatch"; fi
  for z in *.zip; do awk -v f="$z" '$2 == f || $2 == "*" f { found = 1 } END { exit !found }' SHA256SUMS || fail "$z is not listed in SHA256SUMS"; done
elif [ "$LEGACY" = 1 ]; then warn "no SHA256SUMS on this release (releases before 0.6.1 have none)"
else fail "no SHA256SUMS on release $TAG"; fi

# Only release.yml (runs on push to main) attests release zips: any other workflow or ref signing one is not a release.
for z in *.zip; do
  if out=$(gh attestation verify "$z" -R "$REPO" --signer-workflow "$REPO/.github/workflows/release.yml" --source-ref refs/heads/main 2>&1); then
    ok "attestation: $z built by release.yml on main of $REPO"
  elif [ "$LEGACY" = 1 ]; then warn "no valid attestation for $z (releases before 0.6.1 have none)"
  else echo "$out" >&2; fail "no valid release.yml attestation for $z (gh output above)"; fi
done

# Bind each zip to the requested version: a genuine older build renamed to this version passes both checks above.
for z in *.zip; do
  case "$z" in "rsi-plus-$VERSION-"*.zip) ;; *) fail "$z is not named for $VERSION" ;; esac
  case "$z" in *-sources.zip) f=package.json ;; *) f=manifest.json ;; esac
  v=$(unzip -p "$z" "$f" | node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(0, "utf8")).version))') \
    || fail "$z has no readable $f"
  [ "$v" = "$VERSION" ] || fail "$z: $f says version $v, not $VERSION"
done
ok "every zip is version $VERSION"

if [ "$REBUILD" = 1 ]; then
  CHROME=$(ls rsi-plus-*-chrome.zip | head -1) || fail "no chrome zip"
  echo "== rebuilding $TAG from source"
  git clone -q --depth 1 --branch "$TAG" "https://github.com/$REPO.git" "$WORK/src"
  (cd "$WORK/src" && npm ci --silent && CI=1 npx wxt zip -b chrome >/dev/null 2>&1)
  mkdir -p "$WORK/a" "$WORK/b"
  unzip -qo "$CHROME" -d "$WORK/a"
  unzip -qo "$WORK/src/.output/"rsi-plus-*-chrome.zip -d "$WORK/b"
  if diff -rq "$WORK/a" "$WORK/b"; then ok "reproducible: $CHROME is byte-identical to a fresh build of $TAG"
  else fail "rebuild differs from the released zip — open an issue with this output"; fi
fi
echo "== done"
