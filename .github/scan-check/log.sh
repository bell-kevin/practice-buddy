# log.sh <run> <job name part> [lines]: what the test itself printed in a finished job
J=$(gh api "repos/bell-kevin/practiceBuddy/actions/runs/$1/jobs?per_page=50" -q ".jobs[]|select(.name|contains(\"$2\"))|.id" | head -1)
gh api repos/bell-kevin/practiceBuddy/actions/jobs/$J/logs | sed 's/^[^ ]* //; s/\x1b\[[0-9;]*m//g' | awk '/^shell:/{on=1} /Post job cleanup|^with:/{on=0} on' | grep -v "^##\|^shell\|^$" | cut -c1-1200 | tail -${3:-60}
