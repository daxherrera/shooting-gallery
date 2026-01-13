"use client";

import * as THREE from "three";
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  Environment,
  Html,
  PointerLockControls,
  Stats,
  useProgress,
} from "@react-three/drei";

type ApiCard = {
  id: string;
  category?: string | null;
  itemName?: string | null;
  orientation?: "vertical" | "horizontal" | null;
  images?: {
    front?: string;
    frontM?: string;
    frontS?: string;
    back?: string;
    backM?: string;
    backS?: string;
  };
  frontImage?: string | null;
  backImage?: string | null;
  insuredValue?: string | null;
};

type ApiResponse = {
  totalCards?: number;
  filterNFtCard?: ApiCard[];
};

type GalleryCard = {
  id: string;
  name: string;
  frontImageUrl: string;
  backImageUrl?: string;
  orientation: "vertical" | "horizontal";
  insuredValue: number;
};

function LoadingOverlay() {
  const { active, progress, item } = useProgress();
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 text-white">
      <div className="rounded-md bg-black/60 px-4 py-3 text-sm">
        Loading {progress.toFixed(0)}% {item ? `(${item})` : ""}
      </div>
    </div>
  );
}

// Seeded RNG helpers (stable random per card id)
function hash32(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randRange(rnd: () => number, min: number, max: number) {
  return THREE.MathUtils.lerp(min, max, rnd());
}

function FPSController({ onShoot }: { onShoot: () => void }) {
  const pressed = useRef<Record<string, boolean>>({});
  const velocity = useRef(new THREE.Vector3());
  const direction = useRef(new THREE.Vector3());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !pressed.current["Space"]) {
        e.preventDefault();
        onShoot();
      }
      pressed.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      pressed.current[e.code] = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onShoot]);

  useFrame((state, dt) => {
    const camera = state.camera;

    // Even faster walking (Shift = sprint)
    const speed = pressed.current["ShiftLeft"] ? 32 : 18;

    direction.current.set(0, 0, 0);
    // W forward / S backward
    if (pressed.current["KeyW"]) direction.current.z += 1;
    if (pressed.current["KeyS"]) direction.current.z -= 1;
    if (pressed.current["KeyA"]) direction.current.x -= 1;
    if (pressed.current["KeyD"]) direction.current.x += 1;

    if (direction.current.lengthSq() > 0) {
      direction.current.normalize();

      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();

      const right = new THREE.Vector3().crossVectors(forward, camera.up);
      right.y = 0;
      right.normalize();

      const move = new THREE.Vector3()
        .addScaledVector(forward, direction.current.z)
        .addScaledVector(right, direction.current.x);

      velocity.current.copy(move).multiplyScalar(speed);
      camera.position.addScaledVector(velocity.current, dt);
    }

    // Set player height to middle of card range (cards are at 2.0-4.0, so middle is 3.0)
    camera.position.setY(3.0);
  });

  return null;
}

