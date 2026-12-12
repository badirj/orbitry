export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'plan_limit'
  | 'upstream_error';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  plan_limit: 402,
  upstream_error: 502,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export const badRequest = (msg: string, details?: unknown) => new AppError('bad_request', msg, details);
export const unauthorized = (msg = 'Authentication required') => new AppError('unauthorized', msg);
export const forbidden = (msg = 'Not allowed') => new AppError('forbidden', msg);
export const notFound = (what: string) => new AppError('not_found', `${what} not found`);
export const conflict = (msg: string) => new AppError('conflict', msg);
/** The workspace's plan does not include this; details.limit names what ran out. */
export const planLimit = (msg: string, details?: unknown) => new AppError('plan_limit', msg, details);
