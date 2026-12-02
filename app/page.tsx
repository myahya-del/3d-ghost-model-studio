import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type GarmentSide = 'front' | 'back';

type Artwork = {
  id: string;
  name: string;
  url: string;
  side: GarmentSide;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  tint: string;
  colorize: boolean;
  aspect: number;
};

type ViewportApi = {
  exportPng: (filename: string) => void;
  recordRotation: (filename: string) => Promise<void>;
  resetCamera: () => void;
};

type RotationCapture = {
  startTime: number;
  duration: number;
  startRotation: number;
  finish: () => void;
};

const CLASSIC_TEE_URL = `${import.meta.env.BASE_URL}classic-tee.glb`;

const GARMENT_SWATCHES = ['#171717', '#eeeae2', '#294f9f', '#6f7561', '#8c2f33', '#c88da5'];
const ARTWORK_SWATCHES = ['#ffffff', '#171717', '#ef4444', '#2365d8', '#d7ff52', '#ff2f92'];
const BACKDROP_SWATCHES = ['#ebe8e1', '#161715', '#d8d4ca', '#c9d9e5', '#e7d2cd'];

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function disposeGroup(group: THREE.Group) {
  while (group.children.length) {
    const child = group.children.pop();
    if (!(child instanceof THREE.Mesh)) continue;
    child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
      material.dispose();
    });
  }
}

function colorizeArtworkTexture(texture: THREE.Texture, tint: string) {
  const image = texture.image as HTMLImageElement;
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const limit = 2048;
  const ratio = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * ratio));
  canvas.height = Math.max(1, Math.round(sourceHeight * ratio));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return texture;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const tintValue = Number.parseInt(tint.slice(1), 16);
  const tintRed = (tintValue >> 16) & 255;
  const tintGreen = (tintValue >> 8) & 255;
  const tintBlue = tintValue & 255;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const intensity = Math.max(pixels.data[index], pixels.data[index + 1], pixels.data[index + 2]) / 255;
    const shading = 0.22 + intensity * 0.78;
    pixels.data[index] = Math.round(tintRed * shading);
    pixels.data[index + 1] = Math.round(tintGreen * shading);
    pixels.data[index + 2] = Math.round(tintBlue * shading);
  }
  context.putImageData(pixels, 0, 0);
  texture.dispose();
  const colorized = new THREE.CanvasTexture(canvas);
  colorized.colorSpace = THREE.SRGBColorSpace;
  colorized.needsUpdate = true;
  return colorized;
}