function CardPanel({
  card,
  basePosition,
  baseRotation,
  hitTime,
  onRegisterMesh,
}: {
  card: GalleryCard;
  basePosition: [number, number, number];
  baseRotation: [number, number, number];
  hitTime: number;
  onRegisterMesh: (cardId: string, mesh: THREE.Mesh) => void;
}) {
  const groupRef = useRef<THREE.Group | null>(null);
  const hitboxRef = useRef<THREE.Mesh | null>(null);

  const { width, height } = useMemo(() => {
    // Typical card aspect: ~2.5x3.5. We'll scale it up.
    const vertical = card.orientation !== "horizontal";
    const h = 7.0;
    const w = vertical ? h * 0.72 : h * 1.15;
    const finalH = vertical ? h : h * 0.72;
    const finalW = vertical ? w : h;
    return { width: finalW, height: finalH };
  }, [card.orientation]);

  const { pxW, pxH } = useMemo(() => {
    // Html uses CSS pixels; distanceFactor controls how that maps into world units.
    const scale = 120;
    return { pxW: Math.round(width * scale), pxH: Math.round(height * scale) };
  }, [width, height]);

  const anim = useMemo(() => {
    const rnd = mulberry32(hash32(card.id));
    return {
      rotY: randRange(rnd, -0.2, 0.2), // Y-axis rotation only
    };
  }, [card.id]);

  useEffect(() => {
    const mesh = hitboxRef.current;
    if (mesh && groupRef.current) {
      // Ensure the mesh has the current transform
      mesh.updateMatrixWorld();
      onRegisterMesh(card.id, mesh);
    }
  }, [card.id, onRegisterMesh]);

  useFrame(({ clock }) => {
    const g = groupRef.current;
    const hitbox = hitboxRef.current;
    if (!g || !hitbox) return;
    const t = clock.getElapsedTime();

    // Fixed position (no bobbing up/down)
    g.position.set(basePosition[0], basePosition[1], basePosition[2]);
    
    // Calculate spin speed based on hit timing
    let spinMultiplier = 1;
    if (hitTime > 0) {
      const timeSinceHit = t - hitTime;
      if (timeSinceHit < 3) {
        // Much faster spin for 3 seconds, then decay
        spinMultiplier = 25 * Math.exp(-timeSinceHit * 0.8);
      }
    }
    
    // Rotate on vertical axis only
    g.rotation.set(0, baseRotation[1] + t * anim.rotY * spinMultiplier, 0);
    
    // Update hitbox world matrix for accurate raycasting
    hitbox.updateMatrixWorld();
  });

  const backUrl = card.backImageUrl || card.frontImageUrl;
  
  // Make card have some thickness to prevent Z-fighting
  const cardThickness = 0.1;
  const frontZ = cardThickness / 2;
  const backZ = -cardThickness / 2;

  return (
    <group ref={groupRef}>
      {/* Larger, more responsive hitbox for raycasting */}
      <mesh ref={hitboxRef} visible={false}>
        <boxGeometry args={[width * 1.2, height * 1.2, cardThickness * 3]} />
        <meshBasicMaterial transparent opacity={0} />
      </mesh>

      {/* Front frame */}
      <mesh position={[0, 0, frontZ - 0.05]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.5, height + 0.5, 0.1]} />
        <meshStandardMaterial color="#111" roughness={0.9} metalness={0.05} />
      </mesh>

      {/* Back frame */}
      <mesh position={[0, 0, backZ + 0.05]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.5, height + 0.5, 0.1]} />
        <meshStandardMaterial color="#111" roughness={0.9} metalness={0.05} />
      </mesh>

      {/* Card body (between front and back) */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width, height, cardThickness]} />
        <meshStandardMaterial
          color="#0f0f0f"
          roughness={0.9}
          metalness={0}
        />
      </mesh>

      {/* Front image */}
      <Html
        transform
        position={[0, 0, frontZ + 0.001]}
        distanceFactor={8}
        style={{ pointerEvents: "none" }}
      >
        <div
          style={{
            width: pxW,
            height: pxH,
            overflow: "visible",
            background: "transparent",
            lineHeight: 0,
          }}
        >
          <img
            src={card.frontImageUrl}
            alt={card.name}
            width={pxW}
            height={pxH}
            loading="lazy"
            decoding="async"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              objectPosition: "center",
              display: "block",
              background: "transparent",
            }}
          />
        </div>
      </Html>

      {/* Back image */}
      <Html
        transform
        position={[0, 0, backZ - 0.001]}
        rotation={[0, Math.PI, 0]}
        distanceFactor={8}
        style={{ pointerEvents: "none" }}
      >
        <div
          style={{
            width: pxW,
            height: pxH,
            overflow: "visible",
            background: "transparent",
            lineHeight: 0,
          }}
        >
          <img
            src={backUrl}
            alt={`${card.name} (back)`}
            width={pxW}
            height={pxH}
            loading="lazy"
            decoding="async"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              objectPosition: "center",
              display: "block",
              background: "transparent",
            }}
          />
        </div>
      </Html>
    </group>
  );
}

