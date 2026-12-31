# Pushes the branch plus the TEMPORARY check to its own branch, then puts the local branch back.
set -e
cd /home/claude/practicebuddy
HERE=$(git rev-parse HEAD); test -z "$(git status --porcelain)"
mkdir -p .github/scan-check && cp /home/user/scan-check/*.{py,mjs,sh} .github/scan-check/
cp /home/user/scan-check/scan-check.yml .github/workflows/
git add -f .github && git commit -qm "TEMPORARY: scan check" && git push -q --force origin HEAD:refs/heads/scan-check 2>&1 | grep -v '^remote' || true
git reset -q --hard "$HERE"
sleep 6; gh api "repos/bell-kevin/practiceBuddy/actions/runs?branch=scan-check&per_page=2" -q '.workflow_runs[]|"\(.name) \(.status) \(.id)"'
