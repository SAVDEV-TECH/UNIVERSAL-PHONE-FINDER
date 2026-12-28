import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'validation_error',
      message: 'Request payload failed validation',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err) {
    res.status(400).json({ error: 'invalid_json', message: 'Malformed JSON body' });
    return;
  }

  console.error('[api] unhandled error:', err instanceof Error ? err.message : 'unknown');
  res.status(500).json({ error: 'internal_error', message: 'Unexpected server error' });
}
