"use client";

import React, { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float, OrbitControls, Sparkles } from "@react-three/drei";

export type ShowcaseModelId = "biryani" | "thali" | "dosa" | "sweets";

interface InteractiveDishCanvasProps {
  modelId: ShowcaseModelId;
  accentHex: string;
  paused: boolean;
  active?: boolean;
}

function BiryaniCenterpiece() {
  const handi = useMemo(() => {
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.75, 0),
      new THREE.Vector2(1.15, 0.35),
      new THREE.Vector2(1.22, 0.72),
      new THREE.Vector2(1.02, 1.0),
      new THREE.Vector2(1.12, 1.08),
      new THREE.Vector2(0.95, 1.08),
      new THREE.Vector2(0.88, 0.88),
      new THREE.Vector2(0, 0.14),
    ];
    return new THREE.LatheGeometry(pts, 56);
  }, []);

  return (
    <group position={[0, -0.45, 0]}>
      <mesh geometry={handi} castShadow receiveShadow>
        <meshStandardMaterial color="#d16734" emissive="#3d1706" emissiveIntensity={0.22} metalness={0.45} roughness={0.26} />
      </mesh>
      <mesh position={[0, 1.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.04, 0.045, 16, 48]} />
        <meshStandardMaterial color="#f3c15c" emissive="#4d3008" emissiveIntensity={0.24} metalness={0.5} roughness={0.22} />
      </mesh>
      {/* Layered Saffron Basmati */}
      <mesh position={[0, 0.94, 0]} scale={[1, 0.56, 1]} castShadow>
        <sphereGeometry args={[0.96, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
        <meshStandardMaterial color="#f7e8c3" roughness={0.78} />
      </mesh>
      {/* Saffron Gold Peaks & Halved Egg */}
      <mesh position={[0.28, 1.18, 0.18]} scale={[0.55, 0.32, 0.55]}>
        <dodecahedronGeometry args={[0.52, 1]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.68} />
      </mesh>
      <group position={[-0.3, 1.24, 0.2]} rotation={[0.3, 0.4, -0.25]}>
        <mesh scale={[1, 0.55, 1.25]} castShadow>
          <sphereGeometry args={[0.22, 20, 20]} />
          <meshStandardMaterial color="#fffdf8" roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.06, 0]} scale={[0.55, 0.35, 0.55]}>
          <sphereGeometry args={[0.2, 16, 16]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.45} />
        </mesh>
      </group>
      {/* Side Raita & Mirchi Salan Katoris */}
      <mesh position={[1.55, 0.22, 0.55]} castShadow>
        <cylinderGeometry args={[0.42, 0.32, 0.42, 32]} />
        <meshStandardMaterial color="#d49b42" metalness={0.85} roughness={0.24} />
      </mesh>
      <mesh position={[1.55, 0.42, 0.55]}>
        <cylinderGeometry args={[0.37, 0.37, 0.04, 32]} />
        <meshStandardMaterial color="#f8f5ef" roughness={0.4} />
      </mesh>
      <mesh position={[-1.55, 0.22, -0.35]} castShadow>
        <cylinderGeometry args={[0.42, 0.32, 0.42, 32]} />
        <meshStandardMaterial color="#c46a34" metalness={0.85} roughness={0.24} />
      </mesh>
      <mesh position={[-1.55, 0.42, -0.35]}>
        <cylinderGeometry args={[0.37, 0.37, 0.04, 32]} />
        <meshStandardMaterial color="#b45309" roughness={0.35} />
      </mesh>
    </group>
  );
}

