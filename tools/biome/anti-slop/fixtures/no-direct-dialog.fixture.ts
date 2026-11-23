// Fixture for `no-direct-dialog`. Every line the rule must reject carries a trailing
// `// flag`; every other line is correct code the rule must leave alone.
// Checked by `scripts/anti-slop-rules.test.ts`; not compiled and not linted.

const opened = await showOpenDialogGuarded(window, options);
const saved = await showSaveDialogGuarded(null, options);
await dialog.showMessageBox(window, options);
const label = "showOpenDialogLater";
await dialog.showOpenDialog(window, options); // flag
await dialog.showSaveDialog(options); // flag
const chosen = dialog.showOpenDialogSync(options); // flag
const target = await electron.dialog.showSaveDialog(window, options); // flag
const alias = dialog;
await alias.showSaveDialog(options); // flag
const { showSaveDialog } = dialog; // flag
const { showOpenDialog: pick } = dialog; // flag
const renamed = await picker.dialog.showOpenDialog(options); // flag
const byName = await dialog["showSaveDialog"](options); // flag
const reference = dialog.showOpenDialog; // flag
