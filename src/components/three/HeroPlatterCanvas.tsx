"use client";

import React, { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float, Sparkles } from "@react-three/drei";

interface HeroPlatterCanvasProps {
  scrollProgressRef: React.MutableRefObject<number>;
  paused: boolean;
  active?: boolean;
}

/** Procedural brass thali rim profile via LatheGeometry */
function BrassThaliBase() {
  const thaliGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.0, -0.09),
      new THREE.Vector2(1.88, -0.09),
      new THREE.Vector2(2.12, -0.02),
      new THREE.Vector2(2.26, 0.14),
      new THREE.Vector2(2.32, 0.16),
      new THREE.Vector2(2.22, 0.18),
      new THREE.Vector2(2.04, 0.04),
      new THREE.Vector2(1.82, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    return new THREE.LatheGeometry(pts, 64);
  }, []);

  return (
    <group>
      {/* Burnished Antique Brass Thali */}
      <mesh geometry={thaliGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color="#e5ae49"
          emissive="#4a2b08"
          emissiveIntensity={0.28}
          metalness={0.46}
          roughness={0.26}
        />
      </mesh>
      {/* Fresh Banana Leaf Liner */}
      <mesh position={[0, 0.015, 0]} receiveShadow>
        <cylinderGeometry args={[1.82, 1.82, 0.025, 56]} />
        <meshStandardMaterial color="#1f6d3b" roughness={0.55} metalness={0.08} />
      </mesh>
      {/* Subtle Banana Leaf Midrib Vein */}
      <mesh position={[0, 0.032, 0]} rotation={[0, 0.35, 0]}>
        <boxGeometry args={[3.45, 0.014, 0.05]} />
        <meshStandardMaterial color="#2f854d" roughness={0.5} />
      </mesh>
    </group>
  );
}

/** Hammered Copper Katori Bowl with Rich Curry & Garnish */
function CurryKatori({
  position,
  curryColor,
  garnishColor,
  swirlColor,
  scale = 1,
}: {
  position: [number, number, number];
  curryColor: string;
  garnishColor: string;
  swirlColor?: string;
  scale?: number;
}) {
  const bowlGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.44, 0.14),
      new THREE.Vector2(0.48, 0.34),
      new THREE.Vector2(0.44, 0.35),
      new THREE.Vector2(0.39, 0.15),
      new THREE.Vector2(0.28, 0.04),
      new THREE.Vector2(0.0, 0.04),
    ];
    return new THREE.LatheGeometry(pts, 36);
  }, []);

  return (
    <group position={position} scale={scale}>
      <mesh geometry={bowlGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color="#d9773b"
          emissive="#3b1908"
          emissiveIntensity={0.22}
          metalness={0.44}
          roughness={0.28}
        />
      </mesh>
      {/* Curry fill */}
      <mesh position={[0, 0.27, 0]} receiveShadow>
        <cylinderGeometry args={[0.42, 0.37, 0.08, 32]} />
        <meshStandardMaterial color={curryColor} roughness={0.32} metalness={0.05} />
      </mesh>
      {/* Cream / Ghee swirl ring */}
      {swirlColor && (
        <mesh position={[0, 0.315, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.17, 0.022, 12, 32]} />
          <meshStandardMaterial color={swirlColor} roughness={0.35} />
        </mesh>
      )}
      {/* Fresh garnish herbs */}
      <mesh position={[0.06, 0.32, -0.04]} rotation={[0.2, 0.5, 0.3]}>
        <dodecahedronGeometry args={[0.055, 0]} />
        <meshStandardMaterial color={garnishColor} roughness={0.65} />
      </mesh>
      <mesh position={[-0.08, 0.32, 0.05]} rotation={[-0.2, 1.1, 0.2]}>
        <dodecahedronGeometry args={[0.045, 0]} />
        <meshStandardMaterial color={garnishColor} roughness={0.65} />
      </mesh>
    </group>
  );
}

