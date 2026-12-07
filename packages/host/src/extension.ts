import type {
  CallToolResult,
  InputRequiredResult,
  JSONObject,
  McpServer,
  ServerContext,
} from '@modelcontextprotocol/server';

/** What a tool callback answers: a result, or (2026-07-28) a request for input the client fills and retries with. */
export type ToolResult = CallToolResult | InputRequiredResult;

/** One `tools/call` as a tool middleware sees it. */
export interface ToolCall {
  /** The tool's registered name. */
  readonly name: string;
  /** The arguments after the tool's input schema parsed them; `undefined` for a tool without one. */
  readonly args: unknown;
  /** The SDK's per-request context: the era, the request envelope, `authInfo`, the abort signal. */
  readonly ctx: ServerContext;
}

/**
 * Runs around every tool callback. It may answer without calling `next`, change the result, or throw.
 *
 * @param call - The call being made.
 * @param next - Runs the next middleware, then the tool itself.
 * @returns The result the client receives.
 */
export type ToolMiddleware = (call: ToolCall, next: () => Promise<ToolResult>) => Promise<ToolResult>;

/**
 * What an extension's `setup` is given. Shaped like the SDK's upcoming `ServerExtension` context, so
 * an extension written against it moves to the SDK's own unchanged once that ships.
 */
export interface ExtensionContext {
  /**
   * Sets what the server advertises under `capabilities.extensions[id]`. Without a call it advertises `{}`.
   *
   * @param settings - The extension's settings, as JSON.
   */
  capability(settings: JSONObject): void;
  /**
   * Declares that this extension needs another one installed on the same server.
   *
   * @param extensionId - The other extension's id.
   */
  require(extensionId: string): void;
  /** Registers the handler for a custom request method; the SDK's own `setRequestHandler`. */
  readonly setRequestHandler: McpServer['server']['setRequestHandler'];
  /**
   * Adds a middleware around every tool callback, including tools registered after this call by the
   * app or by a later extension. The first installed runs outermost.
   *
   * @param middleware - The middleware.
   */
  wrapTool(middleware: ToolMiddleware): void;
  /** The server, for `registerTool`, `registerResource` and `registerPrompt`. */
  readonly mcp: McpServer;
}

/**
 * Protocol behaviour outside the core spec, as one value a server installs: a spec extension such as
 * `io.modelcontextprotocol/tasks`, or a cubicecho one such as `com.cubicecho/<name>`.
 */
export interface McpExtension {
  /** The extension's id: a reverse-DNS prefix, a slash, and a name. */
  readonly id: string;
  /**
   * Runs once on every server instance, before the app registers its tools. Declarations first
   * (`capability`, `require`), then handlers, middleware and registrations.
   *
   * @param ctx - What the extension may do to the server.
   */
  setup(ctx: ExtensionContext): void;
}

/** A usable extension id: a lowercase reverse-DNS prefix, a slash, and a name, like `com.cubicecho/session`. */
const EXTENSION_ID = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+\/[A-Za-z0-9][\w.-]*$/;

/**
 * Refuses a set of extensions that can't be installed together: a malformed or repeated id, or an id
 * the server's own capabilities already claim.
 *
 * @param extensions - The extensions, in install order.
 * @param claimed - Ids already present in the server's `capabilities.extensions`.
 * @throws If they can't be installed together, naming the first problem found.
 */
export function assertInstallable(extensions: readonly McpExtension[], claimed: readonly string[]): void {
  const seen = new Set<string>();
  for (const { id } of extensions) {
    const isMalformed = EXTENSION_ID.test(id) === false;
    if (isMalformed) {
      throw new Error(`Extension id "${id}" needs a reverse-DNS prefix and a name, like "com.cubicecho/${id}".`);
    }
    if (seen.has(id)) {
      throw new Error(`Extension "${id}" is installed twice. Remove one of them from \`extensions\`.`);
    }
    if (claimed.includes(id)) {
      throw new Error(`Extension "${id}" is also in capabilities.extensions. Set its settings with ctx.capability.`);
    }
    seen.add(id);
  }
}
