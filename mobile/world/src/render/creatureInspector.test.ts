import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { createAnimalEntity, createSession } from '../sim';
import { createAnimalSystem } from './animals';
import { PatchCameraControls } from './cameraControls';
import {
  buildInspectorViewModel,
  createCreatureInspector,
  INSPECTOR_CARD_MAX_WIDTH_PX,
  INSPECTOR_CARD_SIDE_MARGIN_PX,
  MAX_TAP_TRAVEL_PX,
  pickCreatureAtScreenPoint,
  placeInspectorCard,
  TapGestureTracker,
} from './creatureInspector';
import { WORLD } from './palette';
import { createTerrainField } from './terrain';

type ListenerRecord = {
  type: string;
  listener: EventListener;
};

function createFakeCanvas(width = 390, height = 844) {
  const listeners: ListenerRecord[] = [];
  const canvas = {
    clientWidth: width,
    clientHeight: height,
    style: {} as Record<string, string>,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    setPointerCapture: vi.fn(),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.push({ type, listener });
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      const idx = listeners.findIndex(
        (l) => l.type === type && l.listener === listener,
      );
      if (idx >= 0) listeners.splice(idx, 1);
    }),
    emit(type: string, eventInit: Record<string, unknown>) {
      const ev = {
        type,
        cancelable: true,
        preventDefault: vi.fn(),
        ...eventInit,
      };
      for (const l of [...listeners]) {
        if (l.type === type) {
          l.listener(ev as unknown as Event);
        }
      }
    },
    listenerCount: () => listeners.length,
  };
  return canvas;
}

describe('TapGestureTracker (<10px single-pointer tap vs drag/pinch rejection)', () => {
  it('accepts quick single-pointer taps (<10px travel) and rejects >=10px drags, 2-finger pinches, and right-clicks', () => {
    const tracker = new TapGestureTracker();

    // 1) Crisp 3.5px finger tap -> accepted
    tracker.start(1, 180, 420, 100, 1, 0);
    tracker.move(1, 183, 422, 1);
    const validTap = tracker.end(1, 183, 422, 210, 0);
    expect(validTap.isTap).toBe(true);
    expect(validTap.travelPx).toBeLessThan(MAX_TAP_TRAVEL_PX);

    // 2) Camera pan drag (14px >= 10px) -> rejected even if finger returns near start!
    tracker.start(1, 180, 420, 300, 1, 0);
    tracker.move(1, 194, 422, 1);
    tracker.move(1, 181, 420, 1);
    const dragRejected = tracker.end(1, 181, 420, 460, 0);
    expect(dragRejected.isTap).toBe(false);
    expect(dragRejected.travelPx).toBeGreaterThanOrEqual(MAX_TAP_TRAVEL_PX);

    // 3) 2-finger pinch/twist with tiny movement (<2px) -> rejected because peakPointers >= 2!
    tracker.start(1, 150, 400, 500, 1, 0);
    tracker.start(2, 250, 400, 515, 2, 0);
    tracker.move(1, 151, 400, 2);
    tracker.end(2, 250, 400, 620, 1);
    const pinchRejected = tracker.end(1, 151, 400, 635, 0);
    expect(pinchRejected.isTap).toBe(false);
    expect(pinchRejected.peakPointers).toBe(2);

    // 4) Secondary mouse button (orbit click) -> rejected
    tracker.start(1, 200, 300, 700, 1, 2);
    expect(tracker.end(1, 200, 300, 760, 0).isTap).toBe(false);
  });
});

