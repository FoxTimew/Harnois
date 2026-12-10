export class ServiceError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 400,
    public readonly details?: Record<string, number>,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "ServiceError";
  }
}
