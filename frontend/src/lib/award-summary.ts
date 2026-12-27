import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, type Address, type Hex } from "viem";
import { chain } from "@shared/network";
import { accepted, automatic, awardLabel, escrowAt, programBusy, rewardEnded, rotates, statuses,
  type Award, type DashboardReport, type Program, type Project, type Review } from "@shared/program";

type Candidate = {id:string; state:Review; author?: Address; awardId?: Hex};

/** What a researcher can do next about the reward of one report. */
export function rewardAction(report: Pick<DashboardReport, "state" | "awardId">, project: Pick<Project, "version">,
  program?: Program, state?: Award["state"]) {
  if (!accepted(report.state)) return;
  if (!program || !state) return "Check reward";
  if (state === "Paying" && (automatic(project) || program.pending?.award === report.awardId)) return "Finalize claim";
  const claimable = state === "Reserved" || (state === "Reconcile" && rotates(project));
  if (claimable && !programBusy(program, project)) return "Claim reward";
  return rewardEnded(state, program, project) ? "Window ended" : awardLabel(state, project);
}

// Only accepted references may leave the browser. Verify the recipient before
// attributing a reservation or a payment to anyone.
export function useAwardSummary(vault: Address, wallet: Address, reports?: Candidate[]) {
  const rows = reports?.filter(r=>accepted(r.state)) ?? [];
  return useQuery({
    queryKey:["award-summary",vault,wallet,rows.map(r=>[r.id,r.awardId,r.author])],
    enabled: !!reports, retry:false, staleTime:0, refetchInterval:30_000, gcTime:0,
    queryFn:async()=>{
      const escrow = escrowAt(vault);
      const states: Record<string,Award["state"]> = {};
      if (!rows.length) return states;
      const values = await chain.multicall({allowFailure:false,contracts:rows.flatMap(row=>{
        if (!row.awardId) throw Error("Missing reference");
        const args = [row.awardId] as const;
        return [{...escrow,args,functionName:"statusOf" as const},{...escrow,args,functionName:"recipientOf" as const}];
      })});
      rows.forEach((row,index)=>{
        const status = values[index*2], recipient = values[index*2+1];
        if (typeof status !== "number" || !statuses[status] || typeof recipient !== "string" ||
            (status > 0 && !isAddressEqual(row.author ?? wallet,recipient))) throw Error("Unverified reward");
        states[row.id] = statuses[status];
      });
      return states;
    },
  });
}