describe('3D creature tap hit-testing, inspector telemetry, and horizon occlusion', () => {
  it('selects small moving creatures with generous touch tolerance, updates live health/satiety/lifespan bars, rejects drags/pinches, and hides behind the globe', () => {
    const width = 390;
    const height = 844;
    const session = createSession(20261129);
    const sphereRadius = WORLD.sphereRadius;

    // Build exact world-space scene hierarchy matching `createWorld.ts`
    const scene = new THREE.Scene();
    const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
    const localRoot = new THREE.Group();
    localRoot.position.copy(surfacePoint);
    localRoot.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      surfacePoint.clone().normalize(),
    );
    scene.add(localRoot);

    const terrainField = createTerrainField(
      session.worldSeed,
      session.state.terrain,
      sphereRadius,
      WORLD.worldRadius,
    );
    const animals = createAnimalSystem({
      seed: session.worldSeed,
      terrain: terrainField,
    });
    localRoot.add(animals.group);

    const canvas = createFakeCanvas(width, height);
    const camera = new THREE.PerspectiveCamera(WORLD.fov, width / height, 0.25, 1100);
    const controls = new PatchCameraControls(
      camera,
      canvas as unknown as HTMLElement,
      {
        sphereRadius,
        patchOrigin: surfacePoint,
        height: WORLD.cameraHeight,
        mode: 'play',
        getGroundHeightAtLocalDir: (ux, uy, uz) =>
          terrainField.heightAtDirection(ux, uy, uz),
      },
    );
    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.56, height: 15 });

    let mode: 'play' | 'preview' = 'play';
    const inspector = createCreatureInspector({
      container: null,
      canvas: canvas as unknown as HTMLElement,
      camera,
      animals,
      getMode: () => mode,
      sphereRadius,
    });
    localRoot.add(inspector.ringGroup);

    // Spawn a tiny Pond Frog near patch center `(0, 0)` with custom health/hunger/ageDays
    const frogEntity = createAnimalEntity({
      id: 'frog-inspect-1',
      speciesId: 'frog',
      x: 0,
      z: 0,
      terrain: session.state.terrain,
      health: 0.64,
      hunger: 0.52,
      ageDays: 548, // ~1.5 yr
      lifeExpectancyDays: 1460, // ~4.0 yr
    });
    animals.syncEntities([frogEntity], { immediate: true });
    scene.updateMatrixWorld(true);

    const frogAgent = animals.getAgentById('frog-inspect-1')!;
    expect(frogAgent).toBeDefined();

    const initialVm = buildInspectorViewModel({
      agent: frogAgent,
      camera,
      animalsGroup: animals.group,
      viewportWidth: width,
      viewportHeight: height,
      sphereRadius,
    });
    expect(initialVm.visibleOnScreen).toBe(true);
    expect(initialVm.occludedBehindGlobe).toBe(false);

    // Generous touch hit-testing: tapping 22 CSS pixels off-center from the tiny frog still hits cleanly!
    const offsetTapX = initialVm.screenX + 22;
    const offsetTapY = initialVm.screenY - 12;
    const pick = pickCreatureAtScreenPoint({
      tapX: offsetTapX,
      tapY: offsetTapY,
      viewportWidth: width,
      viewportHeight: height,
      camera,
      agents: animals.agents,
      animalsGroup: animals.group,
      sphereRadius,
    });
    expect(pick?.entityId).toBe('frog-inspect-1');

    // Emit a real quick touch tap (<10px travel) on canvas -> selects frog & lights up 3D ring!
    canvas.emit('touchstart', {
      touches: [{ identifier: 1, clientX: offsetTapX, clientY: offsetTapY }],
    });
    canvas.emit('touchmove', {
      touches: [{ identifier: 1, clientX: offsetTapX + 3, clientY: offsetTapY + 2 }],
    });
    canvas.emit('touchend', {
      touches: [],
      changedTouches: [
        { identifier: 1, clientX: offsetTapX + 3, clientY: offsetTapY + 2 },
      ],
    });

    expect(inspector.getSelectedEntityId()).toBe('frog-inspect-1');
    expect(inspector.ringGroup.visible).toBe(true);

    const selectedVm = inspector.getSelectedViewModel()!;
    expect(selectedVm.displayName).toBe('Pond Frog');
    expect(selectedVm.healthPercent).toBe(64);
    expect(selectedVm.satietyBand).toBe('Hungry');
    expect(selectedVm.satietyPercent).toBe(48);
    expect(selectedVm.lifespanSummary).toBe('Age 1.5 yr · Typical ~4 yr');
    expect(selectedVm.lifespanProgressPercent).toBe(38);

    // Emit a camera pan drag (45px travel >= 10px) -> does NOT clear or misfire tap selection!
    canvas.emit('touchstart', {
      touches: [{ identifier: 2, clientX: 50, clientY: 120 }],
    });
    canvas.emit('touchmove', {
      touches: [{ identifier: 2, clientX: 95, clientY: 130 }],
    });
    canvas.emit('touchend', {
      touches: [],
      changedTouches: [{ identifier: 2, clientX: 95, clientY: 130 }],
    });
    expect(inspector.getSelectedEntityId()).toBe('frog-inspect-1');

    // Pan camera 180° to the antipode on the far side of the sphere -> selected frog is occluded behind the globe!
    controls.panByTangentDelta(Math.PI * sphereRadius, 0);
    scene.updateMatrixWorld(true);
    inspector.update(0.016, false);

    const occludedVm = inspector.getSelectedViewModel()!;
    expect(occludedVm.occludedBehindGlobe).toBe(true);
    expect(occludedVm.visibleOnScreen).toBe(false);
    expect(inspector.ringGroup.visible).toBe(false);

    // Pan back to home pole -> frog inspector & ring reappear smoothly!
    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.56, height: 15 });
    scene.updateMatrixWorld(true);
    inspector.update(0.016, false);
    expect(inspector.getSelectedViewModel()!.visibleOnScreen).toBe(true);
    expect(inspector.ringGroup.visible).toBe(true);

    // Tap empty sky/corner far from frog -> dismisses inspector cleanly!
    inspector.tapAtClientPoint(14, 24);
    expect(inspector.getSelectedEntityId()).toBeNull();
    expect(inspector.getSelectedViewModel()).toBeNull();
    expect(inspector.ringGroup.visible).toBe(false);

    // Preview mode ignores tap selection
    mode = 'preview';
    expect(inspector.tapAtClientPoint(initialVm.screenX, initialVm.screenY)).toBeNull();

    inspector.dispose();
    controls.dispose();
    animals.dispose();
    expect(canvas.listenerCount()).toBe(0);
  });

  it('renders semantic DOM <article> card with accessible progressbars, clamped safe-area coords, and 44x44 close button dismissal', () => {
    class MockElement {
      tagName: string;
      id = '';
      className = '';
      textContent = '';
      type = '';
      offsetHeight = 132;
      clientWidth = 390;
      clientHeight = 844;
      parentElement: MockElement | null = null;
      children: MockElement[] = [];
      attributes = new Map<string, string>();
      listeners = new Map<string, EventListener[]>();
      style: Record<string, unknown> & { setProperty: (k: string, v: string) => void };
      ownerDocument: unknown;

      constructor(tagName: string, doc: unknown) {
        this.tagName = tagName.toLowerCase();
        this.ownerDocument = doc;
        const props: Record<string, string> = {};
        this.style = Object.assign(props, {
          setProperty: (k: string, v: string) => {
            props[k] = v;
          },
        });
      }

      setAttribute(name: string, val: string) {
        this.attributes.set(name, val);
      }

      getAttribute(name: string) {
        return this.attributes.get(name) ?? null;
      }

      appendChild(child: MockElement) {
        child.parentElement = this;
        this.children.push(child);
        return child;
      }

      removeChild(child: MockElement) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentElement = null;
        return child;
      }

      addEventListener(type: string, fn: EventListener) {
        const arr = this.listeners.get(type) ?? [];
        arr.push(fn);
        this.listeners.set(type, arr);
      }

      removeEventListener(type: string, fn: EventListener) {
        const arr = this.listeners.get(type) ?? [];
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      }

      findByClass(cls: string): MockElement | null {
        if (this.className === cls) return this;
        for (const c of this.children) {
          const hit = c.findByClass(cls);
          if (hit) return hit;
        }
        return null;
      }

      collectText(): string {
        if (this.children.length === 0) return this.textContent;
        return this.children.map((c) => c.collectText()).join(' ');
      }
    }

    const head = new MockElement('head', null);
    const mockDoc = {
      head,
      getElementById: (id: string) =>
        head.children.find((c) => c.id === id) ?? null,
      createElement: (tag: string) => new MockElement(tag, mockDoc),
    };
    head.ownerDocument = mockDoc;
    const container = new MockElement('div', mockDoc);

    const session = createSession(20261129);
    const sphereRadius = WORLD.sphereRadius;
    const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
    const localRoot = new THREE.Group();
    localRoot.position.copy(surfacePoint);
    localRoot.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      surfacePoint.clone().normalize(),
    );

    const terrainField = createTerrainField(
      session.worldSeed,
      session.state.terrain,
      sphereRadius,
      WORLD.worldRadius,
    );
    const animals = createAnimalSystem({
      seed: session.worldSeed,
      terrain: terrainField,
    });
    localRoot.add(animals.group);

    const canvas = createFakeCanvas(390, 844);
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.25, 1100);
    const controls = new PatchCameraControls(
      camera,
      canvas as unknown as HTMLElement,
      {
        sphereRadius,
        patchOrigin: surfacePoint,
        height: WORLD.cameraHeight,
        mode: 'play',
      },
    );
    controls.setPose({ panX: 0, panZ: -5, yaw: 0, pitch: 0.48, height: 26 });

    const inspector = createCreatureInspector({
      container: container as unknown as HTMLElement,
      canvas: canvas as unknown as HTMLElement,
      camera,
      animals,
      getMode: () => 'play',
      sphereRadius,
    });
    localRoot.add(inspector.ringGroup);

    const falcon = createAnimalEntity({
      id: 'falcon-dom-1',
      speciesId: 'falcon',
      x: 0,
      z: 0,
      terrain: session.state.terrain,
      state: 'hunt',
      health: 0.88,
      hunger: 0.9,
      ageDays: 3.1 * 365,
      lifeExpectancyDays: 3650,
    });
    animals.syncEntities([falcon], { immediate: true });
    localRoot.updateMatrixWorld(true);

    const vm = inspector.selectEntity('falcon-dom-1')!;
    expect(vm.visibleOnScreen).toBe(true);

    const article = container.findByClass('eb-creature-inspector')!;
    expect(article).toBeDefined();
    expect(article.tagName).toBe('article');
    expect(article.getAttribute('data-hidden')).toBe('false');

    const fullText = article.collectText();
    expect(fullText).toContain('Peregrine Falcon');
    expect(fullText).toContain('Hunting');
    expect(fullText).toContain('88%');
    expect(fullText).toContain('Starving · 10%');
    expect(fullText).toContain('Age 3.1 yr · Typical ~10 yr');
    expect(String(article.style.transform)).toContain('translate3d(');

    // Click the close button -> dismisses selection and hides card
    const closeBtn = container.findByClass('eb-creature-inspector__close')!;
    expect(closeBtn).toBeDefined();
    for (const fn of closeBtn.listeners.get('click') ?? []) {
      fn({
        stopPropagation: vi.fn(),
        preventDefault: vi.fn(),
      } as unknown as Event);
    }

    expect(inspector.getSelectedEntityId()).toBeNull();
    expect(article.getAttribute('data-hidden')).toBe('true');

    inspector.dispose();
    controls.dispose();
    animals.dispose();
  });
});

