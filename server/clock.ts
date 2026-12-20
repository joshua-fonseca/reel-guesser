/**
 * The game's clock, in epoch ms. Unlike Date.now() it never jumps: WSL keeps nudging the system
 * clock (sometimes back by most of a second), but timers don't follow it, so a timer could go off
 * "before" its deadline. Use this for every game time.
 */
export const clock = (): number => Math.round(performance.timeOrigin + performance.now());

/**
 * Calls `wake` once the clock reaches `at`. If the timer goes off early it waits again, so a
 * deadline can never be missed. Returns a function that cancels it.
 */
export function wakeAt(at: number, wake: () => void, now: () => number = clock): () => void {
  let timer: NodeJS.Timeout;
  const wait = () => {
    timer = setTimeout(() => (now() >= at ? wake() : wait()), Math.max(1, at - now()));
  };
  wait();
  return () => clearTimeout(timer);
}
