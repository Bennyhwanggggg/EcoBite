import * as THREE from 'three';

import { ANIMAL_SPECIES, type AnimalSpeciesId } from '../sim/species';
import { Palette } from './palette';

/** Species rendered as low-poly placeholders — aligned with sim ANIMAL_SPECIES. */
export const ANIMAL_TYPES = ANIMAL_SPECIES;

export type AnimalType = AnimalSpeciesId;

/**
 * Map aggregate sim stock → capped on-sphere agent count.
 * Near-zero stocks hide (no forced placeholder) so Insights 0 matches the world.
 */
export function representativeAgentCount(count: number, cap = 6): number {
  if (!Number.isFinite(count) || count < 0.5) return 0;
  return Math.min(cap, Math.max(1, Math.round(count)));
}

export type AnimalAgent = {
  speciesId: AnimalType;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  idleAction: THREE.AnimationAction;
  walkAction: THREE.AnimationAction;
  /** Wander center in local tangent space. */
  home: THREE.Vector3;
  phase: number;
  speed: number;
};

export type AnimalSystem = {
  group: THREE.Group;
  agents: AnimalAgent[];
  /** Cap visible agents for mid-tier devices. */
  maxAgents: number;
  update: (dt: number, reduceMotion: boolean) => void;
  /** Sync representative counts from sim snapshot (capped). */
  syncCounts: (counts: Record<string, number>) => void;
  dispose: () => void;
};

const BODY: Record<AnimalType, { color: number; scale: number }> = {
  rabbit: { color: 0xc8b89a, scale: 0.55 },
  deer: { color: 0xa67c52, scale: 1.05 },
  fox: { color: 0xd97336, scale: 0.72 },
  wolf: { color: 0x6d7278, scale: 0.9 },
  bear: { color: 0x4a3728, scale: 1.25 },
  fish: { color: 0x3a8bb8, scale: 0.5 },
  dolphin: { color: 0x5c8fa8, scale: 0.95 },
  shark: { color: 0x4b5d6b, scale: 1.15 },
  turtle: { color: 0x4f7a52, scale: 0.6 },
  crocodile: { color: 0x3d5c3a, scale: 1.0 },
  frog: { color: 0x6ab04c, scale: 0.38 },
  bird: { color: 0x5fa86b, scale: 0.45 },
  falcon: { color: 0x8b6a4a, scale: 0.55 },
  seagull: { color: 0xe8eef2, scale: 0.5 },
};

function makeBody(species: AnimalType): THREE.Group {
  const root = new THREE.Group();
  root.name = `placeholder:${species}`;
  const { color, scale } = BODY[species];
  const mat = new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 0.85,
  });

  if (species === 'fish') {
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 5), mat);
    body.rotation.z = Math.PI / 2;
    const fin = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.22, 4),
      new THREE.MeshStandardMaterial({ color: Palette.deep, flatShading: true }),
    );
    fin.position.set(-0.28, 0.05, 0);
    root.add(body, fin);
  } else if (species === 'bird' || species === 'falcon' || species === 'seagull') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), mat);
    body.scale.set(1.2, 0.7, 0.9);
    const wingGeo = new THREE.BoxGeometry(0.55, 0.04, 0.18);
    const wingL = new THREE.Mesh(wingGeo, mat);
    const wingR = new THREE.Mesh(wingGeo, mat);
    wingL.position.set(-0.22, 0.02, 0);
    wingR.position.set(0.22, 0.02, 0);
    wingL.name = 'wingL';
    wingR.name = 'wingR';
    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.04, 0.12, 4),
      new THREE.MeshStandardMaterial({ color: 0xe8c547, flatShading: true }),
    );
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(0.22, 0, 0);
    root.add(body, wingL, wingR, beak);
  } else {
    // Quadruped family: body + head + simple legs.
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.28), mat);
    torso.position.y = 0.28;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.2), mat);
    head.position.set(0.32, 0.38, 0);
    const legGeo = new THREE.BoxGeometry(0.08, 0.28, 0.08);
    const legs = [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => {
        const leg = new THREE.Mesh(legGeo, mat);
        leg.position.set(x * 0.18, 0.14, z * 0.1);
        return leg;
      }),
    );
    if (species === 'deer') {
      const antlerMat = new THREE.MeshStandardMaterial({
        color: Palette.sand,
        flatShading: true,
      });
      const a1 = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.28, 4), antlerMat);
      const a2 = a1.clone();
      a1.position.set(0.28, 0.58, -0.06);
      a2.position.set(0.28, 0.58, 0.06);
      root.add(a1, a2);
    }
    if (species === 'bear') {
      torso.scale.set(1.15, 1.2, 1.25);
      head.scale.set(1.15, 1.1, 1.1);
    }
    if (species === 'rabbit') {
      const ear = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.22, 0.04),
        mat,
      );
      const ear2 = ear.clone();
      ear.position.set(0.28, 0.55, -0.05);
      ear2.position.set(0.28, 0.55, 0.05);
      root.add(ear, ear2);
      torso.scale.set(0.75, 0.85, 0.9);
    }
    root.add(torso, head, ...legs);
  }

  root.scale.setScalar(scale);
  return root;
}

