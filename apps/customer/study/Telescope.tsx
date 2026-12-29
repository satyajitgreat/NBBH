// Original artwork for the study room.
export function Telescope() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 420 286"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id="lens" x2="1" y2="1">
          <stop stopColor="#082f41" />
          <stop offset="1" stopColor="#48a9b5" />
        </linearGradient>
        <linearGradient id="scope" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#ffd579" />
          <stop offset=".7" stopColor="#ffb342" />
          <stop offset="1" stopColor="#ef8038" />
        </linearGradient>
        <path id="glint" d="M0-10Q1-1 9 0Q1 1 0 10Q-1 1-9 0Q-1-1 0-10" />
      </defs>
      <path
        d="M43 205C-12 167 104 26 204 39S390 113 369 195 115 256 43 205Z"
        fill="#cae8da"
        opacity=".7"
      />
      <path
        d="M7 166C38 60 188-17 312 41S382 153 349 184"
        stroke="#608f80"
        strokeWidth="1.5"
        strokeDasharray="4 7"
      />
      <path
        d="M21 196C101 142 252 25 396 83"
        stroke="#83ac9c"
        strokeWidth="1.6"
        strokeDasharray="3 7"
      />
      <ellipse
        cx="216"
        cy="258"
        rx="165"
        ry="11"
        fill="#97bcac"
        opacity=".45"
      />
      <g
        transform="translate(335 61) rotate(-22)"
        stroke="#392e58"
        strokeWidth="2.4"
      >
        <circle r="35" fill="#9584ce" />
        <path
          d="M-29-18C-15-9 15-8 33-12M-33-7Q-7 6 35 2M-24 21Q-5 29 19 26"
          stroke="#d4c5ff"
          strokeWidth="4"
        />
        <path
          d="M-33-9C-82-4-69 16-2 17C70 18 79-5 34-10L35-3C61 2 28 8 0 8S-57 1-35-2Z"
          fill="#ffdda0"
        />
        <circle cx="11" cy="-18" r="3" fill="#fff4df" stroke="none" />
      </g>
      <use href="#glint" x="88" y="56" fill="#f5864d" />
      <use href="#glint" x="276" y="33" fill="#1b7664" />
      <use href="#glint" x="329" y="140" fill="#e08832" />
      <use href="#glint" x="35" y="123" fill="#478f84" />
      <circle cx="122" cy="36" r="5" fill="#ebae43" />
      <circle cx="306" cy="170" r="5" fill="#7b64c8" />
      <path
        d="m250 101 18-17m-12 23 27-6m-20 14 14 4"
        stroke="#ef9052"
        strokeWidth="3"
      />
      <g stroke="#183f3d" strokeWidth="3">
        <path
          d="M173 136 105 253h13l58-95 1 102h12l1-100 51 93h13l-61-118Z"
          fill="#24695d"
        />
        <path
          d="M175 150l-26 44m43-42 25 45"
          stroke="#9fdbc1"
          strokeWidth="4"
        />
        <g transform="rotate(-28 176 111)">
          <rect x="51" y="105" width="66" height="22" rx="5" fill="#68bba7" />
          <rect x="48" y="100" width="12" height="32" rx="4" fill="#215357" />
          <path d="M94 96 241 79v73L94 135Q81 116 94 96Z" fill="url(#scope)" />
          <path d="M108 104 208 94" stroke="#ffedb1" strokeWidth="6" />
          <path d="M114 94q-10 22 0 44l14 1q-10-23 0-46Z" fill="#f18b45" />
          <path d="M222 78c-25 7-23 68 0 75h24V78Z" fill="#30786d" />
          <ellipse cx="245" cy="115" rx="19" ry="39" fill="#80c4ad" />
          <ellipse cx="247" cy="115" rx="13" ry="31" fill="url(#lens)" />
          <path d="M246 94q-5 6-4 17" stroke="white" strokeWidth="4" />
        </g>
        <circle cx="181" cy="137" r="16" fill="#7ec7ad" />
        <circle cx="181" cy="137" r="6" fill="#ffe1a0" />
        <path
          d="M379 227H267q-14 0-14 15t14 15h112"
          fill="#fff8df"
          stroke="#20534e"
          strokeWidth="8"
        />
        <path
          d="M375 232q-5 11 0 20M279 242h70"
          stroke="#bb9973"
          strokeWidth="2"
        />
        <path
          d="M250 201h95q12 0 12 13t-12 13h-95"
          fill="#fff2d0"
          stroke="#c76249"
          strokeWidth="7"
        />
        <path d="m268 214-1 22 9-5 9 5 1-22" fill="#f49945" strokeWidth="2" />
        <path d="M128 246 47 232q8-10 5-22l80 16" fill="#fff3d5" />
        <path
          d="m39 232 86 17q14 1 16-11 1-14-11-15l-86-16"
          stroke="#7662ac"
          strokeWidth="7"
        />
      </g>
    </svg>
  );
}
