import type { IncomingMessage, ServerResponse } from 'node:http';

/** Handles /api/cad/status and /api/cad/convert; returns true when it took the request. */
export function handleCadApi(req: IncomingMessage, res: ServerResponse): boolean;
