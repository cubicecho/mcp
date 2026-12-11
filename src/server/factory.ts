import type {
  Implementation,
  JSONObject,
  McpRequestContext,
  McpServerFactory,
  RegisteredTool,
  ServerCapabilities,
  ServerContext,
} from '@modelcontextprotocol/server';
import { McpServer } from '@modelcontextprotocol/server';
import { assertInstallable, type McpExtension, type ToolMiddleware, type ToolResult } from '../extensions/contract.ts';
import { currentNodeRequest, type NodeRequest } from '../http/handler.ts';
import { projectToolCalls } from './call-projection.ts';

/** What `register` is told about the instance it fills. */
export interface HostRequestContext extends McpRequestContext {
  /** The Node request, with what the framework attached, when the HTTP handler's Node face is serving. */
  nodeRequest?: NodeRequest;
  /**
   * The 2025-era session the instance serves, when the HTTP handler runs with `legacy: 'sessions'`. `register`
   * then runs once per session, not once per request, and the same id reaches handlers as `ctx.sessionId`.
   */
  session?: { id: string };
}

/** What `createMcpServer` builds each instance from. */
export interface McpServerOptions {
  /** The server's name, as clients show it. */
  name: string;
  /** The server's version, usually the app's package.json version. */
  version: string;
  /** A display title. */
  title?: string;
  /** Orientation for the model: what the server is for and how its tools fit together. */
  instructions?: string;
  /** Capabilities beyond those the registrations imply. Extensions advertise themselves; don't list them here. */
  capabilities?: ServerCapabilities;
  /** Extensions, in install order. The first one's tool middleware runs outermost. */
  extensions?: readonly McpExtension[];
  /**
   * Registers the app's tools, resources and prompts on a fresh instance. Called once per HTTP request,
   * once per 2025-era session under `legacy: 'sessions'`, or once per stdio connection, so keep anything
   * expensive (a schema, a catalog) outside it.
   *
   * @param server - The instance to register on.
   * @param request - The era it will serve, `authInfo` when the HTTP caller passed one, and the Node request.
   */
  register(server: McpServer, request: HostRequestContext): void | Promise<void>;
}

/** The parameters of a tool callback: the parsed arguments and the context, or only the context. */
type ToolCallbackParams = [unknown, ServerContext] | [ServerContext];

/** An `McpServer` that runs installed tool middleware around every tool it registers. */
class HostMcpServer extends McpServer {
  readonly #toolMiddleware: ToolMiddleware[] = [];

  /**
   * Adds a middleware around every tool registered from now on.
   *
   * @param middleware - The middleware; the first added runs outermost.
   */
  wrapTool(middleware: ToolMiddleware): void {
    this.#toolMiddleware.push(middleware);
  }

  // Typed loosely on purpose: TypeScript can't implement the SDK's overloads exactly, so the field's type keeps
  // callers checked while the arguments pass through unchanged.
  override registerTool: McpServer['registerTool'] = (
    name: string,
    config: object,
    callback: (...params: never[]) => ToolResult | Promise<ToolResult>,
  ): RegisteredTool => {
    const middleware = this.#toolMiddleware;
    const wrapped = async (...params: ToolCallbackParams): Promise<ToolResult> => {
      const hasArgs = params.length === 2;
      const [args, ctx] = hasArgs ? params : [undefined, params[0]];
      const runFrom = async (index: number): Promise<ToolResult> => {
        const current = middleware[index];
        if (current === undefined) {
          return Reflect.apply(callback, undefined, params);
        }
        return current({ name, args, ctx }, () => runFrom(index + 1));
      };
      return runFrom(0);
    };
    return super.registerTool(name, config, wrapped);
  };
}

/**
 * Installs extensions on a fresh server: runs each `setup`, then advertises them all.
 *
 * @param server - The server, before the app registers anything.
 * @param extensions - The extensions, in install order.
 * @throws If an extension requires one that isn't installed.
 */
function install(server: HostMcpServer, extensions: readonly McpExtension[]): void {
  const advertised: Record<string, JSONObject> = {};
  const required: { by: string; id: string }[] = [];
  const setRequestHandler = server.server.setRequestHandler.bind(server.server);
  for (const extension of extensions) {
    advertised[extension.id] = {};
    extension.setup({
      capability: (settings) => {
        advertised[extension.id] = settings;
      },
      require: (id) => {
        required.push({ by: extension.id, id });
      },
      setRequestHandler,
      wrapTool: (middleware) => server.wrapTool(middleware),
      mcp: server,
    });
  }
  const missing = required.find(({ id }) => {
    const isInstalled = Object.hasOwn(advertised, id);
    return isInstalled === false;
  });
  if (missing !== undefined) {
    throw new Error(
      `Extension "${missing.by}" needs "${missing.id}", which this server doesn't install. Add it to \`extensions\`.`,
    );
  }
  const hasExtensions = extensions.length > 0;
  if (hasExtensions) {
    server.server.registerCapabilities({ extensions: advertised });
  }
}

/**
 * Describes an MCP server once, as the factory both HTTP and stdio serving build instances from.
 * Extensions are checked here, so a bad set fails at boot rather than on the first request.
 *
 * @param options - The server's identity, extensions and registrations.
 * @returns A factory for `createMcpHttpHandler` or `serveStdio`.
 * @throws If the extensions can't be installed together.
 */
export function createMcpServer(options: McpServerOptions): McpServerFactory {
  const { name, version, title, instructions, capabilities, extensions = [], register } = options;
  assertInstallable(extensions, Object.keys(capabilities?.extensions ?? {}));
  const info: Implementation = title === undefined ? { name, version } : { name, version, title };
  const build = (): HostMcpServer => {
    const server = new HostMcpServer(info, { capabilities, instructions });
    projectToolCalls(server.server);
    install(server, extensions);
    return server;
  };
  // One throwaway instance now, so an unmet `require` fails at boot, not on the first request.
  build();
  return async (request) => {
    const server = build();
    await register(server, { ...request, nodeRequest: currentNodeRequest() });
    return server;
  };
}
