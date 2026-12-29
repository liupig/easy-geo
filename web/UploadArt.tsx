/** The landscape stretches with the drop zone, while the cloud keeps its proportions. */
export function UploadArt() {
  return (
    <>
      <svg className="upload-sky" aria-hidden="true" viewBox="0 0 520 200" preserveAspectRatio="none">
        <defs>
          <linearGradient id="horizon">
            <stop stopColor="#91caff" />
            <stop offset=".46" stopColor="#f5fbff" />
            <stop offset="1" stopColor="#afbaff" />
          </linearGradient>
          <linearGradient id="mist" x2="0" y2="1">
            <stop stopColor="#fff" stopOpacity=".9" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 82C122 96 179 256 520 94V200H0Z" fill="url(#horizon)" opacity=".45" />
        <path d="M0 129C175 223 327 195 520 61V200H0Z" fill="url(#horizon)" opacity=".38" />
        <path d="M0 96C143 97 259 280 520 101V200H0Z" fill="url(#mist)" />
        <path d="M0 157C206 258 328 94 520 128V200H0Z" fill="url(#mist)" opacity=".8" />
      </svg>
      <svg className="upload-cloud" aria-hidden="true" viewBox="0 0 100 74">
        <defs>
          <linearGradient id="cloud-blue" x1=".3" y1="0" x2=".6" y2="1">
            <stop stopColor="#83d9ff" />
            <stop offset=".52" stopColor="#399fff" />
            <stop offset="1" stopColor="#1469eb" />
          </linearGradient>
          <radialGradient id="cloud-light" cx=".33" cy=".12" r=".9">
            <stop stopColor="#fff" stopOpacity=".35" />
            <stop offset=".65" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <path id="cloud-shape" d="M24 65a20 20 0 0 1-2-40 28 28 0 0 1 54 2 19 19 0 1 1 0 38Z" />
        </defs>
        <use href="#cloud-shape" fill="url(#cloud-blue)" />
        <use href="#cloud-shape" fill="url(#cloud-light)" />
        <path
          d="M50 52V26m-11 11 11-11 11 11"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="5.5"
        />
      </svg>
    </>
  )
}
