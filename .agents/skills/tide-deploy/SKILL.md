---
name: tide-deploy
description: >-
  Fast production deployment of Tide to root@hrw.rocks:/root/tide via branch
  merge, fast local/WSL/Docker build (never waiting to start Docker Desktop),
  scp upload, PM2 reload, and a concise deploy + server health/disk/RAM report.
  Use whenever the user asks to deploy quickly; use tide-safe-deploy instead
  when full test suites, DB backups, and deep checks are requested.
---

# Tide Fast Deploy (`root@hrw.rocks`)

Target: **< 3–5 minutes total**. Server: `root@hrw.rocks` (`linux/amd64`, 1 GB RAM, 24 GB disk, `/root/tide`, PM2 `tide-backend` + `tide-frontend`).

## Speed Rules (Do Not Break)

1. **No extra ceremony:** Skip full test suites, ESLint, security audits, and E2E checks (those belong in `tide-safe-deploy`).
2. **Never start Docker Desktop:** Check `docker info` with at most a 3s timeout. If Docker is not already running, **immediately** use native Go cross-compile + WSL `Ubuntu` (`wsl -d Ubuntu`).
3. **Build only changed layers:** Check `git diff --name-only main..HEAD` before merging to see if `cloud/`, `web/`, or `web/package-lock.json` changed. Skip unchanged layers unless the user asks for a full deploy.
4. **Never build on the server** (1 GB RAM, ~1.3 GB free disk). Always remove temporary tarballs immediately after extraction.
5. **Never pack `.next/cache`:** `.next/cache` can be ~1 GB and bloats the tarball to >350 MB. Always pass `--exclude='.next/cache'` to `tar`.
6. **Never run `scp`/`ssh` inside WSL `Ubuntu`:** WSL does not have the Windows SSH keys/agent and can hang silently. Write the tarball from WSL to `/mnt/c/Users/nicoh/projects/tide/web/.tide-web.tar.gz` and upload via **Windows `scp`**.

## Step 0 — Start Timer

Record `$tStart = Get-Date` (and track Merge / Build / Upload+Reload durations).

## Step 1 — Merge Branch into `main`

```powershell
# Inspect changed layers before merging
$changed = git diff --name-only main..HEAD
$branch = git branch --show-current
if ($branch -ne 'main') {
  git checkout main; git pull --ff-only; git merge --no-edit $branch; git push
} else {
  git push
}
```

## Step 2 — Fast Build (`linux/amd64`)

- **Backend (`cloud/` — if changed):** Cross-compile natively on Windows (~3–5s). If building in WSL (`linux/arm64` host), **explicitly** set `GOARCH=amd64`!
  ```powershell
  Push-Location cloud
  $env:GOOS="linux"; $env:GOARCH="amd64"; $env:CGO_ENABLED="0"
  go build -ldflags="-w -s" -o tide-server ./cmd/server
  Pop-Location
  ```
- **Frontend (`web/` — if changed):**
  - If `docker info` succeeds in `< 3s`, Docker build is allowed; otherwise immediately build in **WSL `Ubuntu`** (Node 20):
    ```powershell
    wsl -d Ubuntu -- bash -lc "cd /mnt/c/Users/nicoh/projects/tide/web && npm run build && tar --exclude='.next/cache' -czf /mnt/c/Users/nicoh/projects/tide/web/.tide-web.tar.gz .next public next.config.ts package.json package-lock.json"
    ```

## Step 3 — Upload via `scp` & Reload PM2

- **Backend (if changed):**
  ```powershell
  scp cloud/tide-server root@hrw.rocks:/root/tide/cloud/tide-server.new
  Remove-Item cloud/tide-server -Force
  ssh root@hrw.rocks "cd /root/tide && mv cloud/tide-server.new cloud/tide-server && chmod +x cloud/tide-server && ln -sf /root/tide/cloud/tide-server /root/tide/tide-server && pm2 reload tide-backend --update-env"
  ```
- **Frontend (if changed):**
  - Only run `npm ci --omit=dev --ignore-scripts` on the server if `web/package-lock.json` changed!
  ```powershell
  scp web/.tide-web.tar.gz root@hrw.rocks:/tmp/tide-web.tar.gz
  Remove-Item web/.tide-web.tar.gz -Force
  ssh root@hrw.rocks "cd /root/tide/web && rm -rf .next && tar -xzf /tmp/tide-web.tar.gz && rm -f /tmp/tide-web.tar.gz && pm2 reload tide-frontend --update-env"
  ```

## Step 4 — Single-Shot Verification & Final Report

Run **one** SSH command to gather health, PM2 status, disk, and RAM:

```powershell
ssh root@hrw.rocks "curl -sf http://127.0.0.1:8080/health && echo ' [backend OK]' || echo ' [backend FAIL]'; curl -sI http://127.0.0.1:3000 | head -n 1; pm2 list | grep -E 'name|tide-'; df -h /; free -h"
```

Return a compact report with:
- **Branch & Commit:** merged branch + short SHA on `main`
- **Deployed Layers & Build Method:** `cloud` / `web` (WSL / Docker / native Go)
- **Durations:** Merge, Build, Upload/Reload, **Total**
- **Health & PM2:** `tide-backend` + `tide-frontend` status & health check
- **Server Resources:** **Disk free / % used** (warn if `> 90%`) and **RAM / Swap available**
