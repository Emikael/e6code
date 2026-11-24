export function triggersWithoutWebhook<Trigger extends string>(triggers: readonly Trigger[], off: boolean): Trigger[] {
  return triggers.filter((trigger) => !(off && trigger === "webhook"));
}
