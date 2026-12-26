#!/bin/sh
# Runs inside the screenshots image (see README.md here): sample repositories of a made-up organization, a fake gh and a
# fake claude that draws a believable conversation for each, and no real data anywhere. /src is the repository, /nm its
# node_modules volume, /ui this folder and /shots where the pictures go.
set -e
cp -r /src/. /work && mkdir -p /work/node_modules && cp -r /nm/. /work/node_modules/ && cd /work
for r in web-app api-gateway design-system billing-service docs-site; do
  mkdir -p /home/dev/code/$r && git -C /home/dev/code/$r init -q && git -C /home/dev/code/$r remote add origin https://github.com/acme/$r.git
done
mkdir -p /tmp/fh /tmp/bin
cp /ui/gh-fake.sh /tmp/bin/gh && chmod +x /tmp/bin/gh
cat > /tmp/bin/claude <<'EOS'
#!/bin/sh
# What the usage meter asks for.
if [ "$1" = -p ]; then
  printf '%s\n' 'Current session: 38% used · 1h 54m of 5h · resets 6pm (America/New_York)' \
    'Current week (all models): 57% used · day 4 of 7 · resets Mon at 9am (America/New_York)'
  exit 0
fi
repo=$(basename "$(pwd)")
e=$(printf '\033')
dim="$e[2m"; b="$e[1m"; r="$e[0m"; g="$e[32m"; red="$e[31m"; c="$e[36m"; m="$e[35m"; gr="$e[90m"
link() { printf '%s' "$e]8;;file://$1$e\\$2$e]8;;$e\\"; }
dir=""
case "$repo" in
  web-app) ask="Add a loading skeleton to the dashboard cards, like the mock"; file="src/components/DashboardCard.tsx"
    # Where Claude keeps the images pasted into a session, so the strip beside the tabs shows them.
    dir="/tmp/claude-1000/-home-dev-code-web-app/$FOREMAN_SESSION/images"; mkdir -p "$dir"
    cp /tmp/samples/1.png "$dir/1.png"; cp /tmp/samples/2.png "$dir/2.png"
    say="The mock shows three grey rows while the card loads. I'll add that, then an empty state."
    done="Done: the card shows the skeleton while it loads, as in the mock, and the tests pass."
    diff="${g}+  if (isLoading) return <CardSkeleton rows={3} />;${r}
${red}-  if (!data) return null;${r}
${g}+  if (!data) return <EmptyState title=\"No data yet\" />;${r}";;
  api-gateway) ask="Rate limit the /search endpoint per API key"; file="internal/ratelimit/limiter.go"
    diff="${g}+func NewLimiter(rate int, burst int) *Limiter {${r}
${g}+    return &Limiter{buckets: map[string]*bucket{}, rate: rate, burst: burst}${r}
${g}+}${r}";;
  design-system) ask="Make the Button focus ring meet WCAG 2.2"; file="packages/button/src/Button.css"
    diff="${red}-  outline: 1px dotted currentColor;${r}
${g}+  outline: 2px solid var(--focus-ring);${r}
${g}+  outline-offset: 2px;${r}";;
  billing-service) ask="Why do refunds fail for annual plans?"; file="app/services/refunds.rb"
    diff="${red}-    amount = plan.monthly_price * months_left${r}
${g}+    amount = plan.price_per_day * days_left${r}";;
  *) ask="Write the getting started guide"; file="docs/getting-started.md"
    diff="${g}+## Install${r}
${g}+Run the installer, then open the app.${r}";;
esac
: "${say:=I'll look at how this works today, then make the change.}"
: "${done:=Done. The change is covered by the existing tests, and they pass.}"
printf '%s\n' "${gr}╭──────────────────────────────────────────────╮${r}"
printf '%s\n' "${gr}│${r} ${m}✻${r} ${b}Claude Code${r}  ${dim}~/code/$repo${r}"
printf '%s\n\n' "${gr}╰──────────────────────────────────────────────╯${r}"
if [ -n "$dir" ]; then
  printf '%s\n' "${gr}>${r} $(link "$dir/1.png" '[Image #1]') $(link "$dir/2.png" '[Image #2]') $ask"
  printf '%s\n\n' "  ${dim}⎿  $(link "$dir/1.png" '[Image #1]')  $(link "$dir/2.png" '[Image #2]')${r}"
else
  printf '%s\n\n' "${gr}>${r} $ask"
fi
printf '%s\n' "${c}●${r} $say"
printf '\n%s\n' "${g}●${r} ${b}Read${r}(${file})"
printf '%s\n' "  ${dim}⎿  Read 84 lines${r}"
printf '\n%s\n' "${g}●${r} ${b}Update${r}(${file})"
printf '%s\n' "  ${dim}⎿  Updated ${file} with 3 additions and 1 removal${r}"
printf '%s\n' "$diff" | sed 's/^/     /'
printf '\n%s\n' "${g}●${r} ${b}Bash${r}(npm test)"
printf '%s\n' "  ${dim}⎿  ${g}✓${r}${dim} 128 passed (2.4s)${r}"
printf '\n%s\n' "${c}●${r} $done"
printf '\n%s\n' "${gr}╭──────────────────────────────────────────────╮${r}"
printf '%s\n' "${gr}│${r} > "
printf '%s\n' "${gr}╰──────────────────────────────────────────────╯${r}"
printf '%s' "  ${dim}? for shortcuts${r}"
exec sleep 3600
EOS
chmod +x /tmp/bin/claude
echo '{}' > /tmp/fh/config.json
export FOREMAN_HOME=/tmp/fh FOREMAN_PORT=7430 PATH="/tmp/bin:$PATH" HOME=/home/dev
node src/server/index.js > /tmp/server.log 2>&1 &
for i in $(seq 1 50); do node -e "fetch('http://127.0.0.1:7430/api/sessions').then(()=>process.exit(0),()=>process.exit(1))" && break; sleep 0.2; done
# Playwright looks for its browser under the HOME it was installed with.
HOME=/root NODE_PATH=/pw/node_modules node /ui/shots.mjs || { echo '--- server log'; tail -30 /tmp/server.log; exit 1; }
