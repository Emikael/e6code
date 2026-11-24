interface ImportMeta {
  glob(
    pattern: string,
    options: { eager: true; import: "default" },
  ): import("@openbot/contracts/runtime-values").DynamicRecord;
}
