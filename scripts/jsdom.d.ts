/** jsdom ships no types. This declares only what the brand asset check reads of a parsed page. */
declare module "jsdom" {
  export interface ParsedNode {
    readonly nodeType: number;
    /** Of an element. */
    readonly localName?: string;
    readonly nodeValue: string | null;
    readonly childNodes: ArrayLike<ParsedNode>;
    /** Of an element. */
    readonly attributes?: ArrayLike<{ readonly name: string; readonly value: string }>;
    readonly outerHTML?: string;
    /** Of a `template` element. */
    readonly content?: ParsedNode;
  }

  export class JSDOM {
    constructor(html: string);
    readonly window: { readonly document: ParsedNode; close(): void };
  }
}