function makeClips(root: THREE.Object3D): {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
} {
  // Procedural clips on the placeholder root — same mixer API as future glTF.
  const idle = new THREE.AnimationClip('idle', 1.2, [
    new THREE.NumberKeyframeTrack(
      '.position[y]',
      [0, 0.6, 1.2],
      [0, 0.06, 0],
    ),
    new THREE.NumberKeyframeTrack(
      '.rotation[x]',
      [0, 0.6, 1.2],
      [0, 0.04, 0],
    ),
  ]);

  const walk = new THREE.AnimationClip('walk', 0.8, [
    new THREE.NumberKeyframeTrack(
      '.position[y]',
      [0, 0.2, 0.4, 0.6, 0.8],
      [0, 0.08, 0, 0.08, 0],
    ),
    new THREE.NumberKeyframeTrack(
      '.rotation[y]',
      [0, 0.4, 0.8],
      [-0.08, 0.08, -0.08],
    ),
  ]);

  // Keep root reference so tracks resolve; unused param documents GLB swap point.
  void root;
  return { idle, walk };
}

function placeOnRing(
  index: number,
  total: number,
  radius: number,
  jitter: number,
): THREE.Vector3 {
  const a = (index / Math.max(total, 1)) * Math.PI * 2;
  const r = radius + ((index * 17) % 7) * jitter;
  return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}

