export type ToolHandler = (input: Record<string, unknown>) => Promise<unknown>;

export class ToolRegistry {
  private handlers = new Map<string, ToolHandler>();

  register(name: string, handler: ToolHandler) {
    if (this.handlers.has(name)) throw new Error(`Tool already registered: ${name}`);
    this.handlers.set(name, handler);
  }

  async invoke(name: string, input: Record<string, unknown>) {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`Unknown tool: ${name}`);
    return handler(input);
  }
}
