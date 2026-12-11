// the two Node calls the build-time image-size reader uses (src/lib/imgsize.ts)
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
}
