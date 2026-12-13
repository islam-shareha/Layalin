/**
 * The robot in the customer home hero.
 *
 * It is built from primitives with Three.js, which is vendored under
 * /vendor/three.module.min.js and imported by the page only after it has
 * painted (see the small boot script at the end of public/index.html).
 *
 * Everything here is written for the cost side of the bill:
 *   - the drawing loop runs only while the hero is on screen and the tab is
 *     visible, and it is capped at 30 frames per second;
 *   - the device pixel ratio is capped at 1.5, there are no shadow maps and no
 *     post-processing;
 *   - prefers-reduced-motion turns tracking and the loop off completely and
 *     draws a single still frame;
 *   - if WebGL is missing or fails, the container keeps its reserved size and
 *     shows a flat drawing instead.
 */

import * as THREE from '/vendor/three.module.min.js';

const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;
const MAX_DPR = 1.5;
const REACTION_SECONDS = 1.6;
const BRAND_ORANGE = 0xf97316;

// The face plate: a dark band across the front of the head with the brand name
// painted on it. Radii are in head-local units, the same scale as the skull.
const FACE_RADIUS = 0.525;          // curvature of the plate the name is printed on
const FACE_ARC = 1.13;
const FACE_TEXT_Z = -0.135;
const FACE_TEXT_HEIGHT = 0.16;
const FACE_TEXT = 'Layalin';
const FACE_INK = '#ff8a3d';
const FACE_TEXT_WIDTH = FACE_RADIUS * FACE_ARC;
const FACE_TEXT_ASPECT = FACE_TEXT_WIDTH / FACE_TEXT_HEIGHT;

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function glossy(color, extra) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color,
    metalness: 0.35,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.15
  }, extra || {}));
}

function matte(color) {
  return new THREE.MeshStandardMaterial({ color, metalness: 0.2, roughness: 0.68 });
}

