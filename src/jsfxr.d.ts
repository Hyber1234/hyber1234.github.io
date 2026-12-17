declare module 'jsfxr' {
  export const sfxr: {
    toWebAudio(params: Record<string, number | boolean>, ctx: AudioContext): AudioBufferSourceNode | undefined;
  };
}
