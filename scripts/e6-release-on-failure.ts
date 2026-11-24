export interface Closable {
  close: () => Promise<void>;
}

export async function closeQuietly(resource: Closable | null): Promise<void> {
  try {
    await resource?.close();
  } catch {}
}

/** Runs a step that follows the start of a listener; when the step throws, the listener is closed before the error goes on. */
export async function runOrClose<Value>(resource: Closable, step: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await step();
  } catch (error) {
    await closeQuietly(resource);
    throw error;
  }
}
