import ts from "@typescript/typescript6";

export type WriteForm =
  | "assigns HOME"
  | "assigns a computed variable name"
  | "replaces process.env"
  | "copies into process.env"
  | "starts itself again with its own HOME";

export interface HomeWrite {
  line: number;
  form: WriteForm;
}

const HOME_NAMES: ReadonlySet<string> = new Set(["HOME", "USERPROFILE"]);
const DELETES: ReadonlySet<string> = new Set(["rm", "rmSync", "rmdir", "rmdirSync"]);
const HELPER_PATHS: ReadonlySet<string> = new Set(["fakeHome.root", "fakeHome.home"]);
const HELPER_FIELDS: ReadonlySet<string> = new Set(["root", "home"]);
const PASS_THROUGH: ReadonlySet<string> = new Set(["realpath", "realpathSync"]);
const SPAWNERS: ReadonlySet<string> = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "fork"]);
const OWN_FILE: ReadonlySet<string> = new Set([
  "import.meta.filename",
  "import.meta.path",
  "process.argv[1]",
  "fileURLToPath(import.meta.url)",
]);
const ENTER_MODULE = /(^|\/)fake-home-enter$/u;
const PROCESS_MODULE = /^(node:)?process$/u;

const parse = (source: string, fileName: string) => ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);

function visit(node: ts.Node, see: (node: ts.Node) => void): void {
  see(node);
  ts.forEachChild(node, (child) => visit(child, see));
}

const globalName = (node: ts.Node) => node.getText().replace(/^globalThis\./u, "");

const isRunningEnvironment = (node: ts.Node) => ["process.env", "Bun.env"].includes(globalName(node));

const isEnvironment = (node: ts.Node, aliases: ReadonlySet<string>) =>
  isRunningEnvironment(node) || (ts.isIdentifier(node) && aliases.has(node.text));

function environmentAliases(file: ts.SourceFile): ReadonlySet<string> {
  const aliases = new Set<string>();
  visit(file, (node) => {
    if (ts.isImportSpecifier(node)) {
      const from = node.parent.parent.parent.moduleSpecifier;
      if (
        (node.propertyName ?? node.name).getText() === "env" &&
        ts.isStringLiteralLike(from) &&
        PROCESS_MODULE.test(from.text)
      )
        aliases.add(node.name.text);
    }
    if (!ts.isVariableDeclaration(node) || !node.initializer) return;
    if (ts.isIdentifier(node.name) && isEnvironment(node.initializer, aliases)) aliases.add(node.name.text);
    if (ts.isObjectBindingPattern(node.name) && globalName(node.initializer) === "process")
      for (const element of node.name.elements)
        if ((element.propertyName ?? element.name).getText() === "env" && ts.isIdentifier(element.name))
          aliases.add(element.name.text);
  });
  return aliases;
}

const unwrapped = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)
    ? unwrapped(node.expression)
    : node;

const couldBeHome = (start: string) => [...HOME_NAMES].some((name) => name.startsWith(start));

function declarationsOf(file: ts.SourceFile, name: string): ts.VariableDeclaration[] {
  const found: ts.VariableDeclaration[] = [];
  visit(file, (node) => {
    if (!ts.isVariableDeclaration(node)) return;
    if (ts.isIdentifier(node.name) && node.name.text === name) found.push(node);
    if (
      ts.isArrayBindingPattern(node.name) &&
      node.name.elements.some((element) => ts.isBindingElement(element) && element.name.getText() === name)
    )
      found.push(node);
  });
  return found;
}