function Bullet({ 
  start, 
  target, 
  onComplete,
  onPositionUpdate
}: { 
  start: THREE.Vector3; 
  target: THREE.Vector3; 
  onComplete: () => void;
  onPositionUpdate: (pos: THREE.Vector3) => void;
}) {
  const bulletRef = useRef<THREE.Mesh | null>(null);
  const startTimeRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  
  const { direction, distance } = useMemo(() => {
    const dir = target.clone().sub(start).normalize();
    const dist = start.distanceTo(target);
    console.log(`🚀 New bullet: distance=${dist.toFixed(1)} units`);
    return { direction: dir, distance: dist };
  }, [start, target]);

  const bulletSpeed = 200; // Increased speed
  const travelTime = distance / bulletSpeed;
  const maxTime = 3.0; // Failsafe: bullets expire after 3 seconds

  useFrame(({ clock }) => {
    const bullet = bulletRef.current;
    if (!bullet || completedRef.current) return;

    if (startTimeRef.current === 0) {
      startTimeRef.current = clock.getElapsedTime();
      console.log(`⏱️ Bullet started at time ${startTimeRef.current.toFixed(2)}`);
    }

    const elapsed = clock.getElapsedTime() - startTimeRef.current;
    const progress = Math.min(elapsed / travelTime, 1);

    // Failsafe timeout
    if (elapsed > maxTime) {
      console.log(`⏰ Bullet timed out after ${elapsed.toFixed(2)}s`);
      completedRef.current = true;
      onComplete();
      return;
    }

    if (progress >= 1) {
      console.log(`🎯 Bullet reached target after ${elapsed.toFixed(2)}s`);
      completedRef.current = true;
      onComplete();
      return;
    }

    // Linear movement from start to target
    const currentPos = start.clone().lerp(target, progress);
    bullet.position.copy(currentPos);
    
    // Update position for minimap
    onPositionUpdate(currentPos);
  });

  return (
    <mesh ref={bulletRef} position={start}>
      <sphereGeometry args={[0.3]} />
      <meshStandardMaterial color="#ffff00" emissive="#ffaa00" />
    </mesh>
  );
}

function Minimap({ 
  cards, 
  playerPosition, 
  bullets 
}: { 
  cards: Array<{ id: string; basePosition: [number, number, number] }>; 
  playerPosition: THREE.Vector3;
  bullets: Array<{ id: string; start: THREE.Vector3; target: THREE.Vector3; currentPos?: THREE.Vector3; }>;
}) {
  const mapSize = 120;
  const mapScale = 300; // world units to fit in map
  
  return (
    <div 
      className="absolute bottom-4 right-4 bg-black/70 border border-white/20 rounded"
      style={{ width: mapSize, height: mapSize }}
    >
      <svg width={mapSize} height={mapSize} className="overflow-visible">
        {/* Grid lines */}
        <defs>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#333" strokeWidth="1"/>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)" />
        
        {/* Cards as red dots */}
        {cards.map((card) => {
          const x = (card.basePosition[0] / mapScale) * mapSize + mapSize / 2;
          const z = (card.basePosition[2] / mapScale) * mapSize + mapSize / 2;
          return (
            <circle
              key={card.id}
              cx={x}
              cy={z}
              r="2"
              fill="#ff4444"
              stroke="#ffffff"
              strokeWidth="0.5"
            />
          );
        })}
        
        {/* Bullets with trajectory lines and current positions */}
        {bullets.map((bullet) => {
          const startX = (bullet.start.x / mapScale) * mapSize + mapSize / 2;
          const startZ = (bullet.start.z / mapScale) * mapSize + mapSize / 2;
          const targetX = (bullet.target.x / mapScale) * mapSize + mapSize / 2;
          const targetZ = (bullet.target.z / mapScale) * mapSize + mapSize / 2;
          
          // Current position (if available, otherwise use start)
          const currentPos = bullet.currentPos || bullet.start;
          const currentX = (currentPos.x / mapScale) * mapSize + mapSize / 2;
          const currentZ = (currentPos.z / mapScale) * mapSize + mapSize / 2;
          
          return (
            <g key={bullet.id}>
              {/* Trajectory line */}
              <line
                x1={startX}
                y1={startZ}
                x2={targetX}
                y2={targetZ}
                stroke="#ffff00"
                strokeWidth="1"
                strokeOpacity="0.3"
                strokeDasharray="2,2"
              />
              {/* Current bullet position (bright yellow) */}
              <circle
                cx={currentX}
                cy={currentZ}
                r="2"
                fill="#ffff00"
                stroke="#ffffff"
                strokeWidth="1"
              />
              {/* Target (dimmer) */}
              <circle
                cx={targetX}
                cy={targetZ}
                r="2"
                fill="none"
                stroke="#ffff00"
                strokeWidth="1"
                strokeOpacity="0.5"
              />
            </g>
          );
        })}
        
        {/* Player as green dot */}
        <circle
          cx={(playerPosition.x / mapScale) * mapSize + mapSize / 2}
          cy={(playerPosition.z / mapScale) * mapSize + mapSize / 2}
          r="3"
          fill="#44ff44"
          stroke="#ffffff"
          strokeWidth="1"
        />
        
        {/* Center reference */}
        <circle
          cx={mapSize / 2}
          cy={mapSize / 2}
          r="1"
          fill="#ffffff"
        />
      </svg>
      
      <div className="absolute top-1 left-1 text-[8px] text-white/70">
        Map ({bullets.length} bullets)
      </div>
    </div>
  );
}

