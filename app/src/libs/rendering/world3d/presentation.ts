import {
  BufferGeometry,
  type Camera,
  DepthStencilFormat,
  DepthTexture,
  DynamicDrawUsage,
  Float32BufferAttribute,
  type Group,
  HalfFloatType,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  type Scene,
  ShaderMaterial,
  UnsignedInt248Type,
  Vector2,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import type { WorldDetails } from "@/libs/visualEffects";

type Presentation = Pick<WorldDetails, "grading" | "bloom" | "antialias">;

/** Render the world once in linear colour. The final pass resolves colour and
 * optional highlights before UI composition. Direct drawing needs no target. */
export const createWorldPresentation = (renderer: WebGLRenderer) => {
  const size = new Vector2();
  let buffers: ReturnType<typeof createBuffers> | undefined;
  let supportedSamples: number | undefined;
  const dispose = () => {
    buffers?.dispose();
    buffers = undefined;
  };
  // Compile a single unseen material at a time between frames. The camera, lights
  // and linear target must match the colour pass for Three to reuse the program.
  const pending = new Map<Group, Mesh[]>();
  let idle: number | undefined;
  const prepare = (
    scene: Scene,
    camera: Camera,
    root: Group,
    signal: AbortSignal,
    busy: () => boolean,
  ) => {
    if (typeof requestIdleCallback !== "function" || signal.aborted) return;
    const parallel = renderer.extensions.has("KHR_parallel_shader_compile");
    pending.set(root, []);
    signal.addEventListener("abort", () => pending.delete(root), { once: true });
    const step = (deadline: IdleDeadline) => {
      idle = undefined;
      if (!pending.size) return;
      idle = requestIdleCallback(step);
      if ((!parallel && busy()) || deadline.timeRemaining() < 3) return;
      for (const [sector, queue] of pending) {
        if (!queue.length) {
          sector.traverse((object) => {
            if (
              object instanceof Mesh &&
              object.material instanceof MeshStandardMaterial &&
              !object.children.length &&
              // Off-camera buildings and their distance batches temporarily
              // occupy the shadow layer. Only skip dedicated instance casters.
              (!(object instanceof InstancedMesh) ||
                (!object.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER) &&
                  (object.instanceMatrix.usage === DynamicDrawUsage ||
                    object.visible))) &&
              !renderer.properties.has(object.material)
            )
              queue.push(object);
          });
        }
        while (queue.length) {
          const mesh = queue.pop();
          if (
            !mesh ||
            !(mesh.material instanceof MeshStandardMaterial) ||
            renderer.properties.has(mesh.material)
          )
            continue;
          // A border update can detach a surface before its turn.
          let owner = mesh.parent;
          while (owner && owner !== sector) owner = owner.parent;
          if (!owner) continue;
          if (!queue.length) pending.delete(sector);
          const target = renderer.getRenderTarget();
          try {
            if (buffers) renderer.setRenderTarget(buffers.source);
            mesh.material.onBeforeRender(
              renderer,
              scene,
              camera,
              mesh.geometry,
              mesh,
              sector,
            );
            const programs = renderer.info.programs,
              count = programs?.length ?? 0;
            renderer.compile(mesh, camera, scene);
            // Reading uniforms immediately forces the GPU to finish a parallel
            // link on the main thread. Let the first visible draw read them.
            if (!parallel) programs?.[count]?.getUniforms();
          } finally {
            renderer.setRenderTarget(target);
          }
          return;
        }
        pending.delete(sector);
        if (deadline.timeRemaining() < 3) return;
      }
    };
    idle ??= requestIdleCallback(step);
  };
  return {
    prepare,
    dispose: () => {
      if (idle !== undefined) cancelIdleCallback(idle);
      idle = undefined;
      pending.clear();
      dispose();
    },
    render: (
      scene: Scene,
      camera: Camera,
      settings?: Presentation,
      sunIntensity = 0,
      contacts = false,
    ) => {
      const bloom = settings?.bloom === "on",
        grade = settings?.grading === "cinematic",
        antialias = settings?.antialias === "msaa";
      if (
        (!bloom && !grade && !antialias) ||
        !renderer.extensions.has("EXT_color_buffer_float")
      ) {
        dispose();
        renderer.render(scene, camera);
        return;
      }
      renderer.getDrawingBufferSize(size);
      let samples = 0;
      if (antialias && size.x * size.y <= 2400000) {
        supportedSamples ??= availableSamples(renderer.getContext());
        samples = supportedSamples;
      }
      if (!samples && !bloom && !grade) {
        dispose();
        renderer.render(scene, camera);
        return;
      }
      if (
        buffers &&
        (buffers.samples !== samples ||
          buffers.bloom !== bloom ||
          buffers.contacts !== contacts)
      )
        dispose();
      buffers ??= createBuffers(samples, bloom, contacts);
      const previous = renderer.getRenderTarget();
      try {
        buffers.resize(size.x, size.y);
        buffers.grading.value = grade;
        if (contacts) {
          const portrait = camera.userData.portrait;
          if (grade && portrait?.y && scene.userData.characterSunlight)
            buffers.portrait.value.copy(portrait);
          else buffers.portrait.value.set(0, 0);
          const projection = camera.projectionMatrix.elements;
          buffers.lens.value.set(
            projection[10],
            projection[14],
            projection[5] * size.y * 0.5,
            projection[15],
          );
        }
        // The outdoor key also lights moonlit scenes. Only direct sun spills into shade.
        buffers.daylight.value = MathUtils.smoothstep(sunIntensity, 1.5, 4);
        renderer.setRenderTarget(buffers.source);
        renderer.render(scene, camera);
        for (const { target, material } of buffers.passes) {
          buffers.triangle.material = material;
          renderer.setRenderTarget(target ?? previous);
          renderer.render(buffers.triangle, buffers.camera);
        }
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
  };
};

const availableSamples = (gl: WebGLRenderingContext | WebGL2RenderingContext) => {
  if (!("getInternalformatParameter" in gl)) return 0;
  const counts = (format: number): Int32Array =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const colour = counts(gl.RGBA16F),
    depth = counts(gl.DEPTH24_STENCIL8);
  return [4, 2].find((n) => colour.includes(n) && depth.includes(n)) ?? 0;
};

// A pair of opposite depth slopes cancels on a plane, even at grazing angles.
// A short radius catches trim and soles, a wider one grounds posts and steps.
// Reject gaps between unrelated objects and fade subpixel details in the overview.
const contactShader = `
  uniform sampler2D sceneDepth;
  uniform vec4 lens;
  uniform vec2 portrait;
  float metres(vec2 uv) {
    // Orthographic depth is linear and its scale does not fall off with distance.
    float ndc = texture2D(sceneDepth, uv).x * 2. - 1.;
    return lens.w == 1. ? (lens.y - ndc) / lens.x : lens.y / (ndc + lens.x);
  }
  float horizon(float dz, float radius) {
    return dz * inversesqrt(dz*dz + radius*radius) * (1.-smoothstep(.22,.62,abs(dz)));
  }
  float cavity(float z, vec2 delta, float radius) {
    float a = horizon(z - metres(coord + delta),radius);
    float b = horizon(z - metres(coord - delta),radius);
    return max(0.,a + b - .08);
  }
  float contactShade(float z) {
    float scale = lens.w == 1. ? lens.z : lens.z / z;
    if (scale < 9.) return 1.;
    vec2 pixel = 1. / vec2(textureSize(sceneDepth,0));
    float inner = clamp(floor(.052*scale+.5),1.,6.);
    float outer = clamp(floor(.121*scale+.5),2.,14.);
    float near = inner / scale;
    float far = outer * 1.4142 / scale;
    float fine = cavity(z,vec2(inner*pixel.x,0.),near) + cavity(z,vec2(0.,inner*pixel.y),near);
    float broad = cavity(z,pixel*outer,far) + cavity(z,vec2(pixel.x,-pixel.y)*outer,far);
    return 1. - smoothstep(9.,24.,scale) * min(.51, .19*fine + .12*broad);
  }
  vec3 shadeDepth(vec3 base) {
    float z = metres(coord);
    if (portrait.y == 0.) return base * contactShade(z);
    float blur = portrait.y * smoothstep(.45,4.2,z-portrait.x);
    if (blur > 0.) {
      // Defocus distant scenery in the existing composite. Keep full
      // contrast at the focal plane and the contact detail around it.
      vec2 offset = min(2.7,lens.z*.002)*blur / vec2(textureSize(frame,0));
      vec2 a = offset * vec2(.93,.38);
      vec2 b = offset * vec2(-.38,.93);
      vec3 surround = texture2D(frame,coord+a).rgb + texture2D(frame,coord-a).rgb
                    + texture2D(frame,coord+b).rgb + texture2D(frame,coord-b).rgb;
      base = .20*(base+surround);
      vec2 light = coord - vec2(.045,.97);
      float scatter = .006 / (.024+dot(light,light));
      vec3 haze = vec3(.007,.009,.014) + vec3(.94,.52,.18)*scatter*daylight;
      base = base*(1.-.25*blur)+blur*haze;
    }
    if (blur < 1.) base *= mix(contactShade(z),1.,blur);
    if (abs(z-portrait.x) < .6) {
      // Trace the silhouette toward the key. Restrict the warm fringe to
      // occupied pixels so it cannot bleed across the background.
      vec2 ray = vec2(-.82,.57) * clamp(lens.z*.002,1.5,4.) / vec2(textureSize(frame,0));
      float rim = smoothstep(.35,1.1,metres(coord+ray)-z);
      float wrap = smoothstep(.35,1.1,metres(coord+ray*2.7)-z);
      base += portrait.y * mix(vec3(.12,.23,.49),vec3(1.,.51,.19),daylight) * (.72*rim+.072*wrap);
    }
    return base;
  }
`;

const createBuffers = (samples: number, bloom: boolean, contacts: boolean) => {
  const lens = { value: new Vector4() };
  const portrait = { value: new Vector2() };
  const depthTexture = contacts ? new DepthTexture(1, 1, UnsignedInt248Type) : null;
  if (depthTexture) depthTexture.format = DepthStencilFormat;
  const source = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    stencilBuffer: true,
    depthTexture,
    samples,
  });
  const reduced = () =>
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const lights = bloom ? reduced() : undefined,
    glow = bloom ? reduced() : undefined;
  const grading = { value: false };
  const daylight = { value: 0 };
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  const pass = (input: WebGLRenderTarget, fragmentShader: string) =>
    new ShaderMaterial({
      uniforms: {
        frame: { value: input.texture },
        halo: { value: glow?.texture ?? null },
        lens,
        portrait,
        sceneDepth: { value: depthTexture },
        grading,
        daylight,
      },
      vertexShader: `
      varying vec2 coord;
      void main() {
        coord = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position,1.0);
      }`,
      fragmentShader: `
      varying vec2 coord;
      uniform sampler2D frame, halo;
      uniform bool grading;
      uniform float daylight;
      ${fragmentShader}`,
      depthTest: false,
      depthWrite: false,
    });
  const compositeBloom = `
        vec4 glow = texture2D(halo,coord);
        // Warm paper scatters farther than neutral highlights. Preserve
        // the core and add the wider penumbra only where the scene is dim.
        float lantern = smoothstep(.03,.46,glow.r - glow.b) * (1. - daylight);
        base += glow.rgb * (.326 + .24 * lantern);
        if (daylight > 0.) {
          // Limit the spill to open shade so deep folds and bright surfaces stay intact.
          float shade = clamp(5. * dot(base,vec3(.2126,.7152,.0722)) - .15,0.,1.);
          base += vec3(.18,.1,.032) * glow.a * shade * (1.-shade);
        }`;
  const composite = {
    target: null,
    material: pass(
      source,
      `
      ${contacts ? contactShader : ""}
      void main(){
        vec3 base = texture2D(frame,coord).rgb;
        ${contacts ? "base = shadeDepth(base);" : ""}
        ${bloom ? compositeBloom : ""}
        if (grading) {
          // A gentle contrast curve separates lit planes from open shade.
          // Keep the deepest folds readable and leave the brightest whites neutral.
          float y = dot(base,vec3(.2126,.7152,.0722));
          float shadows=1.-smoothstep(.032,.27,y);
          float warmth=smoothstep(.22,.96,y)*(1.-smoothstep(1.6,4.,y));
          vec3 tone = vec3(1.) + shadows*vec3(-.14,-.066,.15) + warmth*vec3(.142,.029,-.084);
          float contrast = .862 + .211*smoothstep(.08,.47,y);
          base = max(vec3(0.),mix(vec3(y),base,1.098)) * tone * contrast;
          base += shadows * vec3(.003,.004,.009);
          vec2 offset=coord-.5;
          base *= 1.027-.422*dot(offset,offset);
        }
        gl_FragColor = vec4(base,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    ),
  };
  const passes = [
    ...(lights && glow
      ? [
          {
            target: lights,
            material: pass(
              source,
              `
      vec4 bright(vec2 uv) {
        vec3 c = texture2D(frame,uv).rgb;
        float peak = max(c.r,max(c.g,c.b));
        // Blur warm diffuse highlights in the bloom targets' spare alpha channel.
        float gold = daylight > 0. ? smoothstep(.1,.35,min(c.r,c.g*1.35) - .65*c.b) : 0.;
        return vec4(min(c,vec3(5.0))*smoothstep(0.89,1.99,peak),gold * daylight);
      }
      void main(){
        vec2 stepUV = 1.0 / vec2(textureSize(frame,0));
        vec2 crossUV = stepUV*vec2(-1.,1.);
        gl_FragColor = 0.25 * (bright(coord+stepUV) + bright(coord-stepUV)
                            + bright(coord+crossUV) + bright(coord-crossUV));
      }`,
            ),
          },
          {
            target: glow,
            material: pass(
              lights,
              `
      void main() {
        // A bilinear tap spans a pair of neighbouring highlight texels.
        vec2 texel = mix(1.27,1.,daylight) / vec2(textureSize(frame,0));
        vec4 sum = vec4(0.);
        for (int i=0; i<4; i++) {
          for (int j=0; j<4; j++) {
            vec2 tap = vec2(float(i),float(j)) - 1.5;
            vec2 weight = .425 - .175 * abs(tap);
            sum += texture2D(frame,coord+tap*texel*2.) * weight.x * weight.y;
          }
        }
        gl_FragColor = sum;
      }`,
            ),
          },
        ]
      : []),
    composite,
  ] as const;
  const triangle = new Mesh(geometry, composite.material);
  triangle.frustumCulled = false;
  return {
    source,
    contacts,
    lens,
    portrait,
    grading,
    daylight,
    bloom,
    triangle,
    camera,
    passes,
    samples,
    resize: (width: number, height: number) => {
      source.setSize(width, height);
      lights?.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
      glow?.setSize(Math.ceil(width / 8), Math.ceil(height / 8));
    },
    dispose: () => {
      geometry.dispose();
      source.dispose();
      for (const { target, material } of passes) {
        target?.dispose();
        material.dispose();
      }
    },
  };
};
