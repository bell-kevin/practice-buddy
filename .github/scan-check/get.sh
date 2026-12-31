# get.sh <run id>: prints the state; when finished, unpacks the results
RUN=$1; cd /home/claude/practicebuddy
R=$(gh api "repos/bell-kevin/practiceBuddy/actions/runs/$RUN" -q '.status+" "+(.conclusion//"")'); echo "$R"
[ "${R%% *}" = completed ] || exit 0
git fetch -q origin scan-check-results-$RUN; git log -1 --format=%s FETCH_HEAD
rm -rf /home/user/work/$RUN; mkdir -p /home/user/work/$RUN; git archive FETCH_HEAD result | tar -x -C /home/user/work/$RUN --strip-components=1; find /home/user/work/$RUN -type f | head -80