function listed(file: ts.SourceFile, list: ts.Expression, position: number | null): ts.Expression[] | null {
  const value = unwrapped(list);
  if (ts.isIdentifier(value)) {
    const [declaration, ...others] = declarationsOf(file, value.text);
    return declaration?.initializer && others.length === 0 ? listed(file, declaration.initializer, position) : null;
  }
  if (ts.isCallExpression(value) && value.expression.getText() === "Object.entries" && position === 0) {
    const [object] = value.arguments;
    const keys = object ? objectKeys(file, object) : null;
    return keys ? keys.map((key) => ts.factory.createStringLiteral(key)) : null;
  }
  if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression) && position === 0) {
    const [mapper] = value.arguments;
    if (value.expression.name.text !== "map" || !mapper || !ts.isArrowFunction(mapper)) return null;
    const [parameter] = mapper.parameters;
    const body = ts.isBlock(mapper.body) ? null : unwrapped(mapper.body);
    const first = body && ts.isArrayLiteralExpression(body) ? body.elements[0] : undefined;
    return parameter && first?.getText() === parameter.name.getText()
      ? listed(file, value.expression.expression, null)
      : null;
  }
  if (!ts.isArrayLiteralExpression(value)) return null;
  if (position === null) return [...value.elements];
  const picked = value.elements.map((element) => {
    const tuple = unwrapped(element);
    return ts.isArrayLiteralExpression(tuple) ? tuple.elements[position] : undefined;
  });
  return picked.every((element) => element !== undefined) ? picked : null;
}

function objectKeys(file: ts.SourceFile, object: ts.Expression): string[] | null {
  const value = unwrapped(object);
  if (ts.isIdentifier(value)) {
    const [declaration, ...others] = declarationsOf(file, value.text);
    return declaration?.initializer && others.length === 0 ? objectKeys(file, declaration.initializer) : null;
  }
  if (!ts.isObjectLiteralExpression(value)) return null;
  const keys = value.properties.map((property) =>
    property.name && !ts.isSpreadAssignment(property) && !ts.isComputedPropertyName(property.name)
      ? ts.isStringLiteralLike(property.name)
        ? property.name.text
        : property.name.getText()
      : null,
  );
  return keys.every((key) => key !== null) ? keys : null;
}

function enclosingLoop(node: ts.Node, name: string): { loop: ts.ForOfStatement; position: number | null } | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!ts.isForOfStatement(parent) || !ts.isVariableDeclarationList(parent.initializer)) continue;
    const binding = parent.initializer.declarations[0]?.name;
    if (!binding) continue;
    if (ts.isIdentifier(binding) && binding.text === name) return { loop: parent, position: null };
    if (!ts.isArrayBindingPattern(binding)) continue;
    const position = binding.elements.findIndex(
      (element) => ts.isBindingElement(element) && element.name.getText() === name,
    );
    if (position >= 0) return { loop: parent, position };
  }
  return null;
}

function homeInKey(file: ts.SourceFile, key: ts.Expression, from: ts.Node): boolean | null {
  const value = unwrapped(key);
  if (ts.isStringLiteralLike(value)) return HOME_NAMES.has(value.text);
  if (ts.isTemplateExpression(value)) return value.head.text !== "" && !couldBeHome(value.head.text) ? false : null;
  if (ts.isConditionalExpression(value)) {
    const answers = [homeInKey(file, value.whenTrue, from), homeInKey(file, value.whenFalse, from)];
    return answers.includes(true) ? true : answers.includes(null) ? null : false;
  }
  if (!ts.isIdentifier(value)) return null;
  const inLoop = enclosingLoop(from, value.text);
  if (inLoop) {
    const keys = listed(file, inLoop.loop.expression, inLoop.position);
    if (!keys) return null;
    const answers = keys.map((entry) => homeInKey(file, entry, from));
    return answers.includes(true) ? true : answers.includes(null) ? null : false;
  }
  const [declaration, ...others] = declarationsOf(file, value.text);
  return declaration?.initializer && others.length === 0 && ts.isIdentifier(declaration.name)
    ? homeInKey(file, declaration.initializer, declaration)
    : null;
}

function keyForm(file: ts.SourceFile, key: ts.Expression, from: ts.Node): WriteForm | null {
  const answer = homeInKey(file, key, from);
  return answer === null ? "assigns a computed variable name" : answer ? "assigns HOME" : null;
}

