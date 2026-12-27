/** A problem with a diagram's source, with the line it is on when known. */
export class DiagramError extends Error {
  readonly line: number | undefined;

  constructor(message: string, line?: number, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DiagramError';
    this.line = line;
  }
}

/** The message for the error line under the preview: "Line 3: …" when the line is known. */
export function errorText(error: unknown): string {
  if (error instanceof DiagramError && error.line !== undefined) {
    return `Line ${error.line}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
