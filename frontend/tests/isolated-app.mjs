import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

export const origin = "http://127.0.0.1:3099";

// Scope aliases to a disposable copy. Production code never checks for test flags.
export async function runApp(dir, rpc, transport) {
  for (const part of ["src","public"]) await cp("frontend/"+part,dir+"/"+part,{recursive:true});
  const tsconfig = JSON.parse(await readFile("frontend/tsconfig.json","utf8"));
  for (const name of ["@zama-fhe/sdk","@zama-fhe/sdk/web","@zama-fhe/sdk/viem","@chain/src/history"]) {
    tsconfig.compilerOptions.paths[name] = ["../frontend/tests/" + transport];
  }
  await writeFile(dir+"/tsconfig.json",JSON.stringify(tsconfig));
  await cp("frontend/next.config.mjs",dir+"/next.config.mjs");
  return spawn(process.execPath,["node_modules/next/dist/bin/next","dev",dir,"--webpack","-H","127.0.0.1","-p","3099"],{
    env:{...process.env,NEXT_PUBLIC_CB_TEST_RPC:rpc,CIPHERBOUNTY_ORIGIN:origin,CIPHERBOUNTY_BIND:"127.0.0.1",NEXT_TELEMETRY_DISABLED:"1"},
    stdio:["ignore","ignore","inherit"],
  });
}

export async function waitForProgram(app, address) {
  for (let i=0;i<100;i++) {
    if (app.exitCode !== null) throw Error("Isolated Next app exited");
    const catalog = await fetch(origin+"/api/programs").then(r=>r.json()).catch(()=>[]);
    if (catalog.some(p=>p.address===address)) return;
    await delay(150);
  }
  throw Error("Missing isolated program");
}

export async function stopApp(app) {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const closed = once(app,"exit");
  app.kill("SIGTERM");
  await closed;
}
