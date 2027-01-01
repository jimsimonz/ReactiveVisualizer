// Runs the plugin's own visualizers in the page. Its shaders and visualizers come from data.js, which build.mjs
// makes from Source/Shaders.h and Visualizers/. This is Source/StageRenderer.cpp and Source/Analyser.cpp again, in short.
{
const { shaders: S, visualizers } = window.PV;
const $ = id => document.getElementById(id);
const canvas = $('stage'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---- The sound: our demo track, or the visitor's file. The picture reads the samples itself.
let audio, source, rate = 44100, startedAt = 0, playing = false, samples = new Float32Array(1);

const position = () => Math.floor((playing ? audio.currentTime - startedAt - (audio.outputLatency || 0) : performance.now() / 1000) * rate);

function play(buffer, from = 0) {
  source?.stop();
  source = audio.createBufferSource(); source.buffer = buffer; source.loop = true;
  source.connect(audio.destination); source.start(0, from);
  startedAt = audio.currentTime - from; playing = true; readTo = null; buttons();
}
let current = null, own = false;
const buttons = () => { $('play').textContent = playing ? 'Stop' : own ? 'Play your track' : 'Play the demo track'; $('play').setAttribute('aria-pressed', playing); };
const wake = () => { audio ??= new AudioContext(); return audio.resume(); };
$('play').onclick = async () => {
  if (playing) { source.stop(); source = null; playing = false; readTo = null; return buttons(); }
  await wake();
  try { if (!current) await demo(); } catch { $('play').textContent = 'Play the demo track'; $('heard').textContent = "The demo track didn't load. Try again, or try your own track."; return; }
  play(current); window.PVtell?.(own ? 'own_track' : 'demo_play');
};
const mix = b => { const out = new Float32Array(b.length); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / b.numberOfChannels; } return out; };
// demo.js holds demo.mp3 as text, so that it opens from a folder too. The file runs on 0.1 s past both ends of the
// loop: cutting the loop's exact length from inside it repeats without a gap, whatever a browser adds at the start.
async function demo() {
  $('play').textContent = 'Loading...';
  await new Promise((done, fail) => { const s = document.createElement('script'); s.src = 'demo.js'; s.onload = done; s.onerror = fail; document.head.append(s); });
  const all = await audio.decodeAudioData(Uint8Array.from(atob(window.PVdemo), c => c.charCodeAt(0)).buffer);
  const from = Math.round(.06 * all.sampleRate), length = Math.round(1946483 / 44100 * all.sampleRate);
  current = audio.createBuffer(all.numberOfChannels, length, all.sampleRate);
  for (let c = 0; c < all.numberOfChannels; c++) current.copyToChannel(all.getChannelData(c).subarray(from, from + length), c);
  samples = mix(current); rate = current.sampleRate;
}
async function open(file) {
  if (!file) return;
  const say = $('heard'); say.textContent = `Opening ${file.name}...`;
  try {
    await wake();
    const b = await audio.decodeAudioData(await file.arrayBuffer());
    samples = mix(b); rate = b.sampleRate; current = b; own = true; play(b); window.PVtell?.('own_track'); drawWave(); say.textContent = `Playing ${file.name}. It stays on your computer.`;
  } catch { say.textContent = `Your browser can't play ${file.name}. Try an MP3 or WAV file.`; }
}
$('file').onchange = e => open(e.target.files[0]);
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); open(e.dataTransfer.files[0]); });