function assignedForm(file: ts.SourceFile, target: ts.Expression, aliases: ReadonlySet<string>): WriteForm | null {
  if (isRunningEnvironment(target)) return "replaces process.env";
  if (ts.isPropertyAccessExpression(target) && isEnvironment(target.expression, aliases))
    return HOME_NAMES.has(target.name.text) ? "assigns HOME" : null;
  return ts.isElementAccessExpression(target) && isEnvironment(target.expression, aliases)
    ? keyForm(file, target.argumentExpression, target)
    : null;
}

function copiedForm(value: ts.Expression): WriteForm | null {
  if (!ts.isObjectLiteralExpression(value)) return "copies into process.env";
  let form: WriteForm | null = null;
  for (const property of value.properties) {
    const name = property.name;
    if (!name || ts.isSpreadAssignment(property) || ts.isComputedPropertyName(name)) return "copies into process.env";
    if (HOME_NAMES.has(ts.isStringLiteralLike(name) ? name.text : name.getText())) form = "assigns HOME";
  }
  return form;
}

function callForms(file: ts.SourceFile, call: ts.CallExpression, aliases: ReadonlySet<string>): WriteForm[] {
  const callee = call.expression.getText();
  const [target, ...rest] = call.arguments;
  if (!target || !isEnvironment(target, aliases)) return [];
  if (callee === "Object.assign") return rest.flatMap((value) => copiedForm(value) ?? []);
  if (callee !== "Object.defineProperty" && callee !== "Reflect.set") return [];
  const [key] = rest;
  const form = key ? keyForm(file, key, call) : "assigns a computed variable name";
  return form ? [form] : [];
}

function some(node: ts.Node, matches: (node: ts.Node) => boolean): boolean {
  return matches(node) || (ts.forEachChild(node, (child) => some(child, matches) || undefined) ?? false);
}

const initializersOf = (file: ts.SourceFile, name: string) =>
  declarationsOf(file, name).flatMap((declaration) => declaration.initializer ?? []);

function valuesOf(file: ts.SourceFile, expression: ts.Expression, seen = new Set<string>()): ts.Expression[] {
  const value = unwrapped(expression);
  if (!ts.isIdentifier(value) || seen.has(value.text)) return [value];
  seen.add(value.text);
  return initializersOf(file, value.text).flatMap((initializer) => valuesOf(file, initializer, seen));
}

const namesOwnFile = (file: ts.SourceFile, argument: ts.Expression) =>
  some(argument, (node) => {
    if (OWN_FILE.has(node.getText())) return true;
    return ts.isIdentifier(node) && initializersOf(file, node.text).some((value) => OWN_FILE.has(value.getText()));
  });

const propertyNamed = (name: ts.PropertyName) => (ts.isStringLiteralLike(name) ? name.text : name.getText());

function assignsHomeTo(file: ts.SourceFile, name: string): boolean {
  return some(file, (node) => {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
    const target = node.left;
    if (ts.isPropertyAccessExpression(target))
      return target.expression.getText() === name && HOME_NAMES.has(target.name.text);
    return (
      ts.isElementAccessExpression(target) &&
      target.expression.getText() === name &&
      ts.isStringLiteralLike(target.argumentExpression) &&
      HOME_NAMES.has(target.argumentExpression.text)
    );
  });
}

function givesHome(file: ts.SourceFile, environment: ts.Expression, seen = new Set<string>()): boolean {
  const value = unwrapped(environment);
  if (ts.isIdentifier(value)) {
    if (seen.has(value.text)) return false;
    seen.add(value.text);
    return (
      assignsHomeTo(file, value.text) ||
      initializersOf(file, value.text).some((initializer) => givesHome(file, initializer, seen))
    );
  }
  if (!ts.isObjectLiteralExpression(value)) return false;
  return value.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) return givesHome(file, property.expression, seen);
    return HOME_NAMES.has(propertyNamed(property.name));
  });
}

