import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Rotate3d, Sparkles, RefreshCw } from 'lucide-react';
import GlassModal from './GlassModal';

/**
 * Mounts the A.U.R.A 3D robot resting on the warm off-white desktop with light-green grid lines.
 * Shared by both the inline home card and the long-press expanded 3D modal window.
 */
function mountAuraDesktopScene({
  container,
  targetRotationRef,
  targetPanRef,
  pokeBoostRef,
  autoRotateWhenIdle = () => true,
  allowPan = false,
  onLongPress,
  onQuickTap,
}) {
  const width = container.clientWidth || 360;
  const height = container.clientHeight || 240;

  // 1. Scene setup with warm off-white/gray depth fog matching the desktop horizon
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xedeae2, 5.0, 11.5);

  // 2. Camera setup
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
  camera.position.set(0, 0.72, 4.55);
  camera.lookAt(0, -0.04, 0);

  // 3. Renderer setup
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // 4. Lighting calibrated for bright white robot on warm-gray desktop surface
  const ambientLight = new THREE.AmbientLight(0xffffff, 1.05);
  scene.add(ambientLight);

  const mainLight = new THREE.DirectionalLight(0xfffdf8, 1.75);
  mainLight.position.set(3.2, 5.5, 4.2);
  mainLight.castShadow = true;
  mainLight.shadow.mapSize.set(1024, 1024);
  mainLight.shadow.camera.near = 0.5;
  mainLight.shadow.camera.far = 16;
  mainLight.shadow.camera.left = -3.2;
  mainLight.shadow.camera.right = 3.2;
  mainLight.shadow.camera.top = 3.2;
  mainLight.shadow.camera.bottom = -3.2;
  mainLight.shadow.bias = -0.0008;
  scene.add(mainLight);

  const blueRimLight = new THREE.PointLight(0x38bdf8, 2.2, 10);
  blueRimLight.position.set(-3, 1.2, -2.2);
  scene.add(blueRimLight);

  const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.7);
  fillLight.position.set(-2.5, 1.5, 2.5);
  scene.add(fillLight);

  // 5. World Group (desktop surface + robot rotate/move together cleanly)
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const deskY = -0.95;

  const deskPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshStandardMaterial({
      color: 0xeae7de,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  deskPlane.rotation.x = -Math.PI / 2;
  deskPlane.position.y = deskY;
  deskPlane.receiveShadow = true;
  worldGroup.add(deskPlane);

  const deskGrid = new THREE.GridHelper(24, 44, 0x86efac, 0xbbf7d0);
  deskGrid.position.y = deskY + 0.003;
  const gridMats = Array.isArray(deskGrid.material)
    ? deskGrid.material
    : [deskGrid.material];
  gridMats.forEach((mat) => {
    mat.transparent = true;
    mat.opacity = 0.52;
  });
  worldGroup.add(deskGrid);

  const contactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.86, 40),
    new THREE.MeshBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.14,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = deskY + 0.005;
  worldGroup.add(contactShadow);

  // 6. Build A.U.R.A 3D Robot
  const robotGroup = new THREE.Group();
  worldGroup.add(robotGroup);

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.28,
    metalness: 0.12,
  });

  const trimMetalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.34,
    metalness: 0.42,
  });

  const darkSlateMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.52,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.78,
    metalness: 0.12,
  });

  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x020617,
    roughness: 0.12,
    metalness: 0.75,
  });

  const glowingBlueEyeMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.7,
    roughness: 0.15,
    metalness: 0.1,
  });

  const eyeGlowHaloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
  });

  const cameraLensMat = new THREE.MeshStandardMaterial({
    color: 0x082f49,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.9,
  });

  const lensGlintMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
  });

  // --- Boxy Main Body ---
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, -0.3, 0);

  const bodyShell = new THREE.Mesh(
    new RoundedBoxGeometry(1.12, 0.94, 0.78, 4, 0.06),
    chassisMat
  );
  bodyShell.castShadow = true;
  bodyShell.receiveShadow = true;
  bodyGroup.add(bodyShell);

  const backPanel = new THREE.Mesh(
    new RoundedBoxGeometry(0.76, 0.56, 0.04, 3, 0.02),
    trimMetalMat
  );
  backPanel.position.set(0, 0.02, -0.385);
  bodyGroup.add(backPanel);

  [-0.12, 0, 0.12].forEach((slotY) => {
    const ventSlot = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.032, 0.02),
      darkSlateMat
    );
    ventSlot.position.set(0, slotY + 0.04, -0.405);
    bodyGroup.add(ventSlot);
  });

  // --- Circular Perforated Speaker Grille on Front ---
  const speakerGroup = new THREE.Group();
  speakerGroup.position.set(0, -0.02, 0.39);

  speakerGroup.add(
    new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.022, 16, 48), darkSlateMat)
  );

  const grillePlateGeo = new THREE.CylinderGeometry(0.275, 0.275, 0.022, 40);
  grillePlateGeo.rotateX(Math.PI / 2);
  speakerGroup.add(new THREE.Mesh(grillePlateGeo, trimMetalMat));

  const holeGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.012, 12);
  holeGeo.rotateX(Math.PI / 2);

  const addPerforation = (x, y) => {
    const hole = new THREE.Mesh(holeGeo, rubberMat);
    hole.position.set(x, y, 0.012);
    speakerGroup.add(hole);
  };

  addPerforation(0, 0);
  [
    { radius: 0.062, count: 6 },
    { radius: 0.124, count: 12 },
    { radius: 0.188, count: 18 },
  ].forEach(({ radius, count }) => {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      addPerforation(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
  });

  bodyGroup.add(speakerGroup);

  // --- Small Support Feet ---
  const feetBottomLocalY = -0.65;

  [
    [-0.31, 0.24],
    [0.31, 0.24],
    [-0.31, -0.24],
    [0.31, -0.24],
  ].forEach(([footX, footZ]) => {
    const footGroup = new THREE.Group();
    footGroup.position.set(footX, 0, footZ);

    const legStrut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.045, 0.14, 16),
      trimMetalMat
    );
    legStrut.position.y = -0.53;
    footGroup.add(legStrut);

    const footPad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.088, 0.05, 18),
      darkSlateMat
    );
    footPad.position.y = feetBottomLocalY + 0.025;
    footPad.castShadow = true;
    footGroup.add(footPad);

    bodyGroup.add(footGroup);
  });

  robotGroup.add(bodyGroup);

  // --- Neck Post ---
  const neckGroup = new THREE.Group();

  const lowerNeckCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.21, 0.055, 24),
    darkSlateMat
  );
  lowerNeckCollar.position.y = 0.19;
  neckGroup.add(lowerNeckCollar);

  const neckPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.11, 0.22, 24),
    trimMetalMat
  );
  neckPost.position.y = 0.29;
  neckGroup.add(neckPost);

  const upperNeckCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.125, 0.05, 24),
    darkSlateMat
  );
  upperNeckCollar.position.y = 0.38;
  neckGroup.add(upperNeckCollar);

  robotGroup.add(neckGroup);

  // --- Rectangular Head Module ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.39, 0);

  const headShell = new THREE.Mesh(
    new RoundedBoxGeometry(1.18, 0.66, 0.56, 4, 0.055),
    chassisMat
  );
  headShell.position.set(0, 0.33, 0);
  headShell.castShadow = true;
  headGroup.add(headShell);

  const screenBezel = new THREE.Mesh(
    new RoundedBoxGeometry(1.0, 0.48, 0.04, 3, 0.03),
    darkSlateMat
  );
  screenBezel.position.set(0, 0.33, 0.268);
  headGroup.add(screenBezel);

  const screenFace = new THREE.Mesh(
    new RoundedBoxGeometry(0.92, 0.42, 0.03, 3, 0.025),
    screenMat
  );
  screenFace.position.set(0, 0.33, 0.278);
  headGroup.add(screenFace);

  const createBlueEye = (xPos) => {
    const eyeWrapper = new THREE.Group();
    eyeWrapper.position.set(xPos, 0.33, 0.298);

    eyeWrapper.add(
      new THREE.Mesh(
        new RoundedBoxGeometry(0.19, 0.23, 0.018, 2, 0.025),
        glowingBlueEyeMat
      )
    );

    const eyeHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.3),
      eyeGlowHaloMat
    );
    eyeHalo.position.z = -0.002;
    eyeWrapper.add(eyeHalo);

    return eyeWrapper;
  };

  const leftEye = createBlueEye(-0.21);
  headGroup.add(leftEye);
  const rightEye = createBlueEye(0.21);
  headGroup.add(rightEye);

  const cameraMountGroup = new THREE.Group();
  cameraMountGroup.position.set(0, 0.69, 0.03);

  const cameraPod = new THREE.Mesh(
    new RoundedBoxGeometry(0.25, 0.14, 0.22, 3, 0.03),
    darkSlateMat
  );
  cameraPod.castShadow = true;
  cameraMountGroup.add(cameraPod);

  const lensBarrelGeo = new THREE.CylinderGeometry(0.068, 0.072, 0.08, 24);
  lensBarrelGeo.rotateX(Math.PI / 2);
  const lensBarrel = new THREE.Mesh(lensBarrelGeo, trimMetalMat);
  lensBarrel.position.set(0, 0, 0.11);
  cameraMountGroup.add(lensBarrel);

  const lensRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.058, 0.011, 12, 24),
    rubberMat
  );
  lensRing.position.set(0, 0, 0.15);
  cameraMountGroup.add(lensRing);

  const lensGlassGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.018, 24);
  lensGlassGeo.rotateX(Math.PI / 2);
  const lensGlass = new THREE.Mesh(lensGlassGeo, cameraLensMat);
  lensGlass.position.set(0, 0, 0.146);
  cameraMountGroup.add(lensGlass);

  const lensGlint = new THREE.Mesh(
    new THREE.SphereGeometry(0.011, 12, 12),
    lensGlintMat
  );
  lensGlint.position.set(0.018, 0.018, 0.156);
  cameraMountGroup.add(lensGlint);

  headGroup.add(cameraMountGroup);
  robotGroup.add(headGroup);

  // --- Pointer Interactions (Drag to Rotate, Long Press ~450ms, Quick Tap to Poke) ---
  let isDragging = false;
  let dragMode = 'rotate';
  let didDrag = false;
  let didLongPress = false;
  let longPressTimer = null;
  let pointerDownPos = { x: 0, y: 0 };
  let prevPointerPos = { x: 0, y: 0 };

  const currentRotation = {
    x: targetRotationRef.current.x,
    y: targetRotationRef.current.y,
  };
  const currentPan = {
    x: targetPanRef.current.x,
    y: targetPanRef.current.y,
  };

  const clearLongPressTimer = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const handlePointerDown = (e) => {
    isDragging = true;
    didDrag = false;
    didLongPress = false;
    clearLongPressTimer();

    if (e.touches && e.touches.length >= 2) {
      dragMode = allowPan ? 'pan' : 'rotate';
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      pointerDownPos = { x: midX, y: midY };
      prevPointerPos = { x: midX, y: midY };
      return;
    }

    dragMode = allowPan && (e.button === 2 || e.shiftKey) ? 'pan' : 'rotate';
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    pointerDownPos = { x: clientX, y: clientY };
    prevPointerPos = { x: clientX, y: clientY };

    if (onLongPress) {
      longPressTimer = setTimeout(() => {
        if (!didDrag && isDragging) {
          didLongPress = true;
          isDragging = false;
          onLongPress();
        }
      }, 450);
    }
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;

    const isMultiTouch = e.touches && e.touches.length >= 2;
    const clientX = isMultiTouch
      ? (e.touches[0].clientX + e.touches[1].clientX) / 2
      : e.touches
      ? e.touches[0].clientX
      : e.clientX;
    const clientY = isMultiTouch
      ? (e.touches[0].clientY + e.touches[1].clientY) / 2
      : e.touches
      ? e.touches[0].clientY
      : e.clientY;

    const totalDist = Math.hypot(
      clientX - pointerDownPos.x,
      clientY - pointerDownPos.y
    );
    if (totalDist > 7) {
      didDrag = true;
      clearLongPressTimer();
    }

    const deltaX = clientX - prevPointerPos.x;
    const deltaY = clientY - prevPointerPos.y;

    if (allowPan && (isMultiTouch || dragMode === 'pan')) {
      targetPanRef.current.x = Math.max(
        -0.85,
        Math.min(0.85, targetPanRef.current.x + deltaX * 0.005)
      );
      targetPanRef.current.y = Math.max(
        -0.4,
        Math.min(0.45, targetPanRef.current.y - deltaY * 0.005)
      );
    } else {
      targetRotationRef.current.y += deltaX * 0.012;
      targetRotationRef.current.x = Math.max(
        -0.12,
        Math.min(0.42, targetRotationRef.current.x + deltaY * 0.008)
      );
    }

    prevPointerPos = { x: clientX, y: clientY };
  };

  const handlePointerUp = () => {
    clearLongPressTimer();
    if (isDragging && !didDrag && !didLongPress && onQuickTap) {
      onQuickTap();
    }
    isDragging = false;
  };

  const handleContextMenu = (e) => e.preventDefault();

  const domElement = renderer.domElement;
  domElement.addEventListener('mousedown', handlePointerDown);
  domElement.addEventListener('mousemove', handlePointerMove);
  domElement.addEventListener('contextmenu', handleContextMenu);
  window.addEventListener('mouseup', handlePointerUp);

  domElement.addEventListener('touchstart', handlePointerDown, { passive: true });
  domElement.addEventListener('touchmove', handlePointerMove, { passive: true });
  window.addEventListener('touchend', handlePointerUp);
  window.addEventListener('touchcancel', handlePointerUp);

  // --- Animation Loop ---
  const clock = new THREE.Clock();
  let blinkTimer = 0;
  let rafId = null;

  const animate = () => {
    rafId = requestAnimationFrame(animate);
    const elapsedTime = clock.getElapsedTime();

    currentRotation.x += (targetRotationRef.current.x - currentRotation.x) * 0.1;
    currentRotation.y += (targetRotationRef.current.y - currentRotation.y) * 0.1;
    currentPan.x += (targetPanRef.current.x - currentPan.x) * 0.12;
    currentPan.y += (targetPanRef.current.y - currentPan.y) * 0.12;

    const shouldAutoRotate =
      typeof autoRotateWhenIdle === 'function'
        ? autoRotateWhenIdle()
        : autoRotateWhenIdle;
    if (shouldAutoRotate && !isDragging) {
      targetRotationRef.current.y += 0.0022;
    }

    worldGroup.rotation.y = currentRotation.y;
    worldGroup.rotation.x = currentRotation.x;
    worldGroup.position.x = currentPan.x;
    worldGroup.position.y = currentPan.y;

    if (pokeBoostRef.current > 0.001) {
      pokeBoostRef.current *= 0.86;
    } else {
      pokeBoostRef.current = 0;
    }
    robotGroup.position.y = pokeBoostRef.current;

    bodyGroup.scale.y = 1 + Math.sin(elapsedTime * 2.0) * 0.009;
    bodyGroup.rotation.z = Math.sin(elapsedTime * 0.95) * 0.012;

    headGroup.rotation.z = Math.sin(elapsedTime * 1.25) * 0.04;
    headGroup.rotation.x = Math.cos(elapsedTime * 1.55) * 0.025;

    blinkTimer += 0.016;
    if (blinkTimer > 3.8) {
      leftEye.scale.y = 0.1;
      rightEye.scale.y = 0.1;
      if (blinkTimer > 3.95) {
        leftEye.scale.y = 1.0;
        rightEye.scale.y = 1.0;
        blinkTimer = 0;
      }
    }

    renderer.render(scene, camera);
  };

  animate();

  const updateSize = () => {
    if (!container) return;
    const newWidth = container.clientWidth;
    const newHeight = container.clientHeight;
    if (!newWidth || !newHeight) return;
    camera.aspect = newWidth / newHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(newWidth, newHeight);
  };

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(updateSize)
      : null;
  if (resizeObserver) resizeObserver.observe(container);
  window.addEventListener('resize', updateSize);

  return () => {
    clearLongPressTimer();
    if (rafId) cancelAnimationFrame(rafId);
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener('resize', updateSize);
    domElement.removeEventListener('mousedown', handlePointerDown);
    domElement.removeEventListener('mousemove', handlePointerMove);
    domElement.removeEventListener('contextmenu', handleContextMenu);
    window.removeEventListener('mouseup', handlePointerUp);
    domElement.removeEventListener('touchstart', handlePointerDown);
    domElement.removeEventListener('touchmove', handlePointerMove);
    window.removeEventListener('touchend', handlePointerUp);
    window.removeEventListener('touchcancel', handlePointerUp);

    if (container && renderer.domElement && container.contains(renderer.domElement)) {
      container.removeChild(renderer.domElement);
    }
    renderer.dispose();
  };
}

