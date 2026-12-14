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

- Source: <https://github.com/camunda/skills>, version 1.0.0, commit
  `95b1455b6bbfb13768270a721218f8350d43cba0` (12 December 2026).
- License: Apache License 2.0, see [`LICENSE-camunda-skills`](LICENSE-camunda-skills). Copyright Camunda.

`.claude/settings.json` also enables the full plugin (`camunda-skills@camunda-skills`). Where Claude Code
installs it, the other Camunda skills come with it; where it does not, these copies are there anyway.

**Updating.** Copy the newer folders over these, unchanged, and update the version and commit above:

```bash
git clone --depth 1 https://github.com/camunda/skills /tmp/camunda-skills
for s in camunda-bpmn camunda-forms camunda-feel camunda-job-workers camunda-development; do
  rm -rf .claude/skills/$s && cp -r /tmp/camunda-skills/skills/$s .claude/skills/
done
cp /tmp/camunda-skills/LICENSE .claude/skills/LICENSE-camunda-skills
git -C /tmp/camunda-skills log -1 --format='%H %cs'; cat /tmp/camunda-skills/version.txt
```
