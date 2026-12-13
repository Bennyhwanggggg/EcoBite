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
  buildLandFauna,
  isLandFaunaId,
  LAND_FAUNA_IDS,
  LAND_FAUNA_MODELS,
  type LandFaunaId,
} from '../render/models/landFauna';
import { consolidateRigMeshes } from '../render/models/rigMerge';
import type { AnimalRig, RigDraft } from '../render/models/rigTypes';
import {
  buildAnimalRig,
  isRenderAnimalSpecies,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  type AnimalActionState,
  type RenderAnimalSpeciesId,
} from '../render/speciesModels';

type SheetId = RenderAnimalSpeciesId | LandFaunaId;

const params = new URLSearchParams(window.location.search);
const wanted = params.get('species') ?? '';
const requested = wanted
  .split(',')
  .filter((id): id is SheetId => isRenderAnimalSpecies(id) || isLandFaunaId(id));
const species: readonly SheetId[] =
  wanted === 'land-fauna' ? LAND_FAUNA_IDS : requested.length > 0 ? requested : RENDER_ANIMAL_SPECIES;

/**
 * A rig for a land animal that is sculpted but not yet a species in the simulation,
 * assembled the way `buildAnimalRig` assembles the registered ones.
 */
function buildLandFaunaRig(id: LandFaunaId, pool: ModelResourcePool): AnimalRig {
  const model = LAND_FAUNA_MODELS[id];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'bodyPivot';
  root.add(bodyPivot);
  const headPivot = new THREE.Group();
  headPivot.name = 'headPivot';
  const draft: RigDraft = { bodyPivot, headPivot };
  buildLandFauna(id, draft, pool);
  consolidateRigMeshes(root, draft, pool);
  root.scale.setScalar(model.renderScale);
  return {
    speciesId: id as unknown as RenderAnimalSpeciesId,
    spec: {
      id: id as unknown as RenderAnimalSpeciesId,
      habitat: 'terrestrial',
      scale: model.renderScale,
      cruiseSpeed: 0.5,
      flightAltitude: 0,
      swimDepth: 0,
    },
    root,
    ...draft,
    baseHeadY: headPivot.position.y,
    baseHeadRotX: headPivot.rotation.x,
    baseNeckRotX: draft.neckPivot?.rotation.x ?? 0,
    baseBodyY: bodyPivot.position.y,
  };
}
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
const stats: { id: string; parts: number; meshes: number; triangles: number }[] = [];

species.forEach((id, i) => {
  const rig = isLandFaunaId(id)
    ? buildLandFaunaRig(id, pool)
    : buildAnimalRig(id, pool, Number(params.get('variant')) || 0);
  const meshes: THREE.Mesh[] = [];
  rig.root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) meshes.push(node as THREE.Mesh);
  });
  stats.push({
    id,
    parts: rig.root.userData.sculptedParts as number,
    meshes: meshes.length,
    triangles: meshes.reduce(
      (sum, mesh) => sum + (mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count) / 3,
      0,
    ),
  });
  poseAnimalRig(rig, pose, Number(params.get('phase')) || 1.1, 0.8, 0, 0, { strideLocked: true, idlePhase: 0.6, bankRad: 0 });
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
  const view = params.get('view');
  if (view === 'side') camera.position.set(centre.x + 8, centre.y + 0.6, centre.z);
  else if (view === 'top') camera.position.set(centre.x + 0.01, centre.y + 8, centre.z);
  else if (view === 'front') camera.position.set(centre.x + 1.5, centre.y + 1.2, centre.z + 8);
  else camera.position.set(centre.x + 6, centre.y + 3.4, centre.z + 5.2);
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

  const named = isLandFaunaId(id)
    ? LAND_FAUNA_MODELS[id]
    : {
        displayName: getSpeciesLifeHistory(id as AnimalSpeciesId).displayName,
        scientificName: getSpeciesLifeHistory(id as AnimalSpeciesId).scientificName,
        bodyLengthMeters: getSpeciesLocomotionProfile(id).bodyLengthMeters,
      };
  const label = document.createElement('div');
  label.className = 'label';
  label.style.left = `${left + cell / 2}px`;
  label.style.top = `${top + cell + 2}px`;
  label.textContent = named.displayName;
  const detail = document.createElement('small');
  detail.textContent = `${named.scientificName} · ${named.bodyLengthMeters} m · ${rig.root.userData.sculptedParts} parts`;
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
  stats,
};
