declare module "node:sqlite" {
  export type SqlValue = string | number | bigint | null | Uint8Array;

  export class StatementSync {
    all(...params: SqlValue[]): Array<Record<string, SqlValue>>;
    get(...params: SqlValue[]): Record<string, SqlValue> | undefined;
    iterate(...params: SqlValue[]): IterableIterator<Record<string, SqlValue>>;
    run(...params: SqlValue[]): { changes: number | bigint };
  }

  export class DatabaseSync {
    constructor(path: string, options?: { readOnly?: boolean });
    prepare(sql: string): StatementSync;
    exec(sql: string): void;
    close(): void;
  }
}
