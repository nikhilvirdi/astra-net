import React, { useRef, useMemo, Suspense, useState, useEffect, useLayoutEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useTexture, Environment } from '@react-three/drei';
import * as THREE from 'three';
import { motion } from 'framer-motion';
import EtchedAccretion from './EtchedAccretion';

const RADIUS = 1.3;

const RealisticMoon = ({ onClick }: { onClick?: () => void }) => {
  const meshRef = useRef<THREE.Mesh>(null);

  const colorMap = useTexture('/textures/moon_1024.jpg');

  useFrame((_, delta) => {
    if (meshRef.current) meshRef.current.rotation.y += delta * 0.05;
  });

  return (
    <mesh
      ref={meshRef}
      castShadow
      receiveShadow
      onClick={onClick}
      onPointerOver={() => {
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'auto';
      }}
    >
      <sphereGeometry args={[RADIUS, 64, 64]} />
      <meshStandardMaterial
        map={colorMap}
        bumpMap={colorMap}
        bumpScale={0.02}
        roughness={0.8}
        metalness={0.1}
      />
    </mesh>
  );
};

const particlesCount = 60000;
const [ringPositions, ringColors, ringRandoms] = (() => {
  const pos = new Float32Array(particlesCount * 3);
  const col = new Float32Array(particlesCount * 3);
  const rnd = new Float32Array(particlesCount);

  for (let i = 0; i < particlesCount; i++) {
    const angle = Math.random() * Math.PI * 2;

    const rDist = Math.pow(Math.random(), 1.5);
    const radius = 2.2 + rDist * 2.2;

    const thickness = 0.4 - rDist * 0.2;
    const ySpread = Math.random() + Math.random() + Math.random() - 1.5;
    const y = ySpread * thickness;

    pos[i * 3] = Math.cos(angle) * radius;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = Math.sin(angle) * radius;

    const intensity = 1.0 - rDist;

    const paletteType = Math.random();
    let baseR, baseG, baseB;

    if (paletteType < 0.8) {
      baseR = 0.545;
      baseG = 0.596;
      baseB = 0.596;
    } else if (paletteType < 0.92) {
      baseR = 0.788;
      baseG = 0.694;
      baseB = 0.529;
    } else {
      baseR = 0.498;
      baseG = 0.658;
      baseB = 0.541;
    }

    baseR = Math.min(1.0, Math.max(0.0, baseR + (Math.random() - 0.5) * 0.1));
    baseG = Math.min(1.0, Math.max(0.0, baseG + (Math.random() - 0.5) * 0.1));
    baseB = Math.min(1.0, Math.max(0.0, baseB + (Math.random() - 0.5) * 0.1));

    const sparkle = Math.random() > 0.95 ? 2.5 : 1.0;

    col[i * 3] = baseR * intensity * sparkle;
    col[i * 3 + 1] = baseG * intensity * sparkle;
    col[i * 3 + 2] = baseB * intensity * sparkle;
    rnd[i] = Math.random();
  }
  return [pos, col, rnd];
})();

