/** Bake the room's punctual lights into a diffuse lightmap for the floor.
 *
 * Run from the project root: node art/bake_room_lighting.mjs
 *
 * The runtime evaluates 24 punctual lights per fragment, which costs ~33 ms a
 * frame on an integrated GPU (see the perf notes in docs/). This bakes the same
 * falloff the three.js shader uses into a texture so the surface can be drawn
 * unlit.
 *
 * Stage 1: the floor only. Later stages add the walls and the ceiling.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

const FLOOR_WIDTH = 14;
const FLOOR_DEPTH = 18;
// 73 texels per metre: a pool of pendant light is about 2 m across, so the
// gradient needs roughly this much detail before it bands.
const WIDTH = 1024;
const HEIGHT = 1280;
/** Vertical offset of the baked surface above the floor, so rays start outside it. */
const SURFACE_Y = 0.004;
/**
 * Exposure is derived from the bake rather than guessed: the 92nd percentile of
 * irradiance is mapped to near-white, which keeps unoccluded floor at the
 * brightness the real-time lights already give it and lets only the shadowed
 * areas darken. A fixed constant drifts as soon as a light changes.
 */
const TARGET_SRGB_AT_P92 = 0.9;

async function loadGeometry(name) {
  const source = await readFile(`public/models/bar/${name}.glb`);
  const jsonLength = source.readUInt32LE(12);
  const json = JSON.parse(source.toString('utf8', 20, 20 + jsonLength));
  const binary = source.subarray(28 + jsonLength);
  // Use the authored transforms and polygons. Materials and images are irrelevant to this bake.
  delete json.images;
  delete json.textures;
  delete json.materials;
  for (const { primitives } of json.meshes) {
    for (const primitive of primitives) delete primitive.material;
  }
  const data = Buffer.from(JSON.stringify(json));
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4, 0x20);
  data.copy(padded);
  const header = Buffer.from(source.subarray(0, 20));
  header.writeUInt32LE(28 + padded.length + binary.length, 8);
  header.writeUInt32LE(padded.length, 12);
  const glb = Buffer.concat([header, padded, source.subarray(20 + jsonLength)]);
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  return scene;
}

function coordinates(source, name) {
  const [, x, z] = source.match(new RegExp(`\\b${name} = \\[([^,]+), ([^\\]]+)\\]`));
  return [Number(x), Number(z)];
}

// --------------------------------------------------------------------------- occluders

const placements = await readFile('src/arcade/colliders.ts', 'utf8');
const blackjack = await readFile('src/games/blackjack/Blackjack3D.tsx', 'utf8');
const narrowsScale = Number(placements.match(/NARROWS_SCALE = ([\d.]+)/)[1]);
const jukebox = coordinates(placements, 'JUKEBOX_AT');
const chesterfieldX = Number(placements.match(/CHESTERFIELD_AT = \[([^,]+),/)[1]);

// Everything that stands on the floor and therefore casts onto it. The shell
// itself is handled separately: the walls bound the rays instead of shadowing.
const furniture = [
  ['table', coordinates(blackjack, 'BLACKJACK_TABLE_XZ'), 0, 1],
  ['pinball-cabinet', coordinates(placements, 'PINBALL_AT'), 0, 1],
  ['brick-blitz-table', coordinates(placements, 'BRICK_BLITZ_AT'), Math.PI, 1],
  ['narrows-cabinet', coordinates(placements, 'NARROWS_AT'), Math.PI / 2, narrowsScale],
  ['jukebox', jukebox, -Math.PI / 2, 1],
  ['chesterfield', [chesterfieldX, jukebox[1]], Math.PI / 2, 1],
  ['chesterfield', coordinates(placements, 'ENTRANCE_COUCH_AT'), Math.PI, 1, 0.012],
];

const casters = [];
for (const [name, [x, z], yaw, scale, lift = 0] of furniture) {
  const scene = await loadGeometry(name);
  scene.position.set(x, lift, z);
  scene.rotation.y = yaw;
  scene.scale.setScalar(scale);
  scene.updateMatrixWorld();
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', mesh.geometry.getAttribute('position').clone());
    if (mesh.geometry.index) geometry.setIndex(mesh.geometry.index.clone());
    geometry.applyMatrix4(mesh.matrixWorld);
    casters.push(geometry.index ? geometry.toNonIndexed() : geometry);
  });
}
const tree = new MeshBVH(mergeGeometries(casters));
console.log(`occluders: ${furniture.length} models, ${casters.length} meshes`);

