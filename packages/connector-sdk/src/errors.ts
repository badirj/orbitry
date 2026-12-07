export class ConnectorError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}

export class ConnectorAuthError extends ConnectorError {
  constructor(message = 'Webhook authentication failed') {
    super(message, 401);
    this.name = 'ConnectorAuthError';
  }
}
