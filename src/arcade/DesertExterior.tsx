import { useEffect, useMemo, useRef } from 'react';
import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';

const MOON: [number, number, number] = [0, 104, -143];

// Extents of arkade-entrance-paving.glb, including the grout bed.
function clearsEntrance(x: number, z: number, radius: number) {
  return Math.abs(x) > 12 + radius || z < 9 - radius || z > 14.875 + radius;
}

function randomFrom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function sandHeight(x: number, z: number) {
  // Keep the building foundation and the paved approach level.
  const clearance = Math.hypot(Math.max(0, Math.abs(x) - 10), Math.max(0, -z - 10, z - 16));
  const distant = THREE.MathUtils.smoothstep(clearance, 0, 23);
  const ridge = Math.sin(x * .135 + z * .105 + Math.sin(z * .065) * 1.45);
  return -.08 + distant * (1.45 * Math.pow((ridge + 1) / 2, 3) + .26 * Math.sin(x * .35 - z * .14));
}

function makeTerrain() {
  const terrain = new THREE.PlaneGeometry(282, 282, 180, 180).rotateX(-Math.PI / 2);
  const points = terrain.attributes.position!;
  const colors = [];
  const color = new THREE.Color();
  const near = new THREE.Color('#967c62');
  const far = new THREE.Color('#54536c');
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getZ(i);
    points.setY(i, sandHeight(x, z));
    const haze = THREE.MathUtils.smoothstep(Math.hypot(x, z), 30, 135);
    const patches = 1 + .13 * Math.sin(x * 1.23 + z * .7) * Math.sin(z * .92)
      + .07 * Math.sin(x * .29 - z * .48);
    color.copy(near).lerp(far, haze).multiplyScalar(patches);
    colors.push(color.r, color.g, color.b);
  }
  terrain.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrain.computeVertexNormals();
  return terrain;
}

