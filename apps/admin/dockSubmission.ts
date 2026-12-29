import type { Operation } from "../../packages/api-client";

export type Submit = (
  op: Operation,
  id: string,
  version: number | undefined,
  body: unknown,
  done?: () => void,
) => void;
