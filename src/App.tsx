import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';

const SKY_COLOR = '#9fd3f0';

export function App() {
  return (
    <>
      <Canvas camera={{ position: [60, 50, 90], fov: 55, near: 0.5, far: 5000 }}>
        <color attach="background" args={[SKY_COLOR]} />
        <ambientLight intensity={0.8} />
        <directionalLight position={[100, 150, 50]} intensity={1.6} />
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[2000, 2000]} />
          <meshStandardMaterial color="#7fbf6a" />
        </mesh>
        <OrbitControls maxPolarAngle={Math.PI / 2 - 0.02} />
      </Canvas>
      <div className="overlay">YorkU Navigator — work in progress</div>
    </>
  );
}
