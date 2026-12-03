import { DEFAULT_THEME, THEMES } from './themes.js'

const PAPER_SIZE = 256
const PAPER_PIXELS = 384
const MAX_CACHE = 72
const PAPER_PATHS = {
  tree: 'M128 18 Q135 19 144 39 L157 56 L181 83 Q187 93 171 97 L187 114 L203 132 Q210 145 191 149 L213 174 Q223 191 201 199 Q174 207 149 206 L147 230 Q128 239 109 230 L108 206 Q76 206 49 198 Q33 192 42 176 L64 149 Q48 146 54 134 L82 99 Q67 97 76 85 L106 51 Z',
  ornament: 'M113 49 C93 22 121 9 133 32 L137 49 Q154 47 157 59 L159 72 C191 82 213 109 215 144 C217 192 178 225 130 227 C83 231 42 197 40 151 C37 113 61 83 95 72 L97 59 Q98 49 113 49 Z M119 48 L130 48 C127 35 124 31 120 32 C114 34 113 40 119 48 Z',
  mitten: 'M88 197 C65 181 49 168 37 148 C23 125 36 106 54 110 C65 113 74 122 87 133 L91 80 C92 48 113 26 140 25 C172 23 195 46 198 75 L203 134 C204 163 197 189 178 205 L177 225 Q133 237 87 221 Z',
  pumpkin: 'M111 62 Q110 45 123 27 Q130 21 149 25 Q156 29 149 38 Q140 49 143 63 C163 48 198 61 207 82 C228 93 235 128 224 158 C216 185 197 197 174 197 C161 208 139 215 120 207 C98 212 76 207 60 193 C39 183 27 164 27 137 C25 92 57 64 82 64 Q96 56 111 62 Z',
  ghost: 'M129 28 C163 28 190 50 195 88 C200 117 194 128 210 153 C231 188 225 206 203 204 C189 203 187 185 170 195 C156 204 161 219 142 220 C127 221 125 201 110 201 C94 201 91 222 73 218 C60 215 61 200 52 196 C40 188 19 198 27 175 C32 159 50 150 56 130 C64 103 54 77 75 53 C89 37 108 27 129 28 Z',
  moon: 'M181 30 Q194 33 190 42 C151 46 128 74 123 109 C117 150 146 179 182 184 C197 186 210 183 221 177 Q229 175 224 186 C210 214 174 232 134 230 C82 227 42 195 32 145 C22 88 64 39 116 29 C138 24 157 24 181 30 Z',
  fullmoon: 'M126 24 C184 22 229 63 231 121 C234 180 191 230 134 231 C74 234 27 192 25 134 C21 75 64 26 126 24 Z',
  songpyeon: 'M39 127 C57 86 91 52 137 48 C182 43 212 70 222 112 C230 155 205 192 172 205 C133 221 85 218 55 195 C31 177 25 155 39 127 Z',
  rabbit: 'M69 104 C57 87 47 50 52 30 C57 12 72 13 83 26 C99 44 109 73 111 92 Q129 87 147 93 C151 65 163 30 180 19 C196 7 207 23 203 48 C200 73 194 92 184 110 C205 122 216 143 215 170 C214 207 177 225 133 225 C87 228 48 211 43 175 C38 145 50 118 69 104 Z',
  giyeok: 'M50 50 Q49 37 63 37 L195 38 Q211 38 211 56 L210 204 Q210 219 193 219 L155 218 Q141 218 141 205 L142 104 L65 104 Q50 104 50 90 Z',
  nieun: 'M46 55 Q46 38 62 38 L102 38 Q117 38 117 56 L116 154 L199 153 Q215 153 215 169 L215 203 Q215 218 199 218 L65 218 Q46 218 46 201 Z',
  hieut: 'M101 37 Q102 28 114 28 L142 28 Q155 28 155 39 L155 47 L214 47 Q227 47 227 60 L227 78 Q227 91 214 91 L43 91 Q30 91 30 79 L30 60 Q30 47 42 47 L101 47 Z M127 101 C176 101 202 127 202 164 C202 201 173 231 129 231 C85 231 54 202 54 164 C54 129 82 101 127 101 Z M129 146 C115 146 105 154 105 165 C105 178 115 186 129 186 C143 186 152 177 152 165 C152 154 143 146 129 146 Z',
  note: 'M25 45 Q25 35 34 35 L192 34 L231 71 L232 209 Q232 220 222 220 L33 222 Q23 222 23 212 Z',
  messageBadge: 'M182 178 H222 Q234 178 234 190 V212 Q234 224 222 224 H206 L192 235 V224 H182 Q170 224 170 212 V190 Q170 178 182 178 Z',
}