// --------------------------------------------------------------------------- lights

const ceiling = await loadGeometry('arkade-ceiling');
ceiling.updateMatrixWorld();
const dartsLights = await loadGeometry('arkade-darts-lights');
dartsLights.updateMatrixWorld();

const lights = [];
for (const scene of [ceiling, dartsLights]) {
  scene.traverse((light) => {
    if (!light.isSpotLight) return;
    const center = light.getWorldPosition(new Vector3());
    const axis = light.target.getWorldPosition(new Vector3()).sub(center).normalize();
    if (axis.y >= 0) return;
    // three's shader maths, mirrored: cone falloff, smoothstep, inverse-square
    // with the same (1 - (d/range)^4)^2 window.
    lights.push({
      center,
      axis,
      color: [light.color.r, light.color.g, light.color.b],
      intensity: light.intensity,
      range: light.distance,
      outer: Math.cos(light.angle),
      inner: Math.cos(light.angle * (1 - light.penumbra)),
    });
  });
}
if (lights.length !== 15) throw new Error(`Expected 14 ceiling + 1 darts light, found ${lights.length}`);
const emitterOffsets = [[0, 0], [-0.15, -0.09], [-0.09, 0.15], [0.15, 0.09], [0.09, -0.15]];
for (const light of lights) {
  light.samples = emitterOffsets.map(([x, z]) => light.center.clone().add(new Vector3(x, 0, z)));
}
console.log(`lights: ${lights.length}`);

// --------------------------------------------------------------------------- ambient