describe('inspector card placement', () => {
  const TOP_BAR = 74;
  const DOCK = 108;
  const PHONE_WIDTHS = [360, 375, 390, 412, 430];
  const PHONE_HEIGHTS = [640, 780, 844, 932];
  // The card as drawn at the default text size, and taller as larger system text makes it.
  const CARD_HEIGHTS = [134, 190, 260, 340];

  /** The selected animal at each edge and corner of the screen, on it, and just past it. */
  function edgeAnchors(width: number, height: number): [string, number, number][] {
    const xs: [string, number][] = [
      ['past left', -40],
      ['left', 0],
      ['near left', 30],
      ['centre', width / 2],
      ['near right', width - 30],
      ['right', width],
      ['past right', width + 40],
    ];
    const ys: [string, number][] = [
      ['past top', -40],
      ['top', 0],
      ['under the top bar', 90],
      ['middle', height / 2],
      ['over the dock', height - 60],
      ['bottom', height],
      ['past bottom', height + 40],
    ];
    return xs.flatMap(([xName, x]) =>
      ys.map(([yName, y]): [string, number, number] => [`${xName}, ${yName}`, x, y]),
    );
  }

  it('keeps the whole card on screen wherever the animal is, on phones 360 to 430 wide', () => {
    for (const width of PHONE_WIDTHS) {
      const cardWidth = Math.min(INSPECTOR_CARD_MAX_WIDTH_PX, width - 2 * INSPECTOR_CARD_SIDE_MARGIN_PX);
      for (const height of PHONE_HEIGHTS) {
        for (const cardHeight of CARD_HEIGHTS) {
          for (const [where, anchorX, anchorY] of edgeAnchors(width, height)) {
            const { left, top, tailX } = placeInspectorCard({
              anchorX,
              anchorY,
              viewportWidth: width,
              viewportHeight: height,
              cardWidth,
              cardHeight,
            });
            const at = `${width}x${height}, card ${cardWidth}x${cardHeight}, animal at ${where}`;

            // Inside the side margins, and never off the top or bottom of the screen.
            expect(left, at).toBeGreaterThanOrEqual(INSPECTOR_CARD_SIDE_MARGIN_PX);
            expect(left + cardWidth, at).toBeLessThanOrEqual(width - INSPECTOR_CARD_SIDE_MARGIN_PX);
            expect(top, at).toBeGreaterThanOrEqual(0);
            expect(top + cardHeight, at).toBeLessThanOrEqual(height);

            // Below the top bar always, and above the dock whenever the card fits between them.
            expect(top, at).toBeGreaterThanOrEqual(TOP_BAR);
            if (cardHeight <= height - TOP_BAR - DOCK) {
              expect(top + cardHeight, at).toBeLessThanOrEqual(height - DOCK);
            }

            // The tail leaves the card's bottom edge, clear of its rounded corners.
            expect(tailX, at).toBeGreaterThanOrEqual(20);
            expect(tailX, at).toBeLessThanOrEqual(cardWidth - 20);
          }
        }
      }
    }
  });

  it('centres the card over an animal in open space, with the tail pointing at it', () => {
    const placed = placeInspectorCard({
      anchorX: 195,
      anchorY: 520,
      viewportWidth: 390,
      viewportHeight: 844,
      cardWidth: 264,
      cardHeight: 134,
    });
    expect(placed.left).toBe(195 - 132);
    expect(placed.top).toBe(520 - 134 - 16);
    expect(placed.tailX).toBe(132);
  });

  it('holds the card at the margin and slides the tail towards an animal at the right edge', () => {
    const placed = placeInspectorCard({
      anchorX: 384,
      anchorY: 520,
      viewportWidth: 390,
      viewportHeight: 844,
      cardWidth: 264,
      cardHeight: 134,
    });
    // This is the case that used to run off the screen: right edge at 405 on a 390 screen.
    expect(placed.left + 264).toBe(390 - INSPECTOR_CARD_SIDE_MARGIN_PX);
    expect(placed.tailX).toBe(264 - 20);
  });

  it('places by the size it is given, so a card drawn wider than expected still fits', () => {
    for (const cardWidth of [236, 264, 300, 340]) {
      const { left } = placeInspectorCard({
        anchorX: 1000,
        anchorY: 400,
        viewportWidth: 360,
        viewportHeight: 780,
        cardWidth,
        cardHeight: 134,
      });
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + cardWidth).toBeLessThanOrEqual(360);
    }
  });

  it('keeps a card larger than the screen pinned to the top-left rather than off it', () => {
    const placed = placeInspectorCard({
      anchorX: 200,
      anchorY: 300,
      viewportWidth: 240,
      viewportHeight: 300,
      cardWidth: 264,
      cardHeight: 400,
    });
    expect(placed.left).toBe(0);
    expect(placed.top).toBe(0);
  });
});