// ---- The track in the DAW: its shape, where it has got to, and the level on the master
let shape = window.PV.peaks.map(x => x / 99);
function drawWave() {
  const c = $('wave'), w = c.width = Math.round(c.clientWidth * Math.min(devicePixelRatio || 1, 2)), h = c.height = Math.round(c.clientHeight * Math.min(devicePixelRatio || 1, 2)), g = c.getContext('2d');
  if (own) { shape = Array(600).fill(0); const step = Math.max(1, samples.length / 60000); for (let i = 0; i < samples.length; i += step) { const at = Math.floor(i / samples.length * 600); shape[at] = Math.max(shape[at], Math.abs(samples[i | 0])); } const top = Math.max(.01, ...shape); shape = shape.map(x => x / top); }
  g.fillStyle = '#77777c';
  for (let x = 0; x < w; x++) { const y = Math.max(1, shape[Math.floor(x / w * 600)] * h * .92); g.fillRect(x, (h - y) / 2, 1, y); }
}
let drawnTime = -1;
function drawTrack() {
  const long = current?.duration ?? 1, at = playing ? Math.max(0, position() / rate) % long : 0, s = Math.floor(at);
  $('head').style.transform = `translateX(${at / long * $('clip').clientWidth}px)`;
  if (s !== drawnTime) { drawnTime = s; $('time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
}
$('clip').onclick = async e => { // plays from there
  const box = $('clip').getBoundingClientRect(), part = clamp((e.clientX - box.left) / box.width, 0, .999);
  if (!current) await $('play').onclick();
  if (current) { await wake(); play(current, part * current.duration); }
};
new ResizeObserver(drawWave).observe($('clip'));

// ---- What the visualizers react to
const N = 2048, hop = 512, bands = 64;
const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2), spectrum = new Float32Array(bands), target = new Float32Array(bands);
const now = { bass: 0, mid: 0, high: 0, level: 0, kick: 0 }, aim = { bass: 0, mid: 0, high: 0, level: 0 }, peaks = { bass: 0, mid: 0, high: 0, level: 0 }, floors = { bass: .02, mid: .01, high: .003, level: .02 };
let readTo = null, before = 0, before2 = 0, meanRise = 0, bigRise = 0, sinceKick = 1, newKick = 0;

function analyse(end) {
  let power = 0;
  for (let i = 0, j = 0; i < N; i++) {
    const s = samples[((end - N + i) % samples.length + samples.length) % samples.length];
    if (i >= N - hop * 2) power += s * s;
    re[j] = s * hann[i]; im[j] = 0;
    let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j |= bit;
  }
  for (let len = 2; len <= N; len <<= 1) for (let from = 0, half = len / 2, step = N / len; from < N; from += len) for (let k = 0; k < half; k++) {
    const c = cos[k * step], s = sin[k * step], p = from + k, q = p + half, br = re[q] * c - im[q] * s, bi = re[q] * s + im[q] * c;
    re[q] = re[p] - br; im[q] = im[p] - bi; re[p] += br; im[p] += bi;
  }
  const hz = rate / N, scale = 4 / N, dt = hop / rate;
  for (let i = 0; i < N / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  const band = (lo, hi) => { let sum = 0; for (let i = Math.max(1, Math.ceil(lo / hz)); i <= Math.min(N / 2 - 1, hi / hz); i++) sum += (mag[i] * scale) ** 2; return Math.sqrt(sum); };
  const gain = (k, v) => { peaks[k] = Math.max(v, peaks[k] * Math.exp(-dt / 8), floors[k]); aim[k] = v / peaks[k]; };
  const low = band(30, 180);
  gain('bass', low); gain('mid', band(200, 3000)); gain('high', band(3000, 14000)); gain('level', Math.sqrt(power / (hop * 2)));
  const rise = Math.max(0, low - before2) / peaks.bass; sinceKick += dt; bigRise = Math.max(rise, bigRise * Math.exp(-dt / 3));
  if (rise > .25 && rise > meanRise * 2 && rise > bigRise * .6 && sinceKick > .16) { newKick = 1; sinceKick = 0; }
  meanRise += (rise - meanRise) * Math.min(1, dt / .8); before2 = before; before = low;
  for (let b = 0; b < bands; b++) {
    const f0 = 40 * 400 ** (b / bands), f1 = 40 * 400 ** ((b + 1) / bands), x = .5 * (f0 + f1) / hz, i = clamp(x | 0, 0, N / 2 - 2);
    let peak = mag[i] + (x - i) * (mag[i + 1] - mag[i]);
    for (let k = Math.ceil(f0 / hz); k <= f1 / hz && k < N / 2; k++) peak = Math.max(peak, mag[k]);
    target[b] = clamp((20 * Math.log10(Math.max(1e-6, peak * scale)) + 3 * Math.log2(Math.max(1, f0 / 100)) + 62) / 56, 0, 1);
  }
}
// The analysis hears a beat about 30 ms late, and a frame takes about 30 ms to reach the screen. The track is all here, so listen that much ahead.
const ahead = .06;
function listen(dt) {
  if (!playing) { // no music: it only drifts, so that it comes alive with the first beat
    const breath = .16 + .06 * Math.sin(performance.now() / 1400);
    for (const k in aim) now[k] += (breath - now[k]) * Math.min(1, dt * 4);
    now.kick *= Math.exp(-6 * dt); newKick = 0;
    for (let b = 0; b < bands; b++) spectrum[b] += (breath * (1 - b / bands) - spectrum[b]) * Math.min(1, dt * 4);
    return;
  }
  const at = position() + Math.round(ahead * rate);
  if (readTo === null || at < readTo || at - readTo > 8192) readTo = at - hop;
  while (at - readTo >= hop) { readTo += hop; analyse(readTo); }
  const ease = (v, to, up, down) => v + (to - v) * (1 - Math.exp(-dt * (to > v ? up : down)));
  for (const k in aim) now[k] = ease(now[k], aim[k], 18, 5);
  now.kick = Math.max(newKick, now.kick * Math.exp(-6 * dt)); newKick = 0;
  for (let b = 0; b < bands; b++) spectrum[b] = ease(spectrum[b], target[b], 40, 12);
}

// ---- Drawing
const framed = { "Particle Whale": { up: 0.72, near: 0.86, from: 3.4 } }; // for a wide page: what height to look at, how near, and where to start
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
const able = gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
const head = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

function link(vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type); gl.shaderSource(s, head + text); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s); gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const at = {}, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(program, i); at[name] = gl.getUniformLocation(program, name); }
  return { program, at };
}
const shapes = ['galaxy', 'sphere', 'rings', 'tunnel', 'fountain', 'cloud', 'helix'], sources = ['bass', 'mid', 'high', 'level', 'kick'],
      targets = ['scale', 'brightness', 'speed', 'spin', 'burst', 'size', 'hue'];