function ValuePopup({ 
  value, 
  position, 
  onComplete 
}: { 
  value: number; 
  position: THREE.Vector3; 
  onComplete: () => void;
}) {
  const meshRef = useRef<THREE.Mesh | null>(null);
  const startTimeRef = useRef<number>(0);

  useFrame(({ clock, camera }) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    if (startTimeRef.current === 0) {
      startTimeRef.current = clock.getElapsedTime();
    }

    const elapsed = clock.getElapsedTime() - startTimeRef.current;
    const duration = 2.0; // 2 seconds

    if (elapsed > duration) {
      onComplete();
      return;
    }

    // Animate upward movement and fade out
    const progress = elapsed / duration;
    const currentPos = position.clone();
    
    // Move the popup closer to the player by interpolating toward camera
    const toCamera = camera.position.clone().sub(currentPos).normalize();
    currentPos.add(toCamera.multiplyScalar(15)); // Move 15 units toward camera
    currentPos.y += 8 + progress * 4; // Start 8 units above card, move up 4 more
    
    mesh.position.copy(currentPos);
    
    // Make the popup face the camera
    mesh.lookAt(camera.position);
    
    // Fade out
    const material = mesh.material as THREE.MeshBasicMaterial;
    material.opacity = 1 - progress;
  });

  const formattedValue = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);

  return (
    <mesh ref={meshRef} position={position}>
      <planeGeometry args={[8, 3]} />
      <meshBasicMaterial transparent color="#000000" opacity={0} />
      <Html
        transform
        distanceFactor={2}
        style={{ 
          pointerEvents: "none",
          transform: "scale(max(1, calc(1 + var(--distance, 0) * 0.01)))"
        }}
      >
        <div style={{
          color: "#00ff00",
          fontSize: "clamp(360px, 20vw, 720px)", // 10x bigger: 720px-1280px (was 72px-128px)
          fontWeight: "bold",
          textAlign: "center",
          textShadow: "4px 4px 8px rgba(0,0,0,1), 0px 0px 20px rgba(0,255,0,0.5)",
          fontFamily: "monospace",
          whiteSpace: "nowrap",
          minWidth: "600px", // Also increased container width
          display: "flex",
          alignItems: "center",
          justifyContent: "center"
        }}>
          +{formattedValue}
        </div>
      </Html>
    </mesh>
  );
}

