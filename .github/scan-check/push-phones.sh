# Pushes the branch plus the TEMPORARY check to its own branch, then puts the local branch back.
set -e
cd /home/claude/practicebuddy
HERE=$(git rev-parse HEAD); test -z "$(git status --porcelain)"
mkdir -p .github/scan-check && cp /home/user/scan-check/*.{py,mjs,sh} .github/scan-check/
cp /home/user/scan-check/phones.yml .github/workflows/scan-check.yml
git add -f .github && git commit -qm "TEMPORARY: phone check" && git push -q --force origin HEAD:refs/heads/scan-check-phones 2>&1 | grep -v '^remote' || true
git reset -q --hard "$HERE"
sleep 6; gh api "repos/bell-kevin/practiceBuddy/actions/runs?branch=scan-check-phones&per_page=2" -q '.workflow_runs[]|"\(.name) \(.status) \(.id)"'
