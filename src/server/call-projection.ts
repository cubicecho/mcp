import type { CallToolResult, ListToolsResult, McpServer } from '@modelcontextprotocol/server';
import { isInputRequiredResult } from '@modelcontextprotocol/server';

/** The low-level server an `McpServer` instance answers through. */
type Server = McpServer['server'];

/** A tool's `outputSchema`, as a `tools/list` handler advertised it. */
type OutputSchema = NonNullable<ListToolsResult['tools'][number]['outputSchema']>;

/**
 * Makes an instance project every `tools/call` result through its wire codec, as `registerTool` already does, so a
 * low-level `tools/call` handler (a proxy's) answers a 2025-era client in the shape its listing promised.
 *
 * @remarks
 * The SDK's 2025 codec wraps a non-object `outputSchema` as `{ result }` in every `tools/list` answer on its own, but
 * wraps `structuredContent` only inside `projectCallToolResult`, which a low-level handler has to call itself. This
 * calls it for the handler: the schemas come from what this instance's `tools/list` handler answered, by tool name.
 * Under stateless serving the instance that answers a call never saw the listing, so the projection runs without a
 * schema: a non-object value is still wrapped, and only an object value under a non-object schema (invalid anyway) is
 * missed.
 *
 * A result the handler projected itself, or `registerTool`'s handler did, is passed through untouched: projecting it
 * again would wrap `{ result }` in another `{ result }` where the schema's root is not an object. So is an
 * input-required result.
 *
 * @param server - The instance's low-level server, before anything sets a handler on it.
 */
export function projectToolCalls(server: Server): void {
  const schemas = new Map<string, OutputSchema>();
  const projected = new WeakSet<object>();
  const project = server.projectCallToolResult.bind(server);
  server.projectCallToolResult = (result, advertisedOutputSchema) => {
    const answer = project(result, advertisedOutputSchema);
    projected.add(answer);
    return answer;
  };
  const setRequestHandler = server.setRequestHandler.bind(server) as (...params: unknown[]) => void;
  // Typed loosely on purpose, as `HostMcpServer.registerTool` is: the arguments pass through unchanged.
  server.setRequestHandler = ((method: string, ...rest: unknown[]) => {
    const [handler] = rest;
    const isSpecHandler = rest.length === 1 && typeof handler === 'function';
    if (isSpecHandler && method === 'tools/list') {
      const list = handler as (...params: unknown[]) => Promise<ListToolsResult> | ListToolsResult;
      return setRequestHandler(method, async (...params: unknown[]) => {
        const answer = await list(...params);
        for (const tool of answer.tools) {
          if (tool.outputSchema === undefined) {
            schemas.delete(tool.name);
          } else {
            schemas.set(tool.name, tool.outputSchema);
          }
        }
        return answer;
      });
    }
    if (isSpecHandler && method === 'tools/call') {
      const call = handler as (request: { params: { name: string } }, ...params: unknown[]) => unknown;
      return setRequestHandler(method, async (request: { params: { name: string } }, ...params: unknown[]) => {
        const answer = await call(request, ...params);
        const isPassedThrough =
          isInputRequiredResult(answer) || (typeof answer === 'object' && answer !== null && projected.has(answer));
        if (isPassedThrough) {
          return answer;
        }
        return server.projectCallToolResult(answer as CallToolResult, schemas.get(request.params.name));
      });
    }
    return setRequestHandler(method, ...rest);
  }) as Server['setRequestHandler'];
}
