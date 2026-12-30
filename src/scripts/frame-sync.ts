/** The home page moves by script on large screens, and its glass panels are painted by the background's
 *  own loop (fluid.ts). The background runs this right before it draws, so a panel and what is written
 *  on it always move in the same frame, whichever loop the browser happens to call first. */
let step: ((now: number) => void) | null = null;
export const onBeforeGlass = (fn: (now: number) => void) => { step = fn; };
export const beforeGlass = (now: number) => step?.(now);
