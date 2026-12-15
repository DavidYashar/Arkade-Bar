import { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { Outcome } from './shoe';
import { BLACKJACK_TABLE_XZ } from './Blackjack3D';
import { BJ_ZONE_Z } from '@/arcade/ParlourTable';

const LABEL: Record<Outcome, string> = {
  win: 'YOU WIN',
  lose: 'YOU LOSE',
  push: 'DRAW',
};

const COLOR: Record<Outcome, string> = {
  win: '#58e081',
  lose: '#ff5149',
  push: '#ffffff',
};

function paint(word: string, color: string, felt: HTMLImageElement): THREE.Texture {
  const width = 1024;
  const height = 288;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);

  ctx.font = '700 132px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '0.09em';
  const x = width / 2;
  const y = height / 2 + 4;
  const maxWidth = width - 112;

  // The downward shadow anchors the lettering to the felt.
  ctx.save();
  ctx.shadowColor = 'rgba(12, 7, 4, 0.88)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#28190f';
  ctx.fillText(word, x, y + 6, maxWidth);
  ctx.restore();

  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#422a19';
  ctx.strokeText(word, x, y, maxWidth);

  // Use the table cloth's weave as shading while keeping each result's own color.
  const cloth = document.createElement('canvas');
  cloth.width = width;
  cloth.height = height;
  const clothCtx = cloth.getContext('2d')!;
  clothCtx.fillStyle = color;
  clothCtx.fillRect(0, 0, width, height);
  clothCtx.globalCompositeOperation = 'multiply';
  clothCtx.globalAlpha = 0.42;
  clothCtx.filter = 'grayscale(1) brightness(2) contrast(1.3)';
  clothCtx.drawImage(felt, 0, 0, width, height);
  ctx.fillStyle = ctx.createPattern(cloth, 'no-repeat') ?? color;
  ctx.fillText(word, x, y, maxWidth);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * The hand's result, written on the felt. It is a flat plane lying on the table,
 * not a panel: no frame, no box, just the words.
 */
export function TableResult({ outcome }: { outcome: Outcome | null }) {
  const felt = useTexture('/textures/felt-green.jpg');
  const label = outcome ? LABEL[outcome] : '';
  const texture = useMemo(
    () => (outcome ? paint(label, COLOR[outcome], felt.image as unknown as HTMLImageElement) : null),
    [outcome, label, felt],
  );
  const mesh = useRef<THREE.Mesh>(null);
  const born = useState(() => performance.now())[0];
  const material = useRef<THREE.MeshBasicMaterial>(null);

  // The words are painted on the felt, so their size follows the lens: on a phone
  // the seated camera sees a narrower slice of table and the plane shrinks to match.
  const camera = useThree(({ camera }) => camera) as THREE.PerspectiveCamera;
  const size = useThree(({ size }) => size);
  const planeWidth = useMemo(() => {
    const distance = Math.max(0.3, Math.abs(camera.position.y - 0.868));
    const visible = 2 * distance * Math.tan((camera.fov * Math.PI) / 360) * (size.width / size.height);
    // The words now live on the blackjack half, which is 1.24 m across: keep them
    // inside it with a margin, whatever the lens is doing.
    return Math.max(0.42, Math.min(0.92, visible * 0.26));
  }, [camera, size.width, size.height]);

  useFrame(() => {
    const node = mesh.current;
    if (!node || !material.current) return;
    const age = (performance.now() - born) / 1000;
    const rise = Math.min(1, age / 0.28);
    const eased = 1 - (1 - rise) ** 3;
    node.scale.setScalar(0.94 + eased * 0.06);
    node.position.y = 0.868 + eased * 0.008;
    material.current.opacity = eased;
  });

  if (!outcome || !texture) return null;

  return (
    <mesh
      ref={mesh}
      position={[BLACKJACK_TABLE_XZ[0], 0.868, BLACKJACK_TABLE_XZ[1] + BJ_ZONE_Z]}
      rotation={[-Math.PI / 2, 0, -Math.PI / 2]}
    >
      <planeGeometry args={[planeWidth, planeWidth / 3.56]} />
      <meshBasicMaterial
        ref={material}
        map={texture}
        transparent
        opacity={0}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
