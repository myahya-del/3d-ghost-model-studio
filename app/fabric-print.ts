import {
  DepthTexture, DoubleSide, Matrix4, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, OrthographicCamera,
  UnsignedIntType, Vector3, Vector4, WebGLRenderTarget,
  type Box3, type Material, type Object3D, type Scene, type Texture, type WebGLRenderer,
} from 'three';

export const PRINT_FABRIC_LAYER = 2;
const DEPTH_SIZE = 768;

export function createPrintUniforms() {
  return {
    printCenter: { value: new Vector3() },
    printPlacement: { value: new Vector3() },
    printRotation: { value: 0 },
    printMirror: { value: 1 },
    printRepeat: { value: 1 },
    printClip: { value: new Vector4() },
    printDepth: { value: null as DepthTexture | null },
    printDepthMatrix: { value: new Matrix4() },
    printReliefScale: {value:0},
    printLift: {value:0},
    printBaseLift: {value:0},
  };
}

export type PrintUniforms = ReturnType<typeof createPrintUniforms>;

type DepthView = { target: WebGLRenderTarget; matrix: Matrix4; dirty: boolean };

export class FabricPrintDepth {
  private readonly views = new Map<number, DepthView>();
  private readonly camera = new OrthographicCamera();
  private readonly depthMaterial = new MeshDepthMaterial({ side: DoubleSide });
  private readonly center = new Vector3();
  private bounds?: Box3;

  constructor() {
    this.camera.layers.set(PRINT_FABRIC_LAYER);
  }

  invalidate() {
    for (const view of this.views.values()) view.dirty = true;
  }

  update(prints: ReadonlyMap<string, PrintUniforms>, bounds: Box3, model: Object3D,
    scene: Scene, renderer: WebGLRenderer) {
    if (this.bounds !== bounds) {
      this.bounds = bounds;
      bounds.getCenter(this.center);
      this.invalidate();
    }
    const angles = new Set([...prints.values()].map(print => print.printPlacement.value.x));
    const available: DepthView[] = [];
    for (const [angle, view] of this.views) {
      if (angles.has(angle)) continue;
      available.push(view);
      this.views.delete(angle);
    }
    for (const angle of angles) {
      if (this.views.has(angle)) continue;
      const view = available.pop() ?? {
        target: new WebGLRenderTarget(DEPTH_SIZE, DEPTH_SIZE, {
          depthTexture: new DepthTexture(DEPTH_SIZE, DEPTH_SIZE, UnsignedIntType),
        }),
        matrix: new Matrix4(), dirty: true,
      };
      view.dirty = true;
      this.views.set(angle, view);
    }
    for (const view of available) view.target.dispose();

    if ([...this.views.values()].some(view => view.dirty)) this.renderDepth(model, scene, renderer);
    for (const print of prints.values()) {
      const view = this.views.get(print.printPlacement.value.x)!;
      print.printDepth.value = view.target.depthTexture;
      print.printDepthMatrix.value.copy(view.matrix);
    }
  }

