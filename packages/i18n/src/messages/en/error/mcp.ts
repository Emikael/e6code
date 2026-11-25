import { defineMessages } from "../../../message";

export const messages = defineMessages("error.mcp", {
  "error.mcp.redirectByName": "This address is not reachable by name.",
  "error.mcp.redirectNotSignIn": "This address is not part of a sign-in.",
  "error.mcp.redirectRefused": "The sign-in was refused. Go back to E6 Code and try again.",
  "error.mcp.redirectNoSignIn": "This sign-in is no longer active. Go back to E6 Code and start the sign-in again.",
  "error.mcp.redirectSignedIn": "E6 Code is signed in. You can close this window.",
  "error.mcp.redirectNotSaved": "The sign-in did not finish. Go back to E6 Code to see why.",
  "error.mcp.signInFileUnreadable": "The MCP sign-in file is unreadable.",
  "error.mcp.signInFileTooLarge": "The MCP sign-in file is too large.",
  "error.mcp.unsupported": "MCP servers are not supported by this server.",
  "error.mcp.signInOnHost": "Sign-in to an MCP server works only in E6 Code on the host computer.",
  "error.mcp.signInPageOnServer":
    "This sign-in page opens only on the server. Ask an owner or admin of the server to sign in.",
  "error.mcp.signInPageOnServerSwitch":
    "This sign-in page opens only on the server. Switch to this server, then choose Sign in again.",
  "error.mcp.signInAppUnsupported": "This server does not support sign-in apps. Update E6 Code on the host.",
  "error.mcp.redirectRelayed": "E6 Code sent the sign-in to the server. You can close this window.",
  "error.mcp.relayEnded": "This sign-in ended. Start it again.",
  "error.mcp.signInLinkNotReady": "The sign-in page is not open yet. Try again in a moment.",
  "error.mcp.relayNoState":
    "The server's sign-in page does not protect its return address, so E6 Code does not open it on this computer.",
  "error.mcp.relayAddressInvalid":
    "This is not the address at the end of this sign-in. Copy the full address from the browser.",
});