const ParticleRing = ({
  ringState,
  massiveAsteroidsRef,
}: {
  ringState: 'hidden' | 'animating' | 'visible';
  massiveAsteroidsRef: React.MutableRefObject<Float32Array>;
}) => {
  const pointsRef = useRef<THREE.Points>(null);

  const uniforms = useRef({
    uProgress: { value: ringState === 'visible' ? 1.0 : 0.0 },
    uAsteroids: { value: new Float32Array(75 * 4) },
    time: { value: 0 },
  });

  useFrame((state, delta) => {
    if (pointsRef.current) {
      pointsRef.current.rotation.y -= delta * 0.02;
      pointsRef.current.updateMatrix();

      const invMat = new THREE.Matrix4().copy(pointsRef.current.matrix).invert();
      const localAsteroids = new Float32Array(75 * 4);
      for (let i = 0; i < 75; i++) {
        const ast = new THREE.Vector3(
          massiveAsteroidsRef.current[i * 4] ?? 0,
          massiveAsteroidsRef.current[i * 4 + 1] ?? 0,
          massiveAsteroidsRef.current[i * 4 + 2] ?? 0,
        );
        ast.applyMatrix4(invMat);
        localAsteroids[i * 4] = ast.x;
        localAsteroids[i * 4 + 1] = ast.y;
        localAsteroids[i * 4 + 2] = ast.z;
        localAsteroids[i * 4 + 3] = massiveAsteroidsRef.current[i * 4 + 3] ?? 0;
      }
      uniforms.current.uAsteroids.value = localAsteroids;
    }
    uniforms.current.time.value = state.clock.elapsedTime;

    if (ringState === 'animating') {
      uniforms.current.uProgress.value += delta * 0.35;
      if (uniforms.current.uProgress.value > 1.0) uniforms.current.uProgress.value = 1.0;
    } else if (ringState === 'visible') {
      uniforms.current.uProgress.value = 1.0;
    } else {
      uniforms.current.uProgress.value = 0.0;
    }
  });

  const onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms['uProgress'] = uniforms.current.uProgress;
    shader.uniforms['uAsteroids'] = uniforms.current.uAsteroids;
    shader.uniforms['time'] = uniforms.current.time;

    shader.vertexShader = `
      uniform float uProgress;
      uniform vec4 uAsteroids[75];
      uniform float time;
      attribute float aRandom;
      varying float vProgress; 
      ${shader.vertexShader}
    `;

    shader.vertexShader = shader.vertexShader.replace(
      `#include <begin_vertex>`,
      `
      vec3 transformed = vec3(position);

      float angle = atan(transformed.x, transformed.z);
      float normalizedAngle = abs(angle) / 3.14159265359;
      float spawnThreshold = 1.0 - normalizedAngle; 

      float progressValue = (uProgress * 1.4) - spawnThreshold;
      float particleProgress = smoothstep(0.0, 0.4, progressValue);
      vProgress = particleProgress;

      transformed.y += sin(angle * 10.0 + time) * 0.05 * aRandom;

      if (uProgress > 0.5) {
        for(int i = 0; i < 75; i++) {
          vec4 astData = uAsteroids[i];
          vec3 delta = transformed - astData.xyz;
          float dist = length(delta);

          float rad = astData.w * 2.0 + 0.15;

          if (dist < rad) {
             float force = pow((rad - dist) / rad, 2.0); 
             transformed += normalize(delta) * force * 0.4;
             transformed.y += force * 0.20 * (aRandom - 0.5);
          }
        }
      }

      float swirl = (1.0 - particleProgress) * 4.0; 
      float s = sin(swirl);
      float c = cos(swirl);
      transformed.xz = mat2(c, -s, s, c) * transformed.xz;

      transformed.y += (1.0 - particleProgress) * (transformed.y >= 0.0 ? 1.0 : -1.0);

      vec3 moonSurface = normalize(transformed) * 2.1;
      transformed = mix(moonSurface, transformed, particleProgress);
      `,
    );

    shader.fragmentShader = `
      varying float vProgress;
      ${shader.fragmentShader}
    `;

    shader.fragmentShader = shader.fragmentShader.replace(
      `#include <color_fragment>`,
      `
      #include <color_fragment>

      diffuseColor.a *= vProgress;
      `,
    );
  };

  return (
    <points ref={pointsRef} rotation={[-Math.PI / 2, 0, 0]}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={particlesCount}
          array={ringPositions}
          itemSize={3}
        />
        <bufferAttribute
          attach="attributes-color"
          count={particlesCount}
          array={ringColors}
          itemSize={3}
        />
        <bufferAttribute
          attach="attributes-aRandom"
          count={particlesCount}
          array={ringRandoms}
          itemSize={1}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.008}
        vertexColors
        transparent
        opacity={0.8}
        sizeAttenuation={true}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        onBeforeCompile={onBeforeCompile}
      />
    </points>
  );
};

const generateAsteroids = (count: number) => {
  const data = [];
  for (let i = 0; i < count; i++) {
    const baseRadius = 2.8 + Math.random() * 2.0;
    const radialAmplitude = 0.5 + Math.random() * 1.5;
    const radialSpeed = 0.15 + Math.random() * 0.25;
    const phase = Math.random() * Math.PI * 2;

    const angle = Math.random() * Math.PI * 2;
    const zOffset = (Math.random() - 0.5) * 0.8;

    const speed = (0.04 + Math.random() * 0.08) * (Math.random() > 0.5 ? 1 : -1);

    const rotationSpeedX = (Math.random() - 0.5) * 0.05;
    const rotationSpeedY = (Math.random() - 0.5) * 0.05;
    const rotationSpeedZ = (Math.random() - 0.5) * 0.05;

    const scale = 0.02 + Math.pow(Math.random(), 4) * 0.18;

    data.push({
      angle,
      baseRadius,
      radialAmplitude,
      radialSpeed,
      phase,
      zOffset,
      speed,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      rsx: rotationSpeedX,
      rsy: rotationSpeedY,
      rsz: rotationSpeedZ,
      scale,
    });
  }
  data.sort((a, b) => b.scale - a.scale);
  return data;
};

