// What the app calls itself to provider vendors (ENG-361). One constant per item, so that one value
// can go back alone when a vendor refuses it. Client IDs registered with a vendor are not here.
import { version } from "../../package.json";

export const CODEX_CLIENT_INFO = { name: "e6code2", title: "E6 Code 2", version };

export const CODEX_PROFILE_CLIENT_INFO = { name: "e6code2-profile", title: "E6 Code 2 profile generation", version };

// Sent to Anthropic as CLAUDE_AGENT_SDK_CLIENT_APP and CLAUDE_CODE_ENTRYPOINT.
export const CLAUDE_CLIENT_APP = `e6code2/${version}`;
export const CLAUDE_ENTRYPOINT = "e6code2";

// Sent to xAI as GROK_OAUTH2_REFERRER, by sign-in commands and by agent processes.
export const GROK_OAUTH_REFERRER = "e6code2";