/** The brand name, painted into a canvas that is sized for the screen it lands on. */
function paintFacePlate(canvas) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext('2d');
  const font = (px) => `800 ${px}px 'Cairo', 'Tajawal', 'Segoe UI', Tahoma, sans-serif`;
  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // As large as the plate is wide, and never taller than the band itself.
  let size = Math.round(height * 0.94);
  ctx.font = font(size);
  const room = width * 0.87;
  const measured = ctx.measureText(FACE_TEXT).width || room;
  if (measured > room) size = Math.max(10, Math.floor((size * room) / measured));
  ctx.font = font(size);
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.01)}px`;
  ctx.fillStyle = FACE_INK;
  ctx.fillText(FACE_TEXT, width / 2, height * 0.53);
}

/**
 * Give the face plate the texture resolution it actually needs: one texel per
 * device pixel at the size the head is drawn, so the name stays sharp without
 * ever paying for a texture larger than the screen can show.
 */
function sizeFacePlate(face, pixelWidth, renderer) {
  const target = Math.max(96, Math.min(1024, Math.round(pixelWidth)));
  if (face.pixels && Math.abs(target - face.pixels) / face.pixels < 0.2) return;
  face.pixels = target;
  face.canvas.width = target;
  face.canvas.height = Math.max(32, Math.round(target / FACE_TEXT_ASPECT));
  paintFacePlate(face.canvas);
  face.texture.anisotropy = renderer && renderer.capabilities
    ? renderer.capabilities.getMaxAnisotropy()
    : 1;
  face.texture.needsUpdate = true;
}

/** The faint wordmark that sits behind the robot, as in the reference. */
function wordmarkTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 200px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A soft light pool so a black figure still reads on the dark hero. */
function glowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(150, 172, 255, 0.72)');
  gradient.addColorStop(0.4, 'rgba(104, 126, 232, 0.34)');
  gradient.addColorStop(1, 'rgba(84, 104, 214, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * A tiny studio made of six small gradients, baked once into an environment
 * map. This is what makes the black panels look like polished plastic instead
 * of flat paint, and it costs a handful of milliseconds at mount time.
 */
function studioEnvironment(renderer) {
  const makeFace = (top, bottom) => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 64);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    return canvas;
  };
  const side = () => makeFace('#cfd6e6', '#0d1016');
  const cube = new THREE.CubeTexture([
    side(), side(),
    makeFace('#ffffff', '#8f9bb5'),
    makeFace('#08090c', '#0b0d12'),
    makeFace('#e8ecf7', '#141822'),
    makeFace('#12141a', '#05060a')
  ]);
  cube.needsUpdate = true;
  cube.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(cube).texture;
  pmrem.dispose();
  cube.dispose();
  return env;
}

function capsule(radius, length, material) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 10), material);
}

function sphere(radius, material, widthSegments, heightSegments) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, widthSegments || 20, heightSegments || 14),
    material
  );
}

function buildHand(material) {
  const hand = new THREE.Group();

  const palm = sphere(0.095, material, 12, 10);
  palm.scale.set(1, 1.2, 0.6);
  hand.add(palm);

  const fingers = [];
  for (let i = 0; i < 4; i += 1) {
    const knuckle = new THREE.Group();
    knuckle.position.set((i - 1.5) * 0.038, -0.085, 0.012);
    const finger = capsule(0.019, 0.055, material);
    finger.position.y = -0.04;
    knuckle.add(finger);
    hand.add(knuckle);
    fingers.push(knuckle);
  }

  const thumb = capsule(0.021, 0.045, material);
  thumb.position.set(0.075, -0.04, 0.028);
  thumb.rotation.z = 0.7;
  hand.add(thumb);

  hand.userData.fingers = fingers;
  return hand;
}

function buildArm(shell, joint, side) {
  const arm = new THREE.Group();            // pivot at the shoulder

  const shoulder = sphere(0.185, shell, 18, 14);
  shoulder.scale.set(1, 0.95, 0.9);
  arm.add(shoulder);

  const upper = capsule(0.1, 0.28, shell);
  upper.position.y = -0.2;
  arm.add(upper);

  const forearm = new THREE.Group();        // pivot at the elbow
  forearm.position.y = -0.42;
  arm.add(forearm);

  const elbow = sphere(0.095, joint, 14, 12);
  forearm.add(elbow);

  const lower = capsule(0.088, 0.26, shell);
  lower.position.y = -0.18;
  forearm.add(lower);

  const hand = buildHand(shell);
  hand.position.y = -0.4;
  forearm.add(hand);

  arm.userData.forearm = forearm;
  arm.userData.hand = hand;
  arm.userData.fingers = hand.userData.fingers;
  arm.userData.side = side;

  // Arms hang a little away from the body, like the reference, and a touch
  // forward so the rim light catches them.
  arm.rotation.z = side > 0 ? -0.22 : 0.22;
  arm.rotation.x = -0.1;
  forearm.rotation.z = side > 0 ? 0.08 : -0.08;
  return arm;
}

function buildLeg(shell, joint, side) {
  const leg = new THREE.Group();            // pivot at the hip

  const hip = sphere(0.145, joint, 14, 12);
  leg.add(hip);

  const thigh = capsule(0.15, 0.26, shell);
  thigh.position.y = -0.2;
  leg.add(thigh);

  const knee = sphere(0.125, joint, 14, 12);
  knee.position.y = -0.42;
  leg.add(knee);

  const shin = capsule(0.115, 0.26, shell);
  shin.position.y = -0.62;
  leg.add(shin);

  const ankle = sphere(0.095, joint, 12, 10);
  ankle.position.y = -0.8;
  leg.add(ankle);

  const foot = sphere(0.15, shell, 14, 12);
  foot.scale.set(1.05, 0.45, 1.75);
  foot.position.set(0, -0.87, 0.08);
  leg.add(foot);

  leg.rotation.z = side * 0.035;
  return leg;
}

function buildHeadphones(shell, accent) {
  const group = new THREE.Group();

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.042, 8, 32, Math.PI), shell);
  group.add(band);

  for (const side of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(side * 0.43, -0.03, 0);

    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.1, 20), shell);
    outer.rotation.z = Math.PI / 2;
    cup.add(outer);

    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.06, 18), matte(0x0e0f13));
    cushion.rotation.z = Math.PI / 2;
    cushion.position.x = -side * 0.075;
    cup.add(cushion);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.013, 6, 24), accent);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = side * 0.051;
    cup.add(ring);

    group.add(cup);
  }

  return group;
}

function buildRobot() {
  const shell = glossy(0x08090b);
  const panel = glossy(0x1b1d23, { roughness: 0.2, metalness: 0.5 });
  const joint = glossy(0x24262c, { roughness: 0.3, metalness: 0.55 });
  const dark = matte(0x0a0b0e);
  const accent = new THREE.MeshStandardMaterial({
    color: BRAND_ORANGE,
    emissive: BRAND_ORANGE,
    emissiveIntensity: 0.4,
    metalness: 0.4,
    roughness: 0.35
  });

  const root = new THREE.Group();

  // Hips and legs, so the whole body is there and the feet are planted.
  const pelvis = sphere(0.28, dark, 18, 14);
  pelvis.scale.set(1.3, 0.75, 0.9);
  root.add(pelvis);

  const legRight = buildLeg(shell, joint, 1);
  legRight.position.set(0.17, -0.04, 0);
  root.add(legRight);

  const legLeft = buildLeg(shell, joint, -1);
  legLeft.position.set(-0.17, -0.04, 0);
  root.add(legLeft);

  const torso = new THREE.Group();
  torso.position.y = 0.08;
  root.add(torso);

  const profile = [
    [0.21, 0.0], [0.26, 0.08], [0.33, 0.24], [0.41, 0.46], [0.49, 0.7],
    [0.5, 0.88], [0.42, 1.0], [0.27, 1.08], [0.13, 1.14]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const chest = new THREE.Mesh(new THREE.LatheGeometry(profile, 32), shell);
  chest.scale.z = 0.6;
  torso.add(chest);

  // A raised plate down the middle of the chest, slightly lighter than the shell.
  const plateProfile = profile
    .filter((p) => p.y > 0.1 && p.y < 1.06)
    .map((p) => new THREE.Vector2(p.x * 0.66, p.y));
  const plate = new THREE.Mesh(new THREE.LatheGeometry(plateProfile, 24), panel);
  plate.scale.z = 0.45;
  plate.position.set(0, 0.02, 0.13);
  torso.add(plate);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.16, 18), dark);
  collar.position.y = 1.15;
  torso.add(collar);

  const armRight = buildArm(shell, joint, 1);
  armRight.position.set(0.57, 1.0, 0.02);
  torso.add(armRight);

  const armLeft = buildArm(shell, joint, -1);
  armLeft.position.set(-0.57, 1.0, 0.02);
  torso.add(armLeft);

  const head = new THREE.Group();
  head.position.y = 1.42;
  torso.add(head);

  const skull = sphere(0.4, shell, 28, 22);
  skull.scale.set(1, 1.06, 0.96);
  head.add(skull);

  // The face: a dark band curved onto the front of the skull, with the brand
  // name painted on a second band just outside it. Both are children of the
  // head, so the name turns with it like the plate it is printed on.
  const visor = sphere(0.36, matte(0x04050a), 28, 20);
  visor.scale.set(1.06, 0.56, 0.78);
  visor.position.set(0, 0.02, 0.105);
  head.add(visor);

  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 256;
  faceCanvas.height = Math.round(256 / FACE_TEXT_ASPECT);
  paintFacePlate(faceCanvas);
  const faceTexture = new THREE.CanvasTexture(faceCanvas);
  faceTexture.colorSpace = THREE.SRGBColorSpace;

  const faceText = new THREE.Mesh(
    new THREE.CylinderGeometry(
      FACE_RADIUS + 0.004,
      FACE_RADIUS + 0.004,
      FACE_TEXT_HEIGHT,
      40,
      1,
      true,
      -FACE_ARC / 2,
      FACE_ARC
    ),
    new THREE.MeshBasicMaterial({
      map: faceTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.96,
      toneMapped: false
    })
  );
  faceText.position.set(0, 0.02, FACE_TEXT_Z);
  head.add(faceText);

  const face = {
    canvas: faceCanvas,
    texture: faceTexture,
    mesh: faceText,
    pixels: 0,
    repaint() {
      paintFacePlate(faceCanvas);
      faceTexture.needsUpdate = true;
    }
  };

  const headphones = buildHeadphones(panel, accent);
  headphones.position.y = 0.01;
  head.add(headphones);

  return { root, torso, head, armLeft, armRight, legLeft, legRight, headphones, accent, face };
}

function buildScene(THREE_NS, renderer) {
  const scene = new THREE_NS.Scene();
  scene.environment = studioEnvironment(renderer);

  const glow = new THREE_NS.Mesh(
    new THREE_NS.PlaneGeometry(2.6, 2.6),
    new THREE_NS.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    })
  );
  glow.position.set(0, 0.4, -1.15);
  scene.add(glow);

  const wordmark = new THREE_NS.Mesh(
    new THREE_NS.PlaneGeometry(1.9, 0.6),
    new THREE_NS.MeshBasicMaterial({
      map: wordmarkTexture('LAYALIN'),
      transparent: true,
      opacity: 0.06,
      depthWrite: false
    })
  );
  wordmark.position.set(0, 0.55, -0.75);
  scene.add(wordmark);

  const robot = buildRobot();
  scene.add(robot.root);

  // A soft contact shadow so the figure sits on something instead of floating.
  const contact = new THREE_NS.Mesh(
    new THREE_NS.PlaneGeometry(1.15, 0.7),
    new THREE_NS.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      opacity: 0.4,
      color: 0x000000,
      depthWrite: false
    })
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0, -0.92, 0.06);
  scene.add(contact);

  scene.add(new THREE_NS.HemisphereLight(0xdfe6ff, 0x0a0c12, 0.9));

  const key = new THREE_NS.DirectionalLight(0xffffff, 2.6);
  key.position.set(2.2, 3.2, 3.6);
  scene.add(key);

  const rimCool = new THREE_NS.DirectionalLight(0x9dc4ff, 2.6);
  rimCool.position.set(-2.8, 2.0, -2.2);
  scene.add(rimCool);

  const rimWarm = new THREE_NS.DirectionalLight(0xff9a4d, 1.4);
  rimWarm.position.set(2.6, 1.2, -2.4);
  scene.add(rimWarm);

  const fill = new THREE_NS.DirectionalLight(0xffffff, 0.8);
  fill.position.set(0, -1.2, 2.6);
  scene.add(fill);

  return { scene, robot };
}

function placeholder(container) {
  container.classList.add('hero-robot-fallback');
  container.innerHTML =
    '<svg viewBox="0 0 200 200" role="img" aria-hidden="true" focusable="false">' +
    '<defs><linearGradient id="heroRobotShell" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#3a3d45"/><stop offset="0.45" stop-color="#101216"/><stop offset="1" stop-color="#05060a"/>' +
    '</linearGradient></defs>' +
    '<rect x="24" y="118" width="152" height="64" rx="26" fill="url(#heroRobotShell)"/>' +
    '<rect x="52" y="88" width="26" height="60" rx="13" fill="url(#heroRobotShell)"/>' +
    '<rect x="122" y="88" width="26" height="60" rx="13" fill="url(#heroRobotShell)"/>' +
    '<circle cx="100" cy="66" r="40" fill="url(#heroRobotShell)"/>' +
    '<rect x="78" y="58" width="44" height="26" rx="13" fill="#0a0b0e"/>' +
    '<path d="M56 46a44 44 0 0 1 88 0" fill="none" stroke="#2b2e36" stroke-width="7" stroke-linecap="round"/>' +
    '<rect x="44" y="46" width="18" height="34" rx="9" fill="#2b2e36"/>' +
    '<rect x="138" y="46" width="18" height="34" rx="9" fill="#2b2e36"/>' +
    '<rect x="46" y="56" width="14" height="5" rx="2.5" fill="#f97316"/>' +
    '<rect x="140" y="56" width="14" height="5" rx="2.5" fill="#f97316"/>' +
    '</svg>';
}

/**
 * Mount the robot inside `container`. Returns a handle with destroy(), or null
 * when the container is missing or WebGL cannot start.
 */
export function mountHeroRobot(container) {
  if (!container) return null;

  const reduced = prefersReducedMotion();

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: false
    });
  } catch (err) {
    placeholder(container);
    return null;
  }

  if (!renderer || !renderer.getContext()) {
    placeholder(container);
    return null;
  }

  const canvas = renderer.domElement;
  canvas.className = 'hero-robot-canvas';
  container.appendChild(canvas);
  container.classList.add('is-on');

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
  if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  let built;
  try {
    built = buildScene(THREE, renderer);
  } catch (err) {
    renderer.dispose();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    placeholder(container);
    return null;
  }
  const { scene, robot } = built;

  // The brand face uses the site's own typeface. If Cairo arrives after the
  // first frame, repaint the plate so the name is not left in a fallback font.
  if (document.fonts && document.fonts.load) {
    document.fonts.load("800 64px 'Cairo'").then(() => {
      robot.face.repaint();
      draw();
    }).catch(() => {});
  }

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 24);
  const FIT_HEIGHT = 3.15;
  const FIT_WIDTH = 1.55;

  function resize() {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const aspect = width / height;
    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    const halfFov = (camera.fov * Math.PI) / 360;
    const distanceForHeight = FIT_HEIGHT / 2 / Math.tan(halfFov);
    const distanceForWidth = FIT_WIDTH / 2 / (Math.tan(halfFov) * aspect);
    camera.position.set(0, 0.44, Math.max(distanceForHeight, distanceForWidth));
    camera.lookAt(0, 0.42, 0);
    camera.updateProjectionMatrix();
    sizeFace();
    draw();
  }

  /** How many device pixels the name spans right now, at this size and DPR. */
  function sizeFace() {
    const halfFov = (camera.fov * Math.PI) / 360;
    const distance = Math.max(camera.position.z, 0.001);
    const pxPerUnit = renderer.domElement.height / (2 * distance * Math.tan(halfFov));
    sizeFacePlate(robot.face, FACE_TEXT_WIDTH * pxPerUnit * 1.4, renderer);
  }

  // ---- motion state -------------------------------------------------------
  const pointer = { x: 0, y: 0 };       // target, -1..1
  const eased = { x: 0, y: 0 };         // what the robot actually follows
  let reaction = -1;                    // seconds into the click reaction, -1 = idle
  let gestureSide = 1;                  // which arm waves, +1 right, -1 left
  let elapsed = 0;

  function pose(dt) {
    if (reaction >= 0) {
      reaction += dt;
      if (reaction > REACTION_SECONDS) reaction = -1;
    }

    const tracking = reduced ? 0 : 1;
    eased.x += (pointer.x * tracking - eased.x) * Math.min(1, dt * 4.5);
    eased.y += (pointer.y * tracking - eased.y) * Math.min(1, dt * 4.5);

    const idle = reduced ? 0 : Math.sin(elapsed * 1.1);
    const idleSlow = reduced ? 0 : Math.sin(elapsed * 0.7);
    const idleHand = reduced ? 0 : Math.sin(elapsed * 1.45);

    const reactT = reaction >= 0 ? reaction / REACTION_SECONDS : 0;
    const nod = reaction >= 0 ? Math.sin(Math.min(1, reactT / 0.3) * Math.PI) : 0;

    robot.head.rotation.y = eased.x * 0.42 + idleSlow * 0.02;
    robot.head.rotation.x = -eased.y * 0.16 + nod * 0.09 + idleSlow * 0.015;
    robot.head.rotation.z = idle * 0.012;

    robot.torso.rotation.y = eased.x * 0.17;
    robot.torso.rotation.x = -eased.y * 0.05;

    // ---- the greeting: raise the arm on the pointer's side, wave, lower it --
    let raise = 0;
    let wave = 0;
    if (reaction >= 0) {
      const up = Math.min(1, reactT / 0.22);
      const down = reactT > 0.78 ? Math.min(1, (reactT - 0.78) / 0.22) : 0;
      raise = Math.max(0, up - down);
      raise = raise * raise * (3 - 2 * raise);          // smooth in and out
      wave = reactT > 0.2 && reactT < 0.84 ? Math.sin((reactT - 0.2) * Math.PI * 2 * 2.2) * raise : 0;
    }

    for (const item of [{ arm: robot.armRight, side: 1 }, { arm: robot.armLeft, side: -1 }]) {
      const { arm, side } = item;
      const restZ = side > 0 ? -0.22 : 0.22;
      const towardPointer = side > 0 ? Math.max(0, eased.x) : Math.max(0, -eased.x);
      const awayFromPointer = side > 0 ? Math.max(0, -eased.x) : Math.max(0, eased.x);

      let z = restZ + side * (towardPointer * 0.42) - side * (awayFromPointer * 0.05);
      let x = -0.1 + eased.y * 0.16 + idleSlow * 0.03;

      const waving = side === gestureSide;
      if (waving && raise > 0) {
        z = restZ + side * 2.0 * raise + side * wave * 0.12;
        x = -0.1 + eased.y * 0.05 - raise * 0.16;
      }

      arm.rotation.z = z + idle * 0.018;
      arm.rotation.x = x;

      const forearm = arm.userData.forearm;
      const restForearm = side > 0 ? 0.08 : -0.08;
      forearm.rotation.z = restForearm + (waving ? side * (1.15 * raise + wave * 0.34) : 0);
      forearm.rotation.x = waving ? 0 : -0.05 * Math.max(0, eased.y);

      const hand = arm.userData.hand;
      hand.rotation.z = waving ? side * wave * 0.22 : side * idleHand * 0.035;
      hand.rotation.x = idleHand * 0.05;

      const fingers = arm.userData.fingers || [];
      const spread = waving ? raise * 0.26 : 0;
      fingers.forEach((knuckle, index) => {
        knuckle.rotation.z = side * (index - 1.5) * spread + side * idleHand * 0.02;
        knuckle.rotation.x = waving ? -0.15 * raise : 0;
      });
    }

    // The legs stay planted; a whisper of weight shift keeps it from looking frozen.
    robot.legLeft.rotation.z = 0.035 + idle * 0.006;
    robot.legRight.rotation.z = -0.035 - idle * 0.006;

    // The headphones bob a touch with the nod, so the reaction reads as sound.
    robot.headphones.position.y = 0.01 + nod * 0.03;
    robot.headphones.rotation.z = nod * 0.05;
    robot.accent.emissiveIntensity = 0.4 + raise * 0.7 + nod * 0.5 + (reduced ? 0 : idleSlow * 0.05);

    if (!reduced) elapsed += dt;
  }

  function draw() {
    renderer.render(scene, camera);
  }

  // ---- loop control -------------------------------------------------------
  let running = false;
  let rafId = 0;
  let lastTime = 0;
  let budget = 0;

  function tick(now) {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (!lastTime) lastTime = now;
    const delta = now - lastTime;
    lastTime = now;
    budget += delta;
    if (budget < FRAME_MS - 1.5) return;   // roughly 30 fps, never more
    const dt = Math.min(budget, 120) / 1000;
    budget = 0;
    pose(dt);
    draw();
  }

  function start() {
    if (reduced || running) return;
    running = true;
    container.dataset.heroRobot = 'drawing';
    lastTime = 0;
    budget = 0;
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    container.dataset.heroRobot = 'paused';
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // ---- what decides whether we draw --------------------------------------
  let inView = false;

  function sync() {
    const visible = document.visibilityState !== 'hidden';
    if (inView && visible) start();
    else stop();
  }

  let observer = null;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      sync();
    }, { threshold: 0.01 });
    observer.observe(container);
  } else {
    inView = true;
  }

  function onVisibility() {
    sync();
  }
  document.addEventListener('visibilitychange', onVisibility);

  // ---- pointer and taps ---------------------------------------------------
  function onPointerMove(event) {
    if (reduced) return;
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    pointer.x = Math.max(-1, Math.min(1, x));
    pointer.y = Math.max(-1, Math.min(1, y));
  }

  function onPointerLeave() {
    pointer.x = 0;
    pointer.y = 0;
  }

  function onReact(event) {
    if (reduced) return;
    if (event && (event.type === 'pointerdown' || event.type === 'touchstart')) {
      const point = event.touches && event.touches[0] ? event.touches[0] : event;
      onPointerMove(point);
    }
    gestureSide = pointer.x >= 0 ? 1 : -1;
    reaction = 0;
    if (!running) {
      // The tab may be throttled or the hero just came into view; draw the
      // reaction at least once so a tap never feels ignored.
      pose(0.016);
      draw();
    }
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('touchmove', onPointerMove, { passive: true });
  container.addEventListener('pointerdown', onReact, { passive: true });
  container.addEventListener('touchstart', onReact, { passive: true });
  container.addEventListener('pointerleave', onPointerLeave, { passive: true });

  // ---- keep the canvas the right size ------------------------------------
  let resizeTimer = 0;
  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 120);
  }
  window.addEventListener('resize', onResize, { passive: true });

  function onContextLost(event) {
    event.preventDefault();
    stop();
  }
  canvas.addEventListener('webglcontextlost', onContextLost, { passive: false });

  resize();
  pose(0.016);
  draw();
  sync();
  if (reduced) container.dataset.heroRobot = 'still';

  return {
    destroy() {
      stop();
      if (observer) observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onPointerMove);
      window.removeEventListener('resize', onResize);
      container.removeEventListener('pointerdown', onReact);
      container.removeEventListener('touchstart', onReact);
      container.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (scene.environment) scene.environment.dispose();
      renderer.dispose();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
  };
}

export default mountHeroRobot;