const AsteroidBelt = ({
  ringState,
  massiveAsteroidsRef,
}: {
  ringState: 'hidden' | 'animating' | 'visible';
  massiveAsteroidsRef: React.MutableRefObject<Float32Array>;
}) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const [colorMap, bumpMap] = useTexture(['/textures/moon_1024.jpg', '/textures/moon_1024.jpg']);

  const count = 75;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const [asteroids] = useState(() => generateAsteroids(count));

  const scaleRef = useRef(0);

  useFrame((state, delta) => {
    if (!meshRef.current) return;

    const targetScale = ringState === 'hidden' ? 0 : 1;
    const lerpSpeed = ringState === 'hidden' ? 5 : 2;
    scaleRef.current = THREE.MathUtils.lerp(scaleRef.current, targetScale, delta * lerpSpeed);

    if (scaleRef.current < 0.01) {
      meshRef.current.visible = false;
      return;
    }
    meshRef.current.visible = true;

    asteroids.forEach((ast, i) => {
      ast.angle += ast.speed * delta;

      ast.phase += ast.radialSpeed * delta;
      let currentRadius = ast.baseRadius + Math.sin(ast.phase) * ast.radialAmplitude;

      if (currentRadius < 2.15) {
        const penetration = 2.15 - currentRadius;
        currentRadius = 2.15 + penetration * 0.85;
      }

      const x = Math.cos(ast.angle) * currentRadius;
      const y = Math.sin(ast.angle) * currentRadius;

      massiveAsteroidsRef.current[i * 4] = x;
      massiveAsteroidsRef.current[i * 4 + 1] = y;
      massiveAsteroidsRef.current[i * 4 + 2] = ast.zOffset;
      massiveAsteroidsRef.current[i * 4 + 3] = ast.scale;

      ast.rx += ast.rsx;
      ast.ry += ast.rsy;
      ast.rz += ast.rsz;

      dummy.position.set(x, y, ast.zOffset);
      dummy.rotation.set(ast.rx, ast.ry, ast.rz);
      dummy.scale.setScalar(ast.scale * scaleRef.current);
      dummy.updateMatrix();

      meshRef.current!.setMatrixAt(i, dummy.matrix);
    });

    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial
        map={colorMap}
        bumpMap={bumpMap}
        bumpScale={0.08}
        color="#ffffff"
        roughness={0.7}
        metalness={0.1}
      />
    </instancedMesh>
  );
};

function CameraController() {
  const { camera, size } = useThree();

  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;

    // On desktop (lg breakpoint: >= 1024px), apply a view offset to anchor the scene
    // origin (0, 0, 0) directly in the center of the right column of the full-width grid.
    // This aligns the 3D planet with the hero's right column and lower data sections.
    const isDesktop = size.width >= 1024;
    if (isDesktop) {
      const isXl = size.width >= 1280;
      const padding = isXl ? 128 : 96; // matches xl:px-16 (64px each side) and lg:px-12 (48px each side)
      const contentWidth = size.width - padding;

      // In the 12-column grid:
      // On xl (>= 1280px): left is col-span-6, right is col-span-6 with gap-12 (48px)
      // On lg (< 1280px): left is col-span-7, right is col-span-5 with gap-8 (32px)
      const gap = isXl ? 48 : 32;
      const colWidth = (contentWidth - 11 * gap) / 12;
      const rightColWidth = isXl ? colWidth * 6 + gap * 5 : colWidth * 5 + gap * 4;
      const rightColCenterFromRight = (isXl ? 64 : 48) + rightColWidth / 2;
      const rightColCenterFromScreenCenter = size.width / 2 - rightColCenterFromRight;

      const offsetX = -rightColCenterFromScreenCenter;
      camera.setViewOffset(size.width, size.height, offsetX, 0, size.width, size.height);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();

    return () => {
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
    };
  }, [camera, size.width, size.height]);

  return null;
}

