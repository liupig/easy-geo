import { useId } from 'react'

export function DriveArtwork() {
  const key = useId()
  return (
    <svg className="bd-art" viewBox="0 0 144 110" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={key + 'f'} x1="0" y1="0" x2=".9" y2="1">
          <stop stopColor="#59b6ff" />
          <stop offset="1" stopColor="#086af0" />
        </linearGradient>
        <linearGradient id={key + 'v'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#b4a4ff" />
          <stop offset="1" stopColor="#7062ef" />
        </linearGradient>
      </defs>
      <ellipse cx="72" cy="97" rx="54" ry="6" fill="#d5e8ff" />
      <path
        d="M20 38Q20 30 28 30H57L68 40H113Q121 40 121 48L117 85Q117 93 109 93H34Q26 93 26 85Z"
        fill="#195fd0"
      />
      <g transform="rotate(-13 53 42)">
        <rect
          x="31"
          y="15"
          width="49"
          height="50"
          rx="7"
          fill="white"
          stroke="#c6dfff"
          strokeWidth="2"
        />
        <rect x="36" y="20" width="39" height="38" rx="4" fill="#b2e4ff" />
        <circle cx="46" cy="30" r="5" fill="#fff3b6" />
        <path d="M36 52L49 39L57 46L67 34L75 43V58H36Z" fill="#37baa0" />
      </g>
      <g transform="rotate(12 91 35)">
        <rect
          x="70"
          y="11"
          width="44"
          height="48"
          rx="8"
          fill="white"
          stroke="#d6ddff"
          strokeWidth="2"
        />
        <rect x="74" y="15" width="36" height="40" rx="5" fill={'url(#' + key + 'v)'} />
        <path
          d="M87 26L101 34L87 42Z"
          fill="white"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </g>
      <path
        d="M22 54Q21 46 30 46H64L73 52H119Q126 52 124 60L119 89Q118 96 110 96H35Q27 96 26 89Z"
        fill={'url(#' + key + 'f)'}
        stroke="#5dabff"
      />
      <path d="M60 83a8 8 0 0 1-1-16a12 12 0 0 1 23-1a8.5 8.5 0 0 1 1 17Z" fill="white" />
      <path
        d="m66 75 6-6 6 6m-6-5v13"
        fill="none"
        stroke="#258af8"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m15 14 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm112 12 1.5 4.5L133 32l-4.5 1.5L127 38l-1.5-4.5L121 32l4.5-1.5Z"
        fill="#62adff"
      />
    </svg>
  )
}