/** Central Copper Biryani Handi with Saffron Basmati Crown */
function CentralBiryaniHandi() {
  const handiGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.55, 0.0),
      new THREE.Vector2(0.84, 0.24),
      new THREE.Vector2(0.88, 0.52),
      new THREE.Vector2(0.76, 0.72),
      new THREE.Vector2(0.82, 0.78),
      new THREE.Vector2(0.72, 0.78),
      new THREE.Vector2(0.66, 0.65),
      new THREE.Vector2(0.72, 0.25),
      new THREE.Vector2(0.0, 0.08),
    ];
    return new THREE.LatheGeometry(pts, 48);
  }, []);

  const saffronStrands = useMemo(
    () => [
      { pos: [0.18, 0.88, 0.12] as [number, number, number], rot: [0.4, 0.5, 0.6] as [number, number, number] },
      { pos: [-0.22, 0.85, 0.08] as [number, number, number], rot: [-0.3, 1.2, 0.2] as [number, number, number] },
      { pos: [0.05, 0.94, -0.16] as [number, number, number], rot: [0.8, 0.2, -0.5] as [number, number, number] },
      { pos: [-0.1, 0.92, -0.05] as [number, number, number], rot: [0.2, -0.9, 0.4] as [number, number, number] },
      { pos: [0.28, 0.81, -0.1] as [number, number, number], rot: [-0.5, 0.8, 0.1] as [number, number, number] },
    ],
    []
  );

  return (
    <group position={[0, 0.03, 0]}>
      {/* Hammered Copper Handi */}
      <mesh geometry={handiGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color="#d16734"
          emissive="#3d1706"
          emissiveIntensity={0.24}
          metalness={0.46}
          roughness={0.26}
        />
      </mesh>
      {/* Brass Neck Collar */}
      <mesh position={[0, 0.74, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.76, 0.035, 16, 48]} />
        <meshStandardMaterial
          color="#f3c15c"
          emissive="#543408"
          emissiveIntensity={0.25}
          metalness={0.5}
          roughness={0.22}
        />
      </mesh>
      {/* Aromatic Basmati Rice Dome */}
      <mesh position={[0, 0.68, 0]} scale={[1, 0.52, 1]} castShadow receiveShadow>
        <sphereGeometry args={[0.7, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
        <meshStandardMaterial color="#f6e7c1" roughness={0.78} metalness={0.02} />
      </mesh>
      {/* Golden Saffron-Infused Rice Accents */}
      <mesh position={[0.14, 0.83, 0.1]} scale={[0.55, 0.35, 0.55]}>
        <dodecahedronGeometry args={[0.42, 1]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.7} />
      </mesh>
      <mesh position={[-0.18, 0.81, -0.08]} scale={[0.5, 0.32, 0.5]}>
        <dodecahedronGeometry args={[0.4, 1]} />
        <meshStandardMaterial color="#ea580c" roughness={0.72} />
      </mesh>
      {/* Saffron Threads & Mint Crown */}
      {saffronStrands.map((s, idx) => (
        <mesh key={idx} position={s.pos} rotation={s.rot}>
          <capsuleGeometry args={[0.014, 0.16, 4, 8]} />
          <meshStandardMaterial color="#dc2626" emissive="#9a1b1b" emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
      ))}
      {/* Fresh Mint Leaves at Apex */}
      {[0, 1.3, 2.5, 4.1].map((angle, i) => (
        <mesh
          key={i}
          position={[Math.cos(angle) * 0.12, 0.96, Math.sin(angle) * 0.12]}
          rotation={[0.45, angle, 0.25]}
          scale={[1.4, 0.25, 0.8]}
          castShadow
        >
          <sphereGeometry args={[0.09, 12, 12]} />
          <meshStandardMaterial color="#22c55e" roughness={0.48} />
        </mesh>
      ))}
    </group>
  );
}

/** Crisp Golden Rolled Masala Dosa & Stacked Ghee Phulkas */
function TiffinSideDelicacies() {
  return (
    <group>
      {/* Crispy Golden Rolled Masala Dosa */}
      <mesh position={[0.15, 0.23, 1.24]} rotation={[0.06, -0.25, Math.PI / 2 - 0.08]} castShadow receiveShadow>
        <cylinderGeometry args={[0.15, 0.22, 1.48, 28, 1, false]} />
        <meshStandardMaterial color="#d9872b" roughness={0.52} metalness={0.08} />
      </mesh>
      {/* Soft Ghee Phulka Stack */}
      {[0, 0.045, 0.09].map((y, idx) => (
        <mesh key={idx} position={[-1.12, 0.06 + y, 0.88]} rotation={[0.04 * idx, idx * 0.8, 0.02]} castShadow receiveShadow>
          <cylinderGeometry args={[0.44, 0.44, 0.032, 32]} />
          <meshStandardMaterial color={idx === 2 ? "#e8c488" : "#dcb270"} roughness={0.74} />
        </mesh>
      ))}
    </group>
  );
}

/** Floating 3D Spice & Ingredient Constellation */
function FloatingIngredients({ paused }: { paused: boolean }) {
  const speed = paused ? 0 : 1.4;
  const floatInt = paused ? 0 : 0.7;

  return (
    <group>
      {/* Red Guntur Chillies */}
      <Float speed={speed} rotationIntensity={paused ? 0 : 0.8} floatIntensity={floatInt}>
        <group position={[-2.45, 1.35, 0.55]} rotation={[0.4, 0.6, 0.9]}>
          <mesh castShadow>
            <capsuleGeometry args={[0.07, 0.44, 8, 16]} />
            <meshStandardMaterial color="#dc2626" roughness={0.28} metalness={0.1} />
          </mesh>
          <mesh position={[0, 0.28, 0]}>
            <cylinderGeometry args={[0.015, 0.03, 0.14, 8]} />
            <meshStandardMaterial color="#15803d" roughness={0.6} />
          </mesh>
        </group>
      </Float>

      <Float speed={speed * 1.15} rotationIntensity={paused ? 0 : 0.7} floatIntensity={floatInt}>
        <group position={[2.45, 1.55, -0.45]} rotation={[-0.5, 0.8, -0.7]}>
          <mesh castShadow>
            <capsuleGeometry args={[0.065, 0.38, 8, 16]} />
            <meshStandardMaterial color="#ef4444" roughness={0.26} metalness={0.12} />
          </mesh>
          <mesh position={[0, 0.24, 0]}>
            <cylinderGeometry args={[0.014, 0.028, 0.12, 8]} />
            <meshStandardMaterial color="#16a34a" roughness={0.6} />
          </mesh>
        </group>
      </Float>

      {/* Star Anise Bloom */}
      <Float speed={speed * 0.9} rotationIntensity={paused ? 0 : 1.0} floatIntensity={floatInt}>
        <group position={[2.1, 1.95, 0.95]} rotation={[0.6, 0.3, 0.4]}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const a = (i * Math.PI) / 4;
            return (
              <mesh key={i} position={[Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12]} rotation={[0, -a, Math.PI / 2]} castShadow>
                <coneGeometry args={[0.055, 0.22, 6]} />
                <meshStandardMaterial color="#6b3410" roughness={0.65} />
              </mesh>
            );
          })}
        </group>
      </Float>

      {/* Rolled Cinnamon Bark */}
      <Float speed={speed * 0.85} rotationIntensity={paused ? 0 : 0.6} floatIntensity={floatInt}>
        <mesh position={[-1.95, 1.85, -1.05]} rotation={[0.7, 0.4, 1.1]} castShadow>
          <cylinderGeometry args={[0.065, 0.065, 0.68, 16, 1, true]} />
          <meshStandardMaterial color="#8a4b24" roughness={0.72} side={THREE.DoubleSide} />
        </mesh>
      </Float>

      {/* Floating Fresh Curry Leaves & Cardamom Pods */}
      {[
        { pos: [-1.45, 2.25, 0.75] as [number, number, number], color: "#22c55e", scale: [0.22, 0.03, 0.11] as [number, number, number] },
        { pos: [1.35, 2.35, -0.65] as [number, number, number], color: "#16a34a", scale: [0.2, 0.03, 0.1] as [number, number, number] },
        { pos: [0.75, 2.05, 1.45] as [number, number, number], color: "#84cc16", scale: [0.11, 0.07, 0.07] as [number, number, number] },
        { pos: [-0.85, 1.75, 1.55] as [number, number, number], color: "#4ade80", scale: [0.18, 0.025, 0.09] as [number, number, number] },
      ].map((leaf, idx) => (
        <Float key={idx} speed={speed * (0.9 + idx * 0.12)} rotationIntensity={paused ? 0 : 0.9} floatIntensity={floatInt}>
          <mesh position={leaf.pos} rotation={[0.4 * idx, idx, 0.3]} scale={leaf.scale} castShadow>
            <sphereGeometry args={[1, 14, 14]} />
            <meshStandardMaterial color={leaf.color} roughness={0.42} />
          </mesh>
        </Float>
      ))}
    </group>
  );
}

