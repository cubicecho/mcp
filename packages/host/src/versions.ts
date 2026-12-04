import { SUPPORTED_PROTOCOL_VERSIONS as SDK_LEGACY_VERSIONS } from '@modelcontextprotocol/server';
import { MODERN_PROTOCOL_VERSION } from './consts.ts';

/** The 2025-era (and older) revisions the SDK serves through the `initialize` handshake, newest first. */
export const LEGACY_PROTOCOL_VERSIONS: readonly string[] = Object.freeze([...SDK_LEGACY_VERSIONS]);

/**
 * Every revision a server built here answers, newest first. Put this on a server card's
 * `supportedProtocolVersions`, never a list of dates.
 */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = Object.freeze([
  MODERN_PROTOCOL_VERSION,
  ...SDK_LEGACY_VERSIONS,
]);

export { MODERN_PROTOCOL_VERSION };
