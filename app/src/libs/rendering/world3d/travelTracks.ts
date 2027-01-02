import {
  type Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import type { JumpImpulse } from "@/libs/rendering/world3d/travelJump";

const surfaces = {
  ground: { kind: 0, duration: 1.4 },
  dessert: { kind: 1, duration: 5 },
  snow: { kind: 2, duration: 7 },
  ice: { kind: 3, duration: 0.65 },
  ocean: { kind: 4, duration: 0.94 },
};
// Pairs share the footstep buffer. The last attribute is a side for tracks and
// an emission angle for dust. Air jumps use a pair of counter-rotating crests.
const dust = 5,
  sand = 6,
  powder = 7,
  chakra = 8,
  spark = 9;
const capacity = 20 * 2;

/** One transient batch for the viewer. Only foot plants and jump impulses write instance data. */
export const createTravelTracks = (container: Group, surface: TrackSurface) => {
  const shape = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const stamp = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  shape.setAttribute("stamp", stamp);
  const clock = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { clock },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float clock;
      attribute vec4 stamp;
      varying vec2 p;
      varying float age, kind, spray;
      void main() {
        age = clamp((clock - stamp.x) / stamp.y, 0., 1.);
        kind = stamp.z;
        p = position.xz * vec2(stamp.w, 1.) * 2.;
        spray = float(gl_InstanceID % 2);
        if (age >= 1.) {
          gl_Position = vec4(0.,0.,2.,1.);
          return;
        }
        if (kind >= ${dust}.) {
          p = position.xz * 2.;
          float spread = 1. - (1.-age)*(1.-age);
          if (kind == ${chakra}.) {
            float width = mix(.58, 2.85, spread) * (1.-.24*spray);
            vec3 point = vec3(position.x * width, .08 + spray*(.12 + 2.45*spread), position.z * width);
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(point, 1.);
          } else {
            // Billboards fan out from the push-off, with a higher arc for the air burst.
            float a = stamp.w;
            bool rising = kind == ${spark}.;
            float drift = (.17 + 1.02*spread) * (1.-.23*spray);
            if (rising) drift += .13*p.y + .11*spread;
            float lift = rising ? (.16 + (1.64 + 1.1*spray)*spread) : .08 + (.23 + .51*spray)*spread;
            vec2 extent = rising ? vec2(.093, .44) : vec2(.94,.74) * (.49+spread) * (1.-.25*spray);
            vec4 centre = modelViewMatrix * instanceMatrix *
              vec4(cos(a)*drift, lift, sin(a)*drift, 1.);
            p.y = -p.y;
            centre.xy += .5 * p * extent;
            gl_Position = projectionMatrix * centre;
          }
          return;
        }
        if (spray > .5) {
          // Ballistic flecks spread behind the heel and fall back to the surface.
          vec4 centre = modelViewMatrix * instanceMatrix * vec4(0., .02, -.08 - .29*age, 1.);
          vec2 offset = position.xz * vec2(.15 + .35*age, .24);
          // The ground plane faces up. Its negative Z points up on the billboard.
          centre.xy += vec2(offset.x, -offset.y);
          p.y = -p.y;
          centre.y += age * (1.-age) * .59;
          gl_Position = projectionMatrix * centre;
          return;
        }
        vec2 size = kind > 3.5 ? vec2(.32 + 1.14 * age) :
                    kind < .5 ? vec2(.34, .44) : vec2(.195, .36);
        vec3 point = vec3(position.x * size.x, 0., position.z * size.y);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(point, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      varying float age, kind, spray;
      void main() {
        float fade = 1. - smoothstep(.16, 1., age);
        float radius = length(p);
        if (kind == ${chakra}.) {
          float theta = atan(p.y,p.x) + (spray-.5)*age*5.;
          float arc = .5 + .5*sin(3.*theta + 2.6*spray);
          float d = abs(radius - .70 - .12*arc);
          float edge = max(.01, fwidth(radius));
          float stroke = 1.-smoothstep(.012, .018 + .065*arc + edge, d);
          float glow = 1.-smoothstep(.01,.19,d);
          vec3 colour = mix(vec3(.01,.34,1.), vec3(.40,.98,1.), stroke);
          gl_FragColor = vec4(colour, fade * smoothstep(.02,.38,arc) * (.35*glow + .65*stroke));
        } else if (kind == ${spark}.) {
          float slash = abs(p.x) + abs(p.y);
          gl_FragColor = vec4(.19,.87,1., fade*(1.-smoothstep(.17,.95,slash)));
        } else if (kind >= ${dust}.) {
          // Overlapping lobes soften and disperse. Light catches the upper edge.
          vec2 q = vec2(p.x*(1.-2.*spray), p.y);
          float d = min(length(q)-.57, min(length(q-vec2(.45,-.17))-.34,
            length(q+vec2(.46,.13))-.41));
          float cloud = 1.-smoothstep(-.18, .07+.16*age, d);
          float fleck = 1.-smoothstep(.025,.073,length(q-vec2(.67,.29+.35*age)));
          vec3 tint = kind == ${powder}. ? vec3(.75,.91,1.) : kind == ${sand}. ? vec3(1.,.61,.26) : vec3(.53,.40,.26);
          gl_FragColor = vec4(tint*(.8+.42*q.y), fade * (.55*cloud + .87*fleck));
        } else if (spray > .5) {
          vec2 q = p;
          q.y -= .35*age*q.x;
          vec3 tint = kind < .5 ? vec3(.38,.57,.058) : kind < 1.5 ? vec3(.93,.57,.23) : vec3(.81,.95,1.);
          vec2 stretch = kind < .5 ? vec2(1.6,.59) : vec2(1.,.86);
          float a = length((q - vec2(.31,.52*age)) * stretch);
          float b = length((q + vec2(.64,.3*age)) * stretch.yx);
          float c = length((q - vec2(-.21,.28-.83*age)) * stretch);
          float fleck = 1. - smoothstep(.032,.16,min(min(a,b),c));
          gl_FragColor = vec4(tint, fleck * fade * .88);
        } else if (kind > 3.5) {
          // A broken leading crest with a softer wake just behind it.
          float wave = radius + .018 * sin(11.*p.x + 5.*p.y + age*4.);
          float edge = max(.024, fwidth(radius));
          float crest = 1. - smoothstep(.008, edge + .035, abs(wave - .83));
          float wake = 1. - smoothstep(.01, edge + .054, abs(wave - .59));
          float glint = .65 + .35 * sin(13.*p.y - 7.*p.x);
          // A brief flash stays at the push-off point between sprint contacts.
          float chakra = (1. - smoothstep(.04, .36, age)) * (1. - smoothstep(.12, .81, radius));
          vec3 tint = mix(vec3(.66,.93,1.), vec3(.005,.46,1.), chakra);
          gl_FragColor = vec4(tint, max(.78*chakra, fade * glint * (.77*crest + .31*wake)));
        } else if (kind < .5) {
          // Short strokes follow the sole as the crushed blades spring back.
          float blades = sin(27.*p.x + 4.*p.y + 2.*sin(4.*p.y));
          gl_FragColor = vec4(.012,.036,.003,
            (.42 + .135*blades) * (1.-smoothstep(.26, .95, radius)) * fade);
        } else {
          // Mirrored arches, separate heel pads and a lip of displaced snow or sand.
          float arch = 1. - smoothstep(.0,.45,abs(p.y+.21));
          float width = .49 + .105*smoothstep(-.4,.4,p.y) - .11*arch;
          vec2 sole = vec2(p.x + .14*arch - .09*p.y, (p.y-clamp(p.y,-.59,.48))*1.78);
          float d = length(sole) - width + .022*sin(23.*p.y);
          float aa = clamp(.75*fwidth(d),.045,.22);
          float rim = (1.-smoothstep(.0,.18,abs(d-.085))) * (.55-.43*p.x);
          float tread = .82 + .15*sin(32.*p.y+4.*abs(p.x)) - .38*arch;
          vec3 soil = kind < 1.5 ? vec3(.105,.042,.006) : vec3(.046,.124,.24);
          float depth = tread * (1. - smoothstep(-aa,aa,d));
          gl_FragColor = vec4(mix(soil,vec3(1.),rim), fade * (kind > 2.5 ? .21 : .57) * (depth + .4*rim));
        }
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(shape, material, capacity);
  mesh.name = "travel-tracks";
  // Keep the moving wake above the translucent water and the contact shadows.
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  container.add(mesh);
  const transform = new Matrix4(),
    size = new Vector3();
  let next = 0,
    expires = 0;
  const planted = [false, false];
  const emit = (kind: number, duration: number, direction: number, now: number) => {
    mesh.setMatrixAt(next, transform);
    stamp.setXYZW(next, now / 1000, duration, kind, direction);
    mesh.count = Math.min(capacity, mesh.count + 1);
    mesh.instanceMatrix.needsUpdate = stamp.needsUpdate = true;
    next = (next + 1) % capacity;
    expires = Math.max(expires, now + duration * 1000);
  };
  return {
    /** Launch once from the support point, independent of movement and the pose cadence. */
    jump: (
      sector: number,
      x: number,
      z: number,
      impulse: JumpImpulse,
      scale: number,
      now: number,
    ) => {
      planted.fill(false);
      const { y, midair } = impulse;
      transform.makeScale(scale, scale, scale).setPosition(x, y + 0.016, z);
      if (midair) {
        emit(chakra, 0.34, 1, now);
        emit(chakra, 0.25, 1, now);
        for (let i = 0; i < 6; i++)
          emit(spark, 0.2 + 0.047 * (i % 3), (i * Math.PI) / 3, now);
        return;
      }
      const key = surface(sector, x, y, z);
      if (key === "ocean") {
        transform.scale(size.setScalar(1.7));
        emit(surfaces.ocean.kind, 0.58, 1, now);
        emit(surfaces.ocean.kind, 0.31, 1, now);
        return;
      }
      const kind =
        key === "snow" || key === "ice" ? powder : key === "dessert" ? sand : dust;
      for (let i = 0; i < 6; i++)
        emit(kind, 0.36 + 0.05 * (i % 3), (i * Math.PI) / 3, now);
    },
    /** Consume the same ankle-to-toe transform as the contact shadow, once per stance. */
    foot: (
      side: number,
      contact: Matrix4 | undefined,
      sector: number,
      y: number,
      scale: number,
      now: number,
    ) => {
      const wasDown = planted[side];
      planted[side] = !!contact;
      if (!contact || wasDown) return;
      const x = contact.elements[12],
        z = contact.elements[14];
      const key = surface(sector, x, y, z);
      if (!key) return;
      const { kind, duration } = surfaces[key];
      // Stay above the ground but below the paving, which starts at 8 mm.
      transform
        .extractRotation(contact)
        .scale(size.setScalar(scale))
        .setPosition(x, y + 0.003, z);
      emit(kind, duration, side ? 1 : -1, now);
      emit(kind, 0.35, side ? 1 : -1, now);
    },
    update: (now: number, enabled: boolean) => {
      clock.value = now / 1000;
      mesh.visible = enabled && now < expires;
      if (!mesh.visible) {
        next = mesh.count = expires = 0;
      }
      if (!enabled) planted.fill(false);
    },
    dispose: () => {
      mesh.removeFromParent();
      mesh.dispose();
      shape.dispose();
      material.dispose();
    },
  };
};

export type TrackSurface = (
  sector: number,
  x: number,
  y: number,
  z: number,
) => keyof typeof surfaces | undefined;
