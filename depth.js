// One WebGL2 context serves the venue and the occasional thumbnail snapshot.
import { seats, viewCamera } from "./arena.js";
import { label } from "./seats.js";

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 material;
layout(location=3) in vec3 placement;
layout(location=4) in vec3 status;
uniform vec4 camera, rotation, lens;
uniform float time, pixelRatio;
uniform int kind;
out vec3 color;
out vec3 world;
out vec2 uv;
out float strength;

vec2 rotateXZ(vec2 point, vec2 sc) {
  return vec2(dot(point,sc.yx),dot(point,vec2(-sc.x,sc.y)));
}
void main(){
  vec3 p=position;
  vec3 n=normal;
  color=material;
  strength=1.;
  uv=normal.xy;
  if(kind==0) {
    gl_Position=vec4(position.xy,0.99999,1.);
    return;
  }
  if(kind==2 || kind==3) {
    vec2 sc=vec2(sin(placement.z),cos(placement.z));
    p.xz=rotateXZ(p.xz,sc)+placement.xy;
    n.xz=rotateXZ(n.xz,sc);
    if(kind==2) {
      p.y+=status.y;
      if(status.x<0.) p.y=-1000.;
      vec3 tint=vec3(.19,.63,.55);
      if(status.x==1.) tint=vec3(.51,.81,1.);
      if(status.x==2.) tint=vec3(.26,.30,.38);
      if(status.x==5.) tint=vec3(.95,.67,.29);
      vec3 eyeDir=normalize(vec3(camera.x*camera.z,camera.y,camera.x*camera.w)-p);
      vec3 key=normalize(vec3(-.35,.88,-.42));
      float diffuse=max(0.,dot(n,key));
      float edge=pow(1.-abs(dot(eyeDir,n)),3.);
      float gloss=pow(max(0.,dot(n,normalize(eyeDir+key))),20.);
      color=mix(vec3(.065,.09,.13),tint,material.x)
        *(.50+diffuse*.65)+edge*.20+gloss*.23;
      color+=material.y*(.24+tint*.65)+status.z*.22;
      if(status.x==1.) color+=vec3(.10,.15,.2);
    }
  }
  if(kind==10) p.xz=rotateXZ(p.xz,camera.zw);
  if(kind==4) {
    // The point cloud folds around the microphone position on the central deck.
    float x=p.x;
    float phase=normal.x*6.2831853;
    float falloff=exp(-x*x*.14);
    float wave=sin(x*2.5+time*.78+phase*.32)*.54
             +cos(x*1.2-time*.53+phase*.5)*.36;
    p.y=2.55+falloff*(wave+sin(phase)*.60)+.08*cos(x*2.+phase);
    p.z=cos(phase)*(.24+falloff*.91);
    p.xz=rotateXZ(p.xz,camera.zw);
    strength=.53+.47*pow(.5+.5*cos(phase+x*.86-time*.64),2.);
  }
  world=p;
  vec2 xz=rotateXZ(p.xz,vec2(-camera.z,camera.w));
  float z=camera.x-xz.y;
  float d=z*rotation.w-xz.x*rotation.z;
  float down=camera.y-p.y;
  float depth=d*rotation.y+down*rotation.x;
  float x=xz.x*rotation.w+z*rotation.z;
  float y=d*rotation.x-down*rotation.y;
  gl_Position=vec4(x*lens.x,y*lens.y+depth*lens.z,1.001*depth-.18,depth);
  float scale=pixelRatio*lens.w/max(.1,depth);
  gl_PointSize=clamp(normal.z*scale,1.35,90.);

}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;
uniform int kind;
uniform float time;
in vec3 color;
in vec3 world;
in vec2 uv;
in float strength;
out vec4 frag;