function GarmentViewport({
  garmentColor,
  garmentTextureUrl,
  textureScale,
  artworks,
  activeArtworkId,
  viewSide,
  backdropColor,
  backdropImageUrl,
  transparentBackground,
  autoSpin,
  lightIntensity,
  onArtworkChange,
  apiRef,
}: {
  garmentColor: string;
  garmentTextureUrl: string;
  textureScale: number;
  artworks: Artwork[];
  activeArtworkId: string | null;
  viewSide: GarmentSide;
  backdropColor: string;
  backdropImageUrl: string;
  transparentBackground: boolean;
  autoSpin: boolean;
  lightIntensity: number;
  onArtworkChange: (id: string, update: Partial<Artwork>) => void;
  apiRef: React.MutableRefObject<ViewportApi | null>;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelContainerRef = useRef<THREE.Group | null>(null);
  const artworkGroupRef = useRef<THREE.Group | null>(null);
  const floorRef = useRef<THREE.Mesh | null>(null);
  const garmentMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const garmentMeshesRef = useRef<THREE.Mesh[]>([]);
  const garmentBoundsRef = useRef<THREE.Box3 | null>(null);
  const spinRef = useRef(autoSpin);
  const sideRef = useRef(viewSide);
  const rotationCaptureRef = useRef<RotationCapture | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const [modelReadyVersion, setModelReadyVersion] = useState(0);
  const [status, setStatus] = useState('Preparing garment');
  const [error, setError] = useState('');

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;

  useEffect(() => { spinRef.current = autoSpin; }, [autoSpin]);
  useEffect(() => { sideRef.current = viewSide; }, [viewSide]);
  useEffect(() => {
    if (keyLightRef.current) keyLightRef.current.intensity = lightIntensity;
  }, [lightIntensity]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let disposed = false;
    let frame = 0;
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 100);
    camera.position.set(0, 0.2, 5.8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const roomEnvironment = new RoomEnvironment();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const environmentTexture = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
    scene.environment = environmentTexture;
    roomEnvironment.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 7;
    controls.target.set(0, 0.1, 0);
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight('#fffaf2', '#66717b', 2.7));
    const keyLight = new THREE.DirectionalLight('#fff7e9', lightIntensity);
    keyLight.position.set(3.5, 5, 4);
    keyLight.castShadow = true;
    keyLightRef.current = keyLight;
    scene.add(keyLight);
    const frontFill = new THREE.DirectionalLight('#f4f7ff', 2.2);
    frontFill.position.set(-3, 1.5, 4.5);
    scene.add(frontFill);
    const rim = new THREE.DirectionalLight('#b8d7f0', 2.8);
    rim.position.set(-4, 2.5, -3.5);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 96),
      new THREE.MeshStandardMaterial({ color: '#cbc7bd', roughness: 1, transparent: true, opacity: 0.48 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.47;
    floor.receiveShadow = true;
    scene.add(floor);
    floorRef.current = floor;

    const modelContainer = new THREE.Group();
    const artworkGroup = new THREE.Group();
    modelContainer.add(artworkGroup);
    scene.add(modelContainer);
    modelContainerRef.current = modelContainer;
    artworkGroupRef.current = artworkGroup;

    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    const animate = () => {
      const target = sideRef.current === 'front' ? 0 : Math.PI;
      const rotationCapture = rotationCaptureRef.current;
      if (rotationCapture) {
        const progress = clamp((performance.now() - rotationCapture.startTime) / rotationCapture.duration, 0, 1);
        modelContainer.rotation.y = rotationCapture.startRotation + Math.PI * 2 * progress;
        if (progress >= 1) {
          rotationCaptureRef.current = null;
          rotationCapture.finish();
        }
      } else if (spinRef.current) modelContainer.rotation.y += 0.008;
      else {
        const difference = Math.atan2(Math.sin(target - modelContainer.rotation.y), Math.cos(target - modelContainer.rotation.y));
        modelContainer.rotation.y += difference * 0.09;
      }
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    animate();

    apiRef.current = {
      exportPng(filename) {
        renderer.render(scene, camera);
        const link = document.createElement('a');
        link.download = filename;
        link.href = renderer.domElement.toDataURL('image/png');
        link.click();
      },
      recordRotation(filename) {
        return new Promise<void>((resolve, reject) => {
          if (rotationCaptureRef.current) {
            reject(new Error('A rotation is already being recorded.'));
            return;
          }

          if (typeof MediaRecorder === 'undefined' || typeof renderer.domElement.captureStream !== 'function') {
            reject(new Error('Video recording is not supported by this browser.'));
            return;
          }

          const mimeType = [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
          ].find((type) => MediaRecorder.isTypeSupported(type));

          const stream = renderer.domElement.captureStream(60);
          const chunks: Blob[] = [];
          const previousControlsEnabled = controls.enabled;
          controls.enabled = false;
          spinRef.current = false;

          let recorder: MediaRecorder;
          try {
            recorder = new MediaRecorder(stream, {
              ...(mimeType ? { mimeType } : {}),
              videoBitsPerSecond: 12_000_000,
            });
          } catch (reason) {
            controls.enabled = previousControlsEnabled;
            stream.getTracks().forEach((track) => track.stop());
            reject(reason instanceof Error ? reason : new Error('Video recording could not start.'));
            return;
          }

          const restore = () => {
            controls.enabled = previousControlsEnabled;
            stream.getTracks().forEach((track) => track.stop());
          };

          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) chunks.push(event.data);
          };
          recorder.onerror = () => {
            rotationCaptureRef.current = null;
            restore();
            reject(new Error('The 360° video could not be recorded.'));
          };
          recorder.onstop = () => {
            restore();
            if (!chunks.length) {
              reject(new Error('The browser did not produce a video file.'));
              return;
            }
            const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.download = filename;
            link.href = url;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
            resolve();
          };

          recorder.start(100);
          rotationCaptureRef.current = {
            startTime: performance.now(),
            duration: 6_000,
            startRotation: modelContainer.rotation.y,
            finish: () => window.setTimeout(() => {
              if (recorder.state !== 'inactive') recorder.stop();
            }, 120),
          };
        });
      },
      resetCamera() {
        camera.position.set(0, 0.2, 5.8);
        controls.target.set(0, 0.1, 0);
        controls.update();
      },
    };

    const prepareMaterial = (material: THREE.Material) => {
      const next = material instanceof THREE.MeshStandardMaterial
        ? material.clone()
        : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
      next.userData.originalMap = next.map;
      next.color.set(garmentColor);
      next.roughness = Math.max(next.roughness ?? 0.78, 0.65);
      next.metalness = Math.min(next.metalness ?? 0, 0.08);
      garmentMaterialsRef.current.push(next);
      return next;
    };

    const load = async () => {
      setStatus('Loading Classic Tee');
      setError('');
      garmentMaterialsRef.current = [];
      garmentMeshesRef.current = [];
      try {
        const { scene: source } = await new GLTFLoader().loadAsync(CLASSIC_TEE_URL);
        if (disposed) return;
        const baseOrientation = new THREE.Group();
        baseOrientation.add(source);
        const initialBox = new THREE.Box3().setFromObject(baseOrientation);
        const center = initialBox.getCenter(new THREE.Vector3());
        const size = initialBox.getSize(new THREE.Vector3());
        source.position.sub(center);
        const normalized = new THREE.Group();
        normalized.add(baseOrientation);
        normalized.scale.setScalar(2.72 / Math.max(size.x, size.y, size.z));
        modelContainer.add(normalized);

        source.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.castShadow = true;
          child.receiveShadow = true;
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          garmentMeshesRef.current.push(child);
          const prepared = materials.map(prepareMaterial);
          child.material = prepared.length === 1 ? prepared[0] : prepared;
        });

        const currentRotation = modelContainer.rotation.y;
        modelContainer.rotation.y = 0;
        modelContainer.updateMatrixWorld(true);
        garmentBoundsRef.current = new THREE.Box3().setFromObject(normalized);
        modelContainer.rotation.y = currentRotation;
        modelContainer.updateMatrixWorld(true);
        setModelReadyVersion((version) => version + 1);
        setStatus('');
      } catch (reason) {
        console.error(reason);
        if (!disposed) {
          setError('The Classic Tee could not be loaded. Check that classic-tee.glb is in the public folder.');
          setStatus('');
        }
      }
    };
    void load();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      controls.dispose();
      rotationCaptureRef.current = null;
      environmentTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
      });
      renderer.domElement.remove();
      apiRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      modelContainerRef.current = null;
      artworkGroupRef.current = null;
      floorRef.current = null;
      garmentBoundsRef.current = null;
      garmentMaterialsRef.current = [];
      garmentMeshesRef.current = [];
    };
  }, [apiRef]);

  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const floor = floorRef.current;
    if (!scene || !renderer || !floor) return;
    let backgroundTexture: THREE.Texture | null = null;
    if (transparentBackground) {
      scene.background = null;
      scene.fog = null;
      floor.visible = false;
      renderer.setClearColor(0x000000, 0);
      return;
    }

    floor.visible = true;
    renderer.setClearAlpha(1);
    scene.fog = new THREE.Fog(backdropColor, 6.5, 12);
    if (!backdropImageUrl) {
      scene.background = new THREE.Color(backdropColor);
      return;
    }
    let cancelled = false;
    new THREE.TextureLoader().load(backdropImageUrl, (texture) => {
      if (cancelled) return texture.dispose();
      texture.colorSpace = THREE.SRGBColorSpace;
      backgroundTexture = texture;
      scene.background = texture;
    });
    return () => {
      cancelled = true;
      backgroundTexture?.dispose();
    };
  }, [backdropColor, backdropImageUrl, transparentBackground]);

  useEffect(() => {
    const materials = garmentMaterialsRef.current;
    if (!materials.length) return;
    materials.forEach((material) => material.color.set(garmentColor));
    if (!garmentTextureUrl) {
      materials.forEach((material) => {
        material.map = material.userData.originalMap ?? null;
        material.needsUpdate = true;
      });
      return;
    }
    let active = true;
    let uploadedTexture: THREE.Texture | null = null;
    new THREE.TextureLoader().load(garmentTextureUrl, (texture) => {
      if (!active) return texture.dispose();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(textureScale, textureScale);
      uploadedTexture = texture;
      materials.forEach((material) => {
        material.map = texture;
        material.needsUpdate = true;
      });
    });
    return () => {
      active = false;
      if (uploadedTexture) {
        materials.forEach((material) => {
          if (material.map === uploadedTexture) material.map = material.userData.originalMap ?? null;
        });
        uploadedTexture.dispose();
      }
    };
  }, [garmentColor, garmentTextureUrl, textureScale, modelReadyVersion]);

  useEffect(() => {
    const group = artworkGroupRef.current;
    const bounds = garmentBoundsRef.current;
    const modelContainer = modelContainerRef.current;
    const garmentMeshes = garmentMeshesRef.current;
    if (!group || !bounds || !modelContainer || !garmentMeshes.length) return;
    disposeGroup(group);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    let cancelled = false;
    const loader = new THREE.TextureLoader();

    artworks.forEach((artwork, index) => {
      loader.load(artwork.url, (texture) => {
        if (cancelled || !artworkGroupRef.current) return texture.dispose();
        texture.colorSpace = THREE.SRGBColorSpace;
        const printTexture = artwork.colorize ? colorizeArtworkTexture(texture, artwork.tint) : texture;
        const height = size.y * 0.24 * artwork.scale;
        const width = height * artwork.aspect;
        const x = center.x + (artwork.x / 100) * size.x * 0.4;
        const y = center.y + (artwork.y / 100) * size.y * 0.34;
        const raycaster = new THREE.Raycaster();
        const fromFront = artwork.side === 'front';
        const rayOrigin = new THREE.Vector3(x, y, fromFront ? bounds.max.z + size.z * 2 : bounds.min.z - size.z * 2);
        const rayDirection = new THREE.Vector3(0, 0, fromFront ? -1 : 1);
        const savedRotation = modelContainer.rotation.y;
        modelContainer.rotation.y = 0;
        modelContainer.updateMatrixWorld(true);
        raycaster.set(rayOrigin, rayDirection);
        let hit = raycaster.intersectObjects(garmentMeshes, false)[0];
        if (!hit) {
          rayOrigin.x = center.x;
          rayOrigin.y = center.y;
          raycaster.set(rayOrigin, rayDirection);
          hit = raycaster.intersectObjects(garmentMeshes, false)[0];
        }
        if (!hit || !(hit.object instanceof THREE.Mesh)) {
          modelContainer.rotation.y = savedRotation;
          modelContainer.updateMatrixWorld(true);
          printTexture.dispose();
          return;
        }
        const orientation = new THREE.Euler(0, fromFront ? 0 : Math.PI, THREE.MathUtils.degToRad(artwork.rotation));
        const geometry = new DecalGeometry(
          hit.object,
          hit.point,
          orientation,
          new THREE.Vector3(width, height, Math.max(size.z * 0.5, height * 0.2)),
        );
        const material = new THREE.MeshStandardMaterial({
          map: printTexture,
          color: '#ffffff',
          transparent: true,
          opacity: artwork.opacity,
          alphaTest: 0.015,
          roughness: 0.68,
          metalness: 0,
          depthWrite: false,
          side: THREE.FrontSide,
          polygonOffset: true,
          polygonOffsetFactor: -4,
        });
        const decal = new THREE.Mesh(geometry, material);
        decal.renderOrder = 10 + index;
        artworkGroupRef.current.add(decal);
        modelContainer.rotation.y = savedRotation;
        modelContainer.updateMatrixWorld(true);
      });
    });

    return () => {
      cancelled = true;
      if (artworkGroupRef.current) disposeGroup(artworkGroupRef.current);
    };
  }, [artworks, modelReadyVersion]);

  const beginDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!activeArtwork) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const originalX = activeArtwork.x;
    const originalY = activeArtwork.y;
    const move = (moveEvent: PointerEvent) => {
      onArtworkChange(activeArtwork.id, {
        x: clamp(originalX + (moveEvent.clientX - startX) / 2.2, -100, 100),
        y: clamp(originalY - (moveEvent.clientY - startY) / 2.2, -100, 100),
      });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  };

  const beginScale = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!activeArtwork) return;
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const originalScale = activeArtwork.scale;
    const move = (moveEvent: PointerEvent) => {
      onArtworkChange(activeArtwork.id, { scale: clamp(originalScale + (moveEvent.clientY - startY) / 120, 0.18, 2.2) });
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  };

  return (
    <div className={`viewport ${transparentBackground ? 'is-transparent' : ''}`} ref={mountRef} aria-label="Interactive 3D garment preview">
      {status && <div className="viewport-status"><span className="spinner" />{status}</div>}
      {error && <div className="viewport-error">{error}</div>}
      {activeArtwork && activeArtwork.side === viewSide && !autoSpin && (
        <div
          className="design-transform"
          onPointerDown={beginDrag}
          style={{
            left: `calc(50% + ${activeArtwork.x * 1.15}px)`,
            top: `calc(49% - ${activeArtwork.y * 1.15}px)`,
            width: `${clamp(92 * activeArtwork.scale * activeArtwork.aspect, 44, 270)}px`,
            height: `${clamp(92 * activeArtwork.scale, 44, 240)}px`,
            transform: `translate(-50%, -50%) rotate(${activeArtwork.rotation}deg)`,
          }}
          aria-label="Drag selected artwork to reposition it"
        >
          <span className="transform-handle handle-nw" />
          <button type="button" className="transform-handle handle-se" onPointerDown={beginScale} aria-label="Drag to resize artwork" />
        </div>
      )}
      <div className="orbit-hint">Drag artwork to place · Drag outside it to rotate garment</div>
    </div>
  );
}

