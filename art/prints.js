// Cusp / four colour studies. Coordinates are in 900 x 1060 print space.
let c,
  seed = 3907
const pi = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  W = 900,
  H = 1060
function rand(a = 1, b) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  let v = seed / 4294967296
  return b == null ? a * v : a + v * (b - a)
}
const pick = (xs) => xs[Math.floor(rand(xs.length))]
function draw(fill, stroke, width = 1) {
  if (fill) {
    c.fillStyle = fill
    c.fill()
  }
  if (stroke) {
    c.lineWidth = width
    c.strokeStyle = stroke
    c.stroke()
  }
}
function rect(x, y, w, h, col) {
  c.fillStyle = col
  c.fillRect(x, y, w, h)
}
function oval(x, y, w, h, col, a = 0, s = null, sw = 1) {
  c.beginPath()
  c.ellipse(x, y, w, h, a, 0, 2 * pi)
  draw(col, s, sw)
}
function path(d, f, s, w) {
  const p = new Path2D(d)
  if (f) {
    c.fillStyle = f
    c.fill(p)
  }
  if (s) {
    c.strokeStyle = s
    c.lineWidth = w
    c.stroke(p)
  }
}
function line(x, y, u, v, s, w = 1) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(u, v)
  draw(null, s, w)
}
function poly(pts, col, s, w) {
  c.beginPath()
  for (let j = 0; j < pts.length; j += 2) c.lineTo(pts[j], pts[j + 1])
  if (col) c.closePath()
  draw(col, s, w)
}
function grad(coords, values) {
  const g = c.createLinearGradient(...coords)
  values.forEach((v, i) =>
    Array.isArray(v) ? g.addColorStop(...v) : g.addColorStop(i / (values.length - 1), v),
  )
  return g
}
function sky(...values) {
  rect(0, 0, W, H, grad([0, 0, 0, H], values))
}
function circle(x, y, r, s, w = 1) {
  oval(x, y, r, r, null, 0, s, w)
}
function group(x, y, scale, angle, cb) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(scale, scale)
  cb()
  c.restore()
}
function birds(x, y, n, color, size = 1) {
  for (let i = 0; i < n; i++) {
    const a = rand(-0.34, 0.34)
    group(x + i * rand(20, 42), y + rand(-27, 21), size * rand(0.45, 1.35), a, () => {
      path('M-14 -6 Q-7 -7 0 -1 Q6 -8 16 -8 Q7 -6 0 2 Q-6 -5 -14 -6', color)
    })
  }
}
function ragged(x, y, w, h, color, n = 50) {
  const pts = []
  for (let j = 0; j < n; j++) {
    const a = (j * 2 * pi) / n,
      r = rand(0.79, 1.1)
    pts.push(x + w * r * cos(a), y + h * r * sin(a))
  }
  poly(pts, color)
}
function grain() {
  const im = c.getImageData(0, 0, c.canvas.width, c.canvas.height),
    d = im.data
  for (let i = 0; i < d.length; i += 4) {
    let n = (rand() + rand() - 1) * (d[i + 1] > 95 ? 19 : 13)
    if (rand() < 0.009) n += rand(-26, 33)
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  c.putImageData(im, 0, 0)
}
function render(name, variant) {
  const el = document.createElement('canvas')
  const sc = variant === 'poster' ? 2 : 0.64
  el.width = 900 * sc
  el.height = 1060 * sc
  c = el.getContext('2d', { willReadFrequently: true })
  c.scale(sc, sc)
  ;({ siping, pine, passage, clay })[name]()
  grain()
  if (variant === 'small') {
    const thumb = document.createElement('canvas')
    thumb.width = 576
    thumb.height = 310
    const y = { siping: 263, pine: 282, passage: 245, clay: 230 }[name]
    thumb.getContext('2d').drawImage(el, 0, Math.round(y * sc), 576, 310, 0, 0, 576, 310)
    return thumb.toDataURL('image/webp', 0.9)
  }
  return el.toDataURL('image/webp', 0.88)
}

// Siping Road. Pair of folded towers and the long brick plinth, with a cut-paper cherry canopy.
function siping() {
  seed = 1239
  sky('#a4cce5', [0.32, '#b8dbed'], [0.68, '#ffefce'], [1, '#fde8cf'])
  const navy = '#143c64',
    dark = '#133459',
    blue = '#2e6598',
    lit = '#fbebce',
    rose = '#df8266'
  function cumulus(x, y, w) {
    group(x, y, w, 0, () => {
      let d =
        'M-40 0 C70 -6 139 -21 162 -32 C173 -60 181 -76 221 -73 Q248 -124 284 -104 C310 -194 432 -231 475 -142 Q523 -156 551 -99 Q607 -107 631 -48 L691 -24 Q770 -12 860 -17 L704 -2Z'
      path(d, '#fff5e0')
      path(
        'M126 0 Q194 -18 212 -45 Q260 -37 281 -69 Q362 -61 385 -123 Q412 -74 460 -94 C478 -80 461 -57 486 -44 Q551 -52 596 -23 L684 -4Z',
        '#ecded6',
      )
      for (let i = 0; i < 28; i++) rect(rand(60, 640), rand(-8, 14), rand(17, 233), rand(0.3, 2.8), '#fff4df')
    })
  }
  cumulus(-227, 501, 1.06)
  cumulus(440, 400, 0.89)
  cumulus(296, 545, 1.26)
  for (let i = 0; i < 30; i++)
    rect(rand(-30, 900), rand(175, 392), rand(24, 200), rand(0.15, 1.35), '#fffbe362')
  birds(245, 268, 5, navy, 0.77)
  function plane(x, y, w, h, shear, l) {
    c.save()
    c.translate(x, y)
    c.transform(1, shear, 0, 1, 0, 0)
    rect(0, 0, w, h, l ? lit : '#6590ac')
    for (let j = 0; j < 7; j++) {
      let v = j * 37 + 12
      rect(0, v, w, 26, l ? blue : '#173e68')
      rect(0, v + 22, w, 3, l ? '#d5a18b' : '#3f6790')
      for (let k = 0; k < 10; k++) {
        let a = (k * w) / 10
        rect(
          a + 2,
          v + 3,
          w / 10 - 4,
          17,
          pick(
            l
              ? ['#5c8fa8', '#487d9e', '#aac6c8', '#436e96', '#6a94ad']
              : ['#19436e', '#1d4973', '#356691', '#537698'],
          ),
        )
        rect(a + w / 20, v + 1, 1.1, 20, l ? '#fcdfbe' : '#7798a7')
        rect(a, v - 1, 2, 24, l ? lit : '#87a3b0')
        if (rand() < 0.19) rect(a + 2, v + 9, w / 10 - 4, 1, '#fce0bb')
      }
      rect(-1, v + 26, w + 2, 6, l ? '#fff2d9' : '#8facb8')
      rect(0, v + 32, w, 2, l ? '#b08372' : '#356694')
      for (let k = 1; k < 5; k++) rect((k * w) / 5 - 1, v - 5, 3, 35, l ? lit : '#8ea8b3')
    }
    rect(-3, -2, w + 6, 9, l ? '#ffebc8' : '#9fb4bd')
    rect(0, 5, w, 3, l ? '#c48877' : '#476883')
    rect(0, 0, 2, h, lit)
    c.restore()
  }
  for (let n = 0; n < 2; n++) {
    const x = 208 + n * 258,
      y = n ? 319 : 318
    const a = n ? 144 : 98,
      b = n ? 98 : 144
    rect(x + 46, y - 9, 132, 296, navy)
    rect(x + 48, y - 13, 80, 13, lit)
    rect(x + 128, y - 13, 46, 13, blue)
    line(x + 84, y - 10, x + 84, y - 48, navy, 1.4)
    plane(x, y + 22, a, 278, -22 / a, true)
    plane(x + a, y, b, 278, 22 / b, false)
    rect(x + a - 2, y + 4, 4, 267, '#f5d7b5')
    poly([x, 595, x + a, 578, x + a + b, 595, x + a + b - 39, 632, x + 46, 632], navy)
    rect(x + 54, 603, 133, 72, blue)
  }
  rect(427, 544, 48, 88, navy)
  for (let j = 0; j < 6; j++) rect(430 + 7 * j, 547, 6, 40, '#85abba')
  rect(418, 571, 63, 4, lit)
  rect(0, 636, 900, 141, navy)
  function wing(x, y, n, sk) {
    c.save()
    c.translate(x, y)
    c.transform(1, sk, 0, 1, 0, 0)
    let w = n * 30
    rect(-5, 0, w + 10, 160, rose)
    for (let i = 0; i < 3; i++) {
      let top = 10 + i * 43
      rect(0, top, w, 34, navy)
      for (let j = 0; j < n; j++) {
        let dx = j * 30
        rect(dx + 5, top + 5, 24, 28, pick([blue, '#224972', '#35658a', '#7f95a2']))
        for (let k = 1; k < 4; k++) rect(dx + 4 + k * 6, top + 2, 0.8, 31, lit)
        rect(dx + 4, top + 13, 26, 0.8, lit)
        rect(dx, top - 8, 5, 43, '#9b5147')
        rect(dx, top - 8, 2, 43, '#f7b391')
        rect(dx + 4, top + 34, 26, 3, lit)
      }
    }
    rect(-9, -6, w + 17, 6, lit)
    rect(-5, 0, w + 9, 5, '#bf5d4f')
    c.restore()
  }
  wing(-13, 605, 13, 0.056)
  wing(522, 627, 13, -0.056)
  rect(376, 632, 148, 119, '#132f55')
  rect(367, 620, 166, 16, lit)
  rect(362, 615, 176, 5, navy)
  rect(362, 611, 176, 5, '#fed0a5')
  for (let i = 0; i < 5; i++) {
    rect(373 + 37 * i, 638, 7, 110, '#e8b490')
    rect(373 + 37 * i, 638, 3, 110, lit)
    if (i !== 4) rect(383 + 37 * i, 659, 24, 85, '#39668c')
  }
  rect(350, 743, 200, 18, navy)
  for (let j = 0; j < 5; j++) rect(354 - j * 6, 742 + j * 5, 192 + j * 12, 3, '#f6d6a9')
  rect(0, 766, 900, 310, blue)
  poly([375, 759, 526, 759, 960, 1040, -50, 1040], '#f5d4ac')
  for (let j = 0; j < 27; j++) {
    let y = rand(779, 979)
    rect(
      rand(420 - (y - 759) * 1.5, 467 + (y - 759) * 1.5),
      y,
      rand(32, 134),
      rand(1, 5),
      pick(['#fff2ce', '#859eaa', '#c48a76']),
    )
  }
  function bush(x, y, w, pal) {
    for (let n = 0; n < 75; n++) {
      let a = rand(pi, pi * 2),
        d = rand(0.2, 1)
      ragged(
        x + d * w * cos(a),
        y + d * w * sin(a) * 0.78,
        w * rand(0.12, 0.37),
        w * rand(0.1, 0.3),
        pick(pal),
        24,
      )
    }
  }
  for (let k = 0; k < 2; k++) {
    c.save()
    if (k) {
      c.translate(900, 0)
      c.scale(-1, 1)
    }
    for (let i = 0; i < 7; i++) {
      let x = 322 - i * 58,
        h = rand(70, 141)
      rect(x, 710 - h, 6, h + 65, navy)
      bush(x, 689 - h * 0.25, h * 0.45, ['#38708b', '#518c96', '#244f75', '#92b4a9'])
    }
    bush(93, 595, 123, ['#487d94', '#376489', '#163e69'])
    for (let i = 0; i < 5; i++) bush(45 + i * 64, 786, rand(44, 71), ['#234e77', '#183b63', '#638393'])
    for (let i = 0; i < 4; i++) bush(33 + i * 87, 848, rand(54, 86), [dark, '#24476c'])
    poly([-15, 755, 106, 732, 290, 795, 432, 872, 574, 954, 480, 1090, -10, 1090], dark)
    c.restore()
  }
  for (let k = 0; k < 2; k++) {
    let x = 435 + 21 * k,
      y = 766 + k * 8
    oval(x, y - 33, 4, 4, navy)
    rect(x - 4, y - 29, 8, 17, k ? rose : navy)
    line(x - 3, y - 14, x - 4, y, navy, 2)
    line(x + 1, y - 14, x + 4, y, navy, 2.6)
  }
  path('M-2 831 Q145 815 300 860 T644 856 Q773 791 907 810 V1065 H-2Z', dark)
  function blossom(x, y, size, lit) {
    const col = pick(
      lit
        ? ['#fff3df', '#ffddd4', '#fff8e7', '#ffebe0', '#ffc9cc']
        : ['#f4a6ae', '#f4b9be', '#ce7d91', '#ffcabc'],
    )
    group(x, y, size, rand(6), () => {
      for (let k = 0; k < 5; k++) {
        c.rotate((2 * pi) / 5)
        path('M0 1 Q-6 -1 -4 -7 L-1 -10 L0 -8 L2 -10 Q7 -6 4 -3 L0 1', col)
      }
      oval(0, 0, 2, 2, '#dc7888')
    })
  }
  function spray(x, y, r) {
    for (let k = 0; k < 14; k++) {
      let u = rand(-r, r),
        v = rand(-r, r)
      ragged(
        x + u,
        y + v * 0.55,
        r * rand(0.21, 0.76),
        r * rand(0.2, 0.55),
        pick(['#d78293', '#e89ba8', '#ffd2cc', '#ffdaca']),
        20,
      )
    }
    for (let k = 0; k < 180; k++) {
      let a = rand(2 * pi),
        d = Math.sqrt(rand())
      let u = cos(a) * r * 1.5 * d,
        v = sin(a) * r * 0.98 * d
      blossom(x + u, y + v, rand(0.2, 0.91), v < rand(-0.5, 0.5) * r)
    }
  }
  function branch(x, y, len, a, t, g) {
    const x1 = x + len * cos(a),
      y1 = Math.max(x1 < 485 ? 238 : 30, y + len * sin(a))
    line(x, y, x1, y1, navy, t)
    if (!g) {
      spray(x1, y1, rand(13, 31))
      return
    }
    branch(x1, y1, len * rand(0.48, 0.84), a + rand(-0.35, 0.42), t * 0.62, g - 1)
    branch(x1, y1, len * rand(0.38, 0.86), a + pick([1, -1]) * rand(0.49, 1), t * 0.55, g - 1)
  }
  path(
    'M-40 866 Q83 712 38 514 L32 466 7 398 -12 363 -10 333 13 368 39 411 76 326 134 288 85 343 48 438 65 509 Q70 562 73 563 L134 504 82 589 85 648 98 703 126 775 77 828Z',
    dark,
  )
  path(
    'M940 858 Q807 692 869 518 L875 491 893 466 932 418 908 427 873 457 837 382 801 337 802 353 823 390 851 477 824 555 778 507 735 496 774 516 810 577 783 725 755 788 801 861Z',
    dark,
  )
  branch(64, 613, 114, -0.87, 9, 3)
  branch(818, 617, 114, -2.08, 9, 3)
  branch(42, 470, 113, -1.22, 12, 4)
  branch(864, 500, 154, -2.05, 13, 4)
  branch(946, 39, 155, 2.52, 13, 4)
  for (const [x, y] of [
    [7, 375],
    [147, 276],
    [805, 339],
    [790, 501],
    [816, 390],
    [173, 491],
    [778, 195],
    [858, 126],
    [84, 361],
    [44, 305],
    [686, 196],
    [99, 459],
    [897, 347],
    [112, 517],
  ])
    spray(x, y, rand(36, 58))
  for (let i = 0; i < 84; i++) {
    let x = rand(W),
      y = rand(255, 829)
    oval(x, y, rand(1.1, 2.6), rand(2.8, 6.5), pick(['#f9a5af', '#ffe2d2', '#ffd0d2']), rand(-1.7, 1.7))
  }
}

// Mist, a small ferry and wind-trimmed pines.
function pine() {
  seed = 408
  sky('#eee6cd', [0.44, '#fbefd2'], [0.74, '#b1b69b'], [1, '#234c42'])
  oval(571, 367, 104, 104, '#d46842')
  for (let j = 0; j < 26; j++) rect(rand(420, 611), rand(326, 467), rand(39, 253), rand(0.2, 3), '#ffebcb84')
  function fir(x, y, h, col) {
    poly([x - h * 0.02, y, x + rand(-2, 2), y - h, x + h * 0.02, y], col)
    for (let j = 0; j < 8; j++) {
      let w = h * (0.031 + j * 0.018),
        v = y - h * 0.98 + h * j * 0.106
      poly(
        [
          x,
          v,
          x - w * rand(0.56, 1.12),
          v + h * 0.25,
          x,
          v + h * 0.16,
          x + w * rand(0.73, 1.1),
          v + 0.28 * h,
        ],
        col,
      )
    }
  }
  function ridge(points, col, treeH, fade) {
    let top = [],
      n = points.length
    for (let i = 0; i < n - 1; i++) {
      let [x, y] = points[i],
        [u, v] = points[i + 1]
      for (let t = x; t < u; t += 2) {
        let q = (t - x) / (u - x),
          s = sin(t / 12) * 3 + sin(t / 4) + sin(t / 31) * 6
        let z = y + (v - y) * q + rand(-1.7, 1.7) + s
        top.push(t, z)
        if (rand() < 0.75) fir(t, z + 2, rand(treeH * 0.18, treeH), col)
      }
    }
    poly([...top, 950, H, -60, H], col)
    if (fade) rect(0, fade - 170, 900, 225, grad([0, fade - 170, 0, fade + 44], ['#fff0cf00', '#f7ebcd']))
  }
  ridge(
    [
      [-7, 332],
      [43, 389],
      [100, 374],
      [250, 472],
      [350, 452],
      [419, 492],
      [540, 454],
      [598, 429],
      [695, 450],
      [838, 369],
      [910, 352],
    ],
    '#aab9a7',
    10,
    497,
  )
  ridge(
    [
      [-7, 354],
      [78, 390],
      [228, 500],
      [340, 492],
      [514, 574],
      [616, 523],
      [688, 527],
      [810, 407],
      [910, 421],
    ],
    '#809f92',
    21,
    557,
  )
  ridge(
    [
      [-7, 610],
      [154, 641],
      [328, 581],
      [414, 604],
      [550, 551],
      [646, 525],
      [720, 480],
      [906, 410],
    ],
    '#567c71',
    34,
    612,
  )
  ridge(
    [
      [-7, 472],
      [80, 479],
      [171, 538],
      [344, 592],
      [413, 637],
      [480, 669],
      [610, 724],
      [912, 756],
    ],
    '#336356',
    38,
    681,
  )
  birds(324, 323, 4, '#264c44', 0.86)
  rect(0, 664, 900, 408, grad([0, 664, 0, 910], ['#eddfbf', '#93af97', '#517b6c', '#153d38']))
  for (let i = 0; i < 446; i++) {
    const y = rand(664, 886),
      x = rand(-17, 900)
    rect(
      x,
      y,
      rand(5, 162),
      rand(0.5, 2),
      Math.abs(x - 526) < rand(22, 119) ? '#fdebc5ac' : pick(['#1b675a38', '#d6d2ab70', '#185f4a30']),
    )
  }
  const ink = '#123e39'
  for (let j = 0; j < 71; j++) {
    let u = rand(574, 922),
      h = (u - 564) / 2.4
    fir(u, 680, rand(h * 0.35, h), pick(['#2b574b', '#416f5a']))
  }
  poly([548, 680, 716, 663, 922, 604, 913, 700], ink)
  group(454, 728, 1.08, 0, () => {
    path('M-38 -8 Q-5 -2 47 -7 L38 -1 Q22 4 -26 1 Z', ink)
    oval(-10, -24, 2.5, 3.9, ink)
    poly([-19, -22, -10, -28, -3, -22], ink)
    poly([-16, -7, -14, -20, -10, -21, -6, -19, -4, -8], ink)
    line(-23, -30, 14, 8, ink, 1.3)
    line(11, 6, 18, 13, ink, 3)
    for (let j = 0; j < 12; j++) rect(rand(-34, 16), rand(4, 16), rand(7, 34), rand(0.5, 1.4), '#1c5148aa')
  })
  for (let j = 0; j < 55; j++) fir(rand(0, 173), 779, rand(90, 222), ink)
  function pineBranch(x, y, len, angle, w, depth) {
    const u = x + len * cos(angle),
      v = y + len * sin(angle),
      a = (x + u) / 2 - 6,
      b = (y + v) / 2 - 8
    poly([x, y, a, b, u, v, u + 2, v + w * 0.57, a + 3, b + w * 0.65, x + w / 2, y + w * 0.9], ink)
    if (depth < 1) {
      for (let i = 0; i < 7; i++) {
        let ax = u + rand(-24, 24),
          by = v + rand(-11, 14)
        ragged(ax, by, rand(10, 28), rand(6, 12), pick([ink, ink, '#1c4b3c', '#154535']), 30)
        for (let k = 0; k < 25; k++) line(ax, by, ax + rand(-28, 29), by + rand(-17, 4), ink, rand(0.4, 1.8))
      }
      return
    }
    pineBranch(u, v, len * rand(0.59, 0.84), angle + rand(-0.53, 0.41), w * 0.57, depth - 1)
    pineBranch(u, v, len * rand(0.43, 0.7), angle + rand(-1.17, -0.52), w * 0.52, depth - 1)
  }
  path(
    'M-11 914 Q80 829 105 657 L92 585 Q96 497 135 418 L166 375 L144 426 Q105 542 132 591 L151 652 129 725 109 815 54 906Z',
    ink,
  )
  pineBranch(100, 550, 92, -0.43, 13, 4)
  pineBranch(125, 646, 99, -0.2, 14, 3)
  pineBranch(137, 426, 89, -0.51, 9, 3)
  pineBranch(140, 418, 49, -1.16, 7, 3)
  for (let j = 0; j < 4; j++) pineBranch(111, 470 + j * 82, 58, -2.71, 12, 2)
  for (let j = 0; j < 42; j++) {
    let x = rand(670, 990)
    fir(x, 900, rand(68, 180) + (x - 680) * 0.46, ink)
  }
  path('M-5 732 L112 764 192 800 244 806 362 865 540 878 742 808 918 734 913 1078H-5Z', ink)
  for (let n = 0; n < 70; n++) {
    let x = rand(924)
    ragged(x, 770 + 113 * sin((pi * x) / W), rand(15, 54), rand(4, 18), ink, 19)
  }
}
function stars(col, n, range = 535) {
  for (let i = 0; i < n; i++) {
    const x = rand(900),
      y = rand(0, range),
      r = rand(0.3, 1.4)
    if (x < 332 && y < 174) continue
    c.globalAlpha = rand(0.29, 0.98)
    oval(x, y, r, r, col)
    if (i % 19 === 0) {
      path('M' + x + ' ' + (y - 6) + 'l1 5 3 1 -3 1 -1 6 -1 -6 -3 -1 3 -1z', col)
    }
  }
  c.globalAlpha = 1
}
// The beam is a wedge of warm, transparent ink.
function passage() {
  seed = 661
  sky('#111c36', [0.29, '#223f6b'], [0.53, '#587cab'], [0.616, '#f1b095'], [1, '#10223b'])
  stars('#f1eee5', 283)
  const gold = '#ffdc95',
    black = '#111d36'
  oval(275, 324, 57, 57, '#ffdd9d')
  for (let j = 0; j < 5; j++) circle(275, 324, 65 + j * j * 6, '#ffefc32e', 0.8)
  for (let k = 0; k < 74; k++) {
    let y = rand(531, 650),
      x = rand(-36, 940)
    rect(x, y, rand(40, 225), rand(0.6, 3), pick(['#fde0a430', '#f1b08046', '#6e789e92']))
  }
  const o = grad([-33, 343, 604, 437], ['#fce5a503', '#ffe3932c', '#ffebb474', '#fff2baee'])
  poly([605, 437, -65, 300, -32, 506, 605, 453], o)
  line(605, 437, -70, 300, '#ffdf973e', 1)
  poly([605, 442, 925, 397, 926, 499, 605, 447], '#ffe8aa32')
  path(
    'M0 634L56 607 97 628 135 620 174 634 226 642 290 649 416 649 508 611 602 626 790 565 912 587V713H0Z',
    '#455477',
  )
  rect(0, 646, 900, 430, grad([0, 646, 0, 876], ['#7a97b2', '#365986', '#162a4d', '#111d36']))
  for (let i = 0; i < 926; i++) {
    let x = rand(-50, 900),
      y = rand(646, 922),
      w = rand(5, 117),
      a = rand(0.16, 1)
    rect(x, y, w, rand(0.4, 2.5), pick(['#abccd542', '#233d6974', '#1224494e', '#20386650']))
    if (i % 4 === 0)
      rect(
        275 + rand(-0.45, 0.45) * (y - 590) - 35,
        y,
        rand(12, 71),
        rand(0.8, 3.2),
        '#ffdc9b' + (y > 790 ? '45' : 'c2'),
      )
  }
  birds(374, 564, 4, black, 0.58)
  path(
    'M358 787 L389 730 426 709 446 676 497 663 523 625 568 619 585 602 672 620 727 599 815 643 913 648V1059H380Z',
    '#293b5d',
  )
  group(603, 441, 1, 0, () => {
    rect(-22, -16, 44, 39, black)
    rect(-18, -12, 36, 29, gold)
    for (let j = -13; j < 19; j += 12) rect(j, -12, 2, 35, '#344263')
    poly([-29, -14, 0, -35, 28, -14], black)
    line(0, -30, 0, -51, black, 2.6)
    oval(0, -47, 3, 3, black)
    poly([-15, 25, 16, 25, 35, 179, -37, 179], '#ffddb0')
    poly([0, 24, 16, 25, 35, 184, -1, 184], '#617ca1')
    poly([10, 21, 16, 24, 35, 184, 22, 184], '#364767')
    for (const y of [55, 120]) {
      const w = 15 + (y - 25) * 0.13
      poly([-w, y, w, y, w + 4, y + 28, -w - 4, y + 28], '#c76350')
      poly([1, y, w, y, w + 4, y + 28, 2, y + 28], '#693447')
    }
    rect(-33, 23, 66, 7, black)
    line(-33, 11, 33, 11, black, 2)
    for (let i = -32; i < 33; i += 8) line(i, 10, i, 24, black, 1.5)
    for (let i = 0; i < 3; i++) {
      rect(-11 + (i % 2) * 9, 42 + i * 52, 6, 12, black)
    }
    rect(-20, 157, 11, 24, black)
    rect(32, 145, 70, 35, '#d6b59d')
    poly([18, 145, 49, 120, 88, 120, 114, 145], '#76394a')
    poly([26, 145, 48, 125, 70, 145], '#ffdaa7')
    for (let i = 0; i < 3; i++) rect(38 + i * 24, 152, 9, 14, gold)
    oval(0, 2, 8, 8, '#fffbd9')
  })
  for (let j = 0; j < 42; j++) {
    const x = rand(719, 938),
      h = rand(34, 102) + (x - 719) * 0.3
    for (let i = 0; i < 8; i++)
      poly(
        [
          x,
          632 - h + i * h * 0.106,
          x - 4 - i * 1.6,
          661 - h + i * h * 0.106,
          x + 4 + i * 1.6,
          659 - h + i * h * 0.106,
        ],
        black,
      )
  }
  path(
    'M296 833L393 755 463 705 481 642 540 634 551 611 650 617 696 597 735 611 978 540 V1065H0V864L48 833 95 838 170 809 226 831Z',
    black,
  )
  for (let i = 0; i < 44; i++) {
    let x = rand(402, 823),
      y = 762 - Math.min(154, (x - 407) * 0.57) + rand(4, 135)
    poly(
      [x, y, x + rand(22, 74), y - 17, x + rand(5, 36), y - 3, x - 15, y + 17],
      pick(['#344571', '#24385b', '#172843']),
    )
  }
  for (let j = 0; j < 18; j++) {
    let x = rand(-90, 461),
      y = rand(789, 878)
    ragged(x, y, rand(26, 85), rand(9, 28), black, 16)
  }
}

// Last light on the red beds. Sinuous contours cut through the planes of colour.
function clay() {
  seed = 777
  sky('#342530', [0.26, '#87403c'], [0.464, '#e38154'], [0.62, '#fdb27e'], [1, '#32232c'])
  stars('#ffedc7', 122, 342)
  const sun = '#ffdc9d',
    brown = '#2a2027'
  const sx = 449,
    sy = 424,
    sr = 129
  circle(sx, sy, 177, '#fbd8a352', 1)
  circle(sx, sy, 183, '#fbd8a31f', 1)
  for (let a = 0; a < 80; a++) {
    let w = rand(190, 242),
      v = (2 * pi * a) / 80
    line(sx + 189 * cos(v), sy + 189 * sin(v), sx + w * cos(v), sy + w * sin(v), '#fdd6a12e', 0.76)
  }
  oval(sx, sy, sr, sr, sun)
  for (let i = 0; i < 126; i++) {
    let x = rand(-70, 890),
      y = rand(413, 549)
    rect(x, y, rand(64, 220), rand(0.4, 2.4), pick(['#fff0c277', '#ce685856', '#ce483239']))
  }
  birds(577, 316, 5, brown, 0.9)
  function rock(d, col, lineCol, phase, slant) {
    path(d, col)
    c.save()
    c.clip(new Path2D(d))
    for (let j = 0; j < 98; j++) {
      let v = j * 9 + 268,
        pts = []
      for (let i = -6; i < 915; i += 6) {
        let y =
          v +
          sin(i / 46 + phase + v / 141) * 13 +
          sin(i / 96 + phase) * 27 +
          slant * (i - 450) +
          9 * sin(i / 166 + phase + j * 0.092)
        pts.push(i, y)
      }
      poly(pts, null, lineCol, rand(0.5, 2.5))
    }
    c.restore()
  }
  rock(
    'M-4 486L139 446 278 514 341 490 362 456 376 453 383 419 396 411 407 453 420 458 427 496 495 497 537 477 546 446 570 434 578 415 603 414 614 474 636 483 657 519 773 511 929 412V1088H-5Z',
    '#d16743',
    '#ffb76e8e',
    2,
    0.068,
  )
  rock(
    'M0 548Q136 437 266 477L282 520 318 537 387 550 412 575 477 558 537 514 571 498 663 554 787 461 914 490V1088H-3Z',
    '#af4840',
    '#d96644',
    2,
    0.021,
  )
  rock(
    'M-14 306L39 343 55 339 77 250 107 244 126 262 145 334 179 367 217 366 245 422 253 479 310 514 348 567 423 586 505 634 566 747 138 953H-25Z',
    '#803139',
    '#bb5143',
    2,
    0.34,
  )
  rock(
    'M926 274L877 260 854 331 829 337 819 305 805 301 768 405 718 423 682 505 634 514 566 558 484 589 394 637 281 777 800 999 929 824Z',
    '#873138',
    '#cd5341',
    1,
    -0.37,
  )
  path(
    'M434 583 Q550 595 443 638 C363 679 728 675 603 738 Q546 771 184 877 L355 933 C580 821 880 761 696 690 C619 660 408 661 494 626 Q527 602 434 583Z',
    '#ffba75',
  )
  path(
    'M434 583 Q514 605 449 629 Q390 663 550 674 L609 686 532 683 Q337 676 437 625 Q494 602 434 583Z',
    '#ffdf96',
  )
  rock(
    'M-20 353L22 383 50 498 98 510 137 570 242 613 265 663 310 693 456 731 564 768 291 846 -39 980Z',
    '#51303a',
    '#803737',
    0.5,
    0.26,
  )
  rock(
    'M926 451 Q899 551 827 577 L759 661 Q647 687 762 713 Q758 752 567 794 L412 867 917 1065Z',
    '#502330',
    '#84323a',
    1,
    -0.3,
  )
  path('M-1 639L100 723 125 711 353 832 305 850 436 852 569 805 729 748 917 650V1068H-5Z', brown)
  function cactus(x, y, h) {
    const r = h / 15
    c.lineCap = 'round'
    line(x, y, x, y - h, brown, 2 * r)
    for (let k of [1, -1]) {
      const a = y - h * 0.35 + (k > 0 ? 10 : -9)
      path(`M ${x} ${a} q ${k * r * 3} 1 ${k * r * 3} ${-r * 2} l 0 ${-h * 0.3}`, null, brown, r * 1.44)
    }
  }
  cactus(146, 788, 145)
  cactus(219, 822, 59)
  cactus(731, 777, 124)
  for (let k = 0; k < 75; k++) {
    const x = rand(0, 930),
      y = 657 + 224 * sin(x / 290)
    if (x > 261 && x < 596) continue
    ragged(x, y, rand(7, 48), rand(3, 17), brown, 16)
  }
}