  private renderDepth(model: Object3D, scene: Scene, renderer: WebGLRenderer) {
    const bounds = this.bounds!;
    const extent = bounds.min.distanceTo(bounds.max) / 2 + .025;
    const camera = this.camera;
    camera.left = camera.bottom = -extent;
    camera.right = camera.top = extent;
    camera.near = .001;
    camera.far = extent * 4;
    camera.updateProjectionMatrix();
    const focus = model.localToWorld(this.center.clone());
    const previousTarget = renderer.getRenderTarget();
    const previousOverride = scene.overrideMaterial;
    const previousBackground = scene.background;
    const shadows = renderer.shadowMap.enabled;
    try {
      renderer.shadowMap.enabled = false;
      scene.overrideMaterial = this.depthMaterial;
      scene.background = null;
      for (const [angle, view] of this.views) {
        if (!view.dirty) continue;
        camera.position.copy(this.center).add(new Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(extent * 2));
        model.localToWorld(camera.position);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        view.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(model.matrixWorld);
        renderer.setRenderTarget(view.target);
        renderer.clear();
        renderer.render(scene, camera);
        view.dirty = false;
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
      scene.overrideMaterial = previousOverride;
      scene.background = previousBackground;
      renderer.shadowMap.enabled = shadows;
    }
  }

  dispose() {
    for (const view of this.views.values()) view.target.dispose();
    this.views.clear();
    this.depthMaterial.dispose();
  }
}

export function makePrintMaterial(texture: Texture, surface: Material, placement: PrintUniforms,
  toGarment: Matrix4, opacity: number, embroidery?:{relief:Texture|null;layer:'all'|'flat'|'raised'}) {
  const settings = {
    map: texture, opacity, transparent: true, alphaTest: .015, depthWrite: false,
    side: surface.side,
    polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2,
  };
  const material = embroidery?new MeshStandardMaterial({...settings,roughness:.46,metalness:.04}):
    new MeshBasicMaterial({...settings,toneMapped:false});
  const relief=embroidery?.relief;
  const layer=embroidery?.layer??'all';
  if(relief)material.userData.reliefTexture=relief;
  material.customProgramCacheKey=()=>relief?`threadlab-relief-${layer}`:embroidery?'threadlab-thread':'threadlab-print';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, placement, { printToGarment: { value: toGarment } });
    if(relief)shader.uniforms.threadProfile={value:relief};
    shader.vertexShader = 'varying vec3 fabricPoint; uniform mat4 printToGarment; uniform float printLift, printBaseLift;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec3 printBase = transformed;
      ${embroidery?`vec3 strandNormal = normalize(objectNormal);
        float garmentScale = max(length(mat3(printToGarment) * strandNormal), .00001);
        transformed += strandNormal * (${layer==='flat'?'printBaseLift':'printLift'} / garmentScale);`:''}
      #include <project_vertex>
      vec4 printVertex = vec4(printBase, 1.0);
      #ifdef USE_BATCHING
        printVertex = batchingMatrix * printVertex;
      #endif
      #ifdef USE_INSTANCING
        printVertex = instanceMatrix * printVertex;
      #endif
      fabricPoint = (printToGarment * printVertex).xyz;
    `);
    shader.fragmentShader = `
      varying vec3 fabricPoint;
      uniform vec3 printCenter, printPlacement;
      uniform float printRotation, printMirror, printRepeat;
      uniform vec4 printClip;
      uniform sampler2D printDepth;
      uniform mat4 printDepthMatrix;
      ${relief?'uniform sampler2D threadProfile; uniform float printReliefScale;':''}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      if (fabricPoint.x < printClip.x || fabricPoint.x > printClip.y ||
          fabricPoint.y < printClip.z || fabricPoint.y > printClip.w) discard;
      vec3 relative = fabricPoint - printCenter;
      vec2 across = vec2(cos(printPlacement.x), -sin(printPlacement.x));
      vec2 p = vec2(dot(relative.xz, across), relative.y);
      float c = cos(printRotation), s = sin(printRotation);
      vec2 uv = (mat2(c, -s, s, c) * p) / printPlacement.yz + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

      // Project onto the first fabric surface along the print direction.
      // Neighboring depth samples accommodate sloping folds at subpixel edges.
      vec3 surface = (printDepthMatrix * vec4(fabricPoint, 1.0)).xyz * 0.5 + 0.5;
      float pixel = 0.5 / ${DEPTH_SIZE.toFixed(1)};
      float nearest = max(
        max(texture2D(printDepth, surface.xy + vec2(-pixel, -pixel)).r,
            texture2D(printDepth, surface.xy + vec2(-pixel,  pixel)).r),
        max(texture2D(printDepth, surface.xy + vec2( pixel, -pixel)).r,
            texture2D(printDepth, surface.xy + vec2( pixel,  pixel)).r));
      if (surface.z > nearest + 0.00065) discard;
      uv.x = (uv.x - 0.5) * printMirror + 0.5;
      if (printRepeat > 1.0) uv = fract(uv * printRepeat);
      diffuseColor *= texture2D(map, uv);
      ${relief?`vec2 threadSurface = texture2D(threadProfile, uv).rg;
        ${layer==='flat'?'if (threadSurface.g > .42) discard;':layer==='raised'?'if (threadSurface.g <= .42) discard;':''}
        float threadHeight = threadSurface.r * printReliefScale;`:''}
    `);
    if(relief)shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 threadDx = dFdx(-vViewPosition), threadDy = dFdy(-vViewPosition);
      vec3 threadRx = cross(threadDy, normal), threadRy = cross(normal, threadDx);
      float threadDet = dot(threadDx, threadRx) * faceDirection;
      vec3 threadSlope = sign(threadDet) * (threadRx * dFdx(threadHeight) + threadRy * dFdy(threadHeight));
      normal = normalize(max(abs(threadDet), 1e-9) * normal - threadSlope);
    `);
    if(embroidery)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      reflectedLight.directDiffuse *= .51;
      reflectedLight.indirectDiffuse *= .58;
      reflectedLight.directSpecular *= .38;
      reflectedLight.indirectSpecular *= .48;
    `);
  };
  return material;
}
