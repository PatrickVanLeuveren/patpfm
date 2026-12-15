#!/bin/bash
# resets the example data, restarts the local app on the current build, runs one film script
cd "$(dirname "$0")"; export PATH=/opt/node24/bin:$PATH
pg_isready -q || { pg_ctlcluster 16 main start; sleep 3; }
pkill -f "apps/backend/dist/index.js"; sleep 3
bash reset.sh || bash reset.sh || exit 1
(cd /home/user/patpfm && DATABASE_URL=postgres://postgres:pfmlocal@localhost:5432/patpfm PORT=3000 APP_PASSWORD=demo nohup node apps/backend/dist/index.js > /tmp/claude-0/s/672582837491/scratchpad/app3000.log 2>&1 & echo $! > /tmp/claude-0/s/672582837491/scratchpad/app.pid)
sleep 8; [ -n "$1" ] && node "$1"
