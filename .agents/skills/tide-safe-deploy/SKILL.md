---
name: tide-safe-deploy
description: >-
  Full, safety-hardened production deployment of Tide to root@hrw.rocks:/root/tide
  with local typecheck/tests, remote disk-space gate, SQLite DB backup before
  restart, and post-deploy log and HTTPS verification. Use when the user
  explicitly asks for a safe/verified deploy or before risky schema/auth/crypto
  releases.
---

# Tide Safe Deploy (`root@hrw.rocks`)

Use this instead of `tide-deploy` when full pre-flight checks, DB backup, and post-deploy log inspection are required.

## Step 1 — Local Pre-Flight Checks

```powershell
cd web && npx tsc --noEmit && npx vitest run
cd ../cloud && go build ./... && go vet ./... && go test ./...
```

Abort if any check fails.

## Step 2 — Remote Pre-Flight Gate & SQLite Backup

Run on `root@hrw.rocks`:
1. Check `df -h /` — abort (or clean up old artifacts first) if free disk space is **< 500 MB**.
2. Snapshot SQLite DB before backend restart and keep only the last 2 `.bak-*` files:

```bash
ssh root@hrw.rocks "df -h /; cp /root/tide/data/tide.db /root/tide/data/tide.db.bak-\$(date +%Y%m%d-%H%M%S) && ls -t /root/tide/data/tide.db.bak-* | tail -n +3 | xargs -r rm -f"
```

## Step 3 — Execute Fast Deploy

Follow [tide-deploy](../tide-deploy/SKILL.md) (branch merge into `main` → fast `linux/amd64` build → `scp` upload → PM2 reload).

## Step 4 — Post-Deploy Deep Verification

```bash
ssh root@hrw.rocks "pm2 logs tide-backend --lines 20 --nostream; pm2 logs tide-frontend --lines 20 --nostream; curl -sI https://hrw.rocks | head -n 5"
```

Include test results, DB backup filename, PM2 log status, HTTPS check, durations, and server Disk/RAM metrics in the final report.
