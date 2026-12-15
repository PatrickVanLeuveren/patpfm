#!/bin/bash
# puts the local example database back to the clean dump (the app keeps running)
export PGPASSWORD=pfmlocal
psql -h localhost -U postgres -d postgres -qc "select pg_terminate_backend(pid) from pg_stat_activity where datname='patpfm'" >/dev/null
dropdb -h localhost -U postgres patpfm && createdb -h localhost -U postgres patpfm && pg_restore -h localhost -U postgres -d patpfm "$(dirname "$0")/clean.dump" && echo reset-ok