function ExpandedAuraModalView({
  targetRotationRef,
  targetPanRef,
  pokeBoostRef,
  onResetView,
  onPokeRobot,
}) {
  const modalMountRef = useRef(null);

  useEffect(() => {
    const container = modalMountRef.current;
    if (!container) return;

    return mountAuraDesktopScene({
      container,
      targetRotationRef,
      targetPanRef,
      pokeBoostRef,
      autoRotateWhenIdle: false,
      allowPan: true,
      onQuickTap: onPokeRobot,
    });
  }, [targetRotationRef, targetPanRef, pokeBoostRef, onPokeRobot]);

  return (
    <div className="relative w-full h-[75vh] sm:h-[630px] rounded-3xl overflow-hidden bg-gradient-to-b from-[#f4f2ec] via-[#edeae1] to-[#e4e0d5] border border-[#dad6ca] shadow-xl cursor-grab active:cursor-grabbing select-none">
      {/* Expanded 3D Canvas Container */}
      <div
        ref={modalMountRef}
        className="w-full h-full touch-none flex items-center justify-center"
      />

      {/* Top HUD Badges */}
      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2 bg-slate-950/70 backdrop-blur-md px-3 py-1 rounded-full border border-slate-700/80 shadow-md">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400"></span>
          </span>
          <span className="text-[10px] font-mono font-bold tracking-wider text-cyan-300 uppercase">
            A.U.R.A 3D Model
          </span>
        </div>

        <button
          type="button"
          onClick={onResetView}
          className="pointer-events-auto w-8 h-8 rounded-full bg-slate-950/70 hover:bg-slate-800 backdrop-blur-md border border-slate-700/80 flex items-center justify-center text-slate-300 hover:text-white transition active:scale-95 shadow-md"
          title="Reset View"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Controls */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center justify-between text-white pointer-events-none">
        <div className="flex items-center gap-1.5 bg-slate-950/70 backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-700/80 text-[10px] font-mono text-slate-300">
          <Rotate3d
            className="w-3.5 h-3.5 text-cyan-400 animate-spin"
            style={{ animationDuration: '6s' }}
          />
          <span>Drag to Rotate</span>
        </div>

        <button
          type="button"
          onClick={onPokeRobot}
          className="pointer-events-auto bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-800/80 backdrop-blur-md px-3 py-1.5 rounded-full text-[10px] font-mono text-cyan-300 flex items-center gap-1 transition active:scale-95"
        >
          <Sparkles className="w-3 h-3 text-cyan-400" />
          <span>Tap to Poke</span>
        </button>
      </div>
    </div>
  );
}