function make(v) {
  if (v.inputs) {
    const code = v.code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ');
    return { v, ...link(S.screenVertex, S.paintPrelude + '\n' + v.code + '\n' + S.paintMain), screen: true, buffers: [], time: 0, frames: 0, fade: 0,
      hears: /\bi(Bass|Mid|High|Level|Kick)\b/.test(code) || v.inputs.some((x, i) => x === 'sound' && code.includes('iChannel' + i)) };
  }
  const recipe = !!v.shape, ribbon = v.ribbonLength || 0, count = v.particleCount, edges = ribbon ? 2 : 1;
  const made = link(recipe ? S.recipeVertex : S.prelude + '\n' + v.code + '\n' + S.safeVisualize + (ribbon ? S.ribbonMain : S.pointMain), ribbon ? S.ribbonFragment : S.pointFragment);
  const data = [], indices = [], ribbons = ribbon ? count / ribbon : 0;
  let h = 2166136261; for (const c of v.name) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const dice = () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  let seed;
  for (let i = 0; i < count; i++) {
    const place = ribbon ? i % ribbon : 0;
    if (!place) seed = [dice(), dice(), dice(), dice()];
    const c = recipe ? parseInt(v.palette[Math.min(v.palette.length - 1, seed[3] * v.palette.length | 0)].slice(1), 16) : 0xffffff;
    for (let e = 0; e < edges; e++) data.push(...seed, i / (count - 1), ribbon ? place / (ribbon - 1) : 0, ribbons > 1 ? (i / ribbon | 0) / (ribbons - 1) : 0, e ? 1 : -1, place < ribbon - 1 ? 1 : -1, (c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255);
    if (ribbon && place < ribbon - 1) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const vao = gl.createVertexArray(), buffers = [gl.createBuffer()];
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  for (const [name, size, offset] of [['seed', 4, 0], ['index', 1, 4], ['along', 1, 5], ['ribbon', 1, 6], ['side', 1, 7], ['step', 1, 8], ['tint', 3, 9]]) {
    const at = gl.getAttribLocation(made.program, '_idj_' + name);
    if (at >= 0) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 48, offset * 4); }
  }
  if (ribbon) { buffers.push(gl.createBuffer()); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW); }
  gl.bindVertexArray(null);
  return { v, ...made, recipe, ribbon, vao, buffers, n: ribbon ? indices.length : count, time: framed[v.name]?.from ?? 0, spin: 0, fade: 0 };
}
const free = t => { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.framebuffer); };
const drop = s => { gl.deleteProgram(s.program); if (s.canvas) free(s.canvas); if (s.vao) gl.deleteVertexArray(s.vao); s.buffers.forEach(b => gl.deleteBuffer(b)); };

