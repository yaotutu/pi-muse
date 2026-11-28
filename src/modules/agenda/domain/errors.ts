/** 日程域错误：调用方据此区分客户端输入问题与资源缺失。 */
export type AgendaErrorCode = "INVALID_INPUT" | "NOT_FOUND";

export class AgendaError extends Error {
  readonly code: AgendaErrorCode;

  constructor(code: AgendaErrorCode, message: string) {
    super(message);
    this.name = "AgendaError";
    this.code = code;
  }
}
