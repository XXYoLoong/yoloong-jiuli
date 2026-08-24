(function (global) {
/**
 * 九天云阙 — WebGL cloud layer + CSS stars fallback.
 */
function initHomeVisuals(root) {
  if (!root || root.dataset.visualsInit === '1') return
  root.dataset.visualsInit = '1'

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    || localStorage.getItem('miaomiao-reduce-motion') === '1'

  const webglHost = document.createElement('div')
  webglHost.className = 'sky-webgl'
  webglHost.setAttribute('aria-hidden', 'true')
  root.prepend(webglHost)

  const starsHost = document.createElement('div')
  starsHost.className = 'sky-stars'
  starsHost.setAttribute('aria-hidden', 'true')
  root.prepend(starsHost)

  if (!reduced) {
    initWebGLClouds(webglHost)
    initCanvasStars(starsHost)
  }
}

function initWebGLClouds(host) {
  const canvas = document.createElement('canvas')
  canvas.className = 'sky-webgl-canvas'
  host.append(canvas)
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false })
  if (!gl) return

  const vert = `
    attribute vec2 a_pos;
    void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
  `
  const frag = `
    precision mediump float;
    uniform vec2 u_res;
    uniform float u_time;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p);
      float a = hash(i); float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }
    float fbm(vec2 p) {
      float v = 0.0; float a = 0.5;
      for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.0; a *= 0.5; }
      return v;
    }
    void main() {
      vec2 uv = gl_FragCoord.xy / u_res;
      vec2 p = vec2(uv.x * 2.2 + u_time * 0.012, uv.y * 1.4 + u_time * 0.006);
      float clouds = fbm(p * 1.8);
      float mist = smoothstep(0.35, 0.85, clouds);
      float horizon = smoothstep(0.0, 0.55, uv.y);
      vec3 col = mix(vec3(0.02, 0.05, 0.09), vec3(0.08, 0.14, 0.18), horizon);
      col += vec3(0.12, 0.22, 0.28) * mist * 0.35;
      col += vec3(0.85, 0.75, 0.45) * mist * horizon * 0.08;
      gl_FragColor = vec4(col, mist * 0.55 * horizon);
    }
  `

  const program = createProgram(gl, vert, frag)
  if (!program) return
  gl.useProgram(program)

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(program, 'a_pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

  const uRes = gl.getUniformLocation(program, 'u_res')
  const uTime = gl.getUniformLocation(program, 'u_time')
  let start = performance.now()

  function resize() {
    const rect = host.getBoundingClientRect()
    const w = Math.max(1, Math.floor(rect.width))
    const h = Math.max(1, Math.floor(rect.height))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      gl.viewport(0, 0, w, h)
    }
  }

  function draw() {
    resize()
    const t = (performance.now() - start) / 1000
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(uRes, canvas.width, canvas.height)
    gl.uniform1f(uTime, t)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    host._raf = requestAnimationFrame(draw)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(host)
  draw()
  host._webglCleanup = () => {
    cancelAnimationFrame(host._raf)
    observer.disconnect()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

function initCanvasStars(host) {
  const canvas = document.createElement('canvas')
  canvas.className = 'sky-canvas'
  host.append(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const stars = []
  const count = 48

  function resize() {
    const rect = host.parentElement?.getBoundingClientRect() || host.getBoundingClientRect()
    canvas.width = rect.width
    canvas.height = rect.height
    stars.length = 0
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: Math.random() * 1.2 + 0.3,
        a: Math.random() * 0.5 + 0.2,
        speed: Math.random() * 0.15 + 0.05,
      })
    }
  }

  let frame = 0
  function draw() {
    frame += 1
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const star of stars) {
      star.y -= star.speed
      if (star.y < 0) {
        star.y = canvas.height
        star.x = Math.random() * canvas.width
      }
      const twinkle = star.a + Math.sin(frame * 0.02 + star.x) * 0.15
      ctx.fillStyle = `rgba(200, 230, 255, ${Math.max(0.1, twinkle)})`
      ctx.beginPath()
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2)
      ctx.fill()
    }
    host._starRaf = requestAnimationFrame(draw)
  }

  resize()
  draw()
  const observer = new ResizeObserver(resize)
  observer.observe(host.parentElement || host)
  host._starCleanup = () => {
    cancelAnimationFrame(host._starRaf)
    observer.disconnect()
  }
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER)
  const fs = gl.createShader(gl.FRAGMENT_SHADER)
  gl.shaderSource(vs, vertSrc)
  gl.shaderSource(fs, fragSrc)
  gl.compileShader(vs)
  gl.compileShader(fs)
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    return null
  }
  const program = gl.createProgram()
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}

function destroyHomeVisuals(root) {
  root?.querySelector('.sky-webgl')?._webglCleanup?.()
  root?.querySelector('.sky-stars')?._starCleanup?.()
  if (root) {
    root.dataset.visualsInit = ''
    root.querySelector('.sky-webgl')?.remove()
    root.querySelector('.sky-stars')?.remove()
  }
}

  global.MiaoMiaoVisuals = { initHomeVisuals, destroyHomeVisuals };
})(window);