function ThaliCenterpiece() {
  return (
    <group position={[0, -0.25, 0]}>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[2.0, 1.82, 0.12, 64]} />
        <meshStandardMaterial color="#e5ae49" emissive="#4a2b08" emissiveIntensity={0.25} metalness={0.48} roughness={0.24} />
      </mesh>
      <mesh position={[0, 0.07, 0]}>
        <cylinderGeometry args={[1.76, 1.76, 0.03, 56]} />
        <meshStandardMaterial color="#1f6f3d" roughness={0.5} />
      </mesh>
      {/* Mound of Ghee Steamed Rice */}
      <mesh position={[0, 0.22, 0.38]} scale={[1.15, 0.52, 1.05]} castShadow>
        <sphereGeometry args={[0.68, 32, 24]} />
        <meshStandardMaterial color="#fcfaf2" roughness={0.8} />
      </mesh>
      {/* Golden Ghee Pool on Rice */}
      <mesh position={[0, 0.56, 0.38]}>
        <cylinderGeometry args={[0.24, 0.28, 0.04, 24]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.18} metalness={0.2} />
      </mesh>
      {/* 5 Rainbow Andhra Curries */}
      {[
        { pos: [-1.08, 0.24, -0.58] as [number, number, number], col: "#eab308" }, // Pappu
        { pos: [-0.36, 0.24, -1.05] as [number, number, number], col: "#8c1d18" }, // Gongura
        { pos: [0.42, 0.24, -1.02] as [number, number, number], col: "#9a3412" }, // Gutti Vankaya
        { pos: [1.1, 0.24, -0.52] as [number, number, number], col: "#ea580c" }, // Rasam
        { pos: [1.05, 0.24, 0.48] as [number, number, number], col: "#f8fafc" }, // Curd
      ].map((b, idx) => (
        <group key={idx} position={b.pos}>
          <mesh castShadow>
            <cylinderGeometry args={[0.36, 0.26, 0.32, 28]} />
            <meshStandardMaterial color="#d4d4d8" metalness={0.88} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.15, 0]}>
            <cylinderGeometry args={[0.31, 0.31, 0.04, 24]} />
            <meshStandardMaterial color={b.col} roughness={0.32} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function DosaTiffinCenterpiece() {
  return (
    <group position={[0, -0.25, 0]}>
      {/* Matte Ceramic Plate */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[2.05, 1.88, 0.12, 64]} />
        <meshStandardMaterial color="#27221e" roughness={0.62} metalness={0.12} />
      </mesh>
      {/* Crisp Golden Rolled Masala Dosa */}
      <mesh position={[0, 0.36, -0.2]} rotation={[0.04, 0.22, Math.PI / 2 - 0.05]} castShadow>
        <cylinderGeometry args={[0.24, 0.38, 2.55, 36]} />
        <meshStandardMaterial color="#d9872b" roughness={0.46} metalness={0.1} />
      </mesh>
      {/* Two Fluffy White Idlis */}
      {[-0.85, -0.1].map((x, i) => (
        <mesh key={i} position={[x, 0.22, 0.85]} scale={[1, 0.48, 1]} castShadow>
          <sphereGeometry args={[0.38, 28, 20]} />
          <meshStandardMaterial color="#faf7f0" roughness={0.85} />
        </mesh>
      ))}
      {/* Crunchy Golden Medu Vada */}
      <mesh position={[0.72, 0.22, 0.82]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[0.26, 0.12, 20, 36]} />
        <meshStandardMaterial color="#b45309" roughness={0.62} />
      </mesh>
      {/* Sambar & Coconut Chutney */}
      <mesh position={[1.25, 0.24, -0.75]} castShadow>
        <cylinderGeometry args={[0.36, 0.28, 0.34, 28]} />
        <meshStandardMaterial color="#c46a34" metalness={0.8} roughness={0.28} />
      </mesh>
      <mesh position={[1.25, 0.4, -0.75]}>
        <cylinderGeometry args={[0.31, 0.31, 0.04, 24]} />
        <meshStandardMaterial color="#ea580c" roughness={0.3} />
      </mesh>
    </group>
  );
}

function SweetsChaiCenterpiece() {
  return (
    <group position={[0, -0.25, 0]}>
      {/* Handcrafted Brass Sweets Platter */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[1.9, 1.72, 0.1, 64]} />
        <meshStandardMaterial color="#e5ae49" emissive="#4a2b08" emissiveIntensity={0.25} metalness={0.48} roughness={0.24} />
      </mesh>
      {/* Paper-thin Atreyapuram Pootharekulu Rolls */}
      {[-0.48, 0, 0.48].map((z, i) => (
        <mesh key={i} position={[-0.52, 0.22, z]} rotation={[0, 0.12 * i, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.16, 0.16, 1.35, 24]} />
          <meshStandardMaterial color="#f5e6cc" roughness={0.68} />
        </mesh>
      ))}
      {/* Roasted Sunnundalu Laddoos */}
      {[
        [0.65, 0.28, 0.48],
        [1.12, 0.28, 0.24],
        [0.88, 0.28, 0.85],
        [0.88, 0.62, 0.52],
      ].map((pos, idx) => (
        <mesh key={idx} position={pos as [number, number, number]} castShadow>
          <sphereGeometry args={[0.24, 24, 24]} />
          <meshStandardMaterial color="#7c4724" roughness={0.72} />
        </mesh>
      ))}
      {/* Terracotta Clay Kulhad of Cardamom Masala Chai */}
      <group position={[0.72, 0.05, -0.78]}>
        <mesh position={[0, 0.48, 0]} castShadow>
          <cylinderGeometry args={[0.42, 0.28, 0.92, 32]} />
          <meshStandardMaterial color="#b95a36" roughness={0.78} />
        </mesh>
        <mesh position={[0, 0.92, 0]}>
          <cylinderGeometry args={[0.37, 0.37, 0.04, 28]} />
          <meshStandardMaterial color="#c98548" roughness={0.28} />
        </mesh>
      </group>
    </group>
  );
}

function RotatingDishStage({ modelId, paused }: { modelId: ShowcaseModelId; paused: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (!ref.current || paused) return;
    ref.current.rotation.y += Math.min(delta, 0.05) * 0.26;
  });

  return (
    <Float speed={paused ? 0 : 1.2} floatIntensity={paused ? 0 : 0.35} rotationIntensity={0}>
      <group ref={ref}>
        {modelId === "biryani" && <BiryaniCenterpiece />}
        {modelId === "thali" && <ThaliCenterpiece />}
        {modelId === "dosa" && <DosaTiffinCenterpiece />}
        {modelId === "sweets" && <SweetsChaiCenterpiece />}
      </group>
    </Float>
  );
}

export default function InteractiveDishCanvas({ modelId, accentHex, paused, active = true }: InteractiveDishCanvasProps) {
  return (
    <Canvas
      frameloop={active ? "always" : "never"}
      dpr={[1, 1.5]}
      camera={{ position: [0, 2.7, 5.2], fov: 38 }}
      gl={{ antialias: true, alpha: true }}
      style={{ width: "100%", height: "100%", display: "block" }}
    >
      <hemisphereLight args={["#ffebd2", "#2d160a", 1.2]} />
      <ambientLight intensity={0.45} color="#fff1dc" />
      <directionalLight position={[4, 7.5, 4.5]} intensity={2.5} color="#ffdfb3" />
      <directionalLight position={[-4.5, 3.5, -3]} intensity={1.35} color={accentHex} />
      <pointLight position={[0, 3.5, 3.5]} intensity={16} distance={14} decay={1.5} color="#fbbf24" />

      <RotatingDishStage modelId={modelId} paused={paused} />

      <Sparkles count={paused ? 0 : 22} scale={[5, 3, 5]} size={2.2} speed={0.3} opacity={0.48} color={accentHex} />
      <ContactShadows frames={1} position={[0, -0.82, 0]} opacity={0.52} scale={8} blur={2.4} far={4} color="#050403" />

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        minPolarAngle={Math.PI / 5}
        maxPolarAngle={Math.PI / 2.2}
        dampingFactor={0.07}
      />
    </Canvas>
  );
}