function Scene({ cards, onCardPlacements, onPlayerPosition, onBulletsUpdate, onScoreUpdate }: { 
  cards: GalleryCard[]; 
  onCardPlacements: (placements: Array<{ id: string; basePosition: [number, number, number] }>) => void;
  onPlayerPosition: (pos: THREE.Vector3) => void;
  onBulletsUpdate: (bullets: Array<{ id: string; start: THREE.Vector3; target: THREE.Vector3; hitCardId?: string | null; currentPos?: THREE.Vector3; }>) => void;
  onScoreUpdate: (score: number) => void;
}) {
  const [cardHitTimes, setCardHitTimes] = useState<Record<string, number>>({});
  const [bullets, setBullets] = useState<Array<{ 
    id: string; 
    start: THREE.Vector3; 
    target: THREE.Vector3;
    hitCardId?: string | null;
    currentPos?: THREE.Vector3;
  }>>([]);
  const [valuePopups, setValuePopups] = useState<Array<{
    id: string;
    value: number;
    position: THREE.Vector3;
  }>>([]);
  const [totalScore, setTotalScore] = useState(0);
  const cameraRef = useRef<THREE.Camera | null>(null);
  const clockRef = useRef<THREE.Clock | null>(null);
  const cardMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());

  const cardPlacements = useMemo(() => {
    const usable = cards.slice(0, 50);
    const centerX = 0;
    const centerZ = 10;
    const minR = 60;
    const maxR = 150;
    const minSpacing = 10; // Twice card width (card width ~= 5)

    const placements: Array<{
      id: string;
      basePosition: [number, number, number];
      baseRotation: [number, number, number];
    }> = [];

    // Try to place each card, ensuring no overlap
    usable.forEach((c) => {
      const rnd = mulberry32(hash32(c.id));
      let attempts = 0;
      const maxAttempts = 100;

      while (attempts < maxAttempts) {
        const angle = randRange(rnd, 0, Math.PI * 2);
        const radius = Math.sqrt(randRange(rnd, minR * minR, maxR * maxR));

        const x = centerX + Math.cos(angle) * radius;
        const z = centerZ + Math.sin(angle) * radius;
        // Keep cards at player eye level (3.0) with some variation
        const y = randRange(rnd, 2.5, 3.5);

        // Check distance to all existing cards
        const tooClose = placements.some((existing) => {
          const dx = x - existing.basePosition[0];
          const dz = z - existing.basePosition[2];
          const distance = Math.sqrt(dx * dx + dz * dz);
          return distance < minSpacing;
        });

        if (!tooClose) {
          const faceCenterY = Math.atan2(centerX - x, centerZ - z);
          
          placements.push({
            id: c.id,
            basePosition: [x, y, z],
            baseRotation: [0, faceCenterY, 0],
          });
          break;
        }

        attempts++;
      }
    });

    // Pass placements to parent
    onCardPlacements(placements);

    return placements;
  }, [cards, onCardPlacements]);

  const cardById = useMemo(() => {
    const m = new Map<string, GalleryCard>();
    for (const c of cards) m.set(c.id, c);
    return m;
  }, [cards]);

  const handleRegisterMesh = useCallback((cardId: string, mesh: THREE.Mesh) => {
    cardMeshesRef.current.set(cardId, mesh);
    console.log(`📦 Registered mesh for card: ${cardId}`);
  }, []);

  const handleShoot = useCallback(() => {
    const camera = cameraRef.current;
    if (!camera) return;

    console.log(`🔫 SHOOT! Current bullets: ${bullets.length}`);

    const raycaster = new THREE.Raycaster();
    
    // Get the camera's forward direction more reliably
    const direction = new THREE.Vector3(0, 0, -1);
    direction.applyQuaternion(camera.quaternion);
    direction.normalize();
    
    // Start bullet from a lower position (like holding a gun at chest level)
    const bulletStart = camera.position.clone();
    bulletStart.y -= 0.8; // Lower the bullet start by 0.8 units (from eye level to chest level)
    
    raycaster.set(bulletStart, direction);

    // Get fresh list of meshes and ensure they're updated
    const meshEntries = Array.from(cardMeshesRef.current.entries());
    const meshes = meshEntries.map(([_, mesh]) => {
      mesh.updateMatrixWorld();
      return mesh;
    });
    
    console.log(`🎯 Checking intersection with ${meshes.length} card meshes from pos (${bulletStart.x.toFixed(1)}, ${bulletStart.y.toFixed(1)}, ${bulletStart.z.toFixed(1)})`);
    console.log(`🎯 Shooting direction: (${direction.x.toFixed(2)}, ${direction.y.toFixed(2)}, ${direction.z.toFixed(2)})`);
    
    // Set raycaster to be more sensitive
    raycaster.near = 0.1;
    raycaster.far = 500;
    
    const intersects = raycaster.intersectObjects(meshes);

    let bulletTarget: THREE.Vector3;
    let hitCardId: string | null = null;

    if (intersects.length > 0) {
      // Hit a card - use the closest hit
      const hit = intersects[0];
      
      // Find which card this mesh belongs to
      for (const [cardId, mesh] of meshEntries) {
        if (mesh === hit.object) {
          hitCardId = cardId;
          break;
        }
      }
      
      if (hitCardId) {
        bulletTarget = hit.point;
        const cardData = cardById.get(hitCardId);
        console.log(`🎯 SHOT FIRED! Aiming at card: ${cardData?.name || hitCardId} at distance ${hit.distance.toFixed(1)}`);
      } else {
        bulletTarget = bulletStart.clone().add(direction.multiplyScalar(100));
        console.log("🔫 Shot fired - mesh hit but no card ID found");
      }
    } else {
      // Miss - bullet travels far in the direction the camera is facing
      bulletTarget = bulletStart.clone().add(direction.multiplyScalar(200));
      console.log("🔫 Shot fired - no target hit, bullet going to distance 200");
    }

    // Create bullet with hit information
    const bulletId = Math.random().toString();
    const bulletData = {
      id: bulletId,
      start: bulletStart.clone(),
      target: bulletTarget.clone(),
      hitCardId: hitCardId
    };

    setBullets(prev => {
      const newBullets = [...prev, bulletData];
      console.log(`📈 Bullets count: ${prev.length} → ${newBullets.length}`);
      return newBullets;
    });
  }, [cardById, bullets.length]);

  useFrame(({ camera, clock }) => {
    cameraRef.current = camera;
    clockRef.current = clock;
    onPlayerPosition(camera.position.clone());
  });

  // Update parent with bullets whenever they change
  useEffect(() => {
    onBulletsUpdate(bullets);
  }, [bullets, onBulletsUpdate]);

  // Update parent with score changes
  useEffect(() => {
    onScoreUpdate(totalScore);
  }, [totalScore, onScoreUpdate]);

  return (
    <>
      <color attach="background" args={["#070707"]} />

      <ambientLight intensity={0.25} />
      <directionalLight
        position={[8, 10, 6]}
        intensity={1.1}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
      />

      <Suspense fallback={null}>
        {cardPlacements.map((p) => {
          const card = cardById.get(p.id);
          if (!card) return null;
          return (
            <CardPanel
              key={card.id}
              card={card}
              basePosition={p.basePosition}
              baseRotation={p.baseRotation}
              hitTime={cardHitTimes[card.id] || 0}
              onRegisterMesh={handleRegisterMesh}
            />
          );
        })}
      </Suspense>

      {bullets.map((bullet) => (
        <Bullet
          key={bullet.id}
          start={bullet.start}
          target={bullet.target}
          onPositionUpdate={(pos) => {
            // Update bullet position in real-time for minimap
            setBullets(prev => prev.map(b => 
              b.id === bullet.id 
                ? { ...b, currentPos: pos.clone() }
                : b
            ));
          }}
          onComplete={() => {
            console.log(`🗑️ Bullet ${bullet.id.substring(0,8)} completing...`);
            // Handle hit when bullet reaches target
            if (bullet.hitCardId) {
              const cardData = cardById.get(bullet.hitCardId);
              const insuredValue = cardData?.insuredValue || 0;
              
              console.log(`💥 CARD HIT! ${cardData?.name || bullet.hitCardId} worth $${insuredValue} is spinning!`);
              
              // Add to score
              setTotalScore(prev => prev + insuredValue);
              
              // Create value popup at bullet target position
              const popupId = Math.random().toString();
              setValuePopups(prev => [...prev, {
                id: popupId,
                value: insuredValue,
                position: bullet.target.clone()
              }]);
              
              setCardHitTimes(prev => ({
                ...prev,
                [bullet.hitCardId!]: clockRef.current?.getElapsedTime() || 0
              }));
            } else {
              console.log("💨 Bullet missed - no card hit");
            }
            setBullets(prev => {
              const filtered = prev.filter(b => b.id !== bullet.id);
              console.log(`📉 Bullet cleanup: ${prev.length} → ${filtered.length}`);
              return filtered;
            });
          }}
        />
      ))}

      {/* Value popups */}
      {valuePopups.map((popup) => (
        <ValuePopup
          key={popup.id}
          value={popup.value}
          position={popup.position}
          onComplete={() => {
            setValuePopups(prev => prev.filter(p => p.id !== popup.id));
          }}
        />
      ))}

      <PointerLockControls />
      <FPSController onShoot={handleShoot} />

      <Environment preset="warehouse" />
    </>
  );
}

