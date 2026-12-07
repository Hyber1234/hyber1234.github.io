/**
 * Full-screen background: black liquid shader (public/liquid.glsl).
 * Mouse movement drags/swirls it, clicks (and taps) send ripples.
 */
const RENDER_SCALE = 0.5; // render at half resolution — it's soft anyway, and much cheaper
const MAX_CLICKS = 4;

export async function initLiquid(canvas: HTMLCanvasElement, url = '/liquid.glsl') {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return;
  gl.getExtension('OES_standard_derivatives');

  const fragSrc = await (await fetch(url)).text();
  const vertSrc = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = (n: string) => gl.getUniformLocation(prog, n);
  const uRes = U('u_resolution');
  const uTime = U('u_time');
  const uMouse = U('u_mouse');
  const uVel = U('u_mouseVel');
  const uClicks = U('u_clicks');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  const time = () => (performance.now() - start) / 1000;

  /* ---------- Input ---------- */
  let target = { x: innerWidth / 2, y: innerHeight / 2 };
  const mouse = { ...target };
  const vel = { x: 0, y: 0 };
  const clicks = new Float32Array(MAX_CLICKS * 4);
  let nextClick = 0;

  window.addEventListener('pointermove', (e) => { target = { x: e.clientX, y: e.clientY }; }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    const i = nextClick++ % MAX_CLICKS;
    clicks.set([e.clientX * scale(), (innerHeight - e.clientY) * scale(), time(), 1], i * 4);
  }, { passive: true });

  /* ---------- Size ---------- */
  const scale = () => Math.min(window.devicePixelRatio || 1, 2) * RENDER_SCALE;
  const resize = () => {
    const s = scale();
    const w = Math.round(innerWidth * s);
    const h = Math.round(innerHeight * s);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };
  window.addEventListener('resize', resize);
  resize();

  /* ---------- Loop ---------- */
  let raf = 0;
  const frame = () => {
    const s = scale();
    // smooth the cursor and derive a velocity that decays when it stops
    const px = mouse.x, py = mouse.y;
    mouse.x += (target.x - mouse.x) * 0.12;
    mouse.y += (target.y - mouse.y) * 0.12;
    const h = innerHeight || 1;
    vel.x = vel.x * 0.9 + ((mouse.x - px) / h) * 0.1 * 6;
    vel.y = vel.y * 0.9 + (-(mouse.y - py) / h) * 0.1 * 6;

    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, reduceMotion ? 0 : time());
    gl.uniform2f(uMouse, mouse.x * s, (innerHeight - mouse.y) * s);
    gl.uniform2f(uVel, vel.x, vel.y);
    gl.uniform4fv(uClicks, clicks);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) raf = requestAnimationFrame(frame);
  });
  raf = requestAnimationFrame(frame);
  canvas.classList.add('is-ready');
}