export default function Home() {
  const [garmentColor, setGarmentColor] = useState('#171717');
  const [garmentTextureUrl, setGarmentTextureUrl] = useState('');
  const [garmentTextureName, setGarmentTextureName] = useState('');
  const [textureScale, setTextureScale] = useState(3);
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [artworkMessage, setArtworkMessage] = useState('');
  const [activeArtworkId, setActiveArtworkId] = useState<string | null>(null);
  const [viewSide, setViewSide] = useState<GarmentSide>('front');
  const [backdropColor, setBackdropColor] = useState('#ebe8e1');
  const [backdropImageUrl, setBackdropImageUrl] = useState('');
  const [backdropImageName, setBackdropImageName] = useState('');
  const [transparentBackground, setTransparentBackground] = useState(false);
  const [autoSpin, setAutoSpin] = useState(false);
  const [lightIntensity, setLightIntensity] = useState(4.4);
  const [saveStatus, setSaveStatus] = useState('New mockup');
  const [isRecording, setIsRecording] = useState(false);
  const viewportApiRef = useRef<ViewportApi | null>(null);
  const artworkInputRef = useRef<HTMLInputElement>(null);
  const textureInputRef = useRef<HTMLInputElement>(null);
  const backdropInputRef = useRef<HTMLInputElement>(null);

  const activeArtwork = artworks.find((artwork) => artwork.id === activeArtworkId) ?? null;

  const updateArtwork = (id: string, update: Partial<Artwork>) => {
    setArtworks((current) => current.map((artwork) => artwork.id === id ? { ...artwork, ...update } : artwork));
    setSaveStatus('Unsaved changes');
  };

  const addArtworkFiles = (files: FileList | null) => {
    if (!files) return;
    setArtworkMessage('');
    const available = Math.max(0, 8 - artworks.length);
    if (files.length > available) setArtworkMessage('You can add up to eight prints.');
    Array.from(files).slice(0, available).forEach((file) => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        setArtworkMessage('Choose a PNG, JPG, or WebP image.');
        return;
      }
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        const id = crypto.randomUUID();
        const artwork: Artwork = {
          id,
          name: file.name,
          url,
          side: viewSide,
          x: 0,
          y: 0,
          scale: 0.72,
          rotation: 0,
          opacity: 1,
          tint: '#ffffff',
          colorize: false,
          aspect: image.naturalWidth / Math.max(image.naturalHeight, 1),
        };
        setArtworks((current) => [...current, artwork].slice(0, 8));
        setActiveArtworkId(id);
        setAutoSpin(false);
        setSaveStatus('Unsaved changes');
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        setArtworkMessage('This image could not be opened. Try another file.');
      };
      image.src = url;
    });
    if (artworkInputRef.current) artworkInputRef.current.value = '';
  };

  const removeArtwork = (id: string) => {
    setArtworks((current) => {
      const removed = current.find((artwork) => artwork.id === id);
      if (removed) URL.revokeObjectURL(removed.url);
      return current.filter((artwork) => artwork.id !== id);
    });
    if (activeArtworkId === id) setActiveArtworkId(null);
    setSaveStatus('Unsaved changes');
  };

  const handleTextureFile = (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    if (garmentTextureUrl) URL.revokeObjectURL(garmentTextureUrl);
    setGarmentTextureUrl(URL.createObjectURL(file));
    setGarmentTextureName(file.name);
    setSaveStatus('Unsaved changes');
  };

  const handleBackdropFile = (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    if (backdropImageUrl) URL.revokeObjectURL(backdropImageUrl);
    setBackdropImageUrl(URL.createObjectURL(file));
    setBackdropImageName(file.name);
    setTransparentBackground(false);
    setSaveStatus('Unsaved changes');
  };

  const savePreset = () => {
    localStorage.setItem('3d-ghost-model-studio-preset', JSON.stringify({
      garmentColor,
      textureScale,
      backdropColor,
      transparentBackground,
      lightIntensity,
      placements: artworks.map(({ id, name, side, x, y, scale, rotation, opacity, tint, colorize, aspect }) => ({ id, name, side, x, y, scale, rotation, opacity, tint, colorize, aspect })),
    }));
    setSaveStatus('Preset saved');
  };

  const resetStudio = () => {
    artworks.forEach((artwork) => URL.revokeObjectURL(artwork.url));
    if (garmentTextureUrl) URL.revokeObjectURL(garmentTextureUrl);
    if (backdropImageUrl) URL.revokeObjectURL(backdropImageUrl);
    setGarmentColor('#171717');
    setGarmentTextureUrl('');
    setGarmentTextureName('');
    setTextureScale(3);
    setArtworks([]);
    setActiveArtworkId(null);
    setViewSide('front');
    setBackdropColor('#ebe8e1');
    setBackdropImageUrl('');
    setBackdropImageName('');
    setTransparentBackground(false);
    setAutoSpin(false);
    setLightIntensity(4.4);
    setArtworkMessage('');
    setSaveStatus('Reset complete');
    viewportApiRef.current?.resetCamera();
  };

  const exportRotation = async () => {
    if (isRecording || !viewportApiRef.current) return;
    setIsRecording(true);
    setAutoSpin(false);
    setSaveStatus('Recording 360° video');
    try {
      await viewportApiRef.current.recordRotation(`3D-Ghost-Model-Studio-Classic-Tee-360-Rotation.webm`);
      setSaveStatus('360° video exported');
    } catch (reason) {
      console.error(reason);
      setSaveStatus(reason instanceof Error ? reason.message : 'Video export failed');
    } finally {
      setIsRecording(false);
    }
  };

  return (
    <main className="studio-shell">
      <input ref={artworkInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => addArtworkFiles(event.target.files)} />
      <input ref={textureInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleTextureFile(event.target.files?.[0])} />
      <input ref={backdropInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => handleBackdropFile(event.target.files?.[0])} />

      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <span>3D Ghost Model Studio</span>
        </div>
        <div className="top-actions">
          <button className="status-button" type="button" onClick={savePreset}>{saveStatus}</button>
          <button className="button button-ghost" type="button" onClick={resetStudio}>Start over</button>
          <button className="button button-video" type="button" onClick={() => void exportRotation()} disabled={isRecording}>{isRecording ? 'Recording 360°…' : 'Export 360° Video'}</button>
          <button className="button button-dark" type="button" onClick={() => viewportApiRef.current?.exportPng(`3D-Ghost-Model-Studio-Classic-Tee-DTF-Mockup.png`)}>Export PNG</button>
        </div>
      </header>

      <div className="studio-grid">
        <aside className="control-panel">
          <div className="panel-heading">
            <p className="eyebrow">Garment generator</p>
            <h1>Build your garment</h1>
            <p>Preview fabric colors and prints on the Classic Tee, then export your mockup.</p>
          </div>

          <section className="control-section">
            <div className="section-title"><span>01</span><h2>Garment model</h2></div>
            <div className="model-option is-active">
              <span className="garment-glyph" aria-hidden="true">3D</span>
              <span><strong>Classic Tee</strong><small>Sculpted short sleeve</small></span>
              <span className="radio-dot" aria-hidden="true" />
            </div>
          </section>

          <section className="control-section">
            <div className="section-title"><span>02</span><h2>Fabric</h2></div>
            <label className="field-label">Garment color</label>
            <div className="swatches">
              {GARMENT_SWATCHES.map((swatch) => (
                <button type="button" key={swatch} className={`swatch ${garmentColor === swatch ? 'is-active' : ''}`} style={{ '--swatch': swatch } as React.CSSProperties} onClick={() => { setGarmentColor(swatch); setSaveStatus('Unsaved changes'); }} aria-label={`Set garment color to ${swatch}`} />
              ))}
              <label className="custom-color" title="Choose a custom garment color">
                <input type="color" value={garmentColor} onChange={(event) => setGarmentColor(event.target.value)} />
                <span>+</span>
              </label>
            </div>
            <div className="file-row">
              <div><strong>Surface texture</strong><small>{garmentTextureName || 'Use original material'}</small></div>
              <button type="button" onClick={() => textureInputRef.current?.click()}>{garmentTextureUrl ? 'Replace' : 'Upload'}</button>
            </div>
            {garmentTextureUrl && (
              <>
                <label className="range-row"><span>Texture repeat</span><output>{textureScale.toFixed(1)}×</output><input type="range" min="1" max="10" step="0.5" value={textureScale} onChange={(event) => setTextureScale(Number(event.target.value))} /></label>
                <button className="text-action danger" type="button" onClick={() => { URL.revokeObjectURL(garmentTextureUrl); setGarmentTextureUrl(''); setGarmentTextureName(''); }}>Remove custom texture</button>
              </>
            )}
          </section>

          <section className="control-section">
            <div className="section-title"><span>03</span><h2>DTF artwork</h2><span className="section-count">{artworks.length}/8</span></div>
            <button type="button" className="upload-placeholder" onClick={() => artworkInputRef.current?.click()}>
              <span>＋</span><strong>Add one or more prints</strong><small>Transparent PNG recommended · JPG and WebP supported</small>
            </button>
            {artworkMessage && <p className="artwork-error" role="alert">{artworkMessage}</p>}
            {artworks.length > 0 && (
              <div className="artwork-list">
                {artworks.map((artwork) => (
                  <button type="button" key={artwork.id} className={`artwork-row ${activeArtworkId === artwork.id ? 'is-active' : ''}`} onClick={() => { setActiveArtworkId(artwork.id); setViewSide(artwork.side); setAutoSpin(false); }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={artwork.url} alt="" />
                    <span><strong>{artwork.name}</strong><small>{artwork.side} print</small></span>
                    <span className="remove-print" role="button" aria-label={`Remove ${artwork.name}`} onClick={(event) => { event.stopPropagation(); removeArtwork(artwork.id); }}>×</span>
                  </button>
                ))}
              </div>
            )}

            {activeArtwork && (
              <div className="placement-card">
                <div className="segmented">
                  {(['front', 'back'] as GarmentSide[]).map((side) => <button key={side} type="button" className={activeArtwork.side === side ? 'is-active' : ''} onClick={() => { updateArtwork(activeArtwork.id, { side }); setViewSide(side); }}>{side}</button>)}
                </div>
                <p className="microcopy">Drag the outlined print in the preview, or fine-tune it here.</p>
                <div className="print-swatches" aria-label="Quick print colors">
                  {ARTWORK_SWATCHES.map((swatch) => (
                    <button
                      type="button"
                      key={swatch}
                      className={`print-swatch ${activeArtwork.colorize && activeArtwork.tint === swatch ? 'is-active' : ''}`}
                      style={{ '--swatch': swatch } as React.CSSProperties}
                      onClick={() => updateArtwork(activeArtwork.id, { tint: swatch, colorize: true })}
                      aria-label={`Set print color to ${swatch}`}
                      title={swatch.toUpperCase()}
                    />
                  ))}
                </div>
                <div className="artwork-color-row">
                  <label><span>Print color</span><input type="color" value={activeArtwork.tint} onChange={(event) => updateArtwork(activeArtwork.id, { tint: event.target.value, colorize: true })} /></label>
                  <output>{activeArtwork.colorize ? activeArtwork.tint.toUpperCase() : 'Original'}</output>
                  <button type="button" onClick={() => updateArtwork(activeArtwork.id, { tint: '#ffffff', colorize: false })}>Original</button>
                </div>
                <label className="range-row"><span>Horizontal</span><output>{Math.round(activeArtwork.x)}</output><input type="range" min="-100" max="100" value={activeArtwork.x} onChange={(event) => updateArtwork(activeArtwork.id, { x: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Vertical</span><output>{Math.round(activeArtwork.y)}</output><input type="range" min="-100" max="100" value={activeArtwork.y} onChange={(event) => updateArtwork(activeArtwork.id, { y: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Scale</span><output>{activeArtwork.scale.toFixed(2)}×</output><input type="range" min="0.18" max="2.2" step="0.02" value={activeArtwork.scale} onChange={(event) => updateArtwork(activeArtwork.id, { scale: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Rotation</span><output>{Math.round(activeArtwork.rotation)}°</output><input type="range" min="-180" max="180" value={activeArtwork.rotation} onChange={(event) => updateArtwork(activeArtwork.id, { rotation: Number(event.target.value) })} /></label>
                <label className="range-row"><span>Opacity</span><output>{Math.round(activeArtwork.opacity * 100)}%</output><input type="range" min="0.2" max="1" step="0.01" value={activeArtwork.opacity} onChange={(event) => updateArtwork(activeArtwork.id, { opacity: Number(event.target.value) })} /></label>
              </div>
            )}
          </section>

          <section className="control-section no-border">
            <div className="section-title"><span>04</span><h2>Scene</h2></div>
            <label className="field-label">Backdrop color</label>
            <div className="swatches compact">
              <button type="button" className={`swatch swatch-transparent ${transparentBackground ? 'is-active' : ''}`} onClick={() => { setTransparentBackground(true); setBackdropImageUrl(''); setBackdropImageName(''); setSaveStatus('Transparent PNG ready'); }} aria-label="Use no background for transparent PNG export" title="No background" />
              {BACKDROP_SWATCHES.map((swatch) => <button type="button" key={swatch} className={`swatch ${backdropColor === swatch && !backdropImageUrl && !transparentBackground ? 'is-active' : ''}`} style={{ '--swatch': swatch } as React.CSSProperties} onClick={() => { setBackdropColor(swatch); setBackdropImageUrl(''); setBackdropImageName(''); setTransparentBackground(false); }} aria-label={`Set background to ${swatch}`} />)}
              <label className="custom-color"><input type="color" value={backdropColor} onChange={(event) => { setBackdropColor(event.target.value); setBackdropImageUrl(''); setTransparentBackground(false); }} /><span>+</span></label>
            </div>
            <p className="microcopy">Choose the checkerboard option to export only the model as a transparent PNG.</p>
            <div className="file-row">
              <div><strong>Backdrop image</strong><small>{backdropImageName || 'Optional JPG or PNG'}</small></div>
              <button type="button" onClick={() => backdropInputRef.current?.click()}>{backdropImageUrl ? 'Replace' : 'Upload'}</button>
            </div>
            <label className="range-row"><span>Studio light</span><output>{lightIntensity.toFixed(1)}</output><input type="range" min="1" max="8" step="0.1" value={lightIntensity} onChange={(event) => setLightIntensity(Number(event.target.value))} /></label>
          </section>
        </aside>

        <section className="stage-panel">
          <div className="stage-topline">
            <div><span className="live-dot" /> LIVE PREVIEW</div>
            <div className="stage-actions">
              <button type="button" className={autoSpin ? 'is-active' : ''} onClick={() => setAutoSpin((current) => !current)}>↻ 360° spin</button>
              <div className="view-toggle" aria-label="Garment view">
                {(['front', 'back'] as GarmentSide[]).map((side) => <button key={side} className={viewSide === side && !autoSpin ? 'is-active' : ''} type="button" onClick={() => { setViewSide(side); setAutoSpin(false); }}>{side}</button>)}
              </div>
            </div>
          </div>
          <GarmentViewport
            garmentColor={garmentColor}
            garmentTextureUrl={garmentTextureUrl}
            textureScale={textureScale}
            artworks={artworks}
            activeArtworkId={activeArtworkId}
            viewSide={viewSide}
            backdropColor={backdropColor}
            backdropImageUrl={backdropImageUrl}
            transparentBackground={transparentBackground}
            autoSpin={autoSpin}
            lightIntensity={lightIntensity}
            onArtworkChange={updateArtwork}
            apiRef={viewportApiRef}
          />
          <div className="stage-footer">
            <span>Classic Tee</span><span>{viewSide} view</span><span>{artworks.length} print{artworks.length === 1 ? '' : 's'}</span><span>Three.js · local files only</span>
          </div>
        </section>
      </div>
    </main>
  );
}
