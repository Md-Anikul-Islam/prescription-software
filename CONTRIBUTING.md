# Contributing to Clinical OS

Thanks for helping. **Do not push to `main`.** All product changes go through a pull request that the repo owner (`Zis-an`) reviews and merges.

## First-time setup (Windows)

```powershell
git clone https://github.com/Zis-an/prescription-software.git
cd prescription-software
git checkout main
git pull

# Creates .env, installs deps, migrates + seeds (asks for Postgres password with -SetupDb)
powershell -File scripts/bootstrap-dev.ps1 -SetupDb
```

Full walkthrough (prereqs, logins, Doctor + Assistant, Git rules):  
**[`docs/CONTRIBUTOR_SETUP.md`](docs/CONTRIBUTOR_SETUP.md)**

## Everyday workflow

1. `git checkout main && git pull`
2. `git checkout -b feat/short-description` (never commit on `main`)
3. Make changes → commit on your branch
4. `git push -u origin HEAD`
5. Open a PR into `main` on GitHub
6. Wait for **Zis-an** to review and merge

`main` is protected: direct pushes are blocked; PRs need owner approval.

## Need help?

- Setup / DB: [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md)
- Architecture: [`docs/DEVELOPER.md`](docs/DEVELOPER.md)
- Role entry points: [`docs/ENTRY_POINTS.md`](docs/ENTRY_POINTS.md)
