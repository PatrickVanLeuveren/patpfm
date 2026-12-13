/**
 * Deploys the BPMN models and the Tasklist forms in apps/backend/bpmn, in one deployment so a
 * process and the form it links to always arrive together. Camunda makes a new version only of a
 * file that changed, so deploying again costs nothing.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.js';
import { at, camunda, state } from './client.js';

const KINDS: Record<string, string> = { '.bpmn': 'application/xml', '.form': 'application/json' };

export async function deploy() {
  const dir = config.camunda.bpmnDir;
  const names = (await readdir(dir)).filter((f) => Object.keys(KINDS).some((ext) => f.endsWith(ext))).sort();
  const resources = await Promise.all(
    names.map(async (f) => new File([await readFile(join(dir, f))], f, { type: KINDS[f.slice(f.lastIndexOf('.'))] })),
  );
  const r = await camunda().createDeployment({ resources });
  state.deployed = {
    at: at(),
    processes: r.processes.map((p) => ({
      id: String(p.processDefinitionId),
      version: Number(p.processDefinitionVersion),
    })),
    forms: r.forms.map((f) => `${f.formId} v${f.version}`),
  };
  state.deployError = null;
  return state.deployed;
}