function propertyValues(object: ts.Expression, name: string): ts.Expression[] {
  if (!ts.isObjectLiteralExpression(object)) return [];
  return object.properties.flatMap((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return property.name.text === name ? [property.name] : [];
    return ts.isPropertyAssignment(property) && propertyNamed(property.name) === name ? [property.initializer] : [];
  });
}

function restartsWithOwnHome(file: ts.SourceFile, call: ts.CallExpression): boolean {
  const callee = ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression;
  if (!SPAWNERS.has(callee.getText())) return false;
  const values = call.arguments.flatMap((argument) => valuesOf(file, argument));
  const commands = [
    ...call.arguments.filter((argument) => !ts.isObjectLiteralExpression(argument)),
    ...values.flatMap((value) => propertyValues(value, "cmd")),
  ];
  return (
    commands.some((command) => namesOwnFile(file, command)) &&
    values.flatMap((value) => propertyValues(value, "env")).some((environment) => givesHome(file, environment))
  );
}

export function ownHomeRestarts(source: string, fileName: string): number[] {
  const file = parse(source, fileName);
  const lines: number[] = [];
  visit(file, (node) => {
    if (ts.isCallExpression(node) && restartsWithOwnHome(file, node))
      lines.push(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  });
  return lines;
}

export function runtimeHomeWrites(source: string, fileName: string): HomeWrite[] {
  const file = parse(source, fileName);
  const aliases = environmentAliases(file);
  const writes: HomeWrite[] = [];
  const add = (node: ts.Node, form: WriteForm) =>
    writes.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, form });
  visit(file, (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const form = assignedForm(file, node.left, aliases);
      if (form) add(node, form);
    }
    if (ts.isCallExpression(node)) for (const form of callForms(file, node, aliases)) add(node, form);
  });
  return writes;
}

const fromEnter = (node: ts.ImportDeclaration) =>
  ts.isStringLiteralLike(node.moduleSpecifier) && ENTER_MODULE.test(node.moduleSpecifier.text);

const importsHelper = (file: ts.SourceFile) => file.statements.filter(ts.isImportDeclaration).some(fromEnter);

export const usesHelper = (source: string, fileName: string) => importsHelper(parse(source, fileName));

function unresolved(node: ts.Expression): ts.Expression {
  const value = unwrapped(node);
  if (ts.isAwaitExpression(value)) return unresolved(value.expression);
  const [argument] = ts.isCallExpression(value) ? value.arguments : [];
  return ts.isCallExpression(value) && PASS_THROUGH.has(value.expression.getText()) && argument
    ? unresolved(argument)
    : value;
}

function helperFolders(file: ts.SourceFile): ReadonlySet<string> {
  const folders = new Set(HELPER_PATHS);
  visit(file, (node) => {
    if (!ts.isVariableDeclaration(node) || !node.initializer) return;
    const value = unresolved(node.initializer).getText();
    if (ts.isIdentifier(node.name) && folders.has(value)) folders.add(node.name.text);
    if (ts.isObjectBindingPattern(node.name) && value === "fakeHome")
      for (const element of node.name.elements)
        if (HELPER_FIELDS.has((element.propertyName ?? element.name).getText())) folders.add(element.name.getText());
  });
  return folders;
}

export function helperUseProblems(source: string, fileName: string): string[] {
  const file = parse(source, fileName);
  if (!importsHelper(file)) return [];
  const problems: string[] = [];
  const [first] = file.statements;
  if (!first || !ts.isImportDeclaration(first) || !fromEnter(first) || first.importClause)
    problems.push('its first statement is not the bare import "./fake-home-enter", so other modules load first');
  const folders = helperFolders(file);
  visit(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText();
    const [target] = node.arguments;
    if (DELETES.has(name) && target && folders.has(target.getText()))
      problems.push(
        `line ${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} removes ${target.getText()}: only the helper removes the made-up home`,
      );
  });
  return problems;
}
