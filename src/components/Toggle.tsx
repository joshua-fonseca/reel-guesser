/** An on/off switch: a flat pill with a sliding knob, in the theme's colours. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="toggle">
      <button type="button" role="switch" aria-checked={on} className={`toggle-track ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
        <span className="toggle-knob" />
      </button>
      <span>{label}</span>
    </label>
  );
}
