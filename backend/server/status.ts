import type { Program, Project } from "@shared/program";
import { publicSnapshot } from "./chain";
import { getProgram } from "./programs";
import { sharedReads } from "./shared-reads";

const reads = sharedReads();
const key = (vault: string) => vault.toLowerCase();

async function load(vault: string): Promise<{ project: Project; program: Program }> {
  const project = await getProgram(vault);
  return { project, program: await publicSnapshot(project) };
}

/** One status takes about ten RPC calls, so visitors share it. Private routes must not use this. */
export const programStatus = (vault: string, fresh = false) =>
  (fresh ? reads.fresh : reads.get)(key(vault), () => load(vault));
export const forgetStatus = (vault: string) => reads.forget(key(vault));
