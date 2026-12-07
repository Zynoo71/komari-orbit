declare module "archiver" {
  import type { Writable } from "node:stream";
  interface ArchiverInstance {
    pipe(dest: Writable): void;
    file(src: string, data: { name: string }): void;
    directory(dirpath: string, destpath: string | false): void;
    finalize(): Promise<void>;
    pointer(): number;
    on(event: "error", listener: (err: Error) => void): void;
  }
  export default function archiver(
    format: "zip" | "tar",
    options?: { zlib?: { level?: number } }
  ): ArchiverInstance;
}