export default function Aura3DModel({ currentExpression: _currentExpression = 'Focus' }) {
  const mountRef = useRef(null);
  const [isExpandedOpen, setIsExpandedOpen] = useState(false);
  const isExpandedOpenRef = useRef(false);
  const [, setMood] = useState('Happy');
  const pokeBoostRef = useRef(0);
  const targetRotation = useRef({ x: 0.14, y: 0 });
  const targetPan = useRef({ x: 0, y: 0 });

  useEffect(() => {
    isExpandedOpenRef.current = isExpandedOpen;
  }, [isExpandedOpen]);

  const handlePokeRobot = useCallback(() => {
    pokeBoostRef.current = 0.16;
    setMood((prev) => (prev === 'Happy' ? 'Excited' : 'Happy'));
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    return mountAuraDesktopScene({
      container,
      targetRotationRef: targetRotation,
      targetPanRef: targetPan,
      pokeBoostRef,
      autoRotateWhenIdle: () => !isExpandedOpenRef.current,
      allowPan: false,
      onLongPress: () => setIsExpandedOpen(true),
      onQuickTap: handlePokeRobot,
    });
  }, [handlePokeRobot]);

  const handleResetView = (e) => {
    e.stopPropagation();
    targetRotation.current = { x: 0.14, y: 0 };
    targetPan.current = { x: 0, y: 0 };
  };

  return (
    <>
      <div className="relative rounded-3xl overflow-hidden bg-gradient-to-b from-[#f4f2ec] via-[#edeae1] to-[#e4e0d5] border border-[#dad6ca] shadow-md cursor-grab active:cursor-grabbing select-none">
        {/* 3D Canvas Container */}
        <div
          ref={mountRef}
          className="w-full h-64 sm:h-72 touch-none flex items-center justify-center"
        />

        {/* Top HUD Badges */}
        <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between pointer-events-none">
          <div className="flex items-center gap-2 bg-slate-950/70 backdrop-blur-md px-3 py-1 rounded-full border border-slate-700/80 shadow-md">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400"></span>
            </span>
            <span className="text-[10px] font-mono font-bold tracking-wider text-cyan-300 uppercase">
              A.U.R.A 3D Model
            </span>
          </div>

          <button
            type="button"
            onClick={handleResetView}
            className="pointer-events-auto w-7 h-7 rounded-full bg-slate-950/70 hover:bg-slate-800 backdrop-blur-md border border-slate-700/80 flex items-center justify-center text-slate-300 hover:text-white transition active:scale-95 shadow-md"
            title="Reset View"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bottom HUD info & Drag instruction */}
        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white pointer-events-none">
          <div className="flex items-center gap-1.5 bg-slate-950/70 backdrop-blur-md px-2.5 py-1 rounded-full border border-slate-700/80 text-[10px] font-mono text-slate-300">
            <Rotate3d
              className="w-3.5 h-3.5 text-cyan-400 animate-spin"
              style={{ animationDuration: '6s' }}
            />
            <span>Drag to Rotate 360°</span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePokeRobot();
            }}
            className="pointer-events-auto bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-800/80 backdrop-blur-md px-2.5 py-1 rounded-full text-[10px] font-mono text-cyan-300 flex items-center gap-1 transition active:scale-95"
          >
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>Tap to Poke</span>
          </button>
        </div>
      </div>

      {/* Long-press (~450ms) Expanded 75% Control Center Frosted Glass 3D Modal */}
      <GlassModal
        isOpen={isExpandedOpen}
        onClose={() => setIsExpandedOpen(false)}
        containerClassName="w-[90vw] max-w-[420px]"
      >
        <ExpandedAuraModalView
          targetRotationRef={targetRotation}
          targetPanRef={targetPan}
          pokeBoostRef={pokeBoostRef}
          onResetView={handleResetView}
          onPokeRobot={handlePokeRobot}
        />
      </GlassModal>
    </>
  );
}
