export interface FinishStages {
  collect(): Promise<void>;
  confirmStop(): Promise<void>;
  closeSink(): Promise<void>;
  summarize(): void;
  writeReport(): void;
  fail(stage: "collect" | "stop" | "sink" | "summary", message: string): void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function finishRun(stages: FinishStages): Promise<void> {
  try {
    await stages.collect();
  } catch (error) {
    stages.fail("collect", messageOf(error));
  }
  try {
    await stages.confirmStop();
  } catch (error) {
    stages.fail("stop", messageOf(error));
  }
  try {
    await stages.closeSink();
  } catch (error) {
    stages.fail("sink", messageOf(error));
  }
  try {
    stages.summarize();
  } catch (error) {
    stages.fail("summary", messageOf(error));
  }
  stages.writeReport();
}
