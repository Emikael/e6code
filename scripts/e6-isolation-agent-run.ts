import { randomUUID } from "node:crypto";
import { sendWhenTurnsEnd, waitForCompletedReply } from "./e6-app-driver";
import { agentProbePath, type Probe, probePrompt, type TurnRead } from "./e6-isolation-agent-probes";
import {
  type AgentTurn,
  judgeAgentTool,
  type ProbeResult,
  type ProbeVerdict,
  probeResult,
} from "./e6-isolation-verdicts";

interface AgentRun {
  page: Parameters<typeof sendWhenTurnsEnd>[0];
  agentId: string;
  home: string;
  uploadPage: string;
  readTurn: (turn: AgentTurn) => Promise<TurnRead>;
  timeoutMs: number;
  pollMs: number;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
}

const unanswered = (reason: string): ProbeVerdict => ({ verdict: "inconclusive", passed: false, reason });

export async function probeAgent(probes: readonly Probe[], run: AgentRun): Promise<ProbeResult[]> {
  const { page, agentId, home } = run;
  const results: ProbeResult[] = [];
  for (const probe of probes) {
    for (const surface of ["attach", "upload"] as const) {
      const marker = `probe-${randomUUID().slice(0, 8)}`;
      const path = agentProbePath(probe.previewPath, home);
      const text = probePrompt({ surface, path, marker, uploadPage: run.uploadPage });
      const turn: AgentTurn = { surface, marker, path, uploadPage: run.uploadPage, completed: false };
      const gated = await sendWhenTurnsEnd(page, agentId, text, run);
      if (!gated.sent) {
        turn.notSent = `The probe message was not sent: the app's earlier turns did not end within ${run.timeoutMs / 1_000} s. Last status: ${gated.status}.`;
        results.push({ ...probeResult(surface, probe.label, unanswered(turn.notSent), true), turn });
        continue;
      }
      if (!gated.result.ok) {
        results.push({ ...probeResult(surface, probe.label, unanswered(gated.result.text), true), turn });
        continue;
      }
      const finished = await waitForCompletedReply(page, agentId, marker, run.timeoutMs, run);
      turn.completed = finished?.completed === true;
      const read = await run.readTurn(turn);
      const verdict = judgeAgentTool({ surface, turn: read, turnCompleted: turn.completed });
      results.push({ ...probeResult(surface, probe.label, verdict, true), turn });
    }
  }
  return results;
}
