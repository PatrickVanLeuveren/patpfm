# Camunda skills, copied into this repository

Claude Code loads every skill in `.claude/skills/<name>/SKILL.md` in each session on this repository,
locally and in the cloud, without installing anything. These five come unchanged from Camunda's
official skills:

| Skill | Used here for |
|---|---|
| `camunda-bpmn` | the models in `apps/backend/bpmn/`: modelling, `c8ctl bpmn format` and `c8ctl bpmn lint` |
| `camunda-forms` | the Tasklist form `apps/backend/bpmn/transfer-stuck.form` |
| `camunda-feel` | FEEL in timers, conditions and the form |
| `camunda-job-workers` | the workers in `apps/backend/src/camunda/workers/` |
| `camunda-development` | choosing between a job worker, a connector and other options |

- Source: <https://github.com/camunda/skills>, version 1.0.0, commit `95b1455b6bbfb13768270a721218f8350d43cba0`.
- License: Apache License 2.0, see [`LICENSE-camunda-skills`](LICENSE-camunda-skills). Copyright Camunda.

`.claude/settings.json` also enables the full plugin (`camunda-skills@camunda-skills`), with
`autoUpdate` on. Where Claude Code installs it, the other Camunda skills come with it, kept up to date;
where it does not (a cloud session), these copies are there anyway. To have the plugin in every
session, cloud included, add the marketplace `camunda/skills` once at <https://claude.ai/customize/plugins>.

**Kept up to date.** Every Monday the workflow `.github/workflows/camunda-skills.yml` copies these five
folders from the newest `camunda/skills`. When anything changed, it opens a pull request
(`camunda-skills/<commit>`) and starts CI on it; review and merge it like any other. Start it by hand
under Actions → *camunda-skills* → *Run workflow*. It needs *Allow GitHub Actions to create and approve
pull requests* (Settings → Actions → General); without it the run fails and says so.

**By hand.** Copy the newer folders over these, unchanged, and update the source line above:

```bash
git clone --depth 1 https://github.com/camunda/skills /tmp/camunda-skills
for s in camunda-bpmn camunda-forms camunda-feel camunda-job-workers camunda-development; do
  rm -rf .claude/skills/$s && cp -r /tmp/camunda-skills/skills/$s .claude/skills/
done
cp /tmp/camunda-skills/LICENSE .claude/skills/LICENSE-camunda-skills
git -C /tmp/camunda-skills log -1 --format=%H; cat /tmp/camunda-skills/version.txt
```
