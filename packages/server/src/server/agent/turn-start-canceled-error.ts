/** The prompt was canceled before a native turn was dispatched. */
export class TurnStartCanceledError extends Error {
  constructor() {
    super("Turn start canceled");
    this.name = "TurnStartCanceledError";
  }
}
