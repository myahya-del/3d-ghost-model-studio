'use client';
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {createLiveTopstitches, createTopstitches} from './draft-topstitch';
import {DraftCloth,isJacketDraft,type DraftProject} from './pattern-engine';
import {loadBodyCollider,type BodyCollider} from './body-collider';
import {createFittingBody} from './fitting-body';
import {DRAPE_STEPS,disposeDraftMeshes as dispose,makeDraftGarment,makeDraftSurface,serializeDraftGarment} from './draft-garment-mesh';
import {updateClearanceColors} from './draft-clearance';
export type DraftPreviewHandle={exportGlb:()=>Promise<Blob>;snapshot:()=>Promise<Blob>;bodyReference:()=>{url:string;width:number};
  simulate:(running:boolean)=>void;reset:()=>void;arrange:(visible:boolean)=>void;view:(side:DraftView)=>void};
function closures(cloth:DraftCloth){const d=cloth.draft,group=new THREE.Group();group.name='Closures';if(!isJacketDraft(d.style)||d.closure==='none')return group;const panel=cloth.panels.find(p=>p.piece.id==='front-left'),ids=panel?.boundary[3];if(!ids)return group;const material=new THREE.MeshStandardMaterial({color:'#a8a8a0',metalness:.75,roughness:.35});material.name='Threadlab_Hardware';
  const at=(t:number)=>{const f=t*(ids.length-1),i=Math.floor(f),j=Math.min(ids.length-1,i+1),a=new THREE.Vector3(...cloth.positions.slice(ids[i]*3,ids[i]*3+3) as [number,number,number]),b=new THREE.Vector3(...cloth.positions.slice(ids[j]*3,ids[j]*3+3) as [number,number,number]);return a.lerp(b,f-i).add(new THREE.Vector3(0,0,.008));};
  const count=d.closure==='buttons'?6:90;for(let i=0;i<count;i++){const t=.04+i/(count-1)*.92;if(t<d.opening)continue;const m=new THREE.Mesh(d.closure==='buttons'?new THREE.CylinderGeometry(.007,.007,.003,12):new THREE.BoxGeometry(.008,.003,.003),material);m.position.copy(at(t));if(d.closure==='buttons')m.rotation.x=Math.PI/2;group.add(m);}
  if(d.closure==='zip'){const pull=new THREE.Mesh(new THREE.BoxGeometry(.012,.027,.004),material);pull.position.copy(at(Math.min(.98,d.opening+.015)));group.add(pull);}return group;
}
function frayedEdges(cloth: DraftCloth) {
  const fringe = new THREE.Group();
  fringe.name = 'Frayed trim';
  const amount = cloth.draft.style === 'Crewneck' ? cloth.draft.distress ?? 0 : 0;
  if (amount < .04) return fringe;
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(cloth.draft.color).multiplyScalar(.72), roughness: .95 });
  material.name = 'Threadlab_Stitches';
  const vertex = (id: number) => new THREE.Vector3().fromArray(cloth.positions, id * 3);
  for (const panel of cloth.panels) {
    if (!/-(cuff|hem)$/.test(panel.piece.id)) continue;
    const edge = panel.boundary[2], top = panel.boundary[0];
    const step = Math.max(1, Math.round(3 - amount * 2));
    for (let i = 1; i + 1 < edge.length; i += step) {
      const a = vertex(edge[i]), b = vertex(edge[i + 1]).lerp(a, .35);
      const mid = a.clone().lerp(b, .5);
      const out = mid.clone().sub(vertex(top[Math.round((1 - i / (edge.length - 1)) * (top.length - 1))])).normalize();
      const droop = amount * (.009 + .014 * (.5 + .5 * Math.sin(i * 6.7)));
      mid.addScaledVector(out, droop);
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      fringe.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 6, .00055 + amount * .00015, 4, false), material));
    }
  }
  return fringe;
}
export type DraftView = 'front' | 'back' | 'side';

