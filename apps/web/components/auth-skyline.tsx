import { useId } from 'react';

// Decorative architectural elevation. All gradients are scoped to this dialog.
export default function AuthSkyline({
  className,
}: {
  className: string | undefined;
}) {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={className}
      viewBox="0 0 420 340"
      fill="none"
      preserveAspectRatio="xMidYMax meet"
    >
      <defs>
        <linearGradient id={id + 'front'} x2=".28" y2="1">
          <stop stopColor="#5182ab" stopOpacity=".84" />
          <stop offset="1" stopColor="#162f51" stopOpacity=".92" />
        </linearGradient>
        <linearGradient id={id + 'side'} x2=".85" y2=".6">
          <stop stopColor="#19395e" />
          <stop offset="1" stopColor="#0d203c" />
        </linearGradient>
      </defs>
      <circle
        cx="296"
        cy="135"
        r="104"
        stroke="#e9c989"
        strokeOpacity=".64"
        strokeWidth=".8"
      />
      <circle
        cx="296"
        cy="135"
        r="115"
        stroke="#e9c989"
        strokeOpacity=".24"
        strokeDasharray="1 5"
      />
      <path
        d="M0 254 52 227 91 241 212 155 319 204 420 127V340H0Z"
        fill="#446a91"
        opacity=".28"
      />
      <path
        d="M0 292 57 259 108 280 169 239 223 275 361 195 420 217V340H0Z"
        fill="#0e2342"
        opacity=".65"
      />
      {[
        { x: 110, y: 120, w: 108, h: 43, side: 52, rows: 11 },
        { x: 271, y: 48, w: 108, h: 51, side: 78, rows: 15 },
        { x: 367, y: 184, w: 97, h: 41, side: 57, rows: 8 },
        { x: 162, y: 216, w: 135, h: 39, side: 99, rows: 7 },
      ].map(({ x, y, w, h, side, rows }) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <path
            d={`M0 0 L${side} ${h * 0.7} V340 H0Z`}
            fill={`url(#${id}side)`}
          />
          <path d={`M0 0 L${-w} ${h} V340 H0Z`} fill={`url(#${id}front)`} />
          {Array.from({ length: 8 }, (_, i) => (i + 1) / 8).map((t) => (
            <path
              key={t}
              d={`M${-w * t} ${h * t} V340 M${side * t} ${h * t * 0.7} V340`}
              stroke="#b6dafe"
              strokeOpacity=".33"
              strokeWidth=".8"
            />
          ))}
          {Array.from({ length: rows }, (_, i) => i + 1).map((i) => {
            const level = i * 22;
            const fall = h * (1 - level / (420 - y));
            return (
              <g key={i}>
                <path
                  d={`M${-w} ${level + fall} L0 ${level} l${side} ${fall * 0.7}`}
                  stroke="#acd4f5"
                  strokeWidth=".85"
                  strokeOpacity=".56"
                />
                <path
                  d={`M${-w} ${level + fall + 3} L0 ${level + 3} l${side} ${fall * 0.7}`}
                  stroke="#0f2744"
                  strokeWidth="2"
                  strokeOpacity=".7"
                />
                {(x + i) % 4 === 1 && (
                  <path
                    d={`M${-w * 0.74} ${level + fall * 0.74 - 5} l${w * 0.22} ${-fall * 0.22}`}
                    stroke="#f1ca85"
                    strokeOpacity=".8"
                    strokeWidth="2"
                  />
                )}
              </g>
            );
          })}
          <path
            d={`M${-w} ${h} 0 0 ${side} ${h * 0.7} M0 0V340`}
            stroke="#e9ca8d"
            strokeWidth="1.25"
          />
        </g>
      ))}
    </svg>
  );
}
