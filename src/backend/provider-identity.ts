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

// The value of WSL_DISTRO_NAME for every Antigravity process. The CLI keeps the Google token in a file,
// not in the one macOS Keychain item, while the variable is set, so the variable must stay set.
export const ANTIGRAVITY_WSL_DISTRO_NAME = "e6code2";

// Pi needs an API key for each provider. A custom endpoint with no saved key gets this, and receives it.
export const PI_NO_KEY_PLACEHOLDER = "e6code2";

// The User-Agent of the code that downloads provider CLIs and runtimes.
export const RUNTIME_INSTALLER_USER_AGENT = "e6code2-runtime-installer";