void main(){
  vec3 ice=vec3(.62,.82,1.);
  if(kind==0) {
    vec2 p=uv;
    float light=exp(-3.8*dot(p,p));
    float top=exp(-7.*p.x*p.x-3.8*(p.y-.64)*(p.y-.64));
    float shaft=exp(-10.*p.x*p.x/max(.05,1.28-p.y)) * smoothstep(-.35,1.15,p.y);
    top+=shaft*.55;
    frag=vec4(vec3(.027,.035,.055)+ice*(.042*light+.068*top),1.);
  } else if(kind==1) {
    float r=length(world.xz);
    float a=atan(world.x,world.z);
    float back=smoothstep(-1.,1.,-world.z/17.);
    float aisle=min(abs(cos(a)),abs(abs(cos(a))-.7518))*r;
    float lines=1.-smoothstep(.008,.055,abs(mod(r-6.9,2.12)-1.06));
    vec3 floorColor=vec3(.07,.095,.14)+ice*(.035*back+.011*cos((r-6.9)*2.965));
    floorColor+=ice*.11*lines;
    floorColor+=ice*.08*pow(max(0.,cos(a*12.)),8.)*smoothstep(9.,16.8,r);
    if(aisle<.33) floorColor*=.56;
    float path=1.-smoothstep(.012,.06,abs(aisle-.355));
    floorColor+=ice*.23*path;
    floorColor+=ice*.23*exp(-abs(r-5.4)*1.7);
    floorColor+=ice*.16*exp(-abs(r-16.65)*2.4);
    frag=vec4(floorColor,1.);
  } else if(kind==3) {
    frag=vec4(.002,.007,.015,.83*(1.-smoothstep(.38,1.,length(uv))));
  } else if(kind==4 || kind==6 || kind==9) {
    float d=length(gl_PointCoord-.5)*2.;
    float alpha=kind==9? .4*pow(max(0.,1.-d),2.) : 1.-smoothstep(.52,1.,d);
    frag=vec4(color*strength,alpha);
  } else if(kind==7){
    float r=length(world.xz);
    float l=exp(-r*r*.11);
    float glow=exp(-abs(r-4.84)*3.);
    frag=vec4(vec3(.065,.102,.158)+ice*(.17*l+.20*glow),1.);
  } else {
    frag=vec4(color,1.);
  }
}`;

function program(gl) {
  const result = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(result, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) {
    throw Error(gl.getProgramInfoLog(result));
  }
  gl.useProgram(result);
  return result;
}

const tau = Math.PI * 2;
const { sin, cos } = Math;
const polar = (r, y, a) => [r * sin(a), y, r * cos(a)];
const up = [0, 1, 0];
const white = [0.87, 0.94, 1],
  ice = [0.52, 0.75, 0.97];
function quad(out, a, b, c, d, color) {
  for (const point of [a, b, c, a, c, d]) out.push(...point, ...up, ...color);
}
function band(out, r, y, R, Y, color) {
  for (let i = 0; i < 192; i++) {
    const a = (i * tau) / 192,
      b = ((i + 1) * tau) / 192;
    quad(
      out,
      polar(r, y, a),
      polar(r, y, b),
      polar(R, Y, b),
      polar(R, Y, a),
      color,
    );
  }
}

// A rounded cushion is a stack of bevelled contours. The same mesh is
// instanced for all seats, including the two armrests and illuminated trim.
function chairMesh(simple = false) {
  const out = [];
  function cushion(x, y, z, width, height, length, radius, material) {
    const bevel = Math.min(0.075, height * 0.38, radius * 0.75);
    const contour = (inset, h, vertical) => {
      const ring = [];
      const steps = simple ? 1 : 3;
      for (let corner = 0; corner < 4; corner++) {
        for (let step = 0; step <= steps; step++) {
          const a = ((corner + step / steps) * tau) / 4;
          const px =
            (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - radius);
          const pz = (corner < 2 ? 1 : -1) * (length / 2 - radius);
          const side = Math.sqrt(1 - vertical * vertical);
          ring.push([
            x + px + cos(a) * (radius - inset),
            y + h,
            z + pz + sin(a) * (radius - inset),
            side * cos(a),
            vertical,
            side * sin(a),
            ...material,
          ]);
        }
      }
      return ring;
    };
    const layers = [
      contour(bevel, 0, -0.8),
      contour(0, bevel, 0),
      contour(0, height - bevel, 0.12),
      contour(bevel, height, 1),
    ];
    const edges = layers[0].length;
    for (let i = 0; i < edges; i++) {
      const j = (i + 1) % edges;
      for (let k = 1; k < layers.length; k++) {
        const lo = layers[k - 1],
          hi = layers[k];
        out.push(...lo[i], ...lo[j], ...hi[j], ...lo[i], ...hi[j], ...hi[i]);
      }
      out.push(
        x,
        y + height,
        z,
        ...up,
        ...material,
        ...layers[3][i],
        ...layers[3][j],
      );
    }
  }
  const base = [0.04, 0, 0],
    fabric = [0.73, 0, 0],
    edge = [0.93, 0.45, 0];
  if (!simple) cushion(0, 0.04, 0, 0.94, 0.38, 0.92, 0.15, base);
  cushion(0, 0.32, -0.06, 1.13, 0.26, 1.07, 0.21, fabric);
  cushion(0, 0.38, 0.45, 1.17, 0.76, 0.29, 0.13, fabric);
  cushion(0, 1.085, 0.45, 1.12, 0.062, 0.22, 0.104, edge);
  if (simple) return out;
  for (const side of [-1, 1]) {
    cushion(side * 0.595, 0.27, -0.035, 0.145, 0.37, 1.02, 0.066, base);
    cushion(
      side * 0.595,
      0.64,
      -0.035,
      0.16,
      0.081,
      0.99,
      0.074,
      [0.45, 0.16, 0],
    );
  }
  return out;
}
function geometry(gl) {
  const placements = new Float32Array(100 * 3);
  for (const s of seats)
    placements.set(
      [s.radius * sin(s.a), s.radius * cos(s.a), s.a],
      (s.id - 1) * 3,
    );
  function buffer(data, usage = gl.STATIC_DRAW) {
    const id = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, id);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), usage);
    return id;
  }
  const positionBuffer = buffer(placements);
  const status = new Float32Array(300);
  const stateBuffer = buffer(status, gl.DYNAMIC_DRAW);
  function mesh(data, kind, primitive = gl.TRIANGLES, instances = 1) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const indexed = kind === 2;
    if (indexed) {
      const unique = [],
        indices = [],
        seen = new Map();
      for (let i = 0; i < data.length; i += 9) {
        const vertex = data.slice(i, i + 9),
          key = vertex.join();
        if (!seen.has(key)) {
          seen.set(key, unique.length / 9);
          unique.push(...vertex);
        }
        indices.push(seen.get(key));
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint16Array(indices),
        gl.STATIC_DRAW,
      );
      buffer(unique);
    } else buffer(data);
    function attribute(i, stride, offset) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, stride, offset);
    }
    for (let i = 0; i < 3; i++) attribute(i, 36, i * 12);
    if (instances > 1) {
      for (const [i, buf] of [
        [3, positionBuffer],
        [4, stateBuffer],
      ]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        attribute(i, 12, 0);
        gl.vertexAttribDivisor(i, 1);
      }
    }
    return { vao, kind, indexed, primitive, count: data.length / 9, instances };
  }
  const floor = [],
    deck = [],
    structure = [],
    lamps = [],
    wave = [],
    haze = [],
    orbit = [];
  band(floor, 0, 0, 16.97, 0, ice);
  band(deck, 0, 1, 4.92, 1, ice);
  // Blackened metal risers, inset LED channels and illuminated edges.
  for (const [r, y, R, Y, color] of [
    [16.96, 0, 16.96, -0.37, [0.09, 0.13, 0.19]],
    [16.96, -0.37, 16.96, -0.44, ice],
    [16.45, 0.01, 16.52, 0.01, ice],
    [16.85, 0.01, 16.94, 0.01, white],
    [5.56, 0, 5.56, 0.17, [0.24, 0.34, 0.45]],
    [5.56, 0.17, 5.39, 0.22, ice],
    [5.39, 0.22, 4.94, 0.22, [0.055, 0.09, 0.14]],
    [4.94, 0.22, 4.94, 0.32, white],
    [4.94, 0.32, 4.94, 0.91, [0.105, 0.17, 0.25]],
    [4.94, 0.91, 4.94, 1.02, ice],
    [4.94, 1.02, 4.84, 1.02, white],
    [4.48, 1.008, 4.51, 1.008, [0.36, 0.49, 0.63]],
  ])
    band(structure, r, y, R, Y, color);
  for (let i = 0; i < 360; i++) {
    const a = (tau * i) / 360;
    lamps.push(...polar(16.7, 0.065, a), 0, 0, i % 5 ? 0.073 : 0.14, ...white);
    if (i % 5 === 0) haze.push(...polar(16.7, 0.07, a), 0, 0, 1.45, ...ice);
    if (i % 30 === 0) {
      for (let offset = -2; offset <= 2; offset++)
        lamps.push(
          ...polar(16.7, 0.15, a + offset * 0.012),
          0,
          0,
          0.17,
          ...white,
        );
      haze.push(...polar(16.7, 0.16, a), 0, 0, 3.2, ...ice);
    }
    for (const y of [0.46, 0.64, 0.82])
      lamps.push(...polar(4.955, y, a), 0, 0, 0.067, ...ice);
  }
  for (const a of [
    -Math.PI / 2,
    Math.PI / 2,
    -0.72,
    0.72,
    Math.PI - 0.72,
    Math.PI + 0.72,
  ]) {
    for (let j = 0; j < 22; j++) {
      const r = 5.95 + j * 0.485;
      for (const side of [-1, 1])
        lamps.push(
          ...polar(r, 0.07, a + (side * 0.51) / r),
          0,
          0,
          0.096,
          ...white,
        );
    }
  }
  for (let i = -42; i <= 42; i++)
    for (let j = 0; j < 22; j++) {
      const x = i * 0.085;
      wave.push(x, 0, 0, j / 22, 0, 0.08, ...(j < 11 ? white : ice));
    }
  for (let i = 0; i < 256; i++) {
    const a = (i * tau) / 256;
    orbit.push(
      4.14 * cos(a),
      1.9 + 0.37 * cos(a),
      3.1 * sin(a),
      ...up,
      0.49,
      0.68,
      0.84,
    );
  }
  const shadow = [];
  for (const [x, z] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, 1],
    [1, -1],
  ])
    shadow.push(x * 1.04, 0.022, z * 0.98, x, z, 0, ...ice);
  const backdrop = [];
  for (const [x, y] of [
    [-1, -1],
    [3, -1],
    [-1, 3],
  ])
    backdrop.push(x, y, 0, x, y, 0, ...ice);
  const points = mesh(wave, 4, gl.POINTS);
  return {
    status,
    stateBuffer,
    backdrop: mesh(backdrop, 0),
    solid: [mesh(floor, 1), mesh(structure, 8), mesh(deck, 7)],
    chairs: mesh(chairMesh(), 2, gl.TRIANGLES, 100),
    movingChairs: mesh(chairMesh(true), 2, gl.TRIANGLES, 100),
    shadows: mesh(shadow, 3, gl.TRIANGLES, 100),
    lights: [
      mesh(lamps, 6, gl.POINTS),
      mesh(haze, 9, gl.POINTS),
      mesh(orbit, 10, gl.LINE_LOOP),
    ],
    wave: points,
  };
}

export function createVenueRenderer(wake) {
  const surface = document.createElement("canvas");
  const gl = surface.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  surface.className = "depth";
  surface.setAttribute("aria-hidden", "true");
  surface.hidden = true;
  document.getElementById("scene").after(surface);
  let shader, model, uniform;
  function initialize() {
    shader = program(gl);
    model = geometry(gl);
    uniform = Object.fromEntries(
      ["camera", "rotation", "lens", "time", "pixelRatio", "kind"].map(
        (key) => [key, gl.getUniformLocation(shader, key)],
      ),
    );
  }
  initialize();
  surface.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    surface.hidden = true;
    wake();
  });
  surface.addEventListener("webglcontextrestored", () => {
    initialize();
    wake();
  });

  function draw(part) {
    gl.uniform1i(uniform.kind, part.kind);
    gl.bindVertexArray(part.vao);
    if (part.indexed)
      gl.drawElementsInstanced(
        part.primitive,
        part.count,
        gl.UNSIGNED_SHORT,
        0,
        part.instances,
      );
    else gl.drawArraysInstanced(part.primitive, 0, part.count, part.instances);
  }
  function drawWave(t) {
    gl.uniform1f(uniform.time, t);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
    draw(model.wave);
    gl.disable(gl.BLEND);
  }
  // At rest, keep the expensive seating geometry on the existing canvas.
  // Only the dots move. No geometry rebuild or pixel transfer per idle frame.
  let cached = false;
  function animate(t) {
    if (!cached || gl.isContextLost()) return false;
    gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawWave(t);
    return true;
  }
  function hide() {
    cached = false;
    surface.hidden = true;
    if (surface.width > 500) {
      surface.width = 1;
      surface.height = 1;
    }
  }
  function render(view) {
    cached = false;
    if (gl.isContextLost()) return false;
    const { c, w, h, t, q, seat, hits, style } = view;
    if (!w || !h) return true;
    const { camera, cy, turn, mid, focal, u, v, sa, ca } = viewCamera(view);
    const ratio = view.inTransit
      ? Math.min(1, Math.sqrt(510000 / (c.canvas.width * c.canvas.height)))
      : 1;
    const width = Math.round(c.canvas.width * ratio),
      height = Math.round(c.canvas.height * ratio);
    // Keep one backing store. The thumbnail uses only its lower-left viewport.
    if (!view.small || width > surface.width || height > surface.height) {
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, width, height);
    gl.uniform4f(uniform.camera, camera, cy, sin(turn), cos(turn));
    gl.uniform4f(uniform.rotation, u, v, sa, ca);
    gl.uniform4f(
      uniform.lens,
      (2 * focal) / w,
      (2 * focal) / h,
      1 - (2 * mid) / h,
      focal,
    );
    gl.uniform1f(uniform.pixelRatio, width / w);
    gl.uniform1f(uniform.time, t);
    for (const s of seats) {
      const { state, emphasis, offset, tag } = style(s);
      const i = (s.id - 1) * 3;
      model.status[i] = q > 0.96 && s.id === seat.id ? -1 : state;
      model.status[i + 1] = offset;
      model.status[i + 2] = emphasis;
      if (!hits || q > 0) continue;
      const z = camera - s.radius * cos(s.a - turn);
      const down = cy - 0.64;
      const k = focal / (z * v + down * u);
      hits.push({
        id: s.id,
        u: w / 2 + k * s.radius * sin(s.a - turn),
        v: mid + (down * v - z * u) * k,
        w: Math.max(16, k * 1.52),
        h: Math.max(15, k * 1.52),
        tag,
      });
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, model.stateBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, model.status);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    draw(model.backdrop);
    gl.enable(gl.DEPTH_TEST);
    for (const part of model.solid) draw(part);
    draw(view.inTransit && q < 0.5 ? model.movingChairs : model.chairs);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    draw(model.shadows);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    for (const part of model.lights) draw(part);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    if (view.small || view.inTransit) drawWave(t);
    if (!view.small) {
      surface.hidden = false;
      surface.style.removeProperty("width");
      surface.style.removeProperty("height");
      surface.style.removeProperty("left");
      surface.style.removeProperty("top");
    }
    if (view.inTransit && !view.small) return true;
    c.drawImage(surface, 0, surface.height - height, width, height, 0, 0, w, h);
    if (view.small) return true;
    // The wave faces the camera's azimuth. Project its bounding box through
    // the same yaw and pitch as the shader, including in the seat preview.
    let left = w,
      top = h,
      right = 0,
      bottom = 0;
    bounds: for (const x of [-3.7, 3.7]) {
      for (const z of [camera - 1.26, camera + 1.26]) {
        for (const down of [cy - 4.25, cy - 0.84]) {
          const d = z * ca - x * sa;
          const depth = d * v + down * u;
          if (depth < 0.1) {
            left = top = 0;
            right = w;
            bottom = h;
            break bounds;
          }
          const k = focal / depth;
          const px = w / 2 + (x * ca + z * sa) * k;
          const py = mid + (down * v - d * u) * k;
          left = Math.min(left, Math.floor(px) - 3);
          right = Math.max(right, Math.ceil(px) + 3);
          top = Math.min(top, Math.floor(py) - 3);
          bottom = Math.max(bottom, Math.ceil(py) + 3);
        }
      }
    }
    left = Math.max(0, left);
    top = Math.max(0, top);
    const boxW = Math.max(1, Math.min(w, right) - left);
    const boxH = Math.max(1, Math.min(h, bottom) - top);
    const density = Math.min(width / w, Math.sqrt(400000 / (boxH * boxW)));
    surface.width = Math.ceil(boxW * density);
    surface.height = Math.ceil(boxH * density);
    Object.assign(surface.style, {
      left: left + "px",
      top: top + "px",
      width: boxW + "px",
      height: boxH + "px",
    });
    gl.viewport(
      -Math.round(left * density),
      -Math.round((h - boxH - top) * density),
      Math.round(w * density),
      Math.round(h * density),
    );
    gl.disable(gl.SCISSOR_TEST);
    gl.uniform1f(uniform.pixelRatio, density);
    cached = true;
    animate(t);
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (q === 0 && !view.small) {
      const z = camera - 3.37,
        down = cy - 1.03;
      const scale = focal / (z * v + down * u);
      const size = Math.max(8, Math.min(14, scale * 0.53));
      c.font = "600 " + size + 'px "Instrument Sans Variable",sans-serif';
      c.fillStyle = "#e1f1ff";
      c.fillText(
        "S T A G E",
        w / 2,
        mid + (down * v - z * u) * scale,
        4 * scale,
      );
    }
    if (hits)
      for (const hit of hits) {
        if (!hit.tag) continue;
        const font = Math.max(10, Math.min(15, hit.w * 0.39));
        c.font = "600 " + font + 'px "Instrument Sans Variable",sans-serif';
        c.fillStyle = "#080f19e8";
        c.beginPath();
        c.roundRect(
          hit.u - font * 1.23,
          hit.v - font * 0.68,
          font * 2.46,
          font * 1.36,
          5,
        );
        c.fill();
        c.fillStyle = "white";
        c.fillText(label(hit.id), hit.u, hit.v);
      }
    c.restore();
    return true;
  }
  return { render, animate, hide, available: () => !gl.isContextLost() };
}