function MoonScene({
  ringState,
  setRingState,
  massiveAsteroidsRef,
}: {
  ringState: 'hidden' | 'animating' | 'visible';
  setRingState: (s: 'hidden' | 'animating' | 'visible') => void;
  massiveAsteroidsRef: React.MutableRefObject<Float32Array>;
}) {
  const { size } = useThree();
  const isDesktop = size.width >= 1024;
  const scale = isDesktop ? (size.width >= 1280 ? 1.06 : 0.875) : 1.0;

  // Initial scene orientation matching Reference Image 2:
  // Tilted forward along X (-1.22 rad / ~-70°) so the particle ring passes across the lower hemisphere of the planet,
  // with yaw along Y (-0.22 rad / ~-12.6°) and roll along Z (-0.42 rad / ~-24°) creating the diagonal elliptical inclination.
  return (
    <group rotation={[-1.22, -0.22, -0.42]} scale={scale} position={[0, 0, 0]}>
      <Suspense fallback={null}>
        <RealisticMoon
          onClick={() => {
            if (ringState === 'hidden') setRingState('animating');
          }}
        />
        <ParticleRing ringState={ringState} massiveAsteroidsRef={massiveAsteroidsRef} />
        <AsteroidBelt ringState={ringState} massiveAsteroidsRef={massiveAsteroidsRef} />
      </Suspense>
    </group>
  );
}

