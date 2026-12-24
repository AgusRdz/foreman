#!/bin/sh
# Publishes docs/wiki to the repository's GitHub wiki: links between pages lose their .md, as the wiki names pages, and
# images point at docs/images on main. GitHub creates the wiki repository when its first page is saved in the browser,
# so do that once before the first run.
set -eu
repo=${1:-AgusRdz/foreman}
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone -q "git@github.com:$repo.wiki.git" "$work/wiki"
find "$work/wiki" -maxdepth 1 -name '*.md' -delete
for page in "$root"/docs/wiki/*.md; do
  sed -E \
    -e 's#\]\(([A-Za-z-]+)\.md(\#[^)]*)?\)#](\1\2)#g' \
    -e "s#\\]\\(\\.\\./images/#](https://raw.githubusercontent.com/$repo/main/docs/images/#g" \
    "$page" > "$work/wiki/$(basename "$page")"
done
cd "$work/wiki"
git add -A
if git diff --cached --quiet; then echo "the wiki is up to date"; exit 0; fi
git commit -q -m "docs: wiki from docs/wiki at $(git -C "$root" rev-parse --short HEAD)"
git push -q origin HEAD
echo "published https://github.com/$repo/wiki"
