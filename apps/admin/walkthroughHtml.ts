// One player for the sandboxed staff dialog and its offline HTML download.
// Every script and caption is fixed. Only bounded, base64 PNGs enter the file.
export function walkthroughHtml(screens: unknown) {
  if (
    !Array.isArray(screens) ||
    screens.length !== 12 ||
    !screens.every(
      (s) =>
        typeof s === "string" &&
        s.length >= 64 &&
        s.length <= 160000 &&
        s.length % 4 === 0 &&
        /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(s),
    )
  )
    throw new Error("Invalid walkthrough captures");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>NBBH · Study Room recovery</title>
<style>
*{box-sizing:border-box}
body{background:#f5f6f0;color:#103f35;margin:0;font:16px/1.45 "Segoe UI",sans-serif}
main{max-width:1440px;margin:auto;padding:clamp(10px,1.4vw,22px)}
small{font-weight:700;letter-spacing:.06em;color:#35655b}
h1{font:600 clamp(20px,2vw,28px)/1.2 Georgia,serif;margin:4px 0 12px}
nav,footer{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button{color:inherit;background:white;font:inherit;font-weight:600;border:1px solid #a2c0b3;border-radius:9px;padding:8px 13px;cursor:pointer}
button:disabled{opacity:.5;cursor:auto}
button:hover:enabled{border-color:#075b4b}
button[aria-current=true]{background:#ffdf91;border-color:#dca843}
#play{background:#075b4b;color:white;min-width:110px}
figure{margin:12px 0;overflow:auto;border:1px solid #c7d9ce;border-radius:12px;background:white}
img{display:block;width:100%;max-height:calc(100vh - 268px);min-height:190px;object-fit:contain;cursor:zoom-in}
img.zoom{width:1366px;max-height:none;cursor:zoom-out}
input{flex:1;min-width:125px;accent-color:#075b4b;cursor:pointer}
output{font-variant-numeric:tabular-nums;font-weight:700}
p{margin:8px 0 0}
@media(max-width:680px){button{padding:8px 10px;font-size:14px}input{flex-basis:100%}nav button{flex:1 0 40%}img{min-height:0;max-height:none}}
</style>
</head>
<body>
<main>
<small>NBBH · V9.38.0 · STAFF CAPTURES · 30 DEC 2026</small>
<h1>Study Room recovery</h1>
<nav aria-label="Chapters">
<button>Guided link</button><button>Play both runs</button>
<button>CIAAW fallback</button><button>PubChem direct</button>
</nav>
<figure tabindex="0" aria-label="Screen capture. Select the image to zoom."><img id="shot" alt=""></figure>
<footer>
<button id="play">Play</button><button id="back">Back</button><button id="next">Next</button>
<input type="range" min="1" max="12" value="1" aria-label="Select captured stage">
<output></output>
<button id="zoom" aria-pressed="false">Zoom</button>
</footer>
<p id="caption" aria-live="polite"></p>
</main>
<script>
const images = ${JSON.stringify(screens)}.map(encoded => {
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], {type:'image/png'}));
});
const chapters = [0, 1, 2, 7];
const delays = [4000,4000,4500,6618,4316,4500,6000,4500,6504,2500,4500,6000];
const label = i => {
  if (i === 0) return "Open guided replay starts both recordings in a new staff tab.";
  if (i === 1) return "Play both runs starts the same sequence in the current tab.";
  const step = (i - 2) % 5;
  const captions = [
    "ताँबे का रासायनिक प्रतीक क्या है? · Five simulated failures across three sources.",
    "The teacher waits for verification and keeps the Hindi question open.",
    i < 7 ? "After 6.618 seconds, the retry reaches CIAAW after three PubChem misses."
          : "After 6.504 seconds, the retry succeeds on the first PubChem request.",
    "ताँबे का रासायनिक प्रतीक क्या है? · Cu · The verified source link appears.",
    "इसका परमाणु क्रमांक कितना है? · 29 · The cached table answers the follow-up without a new request."
  ];
  return (i < 7 ? "CIAAW" : "PubChem") + " · " + (step+1) + "/5 · " + captions[step];
};
const get = s => document.querySelector(s);
const shot = get("#shot"), slider = get("input"), play = get("#play");
const buttons = document.querySelectorAll("nav button");
const last = images.length - 1;
let index = 0, playing = false, timer;
function draw() {
  clearTimeout(timer);
  if (index === last) playing = false;
  shot.src = images[index];
  shot.alt = get("#caption").textContent = label(index);
  slider.value = index + 1;
  get("output").textContent = (index + 1) + " / " + images.length;
  get("#back").disabled = index === 0;
  get("#next").disabled = index === last;
  buttons.forEach((b, n) => b.setAttribute("aria-current",
    String(index >= chapters[n] && index < (chapters[n+1] ?? images.length))));
  play.textContent = playing ? "Pause" : index === last ? "Play again" : "Play";
  if (playing) timer = setTimeout(() => { index++; draw(); }, delays[index]);
}
function select(n) {
  playing = false;
  index = Math.min(last, Math.max(n, 0));
  draw();
}
buttons.forEach((b,n) => b.onclick = () => select(chapters[n]));
play.onclick = () => {
  if (index === last) index = 0;
  playing = !playing;
  draw();
};
get("#back").onclick = () => select(index - 1);
get("#next").onclick = () => select(index + 1);
slider.oninput = () => select(Number(slider.value) - 1);
shot.onclick = get("#zoom").onclick = () => {
  if (playing) select(index);
  get("#zoom").setAttribute("aria-pressed", String(shot.classList.toggle("zoom")));
};
document.onkeydown = e => {
  if (["INPUT","BUTTON"].includes(e.target.tagName)) return;
  if (e.key === "ArrowRight") select(index + 1);
  if (e.key === "ArrowLeft") select(index - 1);
  if (e.code === "Space") { e.preventDefault(); play.click(); }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing) select(index);
});
draw();
</script>
</body></html>`;
}