function PlanetHero() {
  const [ringState, setRingState] = useState<'hidden' | 'animating' | 'visible'>('hidden');
  const massiveAsteroidsRef = useRef<Float32Array>(new Float32Array(75 * 4));
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Auto-trigger the planet-reveal particle ring animation after 1 second
  useEffect(() => {
    const timer = setTimeout(() => {
      setRingState((prev) => (prev === 'hidden' ? 'animating' : prev));
    }, 1000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <section className="relative w-full min-h-[100vh] min-h-[100dvh] bg-[#000000] overflow-hidden flex items-center justify-center">
      {/* 3D Canvas Layer — centered full-viewport background with no particle clipping */}
      <div className="absolute inset-0 w-full h-full z-0 cursor-grab active:cursor-grabbing">
        {mounted && (
          <Canvas shadows camera={{ position: [0, 0, 10], fov: 45 }} dpr={[1, 2]}>
            <Environment preset="city" />

            <ambientLight intensity={0.03} />
            <directionalLight
              position={[8, 5, 5]}
              intensity={1.6}
              color="#eef1f1"
              castShadow
              shadow-mapSize={[2048, 2048]}
            />
            <directionalLight position={[-5, -3, -5]} intensity={0.2} color="#8b9898" />

            <CameraController />

            <OrbitControls
              target={[0, 0, 0]}
              enableZoom={false}
              enablePan={false}
              autoRotate={false}
            />

            <MoonScene
              ringState={ringState}
              setRingState={setRingState}
              massiveAsteroidsRef={massiveAsteroidsRef}
            />
          </Canvas>
        )}
      </div>

      {/* Gradient overlay to smoothly blend with the dark page content below */}
      <div className="absolute inset-x-0 bottom-0 h-72 md:h-96 bg-gradient-to-t from-[var(--surface)] via-[var(--surface)]/60 to-transparent z-10 pointer-events-none" />

      {/* ── 1. Mobile Composition (< 1024px) ── */}
      {/* Retains reference screenshot design: large centered stacked ASTRA / NET wordmark positioned directly over the centered textured planet, with tagline beneath */}
      <div className="relative z-20 w-full min-h-[100vh] min-h-[100dvh] flex flex-col items-center justify-center text-center px-4 sm:px-8 pt-16 pb-12 pointer-events-none lg:hidden">
        <div className="relative flex flex-col items-center justify-center pointer-events-auto">
          {/* Stacked Wordmark (ASTRA over NET) directly over the centered 3D planet */}
          <motion.div
            initial={false}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 1.2, ease: 'easeOut', delay: 0.2 }}
            className="flex flex-col items-center justify-center m-0 p-0"
          >
            <img
              src="/astra-net-wordmark.svg"
              alt="ASTRA NET"
              className="w-[240px] sm:w-[320px] md:w-[380px] max-w-[82vw] h-auto select-none pointer-events-none drop-shadow-[0_12px_48px_rgba(0,0,0,0.95)] drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]"
            />
          </motion.div>

          {/* Centered Tagline beneath the planet and wordmark */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, ease: 'easeOut', delay: 0.8 }}
            className="mt-6 sm:mt-8 text-[18px] sm:text-[22px] md:text-[24px] font-jost font-medium text-sky-100 max-w-sm sm:max-w-md leading-snug text-center mx-auto px-2"
            style={{
              textShadow: '0 2px 12px rgba(0,0,0,0.95), 0 0 24px rgba(0,0,0,0.9)',
            }}
          >
            What&apos;s overhead, right now.
          </motion.p>
        </div>
      </div>

      {/* ── 2. Desktop Composition (>= 1024px) ── */}
      {/* Wordmark and tagline on the left, right column for 3D planet across full viewport width */}
      <div className="relative z-20 w-full min-h-[100vh] min-h-[100dvh] hidden lg:flex items-center px-4 sm:px-8 lg:px-12 xl:px-16 pointer-events-none">
        <div className="w-full grid grid-cols-12 gap-8 xl:gap-12 items-center">
          {/* Left Column: Stacked Brand Wordmark & Subtitle */}
          <div className="col-span-7 xl:col-span-6 flex flex-col items-start text-left pointer-events-auto">
            {/* Proportionate stacked wordmark (ASTRA over NET) */}
            <motion.div
              initial={false}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 1.2, ease: 'easeOut', delay: 0.2 }}
              className="flex flex-col items-start justify-center m-0 p-0"
            >
              <img
                src="/astra-net-wordmark.svg"
                alt="ASTRA NET"
                className="w-[360px] lg:w-[420px] xl:w-[500px] 2xl:w-[580px] max-w-full h-auto select-none pointer-events-none drop-shadow-[0_12px_48px_rgba(0,0,0,0.95)] drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]"
              />
            </motion.div>

            {/* Desktop tagline directly beneath wordmark */}
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 1, ease: 'easeOut', delay: 0.8 }}
              className="mt-4 sm:mt-5 text-base lg:text-[23.5px] xl:text-[28px] 2xl:text-[32px] font-jost font-medium text-sky-200/90 tracking-wide leading-relaxed"
              style={{
                textShadow: '0 2px 12px rgba(0,0,0,0.95), 0 0 20px rgba(0,0,0,0.85)',
              }}
            >
              <span className="block">
                Discover what{' '}
                <span
                  className="font-playfair italic font-normal"
                  style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                >
                  unfolds
                </span>{' '}
                above you, from
              </span>
              <span className="block">
                <span
                  className="font-playfair italic font-normal"
                  style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                >
                  distant worlds
                </span>{' '}
                to the skies around you.
              </span>
            </motion.p>
          </div>

          {/* Right Column: Spatial area for freely floating 3D planet */}
          <div
            className="col-span-5 xl:col-span-6 pointer-events-none min-h-[300px]"
            aria-hidden="true"
          />
        </div>
      </div>
    </section>
  );
}

function EtchedHero({ children }: React.PropsWithChildren) {
  return (
    <EtchedAccretion
      preset="crimson"
      height="100dvh"
      params={{ background: '#000000' }}
      className="bg-[#000000]"
      aria-label="Black hole surrounded by a crimson accretion disk"
    >
      <div className="pointer-events-none flex h-full flex-col justify-end p-6 text-white sm:p-10">
        <div className="flex max-w-xl flex-col items-start">
          <img
            src="/astra-net-wordmark.svg"
            alt="ASTRA-NET"
            className="h-auto w-44 max-w-[82vw] select-none sm:w-56 md:w-64"
          />
          <p
            className="mt-3 font-jost text-[15px] leading-snug text-white/85 sm:text-[17px]"
            style={{ textShadow: '0 2px 12px rgba(0,0,0,0.95)' }}
          >
            The universe, as it unfolds above you.
          </p>
        </div>
        {children}
      </div>
    </EtchedAccretion>
  );
}

const USE_ETCHED_ACCRETION_HERO = true;

export default function Hero({ children }: React.PropsWithChildren) {
  return USE_ETCHED_ACCRETION_HERO ? <EtchedHero>{children}</EtchedHero> : <PlanetHero />;
}
