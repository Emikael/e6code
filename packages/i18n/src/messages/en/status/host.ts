import { defineMessages } from "../../../message";

export const messages = defineMessages("status.host", {
  "status.host.registered": "Registered this E6 Code for WebRTC access.",
  "status.host.keyRotated": "Server key changed. Paired devices stay paired.",
  "status.host.identityUpdated": "Server identity updated.",
  "status.host.starting": "Starting the WebRTC host…",
  "status.host.ready": "This E6 Code is ready for WebRTC connections.",
  "status.host.signalLost": "Other devices cannot reach this E6 Code now. It connects again.",
  "status.host.stopping": "Making this E6 Code private…",
  "status.host.private": "This E6 Code is private.",
  "status.host.removed": "This E6 Code was removed from your account. Publish it again to share it.",
});
