export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `${what} tidak ditemukan`);
export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'bad_request', message, details);
export const conflict = (message: string) => new AppError(409, 'conflict', message);
export const unauthorized = () => new AppError(401, 'unauthorized', 'Silakan login dulu');