export default function DraftPreview({ project, ref, onStatus, wireframe = false, fitMap = false, arranging = false, onPanelMove }: {
  project: DraftProject; ref?: Ref<DraftPreviewHandle>; onStatus: (text: string) => void;
  wireframe?: boolean; fitMap?: boolean; arranging?: boolean;
  onPanelMove?: (id:string, delta?:[number,number,number])=>void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<DraftPreviewHandle | null>(null);
  const status = useRef(onStatus);
  const panelMove = useRef(onPanelMove);
  const currentProject = useRef(project);
  const appearance = useRef<((d: DraftProject) => void) | null>(null);
  const updateDisplay = useRef<(() => void) | null>(null);
  const displayMode = useRef({ wireframe, fitMap, arranging });
  const [collider, setCollider] = useState<BodyCollider | null>(null);
  const structure = JSON.stringify({ ...project, color: undefined, stitch: undefined, avatar: undefined,
    topstitch: undefined, topstitchEdges: undefined, reference: undefined,
    pieces: project.pieces.map(piece => ({ ...piece, layout: undefined, name: piece.id })),
  });
  const [activeStructure, setActiveStructure] = useState(structure);

  useEffect(() => { status.current = onStatus; }, [onStatus]);
  useEffect(() => { panelMove.current = onPanelMove; }, [onPanelMove]);
  useEffect(() => { currentProject.current = project; }, [project]);
  useEffect(() => {
    displayMode.current = { wireframe, fitMap, arranging };
    updateDisplay.current?.();
  }, [wireframe, fitMap, arranging]);
  useEffect(() => {
    const timer = window.setTimeout(() => setActiveStructure(structure), 130);
    return () => window.clearTimeout(timer);
  }, [structure]);
  useEffect(() => {
    let active = true;
    status.current(`Loading the ${project.base} fitting body…`);
    loadBodyCollider(project.base).then(value => { if (active) setCollider(value); })
      .catch(error => { if (active) status.current(error instanceof Error ? error.message : 'Fitting body unavailable'); });
    return () => { active = false; };
  }, [project.base]);

  const requirePreview = () => {
    if (!api.current || structure !== activeStructure) throw Error('Wait for the updated 3D draft.');
    return api.current;
  };
  useImperativeHandle(ref, () => ({
    exportGlb: () => requirePreview().exportGlb(),
    snapshot: () => requirePreview().snapshot(),
    bodyReference: () => requirePreview().bodyReference(),
    simulate: running => {
      if (!api.current || structure !== activeStructure) {
        status.current('Wait for the updated 3D draft.');
        return;
      }
      api.current.simulate(running);
    },
    reset: () => api.current?.reset(),
    arrange: visible => api.current?.arrange(visible),
    view: view => api.current?.view(view),
  }));

  useEffect(() => {
    if (!host.current || !collider || collider.metadata.gender !== project.base) return;
    const pattern = JSON.parse(activeStructure) as DraftProject;
    if (pattern.base !== collider.metadata.gender) return;
    const element = host.current;
    const input = { ...currentProject.current, pieces: pattern.pieces, seams: pattern.seams };
    let cloth: DraftCloth;
    try { cloth = new DraftCloth(input, collider); }
    catch (error) {
      status.current(error instanceof Error ? error.message : 'The pattern could not be assembled.');
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); }
    catch {
      status.current('The fitting preview requires WebGL 2. Enable hardware acceleration and reload.');
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.13;
    element.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9e6df');
    const camera = new THREE.PerspectiveCamera(34, 1, .025, 20);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.minDistance = .65;
    orbit.maxDistance = 6;
    const height = collider.metadata.targetHeight;
    const targetY = pattern.style === 'Wide-leg pants' ? height * .315 :
      pattern.style === 'Straight skirt' ? height * .49 : height * .766;
    const setView = (view: DraftView) => {
      const d = camera.aspect < .85 ? 2.52 : 2.25;
      orbit.target.set(0, targetY, -.039);
      camera.position.set(view === 'side' ? d : 0, targetY + .045, view === 'side' ? -.039 : view === 'back' ? -d : d);
      orbit.update();
    };
    setView('front');

    scene.add(new THREE.HemisphereLight('#fffaf1', '#a5abb7', 2.05));
    const key = new THREE.DirectionalLight('#fffdf7', 2.45);
    key.position.set(2.2, 3.9, 3.7);
    const fill = new THREE.DirectionalLight('#dbe5ff', 1.32);
    fill.position.set(-3, 2.7, -2.6);
    scene.add(key, fill);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.24, 64),
      new THREE.MeshStandardMaterial({ color: '#d9d6cf', roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const bodyLabel = pattern.base === 'female' ? 'Female' : 'Male';
    const arrangeText = 'Drag panels or blue markers to position them. Drag empty space to rotate.';
    let form: THREE.Object3D | null = null, running = false, disposed = false, visible = false;
    let attempted = 0, raf = 0, lastStatus = '';
    const announce = (text: string) => {
      if (text === lastStatus) return;
      lastStatus = text;
      status.current(text);
    };
    const readyText = () => cloth.ready
      ? `${bodyLabel} fitting body · ${cloth.panels.length} panels · ${cloth.draft.seams.length} sewn edge pairs`
      : 'These panels could not clear the fitting body. Adjust the panel shape, placement, or seam pairing.';
    createFittingBody(pattern.base, '#d5d1c9', height).then(loaded => {
      if (disposed) { dispose(loaded); return; }
      form = loaded;
      form.visible = cloth.draft.avatar;
      scene.add(form);
      announce(displayMode.current.arranging ? arrangeText : readyText());
    }).catch(() => { if (!disposed) announce('The supplied fitting-body mesh could not be loaded.'); });

    const garment = makeDraftGarment(pattern);
    garment.visible = cloth.ready && !displayMode.current.arranging;
    scene.add(garment);
    const fabric = makeDraftSurface(cloth,displayMode.current.wireframe);
    const material = fabric.material;
    const shell: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = fabric;
    const fitMaterial = new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide, toneMapped: false});
    let originalColors = shell.geometry.getAttribute('color');
    let clearanceColors: THREE.BufferAttribute | undefined;
    let exporting = false;
    const updateSurface = (forceFabric = false) => {
      const contact = cloth.contact;
      const fitting = displayMode.current.fitMap && !forceFabric && !exporting && !!contact;
      const nextMaterial = fitting ? fitMaterial : material;
      if (fitting) clearanceColors = updateClearanceColors(shell.geometry, contact, clearanceColors);
      const colors = fitting ? clearanceColors! : originalColors;
      if (shell.geometry.getAttribute('color') !== colors) shell.geometry.setAttribute('color', colors);
      const nextWireframe = !forceFabric && !exporting && displayMode.current.wireframe;
      if (nextMaterial.wireframe !== nextWireframe) {
        nextMaterial.wireframe = nextWireframe;
        nextMaterial.needsUpdate = true;
      }
      shell.material = nextMaterial;
    };
    updateDisplay.current = updateSurface;
    updateSurface();
    garment.add(shell);

    const arrangement = new THREE.Group();
    arrangement.visible = displayMode.current.arranging;
    const marker = new THREE.MeshBasicMaterial({ color: '#1689be', depthTest: false });
    const dot = new THREE.SphereGeometry(.017, 10, 8);
    const panelColors = ['#b4c9d0', '#e2c89f', '#afbca0', '#bba8bc'];
    for (const [index, panel] of cloth.panels.entries()) {
      const point = new THREE.Vector3();
      for (let i = 0; i < panel.count; i++) {
        point.x += cloth.positions[(panel.start + i) * 3];
        point.y += cloth.positions[(panel.start + i) * 3 + 1];
        point.z += cloth.positions[(panel.start + i) * 3 + 2];
      }
      point.multiplyScalar(1 / panel.count);
      const placement = panel.piece.placement;
      const side = placement.startsWith('left') ? -1 : placement.startsWith('right') ? 1 : 0;
      const offset = new THREE.Vector3(side * .115, placement.endsWith('hood') ? .066 : 0,
        placement === 'back' || placement.startsWith('back-') ? -.115 : .115 + (panel.piece.attachTo ? .04 : 0));
      const previewPanel = new THREE.Mesh(cloth.geometry(panel), new THREE.MeshStandardMaterial({
        color: panelColors[index % panelColors.length], side: THREE.DoubleSide, roughness: .94,
      }));
      previewPanel.position.copy(offset);
      previewPanel.name = panel.piece.name;
      const mesh = new THREE.Mesh(dot, marker);
      mesh.position.copy(point.add(offset));
      mesh.name = panel.piece.name;
      mesh.renderOrder = 20;
      const pair = new THREE.Group();
      pair.userData.panelId = panel.piece.id;
      pair.add(previewPanel, mesh);
      arrangement.add(pair);
    }
    scene.add(arrangement);
    const canvas = renderer.domElement;
    const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
    let moving: {id:string;group:THREE.Object3D;pointerId:number;start:THREE.Vector3;plane:THREE.Plane} | null = null;
    const aim = (event:PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - box.left) / box.width - 1, 1 - 2 * (event.clientY - box.top) / box.height);
      ray.setFromCamera(pointer, camera);
    };
    const pickPanel = (event:PointerEvent) => {
      if (!arrangement.visible || !panelMove.current || event.button !== 0 || moving) return;
      aim(event);
      const hit = ray.intersectObjects(arrangement.children, true)[0];
      const group = hit?.object.parent, id = group?.userData.panelId;
      if (!group || typeof id !== 'string') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point);
      moving = { id, group, pointerId: event.pointerId, start: hit.point, plane };
      orbit.enabled = false;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const dragPanel = (event:PointerEvent) => {
      if (!moving || event.pointerId !== moving.pointerId) return;
      aim(event);
      const point = ray.ray.intersectPlane(moving.plane, new THREE.Vector3());
      if (point) moving.group.position.copy(point.sub(moving.start)).clampScalar(-.35, .35);
    };
    const dropPanel = (event:PointerEvent) => {
      if (!moving || event.pointerId !== moving.pointerId) return;
      const { id, group } = moving;
      const delta = group.position.lengthSq() >= 1e-6 ? group.position.toArray() : undefined;
      if (event.type === 'pointercancel') group.position.set(0, 0, 0);
      else panelMove.current?.(id, delta);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      moving = null;
      orbit.enabled = true;
      canvas.style.cursor = '';
    };
    canvas.addEventListener('pointerdown', pickPanel, true);
    canvas.addEventListener('pointermove', dragPanel);
    canvas.addEventListener('pointerup', dropPanel);
    canvas.addEventListener('pointercancel', dropPanel);

    let solidTrim = new THREE.Group();
    garment.add(solidTrim);
    let liveTrim: ReturnType<typeof createLiveTopstitches> | null = null;
    const clearLiveTrim = () => {
      if (!liveTrim) return;
      garment.remove(liveTrim.line);
      dispose(liveTrim.line);
      liveTrim = null;
    };
    const refreshTrims = () => {
      garment.remove(solidTrim);
      dispose(solidTrim);
      solidTrim = new THREE.Group();
      if (cloth.ready) solidTrim.add(createTopstitches(cloth), closures(cloth), frayedEdges(cloth));
      garment.add(solidTrim);
    };
    const stopDrape = () => {
      running = false;
      clearLiveTrim();
      refreshTrims();
      if(displayMode.current.fitMap) updateSurface();
    };
    refreshTrims();

    const resize = () => {
      const width = element.clientWidth, height = element.clientHeight;
      visible = width > 0 && height > 0;
      if (!visible) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    const animate = () => {
      if (disposed) return;
      raf = requestAnimationFrame(animate);
      if (!visible) return;
      if (running) {
        attempted++;
        if (cloth.step()) {
          cloth.syncJoined(shell.geometry);
          liveTrim?.sync();
        }
        if (displayMode.current.fitMap && attempted % 5 === 0) updateSurface();
        if (attempted % 10 === 0) announce(`Draping on the ${bodyLabel.toLowerCase()} body · ${Math.round(attempted / DRAPE_STEPS * 100)}% · sewn edges closed`);
        if (attempted >= DRAPE_STEPS) {
          stopDrape();
          announce(cloth.rejectedSteps
            ? `Drape settled at the last clear fit · ${cloth.rejectedSteps} contact steps held back`
            : 'Drape settled · sewn edges closed · fit checked against the mannequin');
        }
      }
      orbit.update();
      renderer.render(scene, camera);
    };
    animate();
    announce(form ? readyText() : `Loading the ${pattern.base} fitting body…`);

    appearance.current = next => {
      cloth.draft = { ...cloth.draft, color: next.color, stitch: next.stitch,
        topstitch: next.topstitch, topstitchEdges: next.topstitchEdges, avatar: next.avatar };
      material.color.set(next.color);
      if (form) form.visible = next.avatar;
      if (!running) refreshTrims();
      else {
        clearLiveTrim();
        liveTrim = createLiveTopstitches(cloth);
        garment.add(liveTrim.line);
        liveTrim.sync();
      }
    };
    const requireFit = () => {
      if (!form) throw Error('Wait for the fitting body to load.');
      if (!cloth.ready || !cloth.checkPose()) throw Error('Resolve panel contact with the fitting body before exporting.');
    };
    api.current = {
      simulate(run) {
        if (!run) {
          stopDrape();
          announce(cloth.ready ? 'Drape paused · sewn edges closed' : readyText());
          return;
        }
        if (!form || !cloth.ready) { announce(form ? readyText() : 'Wait for the fitting body to load.'); return; }
        if (running) return;
        cloth.rejectedSteps = 0;
        attempted = 0;
        running = true;
        arrangement.visible = false;
        garment.visible = true;
        solidTrim.visible = false;
        liveTrim = createLiveTopstitches(cloth);
        garment.add(liveTrim.line);
        liveTrim.sync();
        announce(`Draping on the ${bodyLabel.toLowerCase()} body with closed seams and live topstitching…`);
      },
      reset() {
        stopDrape();
        cloth = new DraftCloth(cloth.draft, collider);
        const previous = shell.geometry;
        shell.geometry = cloth.joinedGeometry();
        originalColors = shell.geometry.getAttribute('color');
        previous.dispose();
        updateSurface();
        arrangement.visible = false;
        garment.visible = cloth.ready;
        refreshTrims();
        announce(cloth.ready ? `${bodyLabel} fitting arrangement reset` : readyText());
      },
      arrange(show) {
        stopDrape();
        arrangement.visible = show;
        garment.visible = !show && cloth.ready;
        announce(show ? arrangeText : readyText());
      },
      view: setView,
      bodyReference() {
        if (!form) throw Error('Wait for the fitting body to load.');
        const bounds = new THREE.Box3().setFromObject(form), center = bounds.getCenter(new THREE.Vector3());
        const width = (bounds.max.y - bounds.min.y) * 1.04, half = width / 2;
        const guideCamera = new THREE.OrthographicCamera(-half, half, half, -half, .01, 20);
        guideCamera.position.copy(center).add(new THREE.Vector3(0, 0, 4));
        guideCamera.lookAt(center);
        const objects = [form, floor, garment, arrangement], visibility = objects.map(object => object.visible);
        const background = scene.background, ratio = renderer.getPixelRatio();
        try {
          objects.forEach((object, index) => { object.visible = index === 0; });
          scene.background = null;
          renderer.setPixelRatio(1);
          renderer.setSize(900, 900, false);
          renderer.render(scene, guideCamera);
          return { url: renderer.domElement.toDataURL('image/png'), width: Math.round(width * 1000) / 10 };
        } finally {
          objects.forEach((object, index) => { object.visible = visibility[index]; });
          scene.background = background;
          renderer.setPixelRatio(ratio);
          resize();
          renderer.render(scene, camera);
        }
      },
      async exportGlb() {
        requireFit();
        stopDrape();
        arrangement.visible = false;
        garment.visible = true;
        exporting = true;
        updateSurface(true);
        try { return await serializeDraftGarment(garment); }
        finally {
          exporting = false;
          if (!disposed) updateSurface();
        }
      },
      async snapshot() {
        requireFit();
        stopDrape();
        arrangement.visible = false;
        garment.visible = true;
        const previousPixelRatio = renderer.getPixelRatio();
        try {
          renderer.setPixelRatio(1);
          renderer.setSize(4096, 4096, false);
          camera.aspect = 1;
          camera.updateProjectionMatrix();
          renderer.render(scene, camera);
          return await new Promise<Blob>((resolve, reject) => {
            renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(Error('Preview export failed.')), 'image/png');
          });
        } finally {
          renderer.setPixelRatio(previousPixelRatio);
          resize();
        }
      },
    };
    return () => {
      disposed = true;
      api.current = null;
      appearance.current = null;
      updateDisplay.current = null;
      (shell.material === material ? fitMaterial : material).dispose();
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', pickPanel, true);
      canvas.removeEventListener('pointermove', dragPanel);
      canvas.removeEventListener('pointerup', dropPanel);
      canvas.removeEventListener('pointercancel', dropPanel);
      orbit.dispose();
      dispose(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [activeStructure, collider, project.base]);
  useEffect(() => { appearance.current?.(project); }, [project, activeStructure]);

  return <div className="draft-preview" ref={host} aria-label="Interactive sewn garment preview" />;
}
