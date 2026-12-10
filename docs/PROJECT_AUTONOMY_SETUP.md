# Owner-project autonomy — setup

Hafize can take any cataloged owner project end to end (develop → PR → merge →
deploy) once three things are true for that project's repository. The platform
code is already in place; this is the per-project configuration.

## 1. Enable the flag (once, on Render)

```
HAFIZE_OWNER_PROJECTS_AUTONOMY=on
```

## 2. List the project in the write allowlist (Render env)

`HAFIZE_GITHUB_WRITE_REPOS` is a comma-separated list, no spaces. Include every
project you want Hafize to manage, and install the GitHub App on each of those
repositories. Do **not** include repositories you do not want touched.

```
umitalgan061-sudo/hafize,umitalgan061-sudo/hafize-siteler,umitalgan061-sudo/kale-muhafizi-ar,umitalgan061-sudo/retake,umitalgan061-sudo/aapw,umitalgan061-sudo/v3,umitalgan061-sudo/Tiyatro,umitalgan061-sudo/hafize-anakara-3d,umitalgan061-sudo/umit-tavan-arasi,umitalgan061-sudo/hafize-otomatik-guncelleme,umitalgan061-sudo/ankara_etkinlik,umitalgan061-sudo/ankara-etkinlikler,umitalgan061-sudo/kurum-etkinlik-haritasi,umitalgan061-sudo/hafize-weight-space-demo,umitalgan061-sudo/hafize-weight-space-demo-2
```

Only repositories that are both in this list **and** in the owner-project
catalog become autonomous. That is the opt-in gate.

## 3. Add a CI workflow to each project (once per repo)

The merge gate refuses to merge a generic project without at least one green CI
run on the PR's head commit — so autonomy never ships unverified code. Copy
[`templates/project-quality.yml`](templates/project-quality.yml) into each
project repository at `.github/workflows/project-quality.yml`. It needs no editing: it blocks a merge only on reliable
integrity checks (valid JSON, non-truncated HTML pages), while each project's
own build/test/typecheck runs as a non-blocking report (remove `continue-on-error`
in a repo to make them block there).

Workflow files are intentionally outside Hafize's own write scope, so this one
file is added by you, not by Hafize.

## Deploy

Merging to `main` is the deploy trigger for each project through that project's
**own** push-to-main hosting workflow (e.g. Firebase Hosting). Keep or add that
per project; it is project-specific and not covered by the shared quality
template above. For `hafize` itself and the `hafize-siteler` monorepo the
existing release/hosting workflows already handle this.

## Safety (unchanged by this setup)

- GitHub App installation + write allowlist = your explicit opt-in per repo.
- Per-repo source-path scope: secrets, CI/workflow files, dependency manifests
  and deploy config stay off-limits to autonomy.
- Merge requires green CI plus an authenticated owner session.