/** Soft Radial-Gradient Atmospheric Steam Plumes (No Hard Edges) */
function RisingSteam({ paused }: { paused: boolean }) {
  const count = 10;
  const groupRef = useRef<THREE.Group>(null);

  const steamTexture = useMemo(() => {
    if (typeof document === "undefined") return null;
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
      grad.addColorStop(0, "rgba(255, 245, 232, 0.52)");
      grad.addColorStop(0.45, "rgba(255, 235, 210, 0.18)");
      grad.addColorStop(1, "rgba(255, 235, 210, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);

  const seeds = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        offset: (i / count) * 2.8,
        xBase: Math.sin(i * 2.3) * 0.28,
        zBase: Math.cos(i * 1.9) * 0.28,
        speed: 0.22 + (i % 3) * 0.05,
        size: 0.55 + (i % 3) * 0.18,
      })),
    []
  );

  useFrame((state) => {
    if (paused || !groupRef.current) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, idx) => {
      const s = seeds[idx];
      const cycle = ((t * s.speed + s.offset) % 2.4) / 2.4;
      child.position.set(
        s.xBase + Math.sin(t * 0.8 + idx) * 0.16 * cycle,
        1.05 + cycle * 1.45,
        s.zBase + Math.cos(t * 0.6 + idx) * 0.14 * cycle
      );
      const scaleVal = s.size * (0.7 + cycle * 1.6);
      child.scale.set(scaleVal, scaleVal * 1.15, 1);
      const mat = (child as THREE.Sprite).material as THREE.SpriteMaterial;
      mat.opacity = Math.sin(cycle * Math.PI) * 0.22;
    });
  });

  if (!steamTexture) return null;

  return (
    <group ref={groupRef}>
      {seeds.map((_, i) => (
        <sprite key={i}>
          <spriteMaterial map={steamTexture} transparent opacity={0.12} depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

/** Interactive Platter Rig responding smoothly to pointer movement & scroll */
function InteractivePlatterRig({ scrollProgressRef, paused }: HeroPlatterCanvasProps) {
  const rigRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (!rigRef.current) return;
    const dt = Math.min(delta, 0.05);
    const scrollP = scrollProgressRef.current;

    const targetRotY = (paused ? 0 : state.clock.elapsedTime * 0.16) + state.pointer.x * 0.45 + scrollP * 1.45;
    const targetRotX = 0.28 + -state.pointer.y * 0.22 + scrollP * 0.34;
    const targetPosY = -0.32 + Math.sin(paused ? 0 : state.clock.elapsedTime * 0.9) * 0.06 - scrollP * 0.35;

    rigRef.current.rotation.y = THREE.MathUtils.lerp(rigRef.current.rotation.y, targetRotY, dt * 4);
    rigRef.current.rotation.x = THREE.MathUtils.lerp(rigRef.current.rotation.x, targetRotX, dt * 4);
    rigRef.current.position.y = THREE.MathUtils.lerp(rigRef.current.position.y, targetPosY, dt * 4);
  });

  return (
    <group ref={rigRef} position={[0, -0.18, 0]} scale={1.08}>
      <BrassThaliBase />
      <CentralBiryaniHandi />

      {/* Four Signature Curry & Chutney Katoris */}
      <CurryKatori position={[-1.22, 0.03, -0.68]} curryColor="#e85a1c" garnishColor="#22c55e" swirlColor="#fef3c7" />
      <CurryKatori position={[1.22, 0.03, -0.62]} curryColor="#8c1d18" garnishColor="#facc15" />
      <CurryKatori position={[1.28, 0.03, 0.45]} curryColor="#eab308" garnishColor="#dc2626" swirlColor="#fef08a" scale={0.92} />
      <CurryKatori position={[-0.08, 0.03, -1.32]} curryColor="#f7f4ec" garnishColor="#16a34a" scale={0.86} />

      <TiffinSideDelicacies />
      <FloatingIngredients paused={paused} />
      <RisingSteam paused={paused} />
    </group>
  );
}

export default function HeroPlatterCanvas({ scrollProgressRef, paused, active = true }: HeroPlatterCanvasProps) {
  return (
    <Canvas
      frameloop={active ? "always" : "never"}
      dpr={[1, 1.5]}
      camera={{ position: [0, 3.25, 6.1], fov: 37 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      style={{ width: "100%", height: "100%", display: "block" }}
    >
      {/* Rich Multi-Point Warm Saffron, Golden Key & Charcoal Studio Lighting */}
      <hemisphereLight args={["#ffebd2", "#2d160a", 1.25]} />
      <ambientLight intensity={0.45} color="#fff1dc" />
      <directionalLight position={[4.5, 8.0, 5.0]} intensity={2.6} color="#ffdfb3" />
      <directionalLight position={[-5.0, 4.0, -3.0]} intensity={1.45} color="#fb923c" />
      <pointLight position={[2.8, 2.8, 3.5]} intensity={18} distance={14} decay={1.5} color="#f59e0b" />
      <pointLight position={[-3.2, 2.4, -3.2]} intensity={16} distance={14} decay={1.5} color="#ea580c" />

      <InteractivePlatterRig scrollProgressRef={scrollProgressRef} paused={paused} />

      <Sparkles
        count={paused ? 0 : 32}
        scale={[6.2, 3.4, 6.2]}
        size={2.4}
        speed={0.35}
        opacity={0.58}
        color="#fbbf24"
      />

      <ContactShadows
        frames={1}
        position={[0, -1.05, 0]}
        opacity={0.58}
        scale={9.5}
        blur={2.4}
        far={4.2}
        color="#050403"
      />
    </Canvas>
  );
}