const times = (a, b) => { const m = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) m[c * 4 + r] += a[i * 4 + r] * b[c * 4 + i]; return m; };
let scene, trail = [], blur = [], width = 0, height = 0, turn = 0, shown, leaving, yaw = 0, pitch = .12, drift = 0, passes, spectrumTexture, soundTexture, noiseTexture, detail = 1, frameTime = 1 / 60;

function target2d(w, h) {
  const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); smooth();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  return { texture, framebuffer, w, h };
}
const smooth = () => { for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 1.5), w = Math.max(1, Math.round(canvas.clientWidth * ratio)), h = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (w === width && h === height) return;
  for (const t of [scene, ...trail, ...blur]) if (t) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.framebuffer); }
  canvas.width = width = w; canvas.height = height = h;
  scene = target2d(w, h); trail = [target2d(w, h), target2d(w, h)]; blur = [0, 1].map(() => target2d(Math.max(1, w >> 2), Math.max(1, h >> 2)));
}
const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
const pass = to => { gl.bindFramebuffer(gl.FRAMEBUFFER, to?.framebuffer ?? null); gl.viewport(0, 0, to?.w ?? width, to?.h ?? height); gl.drawArrays(gl.TRIANGLES, 0, 3); };

// Screen shaders, which colour every pixel. They have what Shadertoy gives them.
function hear() {
  const both = new Float32Array(1024), end = position() + Math.round(ahead * rate);
  for (let i = 0; i < 512; i++) {
    const at = clamp(64 * Math.log((i + .5) * (12000 / 512) / 40) / Math.log(400) - .5, 0, 62.999), b = at | 0;
    both[i] = spectrum[b] + (at - b) * (spectrum[b + 1] - spectrum[b]);
    both[i + 512] = .5 + .5 * clamp(samples[((end - 512 + i) % samples.length + samples.length) % samples.length], -1, 1);
  }
  bind(0, soundTexture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 512, 2, 0, gl.RED, gl.FLOAT, both);
}
function paint(s, dt) {
  const scale = Math.min(1, Math.sqrt(1280 * 720 / (width * height))) * detail, w = Math.max(1, width * scale | 0), h = Math.max(1, height * scale | 0);
  if (s.canvas?.w !== w || s.canvas.h !== h) { if (s.canvas) free(s.canvas); s.canvas = target2d(w, h); }
  s.time += dt * (s.hears ? 1 : .5 + .7 * now.level + 1.3 * now.kick);
  const { at } = s, set = (k, x) => gl.uniform1f(at[k] ?? null, x), d = new Date();
  gl.useProgram(s.program);
  gl.uniform3f(at.iResolution ?? null, w, h, 1); set('iTime', s.time); set('iTimeDelta', dt); set('iFrameRate', 60); set('iSampleRate', 44100); gl.uniform1i(at.iFrame ?? null, s.frames++);
  if (yaw || pitch !== .12) { const x = clamp(.5 + yaw / 3, 0, 1) * w, y = clamp(.5 - (pitch - .12) / 2.8, 0, 1) * h; gl.uniform4f(at.iMouse ?? null, x, y, x, y); }
  gl.uniform4f(at.iDate ?? null, d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
  for (const k of sources) set('i' + k[0].toUpperCase() + k.slice(1), now[k]);
  gl.uniform1fv(at['iChannelTime[0]'] ?? null, Array(4).fill(s.time));
  gl.uniform3fv(at['iChannelResolution[0]'] ?? null, s.v.inputs.flatMap(x => x === 'sound' ? [512, 2, 1] : x === 'noise' ? [256, 256, 1] : [0, 0, 1]));
  s.v.inputs.forEach((x, i) => { gl.uniform1i(at['iChannel' + i] ?? null, i); bind(i, x === 'sound' ? soundTexture : x === 'noise' ? noiseTexture : null); });
  pass(s.canvas);
  for (let i = 3; i >= 0; i--) bind(i, null);
}

function draw(s, dt, view, projection) {
  if (s.screen) {
    const { program, at } = passes.showPass;
    gl.useProgram(program); gl.uniform1i(at.scene, 0); gl.uniform1f(at.bright, s.hears ? 1 : .85 + .4 * now.kick); gl.uniform1f(at.fade, s.fade * s.fade * (3 - 2 * s.fade));
    bind(0, s.canvas.texture); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
    return;
  }
  const { v, at } = s, set = (k, x) => gl.uniform1f(at[k] ?? null, x);
  gl.useProgram(s.program);
  gl.uniformMatrix4fv(at._idj_view ?? null, false, times(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -(framed[v.name]?.up ?? 0), -v.cameraDistance * (framed[v.name]?.near ?? 1) * (width < height ? 1.35 : 1), 1]), view));
  gl.uniformMatrix4fv(at._idj_projection ?? null, false, projection);
  set('_idj_pointScale', projection[5] * height * .35); set('_idj_maxPoint', height * .12); set('_idj_fade', s.fade * s.fade * (3 - 2 * s.fade));
  if (s.recipe) {
    const d = [0, 0, 0, 0, 0, 0, 0]; for (const r of v.reactions) d[targets.indexOf(r.target)] += now[r.source] * r.amount;
    s.time += dt * (.15 + v.speed * 1.5) * (1 + d[2] * 2); s.spin = (s.spin + dt * (v.spin + (v.spin < 0 ? -1 : 1) * d[3]) * 1.5) % 6.2831853;
    set('uTime', s.time); set('uShape', shapes.indexOf(v.shape)); set('uSpread', .4 + v.spread * 1.4); set('uSpin', s.spin); set('uTurb', v.turbulence);
    set('uScale', 1 + d[0] * .6); set('uBurst', Math.min(1, d[4])); set('uSize', (.01 + v.size * .07) * (1 + d[5] * 1.5)); set('uBright', 1 + d[1] * 1.5); set('uGlow', v.glow); set('uHue', d[6] * 2.5);
  } else {
    s.time += dt; set('time', s.time); for (const k of sources) set(k, now[k]);
    set('count', v.particleCount); set('ribbons', s.ribbon ? v.particleCount / s.ribbon : 0); gl.uniform1i(at._idj_spectrum ?? null, 0); bind(0, spectrumTexture);
  }
  gl.bindVertexArray(s.vao);
  if (s.ribbon) gl.drawElements(gl.TRIANGLES, s.n, gl.UNSIGNED_INT, 0); else gl.drawArrays(gl.POINTS, 0, s.n);
}

