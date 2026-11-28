import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const control = process.env.CLAUDE_STAND_IN_DIR ?? "";
const MODEL = "claude-haiku-5-5";

function write<Message extends { type: string }>(message: Message): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function note(call: string): void {
  if (control !== "") appendFileSync(join(control, "calls.jsonl"), `${JSON.stringify({ call })}\n`);
}

if (args.includes("--version")) {
  note("--version");
  process.stdout.write("2.1.302 (Claude Code)\n");
  process.exit(0);
}
if (args[0] === "auth" && args[1] === "status") {
  note("auth status");
  process.stdout.write(
    `${JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "stand-in@example.invalid" })}\n`,
  );
  process.exit(0);
}

function option(name: string): string | null {
  const index = args.findIndex((argument) => argument === name || argument.startsWith(`${name}=`));
  if (index < 0) return null;
  const found = args[index] ?? "";
  return found === name ? (args[index + 1] ?? null) : found.slice(name.length + 1);
}

const sessionId = option("--resume") ?? option("--session-id") ?? randomUUID();
const frame = <Message extends { type: string }>(message: Message) => ({
  ...message,
  parent_tool_use_id: null,
  session_id: sessionId,
});
const held = () => control !== "" && existsSync(join(control, "hold"));
const outcome = () =>
  control !== "" && existsSync(join(control, "outcome")) ? readFileSync(join(control, "outcome"), "utf8") : "ok";

function requestedWord(content: unknown): string {
  const words = [...JSON.stringify(content).matchAll(/reply with (?:only )?the word ([A-Za-z0-9-]+)\./giu)];
  return words.at(-1)?.[1] ?? "ok";
}

function finish(text: string, failed: boolean): void {
  write(
    frame({
      type: "result",
      subtype: failed ? "error_during_execution" : "success",
      is_error: failed,
      result: failed ? "The stand-in was told to fail." : text,
      ...(failed ? { errors: ["The stand-in was told to fail."] } : {}),
      uuid: randomUUID(),
      duration_ms: 1,
      duration_api_ms: 1,
      num_turns: 1,
      total_cost_usd: 0,
      usage: { input_tokens: 0, output_tokens: 0 },
      permission_denials: [],
    }),
  );
}

function begin(userMessageId: string): void {
  write(
    frame({
      type: "stream_event",
      uuid: randomUUID(),
      user_message_uuid: userMessageId,
      user_message_uuids: [userMessageId],
      event: {
        type: "message_start",
        message: { id: `msg_${userMessageId}`, type: "message", role: "assistant", content: [] },
      },
    }),
  );
}

function answer(userMessageId: string, text: string): void {
  write(
    frame({
      type: "assistant",
      uuid: randomUUID(),
      user_message_uuid: userMessageId,
      message: {
        id: `msg_${randomUUID()}`,
        type: "message",
        role: "assistant",
        model: MODEL,
        content: [{ type: "text", text }],
        stop_reason: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    }),
  );
}

function takeTurn(userMessageId: string, content: unknown): void {
  const word = requestedWord(content);
  if (control !== "") appendFileSync(join(control, "turns.jsonl"), `${JSON.stringify({ word })}\n`);
  if (outcome() === "crash") process.exit(1);
  const silent = outcome() === "fail-before-message";
  if (!silent) begin(userMessageId);
  const wait = setInterval(() => {
    if (held()) return;
    clearInterval(wait);
    const failed = outcome().startsWith("fail");
    if (!failed) answer(userMessageId, word);
    finish(word, failed);
  }, 20);
}

const MODEL_LIST = [{ value: MODEL, displayName: "Stand-in", description: "A stand-in that calls no model." }];
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\n");
    if (line === "") continue;
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const response =
        message.request?.subtype === "initialize"
          ? {
              commands: [],
              agents: [],
              output_style: "default",
              available_output_styles: ["default"],
              models: MODEL_LIST,
              account: {},
            }
          : {};
      write({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response } });
    } else if (message.type === "user") {
      takeTurn(message.uuid ?? randomUUID(), message.message?.content);
    }
  }
});
process.stdin.on("end", () => process.exit(0));
