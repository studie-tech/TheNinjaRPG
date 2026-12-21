import {
  BufferGeometry,
  type Camera,
  Float32BufferAttribute,
  HalfFloatType,
  MathUtils,
  Mesh,
  OrthographicCamera,
  type Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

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
  return {
    dispose,
    render: (
      scene: Scene,
      camera: Camera,
      settings?: Presentation,
      sunIntensity = 0,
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
      if (buffers && (buffers.samples !== samples || buffers.bloom !== bloom))
        dispose();
      buffers ??= createBuffers(samples, bloom);
      const previous = renderer.getRenderTarget();
      try {
        buffers.resize(size.x, size.y);
        buffers.grading.value = grade;
        // The outdoor key also lights moonlit scenes. Only direct sun spills into shade.
        buffers.daylight.value = bloom ? MathUtils.smoothstep(sunIntensity, 1.5, 4) : 0;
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

const createBuffers = (samples: number, bloom: boolean) => {
  const source = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    stencilBuffer: true,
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
        base += 0.326 * glow.rgb;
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
      void main(){
        vec3 base = texture2D(frame,coord).rgb;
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
        vec2 texel = 1. / vec2(textureSize(frame,0));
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