const shapes = new Map()
const paperCache = new Map()
const editorPaperCache = new Map()
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko', { granularity: 'grapheme' }) : null
let hitContext

function shapePath(template) {
  if (!shapes.has(template)) {
    shapes.set(template, new Path2D(PAPER_PATHS[template] || PAPER_PATHS.ornament))
  }
  return shapes.get(template)
}

function randomWithSeed(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function stringSeed(text) {
  let seed = 31
  for (const letter of text) seed = Math.imul(seed, 31) + letter.charCodeAt(0)
  return seed
}

function makeSurface(size) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return canvas
}

function containsPaper(template, x, y) {
  hitContext ??= makeSurface(1).getContext('2d')
  return hitContext.isPointInPath(shapePath(template), x, y, 'evenodd')
}

export function isInsideTemplate(template, x, y) {
  return containsPaper(template, x * PAPER_SIZE, y * PAPER_SIZE)
}

function pathStroke(ctx, path, color, width = 4) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.stroke(typeof path === 'string' ? new Path2D(path) : path)
}

function ellipse(ctx, x, y, rx, ry, color, tilt = 0) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
}

function star(ctx, x, y, scale, color, points = 4) {
  ctx.beginPath()
  for (let index = 0; index < points * 2; index++) {
    const angle = index * Math.PI / points - Math.PI / 2
    const radius = scale * (index % 2 ? 0.29 : 1)
    const px = x + Math.cos(angle) * radius
    const py = y + Math.sin(angle) * radius
    if (index === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function paperDetails(ctx, template) {
  const shadow = 'rgba(36, 24, 35, .18)'
  const gleam = 'rgba(255, 246, 214, .30)'
  const paperLines = {
    tree: ['M85 93 Q129 103 171 96 M64 146 Q122 159 191 147 M113 212 L146 213', 'M126 33 Q114 62 89 84'],
    ornament: ['M103 66 H154 M97 76 H160', 'M63 139 C67 102 91 89 116 87'],
    mitten: ['M89 185 Q135 202 187 185 M89 207 Q128 223 177 215', 'M101 80 C106 49 124 42 140 42'],
    pumpkin: ['M87 77 C52 105 57 171 90 195 M166 77 C205 102 200 166 169 196 M119 61 Q128 53 143 57', 'M66 93 Q43 116 47 148'],
    ghost: ['M53 175 Q74 163 78 149 M164 162 Q175 166 189 180', 'M79 97 Q79 58 117 47'],
    moon: ['M67 142 Q75 194 125 207', 'M62 88 Q79 58 117 50'],
    fullmoon: ['M42 140 Q51 194 103 211', 'M50 102 Q71 62 110 50'],
    songpyeon: ['M44 152 C87 161 171 162 210 126', 'M59 118 C83 86 117 68 158 69'],
    rabbit: ['M68 42 Q80 62 87 90 M184 43 Q172 66 168 91', 'M66 168 Q61 143 87 128'],
    giyeok: ['M67 90 H155 V205', 'M63 53 H192'],
    nieun: ['M100 54 L99 170 L201 169', 'M63 54 V197 H112'],
    hieut: ['M47 77 H210 M76 167 C75 193 95 212 128 214', 'M89 139 Q103 121 133 121'],
  }
  const lines = paperLines[template]
  if (lines) {
    pathStroke(ctx, lines[0], shadow)
    pathStroke(ctx, lines[1], gleam, 3)
  }
}

function paperSurface(template, color, editor = false) {
  const key = `${template}:${color}`
  const cache = editor ? editorPaperCache : paperCache
  if (cache.has(key)) return cache.get(key)

  const resolution = editor ? 1536 : PAPER_PIXELS
  const canvas = makeSurface(resolution)
  const ctx = canvas.getContext('2d')
  ctx.scale(resolution / PAPER_SIZE, resolution / PAPER_SIZE)
  const path = shapePath(template)

  ctx.save()
  ctx.translate(0, 3)
  ctx.fillStyle = 'rgba(53, 32, 32, .85)'
  ctx.fill(path, 'evenodd')
  ctx.restore()

  ctx.lineJoin = 'round'
  ctx.fillStyle = color
  ctx.fill(path, 'evenodd')
  ctx.lineWidth = 2.4
  ctx.strokeStyle = 'rgba(255, 245, 212, .64)'
  ctx.stroke(path)

  ctx.save()
  ctx.clip(path, 'evenodd')
  const shade = ctx.createLinearGradient(9, 21, 224, 247)
  shade.addColorStop(0, 'rgba(255, 248, 226, .22)')
  shade.addColorStop(0.46, 'rgba(255, 248, 226, 0)')
  shade.addColorStop(1, 'rgba(32, 15, 42, .25)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, PAPER_SIZE, PAPER_SIZE)

  const rand = randomWithSeed(stringSeed(template))
  for (let index = 0; index < 1300; index++) {
    const x = rand() * PAPER_SIZE
    const y = rand() * PAPER_SIZE
    const radius = 0.25 + rand() * 0.85
    const ink = index % 2 ? 'rgba(255, 255, 229, .15)' : 'rgba(40, 23, 44, .14)'
    ellipse(ctx, x, y, radius, radius * 0.68, ink)
  }
  paperDetails(ctx, template)
  ctx.restore()

  if (cache.size === (editor ? 1 : MAX_CACHE)) cache.delete(cache.keys().next().value)
  cache.set(key, canvas)
  return canvas
}

function paintStroke(ctx, { color, width, points }) {
  if (!points.length) return
  const pixels = ([x, y]) => [x * PAPER_SIZE, y * PAPER_SIZE]
  const [startX, startY] = pixels(points[0])
  if (points.length === 1) {
    ellipse(ctx, startX, startY, width / 2, width / 2, color)
    return
  }

  const path = new Path2D()
  path.moveTo(startX, startY)
  for (let index = 1; index < points.length - 1; index++) {
    const [x, y] = pixels(points[index])
    const [nextX, nextY] = pixels(points[index + 1])
    path.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2)
  }
  path.lineTo(...pixels(points.at(-1)))
  pathStroke(ctx, path, color, width)
}

function paintDecorations(ctx, template, variant) {
  const cream = '#fff1c7'
  const gold = '#ffd06d'
  const ink = '#402744'
  const strawberry = '#f78287'

  switch (template) {
    case 'tree':
      pathStroke(ctx, 'M84 93 Q130 106 160 77', cream, 4)
      pathStroke(ctx, 'M69 139 Q128 158 179 119 M55 180 Q120 207 205 165', cream, 5)
      for (const [x, y, radius] of [[124, 53, 8], [96, 112, 4], [145, 117, 6], [124, 166, 7], [164, 160, 5], [83, 167, 4]]) {
        if (variant % 2) star(ctx, x, y, radius + 2, gold, 5)
        else ellipse(ctx, x, y, radius, radius, gold)
      }
      break
    case 'ornament':
      pathStroke(ctx, 'M52 115 Q127 132 206 111 M45 176 Q126 186 211 167', cream, 5)
      pathStroke(ctx, 'M59 109 Q128 115 205 104 M54 188 Q134 201 207 180', gold, 2.5)
      for (const x of [76, 108, 143, 179]) star(ctx, x, 147 + (x % 4), x === 143 ? 14 : 8, cream, 4)
      for (const x of [108, 119, 130, 141]) pathStroke(ctx, `M${x} 55 v12`, cream, 2)
      break
    case 'mitten':
      pathStroke(ctx, 'M90 182 Q139 195 190 175 M89 210 Q130 224 182 214', cream, 5)
      for (let x = 97; x < 177; x += 12) pathStroke(ctx, `M${x} 202 l-2 17`, cream, 2.5)
      pathStroke(ctx, 'M97 84 Q143 93 190 75 M95 99 Q143 111 198 91', gold, 3)
      for (const [x, y, scale] of [[142, 136, 21], [111, 153, 10], [175, 143, 12], [56, 137, 10]]) {
        star(ctx, x, y, scale, cream, 6)
      }
      break
    case 'pumpkin':
      pathStroke(ctx, 'M128 64 C147 56 151 76 166 73 S177 57 184 59', cream, 3)
      ellipse(ctx, 101, 122, 10, variant % 2 ? 14 : 9, ink, -0.2)
      ellipse(ctx, 151, 118, 10, variant % 2 ? 12 : 8, ink, 0.2)
      pathStroke(ctx, 'M109 148 Q129 164 144 145', ink, 5)
      ellipse(ctx, 82, 145, 11, 6, strawberry)
      ellipse(ctx, 174, 142, 11, 6, strawberry)
      for (const [x, y] of [[66, 113], [180, 100], [193, 148], [98, 171], [155, 176]]) star(ctx, x, y, 6, cream)
      break
    case 'ghost':
      ellipse(ctx, 106, 109, 7.5, 11, ink, -0.12)
      ellipse(ctx, 151, 111, 7.5, 11, ink, 0.12)
      pathStroke(ctx, variant % 2 ? 'M119 125 Q129 143 142 124' : 'M124 132 Q130 127 136 133', ink, 4.5)
      ellipse(ctx, 91, 130, 11, 6.5, strawberry)
      ellipse(ctx, 166, 132, 10, 6.5, strawberry)
      pathStroke(ctx, 'M62 180 Q78 163 84 172 Q93 187 106 179 Q124 164 143 177 Q158 186 168 173 Q180 160 200 181', ink, 2.8)
      star(ctx, 130, 68, 12, '#a65970')
      break
    case 'moon':
      pathStroke(ctx, 'M58 107 C71 72 101 53 145 45 M67 157 Q79 183 109 199', cream, 3)
      for (const [x, y, scale] of [[100, 83, 12], [76, 117, 7], [108, 166, 13], [136, 186, 8], [167, 203, 6], [57, 127, 4]]) {
        star(ctx, x, y, scale, variant % 2 ? cream : '#b05361', 4)
      }
      break
    case 'fullmoon':
      for (const [x, y, w, h] of [[81, 95, 16, 12], [104, 61, 11, 7], [162, 126, 24, 17], [115, 158, 9, 7], [90, 179, 20, 14], [189, 158, 14, 10]]) {
        ellipse(ctx, x, y + 2, w, h, 'rgba(49, 34, 59, .20)', -0.3)
        ellipse(ctx, x - 2, y, w * 0.85, h * 0.75, 'rgba(255, 251, 221, .32)', -0.3)
      }
      star(ctx, variant % 2 ? 110 : 171, 77, 20, cream)
      star(ctx, 146, 182, 7, cream)
      break
    case 'songpyeon':
      pathStroke(ctx, 'M50 144 Q105 155 147 139 Q188 125 211 103 M55 158 Q116 168 160 145 Q190 132 215 117', cream, 4)
      pathStroke(ctx, 'M99 121 Q131 109 147 86 M116 114 Q101 100 116 93 M132 103 Q154 105 154 94 M132 103 Q123 83 132 76', '#3c594c', 3)
      for (const [x, y] of [[83, 115], [99, 85], [164, 81], [176, 112], [89, 175], [124, 184], [174, 166]]) ellipse(ctx, x, y, 3.0, 4.3, gold, 0.7)
      break
    case 'rabbit':
      pathStroke(ctx, 'M65 32 C76 44 86 68 91 92 M193 35 Q181 57 172 92', strawberry, 11)
      ellipse(ctx, 104, 157, 7.5, 9.5, ink, -0.12)
      ellipse(ctx, 156, 156, 7.5, 9.5, ink, 0.12)
      ellipse(ctx, 130, 166, 5, 3.5, strawberry)
      pathStroke(ctx, 'M130 171 V176 Q122 186 117 177 M130 176 Q137 184 144 176', ink, 3)
      ellipse(ctx, 85, 176, 10, 5.5, strawberry)
      ellipse(ctx, 175, 174, 10, 5.5, strawberry)
      for (const x of [111, 131, 150]) star(ctx, x, 204 + (x % 3), 7, ink, 5)
      break
    case 'giyeok':
      pathStroke(ctx, 'M65 81 C105 63 140 78 180 64 C195 101 182 151 195 199', cream, 5)
      for (const [x, y] of [[87, 65], [134, 61], [171, 106], [179, 158], [165, 191]]) star(ctx, x, y, 10, gold)
      break
    case 'nieun':
      pathStroke(ctx, 'M69 61 C81 96 67 151 83 185 C124 178 166 193 196 174', cream, 5)
      for (const [x, y] of [[86, 71], [95, 116], [72, 161], [117, 191], [170, 188]]) star(ctx, x, y, 10, gold, 5)
      break
    case 'hieut':
      for (const [x, y, s] of [[62, 66, 10], [99, 67, 5], [130, 62, 11], [165, 66, 5], [193, 65, 9], [127, 123, 9], [167, 141, 7], [173, 178, 10], [126, 209, 12], [91, 184, 7], [86, 146, 10]]) {
        star(ctx, x, y, s, (x + y) % 2 ? cream : gold)
      }
      break
  }

  if (variant % 3 === 2) {
    for (const [x, y, radius] of [[65, 123, 2], [177, 152, 2.8], [154, 62, 2.6], [88, 191, 3.5], [190, 92, 2.2]]) {
      ellipse(ctx, x, y, radius, radius, cream)
    }
  }
}

function hasOnlyMessage(drawing) {
  return Boolean(drawing.message && !drawing.strokes?.length)
}

function noteLines(ctx, message, width, count = Infinity) {
  const text = message.trim().replace(/\r\n?/g, '\n')
  const characters = segmenter ? Array.from(segmenter.segment(text), ({ segment }) => segment) : Array.from(text)
  const lines = []
  let line = []
  function fits(characters, suffix = '') {
    return ctx.measureText(characters.join('') + suffix).width <= width
  }
  for (const character of characters) {
    if (character === '\n' || (line.length && !fits([...line, character]))) {
      if (lines.length < count - 1) {
        lines.push(line.join('').trimEnd())
        line = character === '\n' || character === ' ' ? [] : [character]
        continue
      }
      while (line.length && !fits(line, '…')) line.pop()
      lines.push(line.join('').trimEnd() + '…')
      return lines
    }
    line.push(character)
  }
  lines.push(line.join('').trimEnd())
  return lines
}

function paintNote(ctx, message, accent) {
  const paper = ctx.createLinearGradient(25, 38, 228, 221)
  paper.addColorStop(0, '#fff5dc')
  paper.addColorStop(1, '#ead9b8')
  const path = shapePath('note')
  ctx.fillStyle = paper
  ctx.fill(path)
  pathStroke(ctx, path, '#ffefd5', 2.6)
  ctx.save()
  ctx.clip(path)
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.19
  ctx.fill(new Path2D('M192 34 L231 71 L194 71 Q189 71 192 34 Z'))
  ctx.globalAlpha = 1
  pathStroke(ctx, 'M45 67 H74', accent, 6)
  pathStroke(ctx, 'M45 197 Q92 195 121 196', accent, 2.1)
  star(ctx, 205, 198, 9, accent)

  ctx.font = '700 27px "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#362c29'
  const lines = noteLines(ctx, message, 174, 3)
  lines.forEach((line, index) => ctx.fillText(line, 42, 84 + index * 33))
  ctx.restore()
}

function paintMessageBadge(ctx) {
  const path = shapePath('messageBadge')
  pathStroke(ctx, path, '#483230', 3)
  ctx.fillStyle = '#fff2d7'
  ctx.fill(path)
  pathStroke(ctx, 'M184 195 H220 M184 207 H208', '#604837', 3.6)
}

export function paintDrawing(canvas, drawing, view) {
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!drawing) return

  const { template, color, strokes = [] } = drawing
  const theme = THEMES[drawing.theme] ?? THEMES[DEFAULT_THEME]
  ctx.save()
  ctx.scale(canvas.width / PAPER_SIZE, canvas.height / PAPER_SIZE)
  if (view) {
    ctx.translate(PAPER_SIZE / 2, PAPER_SIZE / 2)
    ctx.scale(view.zoom, view.zoom)
    ctx.translate(-view.x * PAPER_SIZE, -view.y * PAPER_SIZE)
  }
  if (hasOnlyMessage(drawing)) {
    paintNote(ctx, drawing.message, color ?? theme.colors[0])
  } else {
    ctx.drawImage(paperSurface(template, color ?? theme.colors[0], Boolean(view)), 0, 0, PAPER_SIZE, PAPER_SIZE)
    ctx.save()
    ctx.clip(shapePath(template), 'evenodd')
    if (drawing.sample != null) paintDecorations(ctx, template, drawing.sample)
    for (const stroke of strokes) paintStroke(ctx, stroke)
    ctx.restore()
    if (drawing.message) paintMessageBadge(ctx)
  }
  ctx.restore()
}

export function createArtworkCapture(drawing) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const theme = THEMES[drawing.theme] ?? THEMES[DEFAULT_THEME]
  const name = drawing.artistName?.trim()
  const width = 1024
  const margin = 60
  const contentWidth = width - margin * 2
  const drawingSize = 624
  const bodyTop = name ? 222 : 184
  const fontFamily = '"Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif'
  const writingFont = `500 40px ${fontFamily}`
  const lineHeight = 62
  const hasDrawing = !hasOnlyMessage(drawing)

  ctx.font = writingFont
  const lines = drawing.message ? noteLines(ctx, drawing.message, contentWidth) : []
  const writingTop = bodyTop + (hasDrawing ? drawingSize + (lines.length ? 32 : 0) : 14)
  const height = writingTop + lines.length * lineHeight + margin
  // Long messages can contain many explicit line breaks even within the character limit.
  const scale = Math.min(1, 4096 / height)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  ctx.scale(canvas.width / width, canvas.height / height)
  ctx.textBaseline = 'top'

  ctx.fillStyle = '#fffdf8'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#285846'
  ctx.font = `700 28px ${fontFamily}`
  ctx.fillText(`우리 반 그림전 · ${theme.name}`, margin, 48)
  ctx.fillStyle = '#282b25'
  ctx.font = `800 54px ${fontFamily}`
  ctx.fillText(theme.title, margin, 88)
  if (name) {
    ctx.font = `600 30px ${fontFamily}`
    ctx.fillText(name, margin, 156, contentWidth)
  }
  ctx.fillStyle = '#d9ceba'
  ctx.fillRect(margin, bodyTop - 15, contentWidth, 2)

  if (hasDrawing) {
    const artwork = makeSurface(drawingSize)
    paintDrawing(artwork, { ...drawing, message: '' })
    ctx.fillStyle = '#f8f4ea'
    ctx.fillRect(margin, bodyTop, contentWidth, drawingSize)
    ctx.drawImage(artwork, (width - drawingSize) / 2, bodyTop)
  }
  ctx.fillStyle = '#282b25'
  ctx.font = writingFont
  lines.forEach((line, index) => ctx.fillText(line, margin, writingTop + index * lineHeight))
  return canvas
}

export function sampleDrawings(theme) {
  const templateOrder = [1, 2, 0, 1, 2, 0, 2, 0, 1, 2]
  const colorOrder = [1, 2, 0, 1, 0, 2, 2, 1, 0, 1]
  return templateOrder.map((index, sample) => {
    const template = theme.templates[index]
    return {
      id: `sample-${theme.id}-${sample}`,
      theme: theme.id,
      template: template.id,
      color: theme.colors[colorOrder[sample]],
      strokes: [],
      sample,
    }
  })
}

// The middle is filled first so a small class still gets a complete composition.
const WIDE_LAYOUT = [
  [0.48, 0.59, 0.31, -0.14], [0.27, 0.55, 0.26, 0.19], [0.69, 0.54, 0.25, 0.13],
  [0.15, 0.72, 0.24, -0.18], [0.82, 0.72, 0.26, 0.12], [0.54, 0.83, 0.24, 0.08],
  [0.88, 0.36, 0.24, 0.25], [0.12, 0.34, 0.22, -0.28], [0.32, 0.82, 0.21, -0.13],
  [0.68, 0.80, 0.20, -0.26],
]
const TALL_LAYOUT = [
  [0.50, 0.59, 0.29, -0.14], [0.19, 0.47, 0.25, 0.19], [0.80, 0.47, 0.23, 0.13],
  [0.18, 0.69, 0.23, -0.18], [0.82, 0.69, 0.24, 0.12], [0.48, 0.81, 0.23, 0.08],
  [0.84, 0.29, 0.19, 0.19], [0.15, 0.29, 0.19, -0.22], [0.16, 0.87, 0.18, -0.13],
  [0.65, 0.92, 0.18, -0.26],
]
const PARTICLE_COUNTS = { christmas: 52, halloween: 30, chuseok: 34, hangeul: 33 }
const PARTICLE_INKS = { christmas: '#ebf8e7', halloween: '#ffc07b', chuseok: '#f5d98e', hangeul: '#f3c37b' }
const PAGE_INTERVAL = 12500

export function createWall(canvas, onSelectDrawing) {
  const ctx = canvas.getContext('2d')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const rand = randomWithSeed(8838)
  const particles = Array.from({ length: 52 }, () => ({
    x: rand(), y: rand(), size: rand(), phase: rand() * Math.PI * 2, speed: 0.6 + rand(),
  }))
  const artCache = new Map()
  const clickable = typeof onSelectDrawing === 'function'
  const hitTargets = []
  let width = 0
  let height = 0
  let density = 1
  let themeId = DEFAULT_THEME
  let current = []
  let realIds = new Set()
  let samples = false
  let hasState = false
  let lastFeatured
  let featuredAt = 0
  let pageStartedAt = performance.now()
  let renderedAt = -Infinity
  let frameRequest = 0
  let pageTimer = 0
  let pointer
  let hoveredId
  let active = true

  function refreshSize() {
    const rect = canvas.getBoundingClientRect()
    density = Math.min(window.devicePixelRatio || 1, 1.75)
    width = Math.round(rect.width)
    height = Math.round(rect.height)
    canvas.width = Math.max(1, Math.round(width * density))
    canvas.height = Math.max(1, Math.round(height * density))
    pointer = undefined
    render(performance.now())
  }

  function tile(drawing) {
    if (!artCache.has(drawing.id)) {
      const image = makeSurface(PAPER_PIXELS)
      paintDrawing(image, drawing)
      if (artCache.size === MAX_CACHE) artCache.delete(artCache.keys().next().value)
      artCache.set(drawing.id, image)
    }
    return artCache.get(drawing.id)
  }

  function dust(seconds, still) {
    ctx.save()
    const ink = PARTICLE_INKS[themeId]
    const rise = themeId === 'christmas' ? 0.012 : -0.008
    for (let index = 0; index < PARTICLE_COUNTS[themeId]; index++) {
      const { x, y, size, phase, speed } = particles[index]
      const fy = (y + seconds * speed * rise) % 1
      const px = x * width + Math.sin(seconds * 0.6 + phase) * 10
      const py = (fy + 1) % 1 * height
      const flicker = still ? 0.7 : 0.58 + Math.sin(seconds * 1.1 * speed + phase) * 0.27
      ctx.globalAlpha = (0.22 + size * 0.65) * flicker
      if (size > 0.86 && (themeId !== 'christmas' || size > 0.95)) {
        star(ctx, px, py, 2.5 + size * 1.7, ink)
      } else {
        ellipse(ctx, px, py, 0.6 + size * 1.4, 0.6 + size * 1.4, ink)
      }
    }
    ctx.restore()
  }

  function findDrawing(point) {
    if (!point) return undefined
    for (let index = hitTargets.length - 1; index >= 0; index--) {
      const { drawing, x, y, size, rotation } = hitTargets[index]
      const dx = point.x - x
      const dy = point.y - y
      const cos = Math.cos(rotation)
      const sin = Math.sin(rotation)
      const localX = dx * cos + dy * sin
      const localY = dy * cos - dx * sin
      const { nameTag } = hitTargets[index]
      if (nameTag && Math.abs(localX) <= nameTag.width / 2 && localY >= nameTag.y && localY <= nameTag.y + nameTag.height) return drawing
      const paperX = (0.5 + localX / size) * PAPER_SIZE
      const paperY = (0.5 + localY / size) * PAPER_SIZE
      if (paperX < 0 || paperY < 0 || paperX > PAPER_SIZE || paperY > PAPER_SIZE) continue
      const textOnly = hasOnlyMessage(drawing)
      if (containsPaper(textOnly ? 'note' : drawing.template, paperX, paperY) ||
        (!textOnly && drawing.message && containsPaper('messageBadge', paperX, paperY))) {
        return drawing
      }
    }
    return undefined
  }

  function updateHover() {
    const nextId = findDrawing(pointer)?.id
    if (nextId === hoveredId) return false
    hoveredId = nextId
    canvas.style.cursor = hoveredId ? 'pointer' : ''
    return true
  }

  function eventPoint(event) {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return undefined
    return {
      x: (event.clientX - rect.left) * width / rect.width,
      y: (event.clientY - rect.top) * height / rect.height,
    }
  }

  function hover(event) {
    pointer = event.pointerType === 'touch' ? undefined : eventPoint(event)
    if (updateHover() && reducedMotion.matches) render(performance.now())
  }

  function leave() {
    pointer = undefined
    if (updateHover() && reducedMotion.matches) render(performance.now())
  }

  function select(event) {
    const drawing = findDrawing(eventPoint(event))
    if (drawing) onSelectDrawing(drawing)
  }

  function render(time) {
    let hitCount = 0
    if (!active || !width || !height) return
    const still = reducedMotion.matches
    const seconds = still ? 0 : time / 1000
    ctx.setTransform(density, 0, 0, density, 0, 0)
    ctx.clearRect(0, 0, width, height)
    dust(seconds, still)

    const layout = width / height > 1.25 ? WIDE_LAYOUT : TALL_LAYOUT
    const pageCount = Math.max(1, Math.ceil(current.length / layout.length))
    const index = Math.floor((time - pageStartedAt) / PAGE_INTERVAL) % pageCount
    const offset = index * layout.length
    const visibleCount = Math.min(layout.length, current.length - offset)

    for (let slot = 0; slot < visibleCount; slot++) {
      const drawing = current[offset + slot]
      const [relativeX, relativeY, relativeSize, angle] = layout[slot]
      const featured = !still && drawing.id === lastFeatured
      const age = (time - featuredAt) / 1000
      const appear = featured ? Math.max(0, Math.min(age / 0.33, 1)) : 1
      const bump = featured && age < 1 ? Math.sin(Math.PI * appear) * 0.12 : 0
      const motion = still ? 0 : slot * 1.97 + seconds * (0.78 + (slot % 3) * 0.09)
      const x = relativeX * width + (still ? 0 : Math.sin(motion * 0.72) * 4.5)
      const y = relativeY * height + (still ? 0 : Math.cos(motion) * 5.5) + (1 - appear) * 27
      const unit = Math.min(height, width * 1.15)
      const size = unit * relativeSize * (0.79 + appear * 0.21 + bump)
      const rotation = angle + (still ? 0 : Math.sin(motion * 0.57) * 0.043)

      if (featured && age > 0 && age < 1.35) {
        ctx.save()
        ctx.globalAlpha = Math.pow(1 - age / 1.35, 1.55) * 0.95
        const radius = size * (0.36 + Math.sqrt(age) * 0.5)
        for (let index = 0; index < 12; index++) {
          const ray = index * Math.PI / 6 + 0.25
          const spread = radius * (0.86 + (index % 3) * 0.12)
          star(ctx, x + Math.cos(ray) * spread, y + Math.sin(ray) * spread, 5 + (index % 3) * 2.5, PARTICLE_INKS[themeId])
        }
        ctx.restore()
      }

      ctx.save()
      ctx.globalAlpha = appear
      ctx.translate(x, y)
      ctx.rotate(rotation)
      ctx.shadowColor = drawing.id === hoveredId ? 'rgba(255, 239, 202, .76)' : 'rgba(9, 5, 20, .56)'
      ctx.shadowOffsetY = 7
      ctx.shadowBlur = 13
      ctx.drawImage(tile(drawing), -size / 2, -size / 2, size, size)
      let nameTag
      if (drawing.artistName) {
        const fontSize = Math.max(11, Math.min(24, size * 0.14))
        ctx.font = `800 ${fontSize}px "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif`
        const tagWidth = Math.min(size, ctx.measureText(drawing.artistName).width + 16)
        const tagHeight = fontSize + 8
        const tagY = size * 0.48 - tagHeight
        nameTag = { width: tagWidth, height: tagHeight, y: tagY }
        ctx.shadowColor = 'transparent'
        ctx.fillStyle = '#b5d6c5'
        ctx.beginPath()
        ctx.roundRect(-tagWidth / 2, tagY, tagWidth, tagHeight, 5)
        ctx.fill()
        ctx.fillStyle = '#232f29'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(drawing.artistName, 0, tagY + tagHeight / 2, Math.max(1, tagWidth - 12))
      }
      ctx.restore()

      if (clickable && drawing.status === 'published' && appear > 0.25) {
        const target = hitTargets[hitCount] ?? {}
        target.drawing = drawing
        target.x = x
        target.y = y
        target.size = size
        target.rotation = rotation
        target.nameTag = nameTag
        hitTargets[hitCount++] = target
      }
    }
    hitTargets.length = hitCount
    if (clickable) updateHover()
  }

  function tick(time) {
    if (time - renderedAt >= 29) {
      renderedAt = time
      render(time)
    }
    frameRequest = requestAnimationFrame(tick)
  }

  function refreshMotion() {
    cancelAnimationFrame(frameRequest)
    clearInterval(pageTimer)
    if (!active) return
    render(performance.now())
    if (!reducedMotion.matches) {
      frameRequest = requestAnimationFrame(tick)
    } else {
      pageTimer = window.setInterval(() => render(performance.now()), PAGE_INTERVAL)
    }
  }

  const resize = new ResizeObserver(refreshSize)
  resize.observe(canvas)
  reducedMotion.addEventListener('change', refreshMotion)
  if (clickable) {
    canvas.addEventListener('pointermove', hover)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('click', select)
  }
  refreshSize()
  refreshMotion()

  return {
    setActive(next) {
      if (active === next) return
      active = next
      if (!active) {
        pointer = undefined
        hitTargets.length = 0
        updateHover()
      }
      refreshMotion()
    },

    set(nextTheme, drawings, showSamples) {
      const resolvedTheme = THEMES[nextTheme]?.id ?? DEFAULT_THEME
      const sameTheme = resolvedTheme === themeId
      const nextSamples = Boolean(showSamples && !drawings.length)
      const nextIds = new Set(drawings.map(({ id }) => id))
      const fresh = hasState && sameTheme && drawings.findLast(({ id }) => !realIds.has(id))
      hasState = true
      if (sameTheme && samples === nextSamples && realIds.size === nextIds.size && [...nextIds].every(id => realIds.has(id))) return
      if (!sameTheme || fresh || samples !== nextSamples || nextIds.size !== realIds.size) {
        pageStartedAt = performance.now()
      }
      if (fresh) {
        lastFeatured = fresh.id
        featuredAt = pageStartedAt
      } else {
        lastFeatured = undefined
      }
      themeId = resolvedTheme
      realIds = nextIds
      samples = nextSamples
      current = samples ? sampleDrawings(THEMES[themeId]) : [...drawings].reverse()
      if (fresh) current = [fresh, ...current.filter(({ id }) => id !== fresh.id)]
      render(performance.now())
    },

    destroy() {
      resize.disconnect()
      reducedMotion.removeEventListener('change', refreshMotion)
      cancelAnimationFrame(frameRequest)
      clearInterval(pageTimer)
      artCache.clear()
      if (clickable) {
        canvas.removeEventListener('pointermove', hover)
        canvas.removeEventListener('pointerleave', leave)
        canvas.removeEventListener('click', select)
        canvas.style.cursor = ''
      }
    },
  }
}