const srgbToLinear = (hex) => [1, 3, 5].map((offset) => {
  const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

// The floor is not lit by punctual lights alone. AmbientLight and the sky half of
// the HemisphereLight also reach it, and they are view-independent, so they
// belong in the bake too or the unlit floor loses all of its base brightness.
// A floor normal points at +Y, so the hemisphere term is the sky colour in full.
const ambientLayers = [
  { intensity: 0.38, color: srgbToLinear('ffd9a8') },
  { intensity: 0.35, color: srgbToLinear('ffcf9a') },
];
const bias = [0, 0, 0];
for (const layer of ambientLayers) {
  for (let channel = 0; channel < 3; channel += 1) {
    bias[channel] += layer.intensity * layer.color[channel];
  }
}
console.log(`ambient bias: ${bias.map((v) => v.toFixed(3)).join(', ')}`);

// --------------------------------------------------------------------------- bake

const ray = new Ray();
const toLight = new Vector3();
const unit = (value) => Math.max(0, Math.min(1, value));
const rgb = new Float32Array(WIDTH * HEIGHT * 3);
const started = Date.now();

for (let row = 0; row < HEIGHT; row++) {
  for (let column = 0; column < WIDTH; column++) {
    ray.origin.set(
      (column + 0.5) * FLOOR_WIDTH / WIDTH - FLOOR_WIDTH / 2,
      SURFACE_Y,
      (row + 0.5) * FLOOR_DEPTH / HEIGHT - FLOOR_DEPTH / 2,
    );
    let r = bias[0];
    let g = bias[1];
    let b = bias[2];
    for (const light of lights) {
      toLight.subVectors(ray.origin, light.center);
      const distance = toLight.length();
      if (distance >= light.range || distance < 1e-6) continue;
      const cosine = toLight.dot(light.axis) / distance;
      if (cosine <= light.outer) continue;
      const cone = unit((cosine - light.outer) / (light.inner - light.outer));
      const falloff = (1 - (distance / light.range) ** 4) ** 2;
      const strength = light.intensity * cone ** 2 * (3 - 2 * cone)
        * (-toLight.y) / distance ** 3 * falloff;
      if (strength <= 0.004) continue;

      // Soft shadow: the fraction of the emitter's sampled points that reach the floor.
      let visible = 0;
      for (const sample of light.samples) {
        ray.direction.subVectors(sample, ray.origin);
        const length = ray.direction.length();
        ray.direction.multiplyScalar(1 / length);
        if (!tree.raycastFirst(ray, DoubleSide, 0, length)) visible += 1;
      }
      if (!visible) continue;
      const share = strength * (visible / light.samples.length);
      r += share * light.color[0];
      g += share * light.color[1];
      b += share * light.color[2];
    }
    const index = (row * WIDTH + column) * 3;
    rgb[index] = r;
    rgb[index + 1] = g;
    rgb[index + 2] = b;
  }
  if (row % 128 === 0) {
    console.log(`  ${row}/${HEIGHT} rows, ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
}

// --------------------------------------------------------------------------- encode

// Auto-exposure: map the 92nd percentile of irradiance to near-white so the
// lit floor keeps the brightness the real-time lights give it.
const luminances = new Float32Array(WIDTH * HEIGHT);
for (let texel = 0; texel < WIDTH * HEIGHT; texel += 1) {
  const base = texel * 3;
  luminances[texel] = 0.2126 * rgb[base] + 0.7152 * rgb[base + 1] + 0.0722 * rgb[base + 2];
}
const sorted = Float32Array.from(luminances).sort();
const p92 = sorted[Math.floor(sorted.length * 0.92)] || 0;
const targetLinear = ((TARGET_SRGB_AT_P92 + 0.055) / 1.055) ** 2.4;
/**
 * The bake accumulates irradiance, so it has to be divided by pi before it can
 * stand in for a Lambert response: three's diffuse BRDF is albedo/pi, and the
 * lightMap term is multiplied straight into that. Without this the floor reads
 * about 3x too dark.
 */
const LAMBERT = Math.PI;
const exposure = p92 > 1e-6 ? (targetLinear / p92) * LAMBERT : 1;
console.log(`auto-exposure: p92 irradiance ${p92.toFixed(3)} -> exposure ${exposure.toFixed(4)} (x pi)`);

const stride = 1 + WIDTH * 3;
const pixels = Buffer.alloc(stride * HEIGHT);
for (let row = 0; row < HEIGHT; row++) {
  for (let column = 0; column < WIDTH; column++) {
    const source = (row * WIDTH + column) * 3;
    for (let channel = 0; channel < 3; channel += 1) {
      // Exposure, then an sRGB-ish encode so the 8-bit ramp stays even.
      const linear = rgb[source + channel] * exposure;
      const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
      pixels[row * stride + 1 + column * 3 + channel] = Math.round(255 * unit(srgb));
    }
  }
}

function pngChunk(name, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(name, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}
const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
header.writeUInt32BE(WIDTH, 0);
header.writeUInt32BE(HEIGHT, 4);
const output = 'public/textures/arkade-floor-lightmap.png';
await writeFile(output, Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', header),
  pngChunk('IDAT', deflateSync(pixels, { level: 9 })),
  pngChunk('IEND', Buffer.alloc(0)),
]));

// A quick read on the result so a bad exposure is obvious from the log alone.
let max = 0;
let sum = 0;
for (const value of rgb) { max = Math.max(max, value); sum += value; }
console.log(`baked ${WIDTH}x${HEIGHT} in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${output}`);
console.log(`irradiance max ${max.toFixed(3)}, mean ${(sum / rgb.length).toFixed(4)}`);
