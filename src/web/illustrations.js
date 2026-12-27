function bookArt() {
  const ink = '#183e96',
    cream = '#fffbe9';
  let lines = '';
  for (let j = 0; j < 12; j++) lines += `<path d="M0 ${j * 1.35}l64 -20" stroke-width=".55"/>`;
  const book = (
    x,
    y,
    reverse,
    dark,
  ) => `<g transform="translate(${x} ${y}) scale(${reverse ? -1 : 1} 1)">
 <path d="M0 0 L68 -22 170 1v20L102 44 0 20Z" fill="${dark ? ink : cream}" stroke-width="2"/>
 <path d="M104 25L168 4q-3 7 0 14l-64 21q-5-6 0-14" fill="${cream}" stroke-width="2"/>
 <g transform="translate(104 25)">${lines}</g><path d="M0 0l102 24-1 19L0 20Z" fill="${ink}" stroke-width="2"/>
 <path d="M9 7l4 1v9l-4-1zM18 10l43 10m10 2 17 4" stroke="${cream}" stroke-width="2"/>
 </g>`;
  let hatch = '';
  for (let j = 0; j < 19; j++)
    hatch += `<path d="M${156 + j * 1.05} 72l${j * 0.18} 39" stroke-width=".7"/>`;
  return `<svg viewBox="0 0 360 220" class="print" xmlns="http://www.w3.org/2000/svg">
 <defs><pattern id="dotgrid" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".65" fill="#5577ba"/></pattern><pattern id="shading" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 0l4 4M-1 3l2 2M3 -1l2 2" stroke="${ink}" stroke-width=".7"/></pattern></defs>
 <rect width="360" height="220" fill="#c0d7fe"/><rect width="360" height="220" fill="url(#dotgrid)"/>
 <g stroke="${ink}" stroke-linejoin="round" stroke-linecap="round" fill="${cream}">
 <path d="M43 174L212 118 327 170 166 208Z" fill="url(#shading)" stroke="none"/>
 ${book(90, 153, false, true)}${book(247, 131, true, false)}${book(78, 109, false, false)}
 <g stroke-width="3"><path d="M216 78c47-29 42 30-4 26v-9c28 3 35-31 2-7z" fill="${ink}"/>
 <path d="M149 66Q150 113 162 116q28 14 49-2 10-14 10-48Z"/>
 <ellipse cx="185" cy="66" rx="36" ry="10"/><ellipse cx="185" cy="68" rx="29" ry="6" fill="${ink}"/>
 <path d="M177 55q-10-8 2-17t2-18M190 52q-5-8 5-14t4-15" fill="none" stroke-width="2"/>
 </g>${hatch}
 <path d="M105 36q1 15 14 16-13 1-14 16-1-15-14-16 13-1 14-16M266 94q2 12 12 13-10 1-12 12-1-11-11-12 10-1 11-13" fill="${ink}" stroke-width="1"/>
 <path d="M194 155v22l10-10 9 4v-23" fill="#f25a31" stroke-width="1.5"/>
 </g></svg>`;
}
function folderC() {
  return `<svg width="43" height="38" viewBox="0 0 50 44"><path d="M3 37V7q0-3 4-3h13l6 5h17q4 0 4 4v22z" fill="#c9431d"/><rect x="9" y="11" width="34" height="21" rx="2" transform="rotate(-8 25 21)" fill="#ffceb0"/><rect x="7" y="14" width="38" height="22" rx="2" transform="rotate(6 26 23)" fill="#fff8df"/><path d="M1 17q0-2 3-2h42q4 0 3 4l-3 18q0 3-4 3H8q-4 0-4-4z" fill="#ff6630"/><path d="M10 26h13" stroke="#fff0da" stroke-width="3"/></svg>`;
}
function landscape() {
  const canvas = $('#ink'),
    ctx = canvas.getContext('2d'),
    w = 1200,
    h = 298;
  canvas.width = w * 1.5;
  canvas.height = h * 1.5;
  ctx.scale(1.5, 1.5);
  let seed = 534 + Math.max(0, books.indexOf(book)) * 133;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const path = (pts, col) => {
    ctx.beginPath();
    for (let [x, y] of pts) ctx.lineTo(x, y);
    ctx.fillStyle = col;
    ctx.fill();
  };
  const dot = (x, y, r, c) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  };
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#e5ddca');
  sky.addColorStop(0.65, '#f7f0df');
  sky.addColorStop(1, '#e2dccb');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  dot(828, 87, 45, '#bd5130');
  function pine(x, y, s, c) {
    path(
      [
        [x - s * 0.03, y],
        [x, y - s],
        [x + s * 0.035, y],
      ],
      c,
    );
    for (let j = 0; j < 18; j++) {
      let a = s * (0.055 + j * 0.043),
        width = (0.6 + rand()) * a * 0.24,
        dx = j % 2 ? 1 : -1;
      let yp = y - s + a;
      path(
        [
          [x, yp - 1.2],
          [x + width * dx, yp + width * 0.35],
          [x, yp + width * 0.2 + 2],
        ],
        c,
      );
    }
  }
  function ridge(pts, col, pines = 0, fade = 0) {
    let arr = [],
      a = 0,
      v = 0;
    for (let x = 0; x <= w; x++) {
      if (x > pts[a + 1][0]) a++;
      let [u, m] = pts[a],
        [z, n] = pts[a + 1];
      v = 0.95 * v + (rand() - 0.5) * 3.1;
      let y = m + ((x - u) * (n - m)) / (z - u) + Math.sin(x / 12) * 3 + Math.sin(x / 32) * 4 + v;
      arr.push([x, y]);
      if (pines && rand() < 0.24) pine(x, y + 3, pines * (0.25 + rand() * 0.9) * (1 - y / 365), col);
    }
    path([...arr, [w, h], [0, h]], col);
    for (let [x, y] of arr) {
      for (let j = 0; j < 6; j++) dot(x + j * 2, y + rand() * j * 7, rand() * 2, '#ece4d514');
    }
    if (fade) {
      let fog = ctx.createLinearGradient(0, fade, 0, fade + 100);
      fog.addColorStop(0, '#f6eedb00');
      fog.addColorStop(1, '#f6eedb');
      ctx.fillStyle = fog;
      ctx.fillRect(0, fade, w, h - fade);
    }
  }
  ridge(
    [
      [0, 40],
      [120, 88],
      [238, 48],
      [340, 115],
      [479, 70],
      [607, 134],
      [700, 105],
      [906, 169],
      [1110, 45],
      [1200, 82],
    ],
    '#b8b7a8',
    0,
    66,
  );
  ridge(
    [
      [0, 12],
      [100, 100],
      [180, 75],
      [373, 159],
      [495, 120],
      [622, 173],
      [749, 157],
      [877, 128],
      [918, 147],
      [1200, 38],
    ],
    '#959d92',
    0,
    110,
  );
  ridge(
    [
      [0, 80],
      [172, 158],
      [308, 113],
      [540, 199],
      [684, 231],
      [950, 163],
      [1078, 122],
      [1200, 85],
    ],
    '#677d76',
    12,
    147,
  );
  ridge(
    [
      [0, 80],
      [150, 141],
      [216, 130],
      [330, 188],
      [490, 232],
      [633, 249],
      [844, 219],
      [1101, 98],
      [1200, 92],
    ],
    '#3e5650',
    23,
    180,
  );
  ctx.fillStyle = '#e6e1d2';
  ctx.fillRect(0, 221, w, 90);
  for (let j = 0; j < 800; j++) {
    ctx.fillStyle = rand() > 0.5 ? '#a4b1a754' : '#fff9ee87';
    ctx.fillRect(rand() * w, 223 + rand() * 80, rand() * 65, rand() * 1.7);
  }
  function shore(left) {
    if (!left) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    let width = left ? 525 : 360;
    for (let x = 0; x <= width; x++) {
      let y = 258 - (1 - x / width) * (left ? 72 : 100) + Math.sin(x / 40) * 5 + rand() * 4;
      let c = left ? '#213c3b' : '#2e4542';
      if (rand() < 0.17) pine(x, y + 6, rand() * (1 - x / width) * 105 + 6, c);
      ctx.fillStyle = c;
      ctx.fillRect(x, y, 1.3, Math.max(0, 259 - y + (1 - x / width) * 38));
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = '#2b484154';
        ctx.fillRect(x + rand() * 40, 260 + rand() * 40, rand() * 28, 0.7);
      }
    }
    ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
  }
  shore(true);
  shore(false);
  path(
    [
      [676, 252],
      [686, 258],
      [717, 258],
      [727, 252],
      [711, 254],
    ],
    '#192a29',
  );
  path(
    [
      [696, 254],
      [696, 240],
      [702, 251],
      [705, 254],
    ],
    '#343b36',
  );
  dot(697, 240, 2.7, '#463d30');
  ctx.strokeStyle = '#354039';
  ctx.lineWidth = 1.6;
  for (let k = 0; k < 7; k++) {
    let x = 502 + rand() * 196,
      y = 31 + rand() * 61,
      s = 3 + rand() * 5;
    ctx.beginPath();
    ctx.moveTo(x - s, y - 2);
    ctx.quadraticCurveTo(x - 1, y - 2, x, y + 2);
    ctx.quadraticCurveTo(x + 1, y - 1, x + s, y - 4);
    ctx.stroke();
  }
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let j = 0; j < image.data.length; j += 4) {
    let r = (rand() - 0.5) * 24;
    for (let k = 0; k < 3; k++) image.data[j + k] += r;
  }
  ctx.putImageData(image, 0, 0);
}
