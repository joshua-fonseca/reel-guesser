import { afterEach, expect, it, vi } from "vitest";
import { clock, wakeAt } from "../server/clock.ts";

afterEach(() => void vi.useRealTimers());

it("still wakes when the clock has slipped back and the timer goes off early", () => {
  vi.useFakeTimers();
  const start = Date.now();
  let slip = 0;
  const wake = vi.fn();
  wakeAt(start + 5000, wake, () => Date.now() - slip);
  slip = 900; // the system clock gets set back while waiting
  vi.advanceTimersByTime(5000);
  expect(wake).not.toHaveBeenCalled(); // only 4.1s by the clock
  vi.advanceTimersByTime(900);
  expect(wake).toHaveBeenCalledTimes(1);
});

it("can be cancelled", () => {
  vi.useFakeTimers();
  const wake = vi.fn();
  wakeAt(Date.now() + 100, wake, Date.now)();
  vi.advanceTimersByTime(1000);
  expect(wake).not.toHaveBeenCalled();
});

it("the clock ignores changes to the system time", () => {
  const before = clock();
  const spy = vi.spyOn(Date, "now").mockReturnValue(0);
  expect(clock()).toBeGreaterThanOrEqual(before);
  spy.mockRestore();
});
