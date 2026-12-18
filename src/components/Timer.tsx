import { useCountdown } from "../lib/game.ts";

export function TimerBar({ deadline, offset, label }: { deadline: number | null; offset: number; label?: string }) {
  const { left, frac } = useCountdown(deadline, offset);
  return (
    <div className="timer">
      <div className="timer-row">
        <span>{label}</span>
        <span className={`timer-num ${left <= 5 ? "urgent" : ""}`}>{left}s</span>
      </div>
      <div className="timer-track">
        <div className="timer-fill" style={{ transform: `scaleX(${frac})` }} />
      </div>
    </div>
  );
}