function frame(dt) {
  resize(); listen(dt);
  bind(0, spectrumTexture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, bands, 1, 0, gl.RED, gl.FLOAT, spectrum);
  drift += dt;
  const y = yaw + .33 * Math.sin(drift * .23), p = pitch + .075 * Math.sin(drift * .17), [cx, sx, cy, sy] = [Math.cos(p), Math.sin(p), Math.cos(y), Math.sin(y)];
  const view = times(new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]), new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]));
  const near = .05, far = 30, top = near * .4663, right = top * width / height;
  const projection = new Float32Array([near / right, 0, 0, 0, 0, near / top, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0]);
  let covered = 0;
  if (shown.screen || leaving?.screen) hear();
  for (const s of [leaving, shown]) if (s?.screen) { paint(s, dt); covered = Math.max(covered, s.fade); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene.framebuffer); gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  if (leaving && (leaving.fade -= dt / .6) <= 0) { drop(leaving); leaving = null; }
  if (leaving) draw(leaving, dt, view, projection);
  shown.fade = Math.min(1, shown.fade + dt / .6); draw(shown, dt, view, projection);
  gl.disable(gl.BLEND); gl.bindVertexArray(null);
  const from = trail[turn], to = trail[turn ^= 1], { trailPass: a, blurPass: b, finishPass: c } = passes;
  gl.useProgram(a.program); gl.uniform1i(a.at.scene, 0); gl.uniform1i(a.at.before, 1); gl.uniform1f(a.at.keep, Math.exp(-dt / (.02 + (covered ? 0 : 1.2 * .35 * .35))));
  bind(1, from.texture); bind(0, scene.texture); pass(to);
  gl.useProgram(b.program); gl.uniform1i(b.at.scene, 0); let last = to.texture;
  for (let i = 0; i < 6; i++) { const spread = 1 + (i >> 1); gl.uniform2f(b.at.stride, i % 2 ? 0 : spread / blur[0].w, i % 2 ? spread / blur[0].h : 0); bind(0, last); pass(blur[i % 2]); last = blur[i % 2].texture; }
  gl.useProgram(c.program); gl.uniform1i(c.at.scene, 0); gl.uniform1i(c.at.blurred, 1); gl.uniform1i(c.at.video ?? null, 2); gl.uniform1f(c.at.glow, .8 * (1 - .85 * covered)); gl.uniform1f(c.at.particles, -1);
  bind(2, null); bind(1, blur[1].texture); bind(0, to.texture); pass(null);
  bind(1, null); bind(0, null);
}