export function createAnimalSystem(options?: {
  maxAgents?: number;
  seed?: number;
}): AnimalSystem {
  const maxAgents = options?.maxAgents ?? 48;
  const group = new THREE.Group();
  group.name = 'animals';
  const agents: AnimalAgent[] = [];

  // Seed one of each type so diversity is visible even before sim sync.
  ANIMAL_TYPES.forEach((species, i) => {
    const home = placeOnRing(i, ANIMAL_TYPES.length, 3.2, 0.35);
    // Fish prefer water (+X shore in biome layout).
    if (species === 'fish') home.set(4.2, 0.15, -1.5);
    if (species === 'seagull') home.set(5.2, 0.8, -2.2);

    const root = makeBody(species);
    root.position.copy(home);
    if (species === 'fish') root.position.y = 0.25;
    else if (species === 'bird' || species === 'falcon' || species === 'seagull') {
      root.position.y = 1.2 + (i % 3) * 0.25;
    } else {
      root.position.y = 0;
    }

    const mixer = new THREE.AnimationMixer(root);
    const clips = makeClips(root);
    const idleAction = mixer.clipAction(clips.idle);
    const walkAction = mixer.clipAction(clips.walk);
    idleAction.play();
    walkAction.setEffectiveWeight(0);
    walkAction.play();

    group.add(root);
    agents.push({
      speciesId: species,
      root,
      mixer,
      idleAction,
      walkAction,
      home: home.clone(),
      phase: i * 0.9,
      speed: 0.35 + (i % 4) * 0.08,
    });
  });

  const scratch = new THREE.Vector3();

  const update = (dt: number, reduceMotion: boolean) => {
    for (const agent of agents) {
      if (!agent.root.visible) continue;
      if (reduceMotion) {
        agent.mixer.setTime(0);
        continue;
      }
      agent.mixer.update(dt);

      const flying =
        agent.speciesId === 'bird' ||
        agent.speciesId === 'falcon' ||
        agent.speciesId === 'seagull';
      const aquatic = agent.speciesId === 'fish';

      agent.phase += dt * agent.speed;
      const orbitR = aquatic ? 1.2 : flying ? 2.4 : 1.6;
      const ox = Math.cos(agent.phase) * orbitR;
      const oz = Math.sin(agent.phase) * orbitR;
      scratch.set(agent.home.x + ox, agent.root.position.y, agent.home.z + oz);

      // Blend walk when moving horizontally.
      const moving = Math.hypot(scratch.x - agent.root.position.x, scratch.z - agent.root.position.z);
      const walkW = THREE.MathUtils.clamp(moving * 8, 0, 1);
      agent.walkAction.setEffectiveWeight(walkW);
      agent.idleAction.setEffectiveWeight(1 - walkW * 0.7);

      agent.root.position.x = THREE.MathUtils.damp(agent.root.position.x, scratch.x, 4, dt);
      agent.root.position.z = THREE.MathUtils.damp(agent.root.position.z, scratch.z, 4, dt);
      if (flying) {
        agent.root.position.y = agent.home.y + 1.1 + Math.sin(agent.phase * 2) * 0.25;
      } else if (aquatic) {
        agent.root.position.y = 0.2 + Math.sin(agent.phase * 3) * 0.05;
      }

      const faceX = scratch.x - agent.root.position.x;
      const faceZ = scratch.z - agent.root.position.z;
      if (Math.hypot(faceX, faceZ) > 0.001) {
        agent.root.rotation.y = Math.atan2(faceX, faceZ);
      }
    }
  };

  const syncCounts = (counts: Record<string, number>) => {
    // Match populationCounts / Insights — 0 stock ⇒ hidden, else 1..cap agents.
    const bySpecies = new Map<AnimalType, AnimalAgent[]>();
    for (const a of agents) {
      const list = bySpecies.get(a.speciesId) ?? [];
      list.push(a);
      bySpecies.set(a.speciesId, list);
    }

    for (const species of ANIMAL_TYPES) {
      const desired = representativeAgentCount(counts[species] ?? 0);
      let list = bySpecies.get(species) ?? [];

      while (list.length < desired && agents.length < maxAgents) {
        const home = placeOnRing(agents.length, maxAgents, 3.5, 0.4);
        if (species === 'fish') home.set(4.2 + list.length * 0.3, 0.15, -1.5);
        const root = makeBody(species);
        root.position.copy(home);
        const mixer = new THREE.AnimationMixer(root);
        const clips = makeClips(root);
        const idleAction = mixer.clipAction(clips.idle);
        const walkAction = mixer.clipAction(clips.walk);
        idleAction.play();
        walkAction.play();
        walkAction.setEffectiveWeight(0);
        group.add(root);
        const agent: AnimalAgent = {
          speciesId: species,
          root,
          mixer,
          idleAction,
          walkAction,
          home: home.clone(),
          phase: agents.length * 0.7,
          speed: 0.4,
        };
        agents.push(agent);
        list = [...list, agent];
        bySpecies.set(species, list);
      }

      list.forEach((agent, idx) => {
        agent.root.visible = idx < desired;
      });
    }
  };

  const dispose = () => {
    for (const agent of agents) {
      agent.mixer.stopAllAction();
      agent.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
    }
    agents.length = 0;
    group.clear();
  };

  return { group, agents, maxAgents, update, syncCounts, dispose };
}
