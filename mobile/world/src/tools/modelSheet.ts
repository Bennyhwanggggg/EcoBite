/**
 * Contact sheet of animal rigs for art review. A development page, served by
 * `npm run world:dev` at `/model-sheet.html` and left out of the app bundle.
 *
 *   /model-sheet.html?species=rabbit,deer&pose=walk&cols=4&cell=300
 */
import * as THREE from 'three';

import { getSpeciesLifeHistory } from '../sim/lifeHistory';
import { getSpeciesLocomotionProfile } from '../sim/locomotion';
import type { AnimalSpeciesId } from '../sim/species';
import {
  buildAnimalRig,
  isRenderAnimalSpecies,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  type AnimalActionState,
  type RenderAnimalSpeciesId,
} from '../render/speciesModels';

const params = new URLSearchParams(window.location.search);
const requested = (params.get('species') ?? '').split(',').filter(isRenderAnimalSpecies);
const species: readonly RenderAnimalSpeciesId[] = requested.length > 0 ? requested : RENDER_ANIMAL_SPECIES;
const pose = (params.get('pose') ?? 'walk') as AnimalActionState;
const cols = Math.max(1, Number(params.get('cols')) || 4);
const cell = Math.max(120, Number(params.get('cell')) || 300);
const rows = Math.ceil(species.length / cols);
const labelBand = 44;

const host = document.getElementById('sheet')!;
const width = cols * cell;
const height = rows * (cell + labelBand);
host.style.width = `${width}px`;
host.style.height = `${height}px`;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(2);
renderer.setSize(width, height, false);
renderer.domElement.style.width = `${width}px`;
renderer.domElement.style.height = `${height}px`;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.setScissorTest(true);
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdfe9dc);
scene.add(new THREE.HemisphereLight(0xeaf4f8, 0x5c4a38, 1.05));
const sun = new THREE.DirectionalLight(0xfff4e2, 1.28);
sun.position.set(4, 7, 6);
scene.add(sun);
const rim = new THREE.DirectionalLight(0xcbe5ef, 0.36);
rim.position.set(-6, 3, -5);
scene.add(rim);

const pool = new ModelResourcePool();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
const box = new THREE.Box3();
const size = new THREE.Vector3();
const centre = new THREE.Vector3();
let drawCalls = 0;
let triangles = 0;

species.forEach((id, i) => {
  const rig = buildAnimalRig(id, pool, Number(params.get('variant')) || 0);
  poseAnimalRig(rig, pose, 1.1, 0.8, 0, 0, { strideLocked: true, idlePhase: 0.6, bankRad: 0 });
  scene.add(rig.root);
  rig.root.updateMatrixWorld(true);
  box.setFromObject(rig.root, true);
  box.getSize(size);
  box.getCenter(centre);
  const reach = Math.max(size.x, size.y, size.z) * 0.62;
  camera.left = -reach;
  camera.right = reach;
  camera.top = reach;
  camera.bottom = -reach;
  camera.position.set(centre.x + 6, centre.y + 3.4, centre.z + 5.2);
  camera.lookAt(centre);
  camera.updateProjectionMatrix();

  const col = i % cols;
  const row = Math.floor(i / cols);
  const left = col * cell;
  const top = row * (cell + labelBand);
  renderer.setViewport(left, height - top - cell, cell, cell);
  renderer.setScissor(left, height - top - cell, cell, cell);
  renderer.render(scene, camera);
  drawCalls += renderer.info.render.calls;
  triangles += renderer.info.render.triangles;
  scene.remove(rig.root);

  const life = getSpeciesLifeHistory(id as AnimalSpeciesId);
  const loco = getSpeciesLocomotionProfile(id);
  const label = document.createElement('div');
  label.className = 'label';
  label.style.left = `${left + cell / 2}px`;
  label.style.top = `${top + cell + 2}px`;
  label.textContent = life.displayName;
  const detail = document.createElement('small');
  detail.textContent = `${life.scientificName} · ${loco.bodyLengthMeters} m · ${rig.root.userData.sculptedParts ?? '?'} parts`;
  label.appendChild(detail);
  host.appendChild(label);
});

(window as Window & { __modelSheet?: unknown }).__modelSheet = {
  ready: true,
  species: species.length,
  drawCalls,
  triangles,
  width,
  height,
};