// Changes by itself: every 8 bars of the demo track, on the bar, or every 9 seconds. Picking one stops it.
let auto = !still, since = 0, lastPart = -1;
const first = ['Particle Whale', 'Neonwave Sunset', 'Spectrum Strings', 'Topologica', 'Neon Galaxy', 'Kaleidoscope', 'Jellyfish Bloom', 'Elemental Ring', 'Glow Sphere', 'Protophore'];
const order = [...first.map(n => visualizers.find(v => v.name === n)), ...visualizers.filter(v => !first.includes(v.name))];
const setAuto = on => { auto = on; since = 0; lastPart = -1; };
function change(dt) {
  if (!auto) return;
  since += dt;
  let due = since > 9;
  if (playing && !own) { const part = Math.floor(position() / samples.length * 4 + .002); due = lastPart >= 0 && part !== lastPart && since > 3; lastPart = part; }
  if (!due) return;
  let i = order.indexOf(shown.v);
  for (let tries = 0; tries < order.length && !show(order[i = (i + 1) % order.length]); tries++);
}
function show(v) {
  let s; try { s = make(v); } catch (e) { console.error(v.name, e.message); return false; }
  if (leaving) drop(leaving);
  leaving = shown; shown = s; detail = 1; frameTime = 1 / 60;
  for (const b of document.querySelectorAll('#names button')) b.setAttribute('aria-pressed', b.textContent === v.name);
  $('now').textContent = v.name;
  if (v.from) { const a = document.createElement('a'); a.href = v.from; a.textContent = `from Shadertoy, by ${v.by}`; $('now').append(a); }
  since = 0; lastPart = -1;
  return true;
}
function begin() {
  passes = { trailPass: link(S.screenVertex, S.trailFragment), blurPass: link(S.screenVertex, S.blurFragment), finishPass: link(S.screenVertex, S.finishFragment), showPass: link(S.screenVertex, S.showFragment) };
  spectrumTexture = gl.createTexture(); bind(0, spectrumTexture); smooth();
  soundTexture = gl.createTexture(); bind(0, soundTexture); smooth();
  noiseTexture = gl.createTexture(); bind(0, noiseTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from({ length: 262144 }, () => Math.random() * 256)); gl.generateMipmap(gl.TEXTURE_2D);
  resize(); shown = leaving = null; show(visualizers.find(v => v.name === ($('names').querySelector('[aria-pressed=true]')?.textContent ?? 'Particle Whale')));
}
if (!able) document.body.classList.add('flat'); // the poster stays
else {
  visualizers.sort((a, b) => (b.name === 'Particle Whale') - (a.name === 'Particle Whale')); // the one it opens with goes first
  for (const v of visualizers) {
    const b = document.createElement('button'), i = new Image();
    i.src = `shots/${v.name.toLowerCase().replaceAll(' ', '-')}.webp`; i.alt = ''; i.width = 480; i.height = 270;
    const label = document.createElement('span'); label.textContent = v.name;
    b.append(i, label); b.onclick = () => { setAuto(false); show(v); $('player').scrollIntoView({ block: 'center' }); if (still) settle(); }; $('names').append(b);
  }
  const yours = document.createElement('a'); yours.className = 'yours'; yours.href = '#claude'; yours.textContent = 'Or design your own with Claude'; $('names').append(yours);
  begin();
  let last = 0, inView = true, lost = false;
  const settle = () => { for (let i = 0; i < 40; i++) frame(1 / 30); };
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; last = 0; }).observe(canvas);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { width = 0; scene = null; trail = []; blur = []; begin(); lost = false; });
  const loop = t => { requestAnimationFrame(loop); if (!inView || lost || (still && !playing)) return; 
    const gap = last ? (t - last) / 1000 : 1 / 60; last = t;
    if (shown.screen && gap < 1) { frameTime += .08 * (gap - frameTime); if (frameTime > 1 / 22 && detail > .3) { detail *= .75; frameTime = 1 / 60; } } // fewer pixels when it can't keep up
    frame(clamp(gap, 0, .1)); drawTrack(); change(clamp(gap, 0, .1)); };
  if (still) settle();
  requestAnimationFrame(loop);
  let held = null;
  canvas.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') { held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', e => { if (held) { yaw += (e.clientX - held[0]) * .006; pitch = clamp(pitch + (e.clientY - held[1]) * .006, -1.4, 1.4); held = [e.clientX, e.clientY]; } });
  canvas.addEventListener('pointerup', () => { held = null; });
  window.PVlevels = () => ({ ...now, at: playing ? position() / rate : -1, latency: audio?.outputLatency });
  window.PVcheck = () => visualizers.map(v => { try { const s = make(v), e = gl.getError(); drop(s); return e ? `${v.name}: GL ${e}` : null; } catch (e) { return `${v.name}: ${e.message}`; } }).filter(Boolean);
}
}

// Whoever has just downloaded it is thanked, where they can chip in.
document.addEventListener('click', e => {
  const a = e.target.closest('a[href*="/releases/download/"]'), thanks = document.getElementById('thanks');
  if (!a || !thanks) return;
  thanks.textContent = "Thanks for downloading. It's free: if you use it, chip in.";
  document.getElementById('support').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
});