function parsePokemonCards(data: ApiResponse): GalleryCard[] {
  const list = Array.isArray(data.filterNFtCard) ? data.filterNFtCard : [];
  const pokemon = list.filter((c) => (c.category ?? "") === "Pokemon");

  return pokemon
    .map((c) => {
      const frontImageUrl =
        c.images?.frontM ||
        c.images?.front ||
        c.frontImage ||
        c.images?.frontS ||
        "";

      const back =
        c.images?.backM ||
        c.images?.back ||
        c.backImage ||
        c.images?.backS ||
        "";

      if (!c.id || !frontImageUrl) return null;

      // Parse insured value from string to number
      const insuredValue = parseInt(c.insuredValue || "0", 10);

      // Important: omit backImageUrl entirely when missing (keeps it optional)
      const card: GalleryCard = {
        id: c.id,
        name: c.itemName ?? c.id,
        frontImageUrl,
        insuredValue,
        ...(back ? { backImageUrl: back } : {}),
        orientation: c.orientation === "horizontal" ? "horizontal" : "vertical",
      };

      return card;
    })
    .filter((x): x is GalleryCard => x !== null);
}

export function WalkGallery() {
  const [walletAddress, setWalletAddress] = useState<string>(
    "LGNDfXQFMiRMz3qqTNAREmRFQutMvazqqRrzn5i98uj"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<GalleryCard[]>([]);
  const [showStats, setShowStats] = useState(false);
  const [playerPosition, setPlayerPosition] = useState(new THREE.Vector3(0, 3.0, 10));
  const [cardPlacements, setCardPlacements] = useState<Array<{ id: string; basePosition: [number, number, number] }>>([]);
  const [bullets, setBullets] = useState<Array<{ 
    id: string; 
    start: THREE.Vector3; 
    target: THREE.Vector3;
    hitCardId?: string | null;
    currentPos?: THREE.Vector3;
  }>>([]);
  const [totalScore, setTotalScore] = useState(0);
  const [isPointerLocked, setIsPointerLocked] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/cards/${encodeURIComponent(walletAddress)}`);
      if (!res.ok) {
        throw new Error(`Fetch failed (${res.status})`);
      }
      const json: ApiResponse = await res.json();
      const parsed = parsePokemonCards(json);
      setCards(parsed);

      if (parsed.length === 0) {
        setError("No Pokémon cards found for this wallet.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Auto-load on first render for the default wallet.
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCardPlacements = useCallback((placements: Array<{ id: string; basePosition: [number, number, number] }>) => {
    setCardPlacements(placements);
  }, []);

  const handlePlayerPosition = useCallback((pos: THREE.Vector3) => {
    setPlayerPosition(pos);
  }, []);

  const handleBulletsUpdate = useCallback((newBullets: Array<{ id: string; start: THREE.Vector3; target: THREE.Vector3; hitCardId?: string | null; currentPos?: THREE.Vector3; }>) => {
    setBullets(newBullets);
  }, []);

  const handleScoreUpdate = useCallback((score: number) => {
    setTotalScore(score);
  }, []);

  useEffect(() => {
    const handlePointerLockChange = () => {
      setIsPointerLocked(!!document.pointerLockElement);
    };

    const handlePointerLockError = (event: Event) => {
      console.warn('Pointer Lock error:', event);
      setIsPointerLocked(false);
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    document.addEventListener('pointerlockerror', handlePointerLockError);

    return () => {
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      document.removeEventListener('pointerlockerror', handlePointerLockError);
    };
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      <Canvas
        shadows
        camera={{ 
          position: [0, 3.0, 10], 
          fov: 75, 
          near: 0.1, 
          far: 400,
          rotation: [0, 0, 0]
        }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
      >
        <Scene 
          cards={cards} 
          onCardPlacements={handleCardPlacements}
          onPlayerPosition={handlePlayerPosition}
          onBulletsUpdate={handleBulletsUpdate}
          onScoreUpdate={handleScoreUpdate}
        />
        {showStats ? <Stats /> : null}
      </Canvas>

      <LoadingOverlay />

      {/* Pointer Lock Status Indicator */}
      {!isPointerLocked && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white z-20">
          <div className="rounded-lg bg-black/80 p-6 text-center border border-white/20">
            <div className="text-lg font-semibold mb-2">Click to Play</div>
            <div className="text-sm text-white/70 mb-4">
              Click anywhere to enable mouse look controls
            </div>
            <div className="text-xs text-white/50">
              Press ESC anytime to exit mouse lock
            </div>
          </div>
        </div>
      )}

      {/* Minimap */}
      {cardPlacements.length > 0 && (
        <Minimap 
          cards={cardPlacements} 
          playerPosition={playerPosition} 
          bullets={bullets}
        />
      )}

      {/* Score Display */}
      <div className="absolute bottom-4 left-4 z-10 rounded-lg bg-black/70 p-3 text-white backdrop-blur">
        <div className="text-sm text-white/70">Total Value Hit</div>
        <div className="text-2xl font-bold text-green-400">
          {new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
          }).format(totalScore)}
        </div>
      </div>

      <div className="absolute left-4 top-4 z-10 w-[360px] rounded-lg bg-black/70 p-4 text-white backdrop-blur">
        <div className="text-sm font-semibold">CollectorCrypt Shooting Gallery</div>
        <div className="mt-1 text-xs text-white/70">
          {isPointerLocked ? (
            <>WASD move • Shift sprint • SPACE shoot • Esc release</>
          ) : (
            <>Click canvas to enable controls • WASD move • SPACE shoot</>
          )}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={walletAddress}
            onChange={(e) => setWalletAddress(e.target.value)}
            placeholder="Wallet address"
            className="h-10 w-full rounded-md bg-white/10 px-3 text-sm outline-none ring-1 ring-white/15 focus:ring-white/30"
          />
          <button
            onClick={load}
            disabled={loading || walletAddress.trim().length === 0}
            className="h-10 shrink-0 rounded-md bg-white/20 px-3 text-sm font-medium ring-1 ring-white/15 hover:bg-white/25 disabled:opacity-50"
          >
            {loading ? "Loading…" : "Load"}
          </button>
        </div>

        <div className="mt-2 text-xs text-white/70">
          Pokémon cards loaded: <span className="text-white">{cards.length}</span>
        </div>

        {error ? (
          <div className="mt-2 rounded-md bg-red-500/20 px-3 py-2 text-xs text-red-100 ring-1 ring-red-500/30">
            {error}
          </div>
        ) : null}

        <label className="mt-3 flex select-none items-center gap-2 text-xs text-white/70">
          <input
            type="checkbox"
            checked={showStats}
            onChange={(e) => setShowStats(e.target.checked)}
          />
          Show FPS stats
        </label>
      </div>
    </div>
  );
}
