import alea from "alea";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import {
  ID_SFX_HIT,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
  TRANSFORMATION_ACTION,
} from "@/drizzle/constants";
import type { ReturnedUserState } from "@/libs/combat/types";
import {
  TRANSFORMATION_CLIP_MS,
  TRANSFORMATION_TIERS,
  transformationEnvelope,
} from "@/libs/rendering/combatTransformation";

import { placeCombatAnnouncement } from "@/libs/rendering/world3d/combatPresentation";

/** A bounded, texture-free arrival uses instanced light, physical arcs and a screen-space announcement. */
export const createWorldCombatTransformation = (options: {
  overlay: HTMLElement;
  signal: AbortSignal;
  position: (id: string) => Vector3 | undefined;
  transform: (id: string, fromId: string) => void;
  sounds: (id: string, gain: number) => void;
}) => {
  options.signal.throwIfAborted();
  const container = new Group();
  container.name = "combat-transformation";
  container.visible = false;
  const lightMaterial = new MeshBasicMaterial({
      transparent: true,
      opacity: 0.8,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    }),
    ringGeometry = new RingGeometry(0.94, 1, 64),
    ringOpacity = new InstancedBufferAttribute(new Float32Array(5), 1),
    ringUniforms = { colour: { value: new Color() } },
    ringMaterial = new ShaderMaterial({
      uniforms: ringUniforms,
      vertexShader: `attribute float opacity; varying float vOpacity; varying vec2 vUv;
        void main(){vUv=uv; vOpacity=opacity;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform vec3 colour; varying float vOpacity; varying vec2 vUv;
        void main(){float r=length(vUv-.5)*2.;
          float edge=smoothstep(.94,.96,r)*(1.-smoothstep(.98,1.,r));
          gl_FragColor=vec4(colour,edge*vOpacity*.65);}`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    }),
    rings = new InstancedMesh(ringGeometry, ringMaterial, 5),
    sparkGeometry = new IcosahedronGeometry(1, 0),
    sparks = new InstancedMesh(sparkGeometry, lightMaterial, 120),
    beamGeometry = new CylinderGeometry(1, 1, 1, 24, 1, true),
    beamUniforms = { colour: { value: new Color() }, strength: { value: 0 } },
    beamMaterial = new ShaderMaterial({
      uniforms: beamUniforms,
      vertexShader: `varying vec2 vUv;
        void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform vec3 colour; uniform float strength; varying vec2 vUv;
        void main(){float fade=pow(1.-vUv.y,1.5)*smoothstep(0.,.12,vUv.y);
          gl_FragColor=vec4(colour,fade*strength);}`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    }),
    beam = new Mesh(beamGeometry, beamMaterial),
    arcGeometry = new BufferGeometry(),
    arcPositions = new Float32Array(26 * 12 * 6),
    arcAttribute = new BufferAttribute(arcPositions, 3),
    arcMaterial = new LineBasicMaterial({
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    arcs = new LineSegments(arcGeometry, arcMaterial);
  arcGeometry.setAttribute("position", arcAttribute);
  ringGeometry.setAttribute("opacity", ringOpacity);
  arcGeometry.setDrawRange(0, 0);
  arcs.frustumCulled = rings.frustumCulled = sparks.frustumCulled = false;
  container.add(beam, rings, sparks, arcs);
  const screen = document.createElement("div"),
    dim = document.createElement("div"),
    flash = document.createElement("div"),
    banner = document.createElement("div");
  screen.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none";
  dim.style.cssText = "position:absolute;inset:0;background:#04060c";
  flash.style.cssText = "position:absolute;inset:0;background:white;opacity:0";
  banner.style.cssText =
    "position:absolute;left:9%;right:9%;text-align:center;color:white;font:italic 900 20px Impact,Arial,sans-serif;overflow-wrap:anywhere;line-height:1.1;text-shadow:0 2px 6px #000";
  screen.append(dim, flash, banner);
  options.overlay.appendChild(screen);
  const matrix = new Matrix4(),
    rotation = new Quaternion(),
    flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2),
    position = new Vector3(),
    scale = new Vector3();
  const shake = { x: 0, y: 0 };
  let disposed = false,
    active:
      | {
          at: number;
          clipMs: number;
          form: ReturnedUserState;
          origin: Vector3;
          stage: (typeof TRANSFORMATION_TIERS)[number];
          particles: { angle: number; height: number; radius: number; speed: number }[];
          burst: boolean;
          surge: boolean;
          arcAt: number;
        }
      | undefined;
  let measuredWidth = 0,
    measuredHeight = 0,
    lowerPlacement = false;
  const reset = () => {
    active = undefined;
    container.visible = false;
    screen.style.display = "none";
    shake.x = shake.y = 0;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    reset();
    container.removeFromParent();
    screen.remove();
    rings.dispose();
    sparks.dispose();
    for (const resource of [
      ringGeometry,
      sparkGeometry,
      beamGeometry,
      arcGeometry,
      lightMaterial,
      ringMaterial,
      beamMaterial,
      arcMaterial,
    ])
      resource.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    container,
    shake,
    dispose,
    reset,
    isPlaying: () => !!active,
    /** Capture the form's ground position once; camera movement never moves the transformation. */
    start: (form: ReturnedUserState, at: number) => {
      const transformation = form.transformation,
        stage = transformation && TRANSFORMATION_TIERS[transformation.tier],
        origin = options.position(form.userId);
      if (disposed || !transformation || !stage || !origin) return;
      const random = alea(transformation.id),
        clip = form.spriteAnimations?.[TRANSFORMATION_ACTION];
      active = {
        at,
        form,
        stage,
        origin: origin.clone(),
        clipMs:
          clip && clip.fps > 0 && clip.frameCount > 0
            ? (clip.frameCount * 1000) / clip.fps
            : TRANSFORMATION_CLIP_MS,
        particles: Array.from({ length: stage.sparks }, () => ({
          angle: random() * Math.PI * 2,
          height: random() * 5,
          radius: 2 + random() * 5,
          speed: 0.6 + random() * 0.8,
        })),
        surge: false,
        burst: false,
        arcAt: -Infinity,
      };
      container.position.copy(origin);
      container.visible = true;
      screen.style.display = "";
      measuredWidth = 0;
      lowerPlacement = false;
      banner.style.opacity = "0";
      banner.textContent = transformation.announce;
      banner.style.webkitTextStroke = `1px #${transformation.color.toString(16).padStart(6, "0")}`;
      beamUniforms.colour.value.setHex(transformation.color);
      lightMaterial.color.setHex(transformation.glow);
      ringUniforms.colour.value.setHex(transformation.glow);
      arcMaterial.color.setHex(transformation.glow);
      options.transform(form.userId, transformation.fromUserId);
      options.sounds(ID_SFX_TRANSFORMATION_SURGE, 1);
    },
    /** Update a fixed maximum of five rings, 120 sparks and 312 arc segments; no media requests or per-particle objects. */
    animate: (
      clock: number,
      viewport: { width: number; height: number },
      topInset = 0,
      occupied: readonly { top: number; bottom: number }[] = [],
      bottomInset = 8,
    ) => {
      if (!active || disposed) return;
      const { at, origin, stage, clipMs, form } = active,
        elapsed = Math.max(0, clock - at),
        state = transformationEnvelope(elapsed, clipMs, stage);
      if (state.finished) {
        reset();
        return;
      }
      if (!active.surge && elapsed > clipMs * 0.55) {
        active.surge = true;
        options.sounds(ID_SFX_TRANSFORMATION_SURGE, 1);
      }
      if (state.burst && !active.burst) {
        active.burst = true;
        options.sounds(ID_SFX_TRANSFORMATION_BURST, 1);
        // The impact transient shares its peak with the transformation burst.
        options.sounds(ID_SFX_HIT, 0.45);
      }
      dim.style.opacity = String(state.dim * 0.7);
      const strobe =
        stage.wild && !state.burst && state.charge > 0.55
          ? Math.sin(state.charge * Math.PI * 9) ** 8 * 0.55 * state.charge
          : 0;
      flash.style.opacity = String(Math.max(strobe, state.flash));
      banner.style.opacity = String(state.banner);
      if (state.banner > 0) {
        const { width, height } = viewport;
        if (width !== measuredWidth) {
          measuredWidth = width;
          banner.style.fontSize = `${Math.min(42, Math.max(16, width * 0.05))}px`;
          measuredHeight = banner.offsetHeight;
        }
        // Fit the entire entrance between the team cards and dock, including wrapped titles.
        const top = Math.max(8, topInset);
        const overshoot = 0.16;
        const peakHeight = measuredHeight * (1 + overshoot);
        const size = Math.min(peakHeight, Math.max(0, height - top - bottomInset));
        const fit = peakHeight ? size / peakHeight : 1;
        const slot = placeCombatAnnouncement(
          occupied,
          top,
          Math.max(top, height - size - bottomInset),
          size,
          lowerPlacement,
        );
        lowerPlacement = slot.lower;
        // CSS scales about the untransformed title's center.
        banner.style.top = `${slot.y + (size - measuredHeight) / 2}px`;
        const pop = 1 - Math.min(1, (elapsed - clipMs) / 220);
        banner.style.transform = `scale(${fit * (1 + overshoot * pop * pop)})`;
      }
      shake.x = Math.sin(clock * 0.09) * state.shake * 3;
      shake.y = Math.cos(clock * 0.113) * state.shake * 3;
      const swell = state.burst ? 1 - state.burstProgress : state.charge,
        height = 8 + swell * 6;
      beam.position.y = height / 2;
      beam.scale.set(0.6 + swell * 1.4, height, 0.6 + swell * 1.4);
      beamUniforms.strength.value = state.burst ? swell * 0.65 : 0.15 + swell * 0.5;
      let ringCount = 0;
      if (state.burst)
        for (let i = 0; i < stage.rings; i++) {
          const share = Math.max(0, state.burstProgress * 2.2 - i * 0.2);
          if (share <= 0 || share >= 1) continue;
          const radius = 1 + (1 - (1 - share) ** 3) * (5 + stage.rings * 1.4);
          position.set(0, 0.04 + i * 0.005, 0);
          scale.setScalar(radius);
          ringOpacity.setX(ringCount, (1 - share) ** 2);
          rings.setMatrixAt(ringCount++, matrix.compose(position, flat, scale));
        }
      rings.count = ringCount;
      rings.instanceMatrix.needsUpdate = ringCount > 0;
      ringOpacity.needsUpdate = ringCount > 0;
      lightMaterial.opacity = state.burst ? 1 - state.burstProgress : 0.8;
      sparks.count = stage.sparks;
      active.particles.forEach((particle, i) => {
        const share = state.burst
            ? state.burstProgress * particle.speed * 2.4
            : 1 - ((state.charge * particle.speed * 3 + i * 0.13) % 1),
          radius = particle.radius * share;
        position.set(
          Math.cos(particle.angle) * radius,
          0.3 + particle.height * (1 - Math.min(1, share)),
          Math.sin(particle.angle) * radius,
        );
        scale.setScalar((state.burst ? 0.09 : 0.055) * (0.5 + Math.min(1, 1 - share)));
        sparks.setMatrixAt(i, matrix.compose(position, rotation, scale));
      });
      sparks.instanceMatrix.needsUpdate = true;
      if (clock - active.arcAt >= 70) {
        active.arcAt = clock;
        const random = alea(`${form.transformation?.id}:${Math.floor(elapsed / 70)}`);
        let offset = 0;
        const count =
          state.burst && state.burstProgress > 0.3
            ? 0
            : stage.arcs + (stage.wild ? 8 : 0);
        for (let i = 0; i < count; i++) {
          const angle = random() * Math.PI * 2,
            reach = 2 + state.charge * 4;
          let x = Math.cos(angle) * reach,
            y = 0.2,
            z = Math.sin(angle) * reach;
          for (let step = 0; step < 12; step++) {
            const nextX = x * 0.8 + (random() - 0.5) * 0.8,
              nextY = y + (stage.wild && i >= stage.arcs ? 1.1 : 0.35),
              nextZ = z * 0.8 + (random() - 0.5) * 0.8;
            arcPositions.set([x, y, z, nextX, nextY, nextZ], offset);
            offset += 6;
            x = nextX;
            y = nextY;
            z = nextZ;
          }
        }
        arcGeometry.setDrawRange(0, offset / 3);
        arcAttribute.needsUpdate = true;
      }
      arcMaterial.opacity = state.burst
        ? 1 - state.burstProgress
        : 0.3 + state.charge * 0.7;
      // The ground anchor is immutable even if a newer authoritative turn has already arrived.
      container.position.copy(origin);
    },
  };
};
