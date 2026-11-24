import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { parse as parseYaml } from "yaml";

// The publisher that signs a Windows build is named in the signing configuration. The package carries
// no `app-update.yml`, so the verifier reads the name here.
export function readSigningPublisher(signingConfiguration: string): string {
  const configuration = parseYaml(signingConfiguration);
  const win = isDynamicRecord(configuration) ? configuration.win : undefined;
  const options = isDynamicRecord(win) ? win.azureSignOptions : undefined;
  const publisherName = isDynamicRecord(options) ? options.publisherName : undefined;
  if (!isString(publisherName) || publisherName.trim() === "") {
    throw new Error("The signing configuration names no win.azureSignOptions.publisherName.");
  }
  return publisherName;
}
