import { defineMessages } from "../../../message";

export const messages = defineMessages("error.storage", {
  "error.storage.unsupported": "Storage is not supported by this server.",
  "error.storage.agentMissing": "The agent does not exist.",
  "error.storage.unreadableFile": "E6 Code cannot read {path}. The file is damaged.",
});