function makeSandTextures(photo: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const albedo = document.createElement('canvas');
  albedo.width = albedo.height = size;
  const albedoCtx = albedo.getContext('2d')!;
  const tones = albedoCtx.createImageData(size, size);
  ctx.drawImage(photo, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = 2 * Math.PI * x / size;
      const v = 2 * Math.PI * y / size;
      const phase = 5 * u + 17 * v + .8 * Math.sin(2 * u - v);
      const crest = Math.max(0, Math.cos(phase)) ** 3;
      const grain = pixels.data[i]! * .3 + pixels.data[i + 1]! * .59 + pixels.data[i + 2]! * .11;
      const value = 33 + grain * .6 + crest * (31 + 12 * Math.cos(u + v));
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
      const tone = 192 + grain * .23 + crest * 9;
      tones.data[i] = tones.data[i + 1] = tones.data[i + 2] = tone;
      tones.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  albedoCtx.putImageData(tones, 0, 0);
  const bump = new THREE.CanvasTexture(canvas);
  const color = new THREE.CanvasTexture(albedo);
  color.colorSpace = THREE.SRGBColorSpace;
  for (const texture of [bump, color]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(55, 55);
    texture.anisotropy = 8;
  }
  return { bump, color };
}

function makeMoon() {
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 512;
  const center = size / 2;
  const radius = 142;
  const ctx = canvas.getContext('2d')!;
  const random = randomFrom(873);

  const halo = ctx.createRadialGradient(center, center, radius - 4, center, center, center);
  halo.addColorStop(0, '#b5cfff40');
  halo.addColorStop(.32, '#93b2ef18');
  halo.addColorStop(1, '#93b2ef00');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Build a shaded lunar surface at full texture resolution, with translucent edges.
  const disk = document.createElement('canvas');
  const diameter = disk.width = disk.height = radius * 2 + 2;
  const diskCtx = disk.getContext('2d')!;
  const surface = diskCtx.createImageData(diameter, diameter);
  for (let y = 0; y < diameter; y++) {
    for (let x = 0; x < diameter; x++) {
      const u = (x - diameter / 2) / radius;
      const v = (y - diameter / 2) / radius;
      const distance = Math.hypot(u, v);
      if (distance >= 1) continue;
      const depth = Math.sqrt(1 - distance * distance);
      const light = Math.max(0, depth * .78 - u * .34 - v * .25);
      const broad = Math.sin(8 * u + 2 * Math.sin(4 * v)) * Math.cos(7 * v - 2 * u);
      const mottling = Math.sin(31 * u + 15 * v) * Math.cos(23 * v - 7 * u);
      const tone = 170 + 67 * light - 28 * Math.max(0, broad) + 5 * mottling + 7 * (random() - .5);
      const index = (y * diameter + x) * 4;
      surface.data[index] = tone + 7;
      surface.data[index + 1] = tone + 5;
      surface.data[index + 2] = tone + 2;
      surface.data[index + 3] = 255 * Math.min(1, (1 - distance) * radius);
    }
  }
  diskCtx.putImageData(surface, 0, 0);
  ctx.drawImage(disk, center - diameter / 2, center - diameter / 2);

  ctx.save();
  ctx.beginPath();
  ctx.arc(center, center, radius - 1, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 165; i++) {
    const angle = random() * Math.PI * 2;
    const offset = Math.sqrt(random()) * radius;
    const x = center + Math.cos(angle) * offset;
    const y = center + Math.sin(angle) * offset;
    const size = 1.3 + random() ** 3 * 19;
    const bowl = ctx.createRadialGradient(x - size * .2, y - size * .2, 0, x, y, size);
    bowl.addColorStop(0, '#4b4a5060');
    bowl.addColorStop(.59, '#61616a35');
    bowl.addColorStop(.79, '#fff9e566');
    bowl.addColorStop(1, '#fff9e500');
    ctx.fillStyle = bowl;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeNightSky() {
  const canvas = document.createElement('canvas');
  const width = canvas.width = 4096;
  const height = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, '#050915');
  gradient.addColorStop(.35, '#0e172c');
  gradient.addColorStop(.5, '#171d2c');
  gradient.addColorStop(.58, '#151927');
  gradient.addColorStop(1, '#0e1119');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // A tilted galactic band. Soft clouds form the glow, with finer stars along its core.
  const galaxy = randomFrom(734);
  const galacticLatitude = (u: number) => Math.atan(.97 * Math.cos((u - .59) * 2 * Math.PI));
  for (let i = 0; i < 420; i++) {
    const u = galaxy();
    const latitude = galacticLatitude(u) + (galaxy() + galaxy() - 1) * .24;
    if (latitude < .04) continue;
    const x = u * width;
    const y = height * (.5 - latitude / Math.PI);
    const radius = 22 + galaxy() * 115;
    const opacity = THREE.MathUtils.smoothstep(latitude, .04, .3) * (.015 + galaxy() * .038);
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, radius);
    cloud.addColorStop(0, i % 4 === 0 ? `rgba(206, 174, 180, ${opacity})` : `rgba(156, 177, 218, ${opacity})`);
    cloud.addColorStop(1, 'rgba(156, 177, 218, 0)');
    ctx.fillStyle = cloud;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (let i = 0; i < 4600; i++) {
    const u = galaxy();
    const scatter = (galaxy() + galaxy() + galaxy() - 1.5) * .22;
    const latitude = galacticLatitude(u) + scatter;
    if (latitude < .04) continue;
    const y = height * (.5 - latitude / Math.PI);
    const radius = .3 + galaxy() ** 3 * 1.05;
    const dustLane = Math.abs(scatter - .027 * Math.sin(u * 57)) < .022;
    ctx.fillStyle = dustLane ? 'rgba(160, 172, 197, .16)' : 'rgba(220, 225, 248, .43)';
    ctx.beginPath();
    ctx.arc(u * width, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  const random = randomFrom(911);
  for (let i = 0; i < 3400; i++) {
    const longitude = random() * width;
    const latitude = Math.asin(random());
    const y = height * (.5 - latitude / Math.PI);
    const horizonFade = THREE.MathUtils.smoothstep(latitude, .015, .27);
    const brightness = random() ** 3;
    const radius = .48 + brightness * 1.62;
    ctx.fillStyle = i % 7 === 0 ? '#f6dcc7' : '#dee9ff';
    ctx.globalAlpha = horizonFade * (.19 + brightness * .73);
    // Draw across the wrap so stars on the texture seam keep their shape.
    for (const x of [longitude - width, longitude, longitude + width]) {
      ctx.beginPath();
      ctx.ellipse(x, y, radius / Math.max(.35, Math.cos(latitude)), radius, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function DesertSky() {
  const dome = useRef<THREE.Mesh>(null);
  const sky = useMemo(makeNightSky, []);
  useEffect(() => () => sky.dispose(), [sky]);
  useFrame(({ camera }) => { dome.current?.position.copy(camera.position); });

  return (
    <mesh ref={dome} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[245, 48, 32]} />
      <meshBasicMaterial map={sky} side={THREE.BackSide} depthWrite={false}
        depthTest={false} fog={false} toneMapped={false} />
    </mesh>
  );
}

const SAGUARO_SITES = [
  [-13.5, 10.6, 1.15], [12.8, 12.4, .85], [-14.4, 19.3, .7],
  [17.5, 21, 1.3], [-19.5, 3.8, 1.05], [16, -2, .9],
  [-25, -15, 1.4], [23, -17, 1.15],
] as const;

const AGAVE_SITES = [
  [-12.8, 12.5], [13.1, 9], [-12.8, 8.2], [11.8, 16.2], [-6.4, 16.7],
  [6.6, 17.8], [-13.7, 17.1], [16.1, 10.8], [16.9, 24.3], [-19, 12],
] as const;

function cactusSkin(geometry: THREE.BufferGeometry, arm?: THREE.CatmullRomCurve3) {
  const points = geometry.attributes.position!;
  const uv = geometry.attributes.uv!;
  const colors: number[] = [];
  const axis = new THREE.Vector3();
  const segmentCenters = arm?.getSpacedPoints(16);
  for (let i = 0; i < points.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    axis.set(0, THREE.MathUtils.clamp(points.getY(i), -1.08, 1.08), 0);
    if (segmentCenters) axis.copy(segmentCenters[Math.round(u * 16)]!);
    const around = arm ? v : u;
    const along = arm ? u : v;
    const rib = Math.cos(around * 10 * Math.PI * 2);
    const radius = 1 + .113 * rib + .045 * Math.sin(along * 11);
    points.setXYZ(i, axis.x + (points.getX(i) - axis.x) * radius,
      axis.y + (points.getY(i) - axis.y) * radius, axis.z + (points.getZ(i) - axis.z) * radius);
    const tone = .72 + .17 * (1 + rib) / 2 + .10 * Math.sin(along * 25 + around * 9) ** 2;
    colors.push(tone, tone, tone * .91);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeAgaveLeaf() {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const segments = 12;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const width = .09 * Math.sin(Math.PI * (.12 + .88 * t)) ** .8;
    const rise = .49 * t - .24 * t * t;
    for (let side = -1; side <= 1; side++) {
      positions.push(t * .48, rise + (side === 0 ? width * .27 : 0), width * side);
      const tone = side === 0 ? .94 : .68 + t * .26;
      colors.push(tone, tone, tone * (1 - .2 * t));
    }
    if (!i) continue;
    const j = i * 3;
    indices.push(j - 3, j, j - 2, j - 2, j, j + 1,
      j - 2, j + 1, j - 1, j - 1, j + 1, j + 2);
  }
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  leaf.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  leaf.setIndex(indices);
  leaf.computeVertexNormals();
  return leaf;
}

function DesertPlants() {
  const trunk = useMemo(() => cactusSkin(new THREE.CapsuleGeometry(.135, 2.16, 6, 60, 1)), []);
  const agave = useMemo(makeAgaveLeaf, []);
  const arms = useMemo(() => (
    ([[1, .92, 1.64], [-1, 1.34, 2.01]] as const).map(([side, start, tip]) => {
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, start, 0),
        new THREE.Vector3(side * .32, start + .02, 0),
        new THREE.Vector3(side * .51, start + .25, 0),
        new THREE.Vector3(side * .51, tip, 0),
      ]);
      return { path, geometry: cactusSkin(new THREE.TubeGeometry(path, 16, .087, 40, false), path) };
    })
  ), []);
  useEffect(() => () => {
    trunk.dispose();
    agave.dispose();
    arms.forEach(({ geometry }) => geometry.dispose());
  }, [arms, trunk, agave]);

  return (
    <>
      {SAGUARO_SITES.map(([x, z, scale], i) => (
        <group key={x} position={[x, sandHeight(x, z) - .035, z]} rotation={[0, i * 1.83, 0]} scale={scale}>
          <mesh geometry={trunk} position={[0, 1.16, 0]} castShadow dispose={null}>
            <meshStandardMaterial color="#648259" vertexColors roughness={.87} fog={false} />
          </mesh>
          {arms.slice(0, i % 3 === 2 ? 1 : 2).map(({ path, geometry }, arm) => (
            <group key={arm}>
              <mesh geometry={geometry} castShadow dispose={null}>
                <meshStandardMaterial color="#648259" vertexColors roughness={.87} fog={false} />
              </mesh>
              <mesh position={path.getPoint(1)} castShadow>
                <sphereGeometry args={[.087, 12, 8]} />
                <meshStandardMaterial color="#55714b" roughness={.87} fog={false} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
      {AGAVE_SITES.map(([x, z], i) => (
        <group key={x} position={[x, sandHeight(x, z), z]} rotation={[0, i * .7, 0]} scale={.8 + i % 4 * .13}>
          {Array.from({ length: 7 }, (_, leaf) => (
            <group key={leaf} rotation={[0, leaf * Math.PI * 2 / 7, 0]}>
              <mesh geometry={agave} rotation={[0, 0, leaf % 2 ? .23 : -.11]} castShadow dispose={null}>
                <meshStandardMaterial color={leaf % 2 ? '#7b8d65' : '#5d8a75'} vertexColors
                  side={THREE.DoubleSide} roughness={.86} fog={false} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

function makeMountain(seed: number, kind: number) {
  const random = randomFrom(seed);
  const noise = new SimplexNoise({ random });
  const resolution = 43;
  // Offset summits and oblique shoulders form a single mass with saddles between them.
  const peaks = Array.from({ length: kind === 1 ? 4 : 3 }, (_, i) => {
    const heading = (random() - .5) * 1.8;
    return {
      x: i === 0 ? (random() - .5) * .28 : (i % 2 ? -1 : 1) * (.24 + random() * .32),
      z: (random() - .5) * .62,
      height: i === 0 ? 1 : .38 + random() * .43,
      width: .39 + random() * .22,
      depth: .26 + random() * .22,
      cos: Math.cos(heading),
      sin: Math.sin(heading),
    };
  });
  const geometry = new THREE.PlaneGeometry(2.6, 2.6, resolution, resolution);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position!;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const u = x + .14 * noise.noise(x * 2.1, z * 2.1);
    const v = z + .13 * noise.noise(x * 2.1 + 19, z * 2.1);
    let mass = 0;
    for (const peak of peaks) {
      const dx = u - peak.x, dz = v - peak.z;
      const along = (dx * peak.cos + dz * peak.sin) / peak.width;
      const across = (-dx * peak.sin + dz * peak.cos) / peak.depth;
      const shoulder = peak.height * Math.exp(-(Math.hypot(along, across) ** 1.4));
      mass += shoulder ** 4;
    }
    const profile = mass ** .25;
    const ravine = Math.abs(noise.noise(u * 3.7 + v * 1.5, v * 1.65));
    const fracture = noise.noise(u * 10, v * 8.3);
    const edge = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), .79, 1.3);
    const height = kind === 0 ? profile ** .88 : profile ** 1.12;
    positions.setY(i, edge * height * (1 - .31 * (1 - ravine) ** 4 + .11 * fracture));
  }

  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal!;
  const colors: number[] = [];
  const gravel = new THREE.Color('#484352');
  const bedrock = new THREE.Color('#6f6771');
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const slope = 1 - normals.getY(i);
    const weathering = noise.noise(x * 3.9 + 11, z * 5.2);
    const grain = noise.noise(x * 19, z * 16);
    color.copy(gravel)
      .lerp(bedrock, THREE.MathUtils.clamp(.33 + slope * .8 + weathering * .34, 0, 1))
      .multiplyScalar(1 + .12 * grain);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function DesertScenery() {
  const stone = useTexture('/textures/narrows-riverbank-rocks.webp');
  const mountains = useMemo(() => Array.from({ length: 21 }, (_, i) => makeMountain(177 + i * 71, i % 3)), []);
  useEffect(() => () => mountains.forEach((mountain) => mountain.dispose()), [mountains]);
  const rockGeometry = useMemo(() => {
    const geometry = new THREE.IcosahedronGeometry(1, 2);
    const points = geometry.attributes.position!;
    const colors: number[] = [];
    const stoneColor = new THREE.Color();
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
      const fracture = Math.sin(x * 7.3 + z * 4.4) * Math.cos(y * 8.1 - z * 6.2);
      const shape = 1 + .11 * fracture + .14 * Math.sin(x * 3 + z * 5);
      points.setXYZ(i, x * shape, Math.max(-.67, y * shape), z * shape);
      const strata = Math.sin(y * 21 + x * 4.6 + z * 3.3);
      stoneColor.set('#8b7764').multiplyScalar(.88 + strata * .10 + fracture * .1);
      colors.push(stoneColor.r, stoneColor.g, stoneColor.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }, []);
  useEffect(() => () => rockGeometry.dispose(), [rockGeometry]);
  const { rocks, tufts, mesas } = useMemo(() => {
    const random = randomFrom(51);
    const rockList = [], grassList = [], mesaList = [];
    // Pebbles and dry tufts gather beside the paved approach and beyond its curb.
    for (let i = 0; i < 125; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const byRail = i < 80;
      const x = byRail ? side * (12.65 + random() * 8) : (random() - .5) * 25;
      const z = byRail ? 8.8 + random() * 12 : 15.5 + random() * 9;
      const scale = .055 + random() ** 3 * .47;
      rockList.push({ x, z, scale, angle: random() * Math.PI * 2 });
      if (random() > .62) grassList.push({ x: x + side * .18, z: z + .14,
        scale: .16 + random() * .22, angle: random() * Math.PI * 2 });
    }
    for (let i = 0; i < 250; i++) {
      const x = (random() - .5) * 106, z = (random() - .5) * 104;
      if (Math.abs(x) < 10 && z > -10 && z < 16) continue;
      const scale = .12 + random() ** 3 * 1.4;
      rockList.push({ x, z, scale, angle: random() * 6.28 });
      if (random() > .53) grassList.push({ x: x + .65, z, scale: .16 + random() * .27, angle: random() * 6.28 });
    }
    for (let i = 0; i < 21; i++) {
      const angle = i * Math.PI * 2 / 21 + random() * .14;
      const distance = 75 + random() * 54;
      mesaList.push({ x: Math.cos(angle) * distance, z: Math.sin(angle) * distance,
        width: 5 + random() * 14, depth: 4 + random() * 8, height: 3 + random() * 10, angle });
    }
    return {
      rocks: rockList.filter(({ x, z, scale }) => clearsEntrance(x, z, scale * 1.35)),
      tufts: grassList.filter(({ x, z, scale }) => clearsEntrance(x, z, scale)),
      mesas: mesaList,
    };
  }, []);

  const fillRocks = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const pose = new THREE.Object3D();
    const shade = new THREE.Color();
    rocks.forEach(({ x, z, scale, angle }, i) => {
      pose.position.set(x, sandHeight(x, z) + scale * .13, z);
      pose.rotation.set(.22, angle, .19);
      pose.scale.set(scale, scale * .48, scale * .72);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
      mesh.setColorAt(i, shade.setScalar(.69 + .31 * (1 + Math.sin(angle * 3)) / 2));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  const fillTufts = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const pose = new THREE.Object3D();
    tufts.forEach(({ x, z, scale, angle }, i) => {
      for (let blade = 0; blade < 4; blade++) {
        const yaw = angle + blade * Math.PI / 2;
        pose.position.set(x + Math.cos(yaw) * .035, sandHeight(x, z) + scale * .32, z + Math.sin(yaw) * .035);
        pose.rotation.set(.42, yaw, .35);
        pose.scale.set(.09 * scale, scale, .09 * scale);
        pose.updateMatrix();
        mesh.setMatrixAt(i * 4 + blade, pose.matrix);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  return (
    <>
      <instancedMesh ref={fillRocks} args={[rockGeometry, undefined, rocks.length]} castShadow receiveShadow dispose={null}>
        <meshStandardMaterial vertexColors map={stone} bumpMap={stone} bumpScale={.087} roughness={.95} fog={false} flatShading />
      </instancedMesh>
      <instancedMesh ref={fillTufts} args={[undefined, undefined, tufts.length * 4]}>
        <coneGeometry args={[.5, 1, 3]} />
        <meshStandardMaterial color="#786c48" roughness={1} fog={false} />
      </instancedMesh>
      {mesas.map(({ x, z, width, depth, height, angle }, i) => (
        <mesh key={i} geometry={mountains[i]} dispose={null} position={[x, -.52, z]}
          rotation={[0, angle, 0]} scale={[width, height, depth]}>
          <meshStandardMaterial vertexColors roughness={1} flatShading fog={false} />
        </mesh>
      ))}
    </>
  );
}

export function DesertExterior({ shadows }: { shadows: boolean }) {
  const sand = useTexture('/textures/narrows-sand.png');
  const grain = useMemo(() => makeSandTextures(sand.image as HTMLImageElement), [sand]);
  const terrain = useMemo(makeTerrain, []);
  const moon = useMemo(makeMoon, []);
  useEffect(() => () => {
    terrain.dispose();
    grain.bump.dispose();
    grain.color.dispose();
    moon.dispose();
  }, [terrain, grain, moon]);

  return (
    <>
      <DesertSky />
      <sprite position={MOON} scale={[23, 23, 1]}>
        <spriteMaterial map={moon} transparent depthWrite={false} fog={false} toneMapped={false} />
      </sprite>
      <directionalLight position={MOON} color="#a7c3ff" intensity={.94} castShadow={shadows}
        shadow-mapSize={[1024, 1024]} shadow-camera-left={-32} shadow-camera-right={32}
        shadow-camera-top={32} shadow-camera-bottom={-32} shadow-camera-near={90}
        shadow-camera-far={245} shadow-normalBias={.035}
        onUpdate={(light) => light.shadow.camera.updateProjectionMatrix()} />
      <mesh geometry={terrain} receiveShadow>
        <meshStandardMaterial vertexColors map={grain.color} bumpMap={grain.bump} bumpScale={.035} roughness={.98} fog={false} />
      </mesh>
      <DesertScenery />
      <DesertPlants />
    </>
  );
}
