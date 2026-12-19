/** A little round-headed figure with a + beside it (happy, yeah) or a − (glum, nah). */
export function ReactFigure({ up, className = "react-fig" }: { up: boolean; className?: string }) {
  const id = up ? "react-yeah" : "react-nah";
  const [light, dark] = up ? ["#8fd14f", "#3c9a1e"] : ["#f04545", "#a8121c"];
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        {/* in figure units, so the flat − (zero height) still gets painted */}
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="96">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`} stroke={`url(#${id})`}>
        {/* body: narrow at the neck, flaring to the base */}
        <path d="M33 50 Q42 56 51 50 L61 90 Q42 96 23 90 Z" stroke="none" />
        {/* a + (yeah) or − (nah) beside the figure */}
        <path d={up ? "M62 74 H94 M78 58 V90" : "M62 74 H94"} strokeWidth="11" fill="none" />
        {/* head */}
        <circle cx="42" cy="29" r="23" stroke="none" />
      </g>
      <g fill="#fff" stroke="#fff">
        <rect x="31" y="17" width="6" height="12" rx="3" stroke="none" />
        <rect x="47" y="17" width="6" height="12" rx="3" stroke="none" />
        <path d={up ? "M31 36 Q42 46 53 36" : "M31 43 Q42 33 53 43"} strokeWidth="4.5" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}
