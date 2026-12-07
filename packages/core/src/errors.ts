export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'upstream_error';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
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
