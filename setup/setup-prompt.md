# WorkshopHub Training Setup Prompt

> Save this file to your Claude Code project or paste it as a slash command to automate your training environment setup.

---

## What this does

1. Installs dependencies and verifies the local build.
2. Runs the test suite.
3. Starts the application and confirms it is running.

You work **solo** — there are no shared team-a/b/c/d repositories.
No self-hosted runner is required.

---

## Prerequisites (complete before running)

- [ ] You have the WorkshopHub repository checked out locally.
- [ ] [Optional] All required tools are installed (Node.js, pnpm, Docker, Docker Compose, make) — see **Step 0** below.

---

## Setup Instructions

Run the following steps in order. Each step has a verification check.

### Step 0: Install prerequisites

Run the installer script for your operating system. It detects what is already installed and only installs what is missing.

**macOS:**
```bash
bash setup/install-prerequisites-mac.sh
```

- Installs Homebrew if not present, then uses it to install Node.js 24 LTS, pnpm, Colima, Docker CLI, and Docker Compose.
- Starts Colima (Docker runtime) automatically.

**Windows (PowerShell):**
```powershell
.\setup\install-prerequisites-windows.ps1
```

- Uses `winget` to install Node.js 24 LTS, pnpm, Git for Windows, and Rancher Desktop (includes Docker and Docker Compose).
- After installation, launch Rancher Desktop from the Start menu and wait for it to finish initialising.
- Run all `make` commands in **Git Bash** (not PowerShell).

After the script completes, open a new terminal so all tools are on your PATH.

### Step 1: Install dependencies and set up the database

```bash
make setup
```

This installs all pnpm dependencies, generates the Prisma client, pushes the database schema, and seeds sample data.

Verify: no errors. You should see "Setup complete. Run 'make dev' to start."

### Step 2: Run the tests

```bash
make test
```

Verify: all tests pass (at minimum 7 tests).

### Step 3: Start the application

In one terminal:
```bash
make dev
```

Then open a second terminal and run the smoke test:
```bash
make smoke-test
```

Verify: all smoke tests pass (Health check, Training sessions, Single session, Missing session).

Open http://localhost:5173 in your browser and confirm the training sessions list loads.

Stop the dev server (`Ctrl+C`) after verifying.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `pnpm: command not found` | Run `npm install -g pnpm` |
| `make: command not found` | macOS: `xcode-select --install`; Windows: use Git Bash |
| `prisma db push` fails | Check `DATABASE_URL` in `.env` — copy from `.env.example` |
| Port 3001 already in use | Run `lsof -i :3001` and kill the process |
