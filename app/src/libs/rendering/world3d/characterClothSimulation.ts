import type { AnimationClip, Bone, Object3D, Skeleton, SkinnedMesh } from "three";
import {
  AnimationMixer,
  LoopOnce,
  MathUtils,
  Matrix4,
  Quaternion,
  Triangle,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { z } from "zod";
import type { createCharacterClothContacts } from "@/libs/rendering/world3d/characterClothContacts";
import { applyCharacterBoneTransform } from "@/libs/rendering/world3d/characterSkinning";
import type { characterClothValidator } from "@/validators/characterModel";

/**
 * Solve declared garment links at fixed steps once per clip and outfit. Cached local
 * transforms make arbitrary seeks deterministic and feed the same crowd pose tables
 * as ordinary joints; visible crowd instances never run this solver per frame.
 */
export const createCharacterClothSimulation = (
  actor: Object3D,
  links: readonly { bone: Bone; settings: z.infer<typeof characterClothValidator> }[],
  contacts: ReturnType<typeof createCharacterClothContacts>,
  meshes: readonly SkinnedMesh[] = [],
) => {
  // Preparation can yield while the visible actor keeps animating. Only the probe
  // owns sampled transforms; geometry and materials remain with the actor's leases.
  const root = clone(actor),
    skins = new Set<Skeleton>(),
    fabric = new Map<SkinnedMesh["geometry"], SkinnedMesh>(),
    output = new Map(links.map((link) => [link.bone.name, link.bone])),
    controller = new AbortController();
  root.traverse((node) => {
    if (node.type !== "SkinnedMesh") return;
    const mesh = node as SkinnedMesh;
    skins.add(mesh.skeleton);
    fabric.set(mesh.geometry, mesh);
  });
  contacts.bind(root);
  const controls = links.map((link) => {
    const bone = root.getObjectByName(link.bone.name);
    if (bone?.type !== "Bone") throw new Error("Cloth control joint is unavailable");
    return { bone: bone as Bone, settings: link.settings };
  });
  const inverse = root.matrixWorld.clone().invert(),
    point = new Vector3(),
    direction = new Vector3(),
    before = new Vector3(),
    parentInverse = new Matrix4(),
    parentRotation = new Quaternion(),
    turn = new Quaternion(),
    down = new Vector3(0, -1, 0),
    frames = new WeakMap<AnimationClip, ClothFrames>(),
    byBone = new Map(controls.map((link, index) => [link.bone, index])),
    byName = new Map(controls.map((link, index) => [link.bone.name, index]));
  const particles = controls.map(({ bone, settings }) => {
    if (!bone.parent) throw new Error("Cloth needs an attached parent");
    const tip = new Vector3(0, -settings.length, 0)
        .applyMatrix4(bone.matrixWorld)
        .applyMatrix4(inverse),
      pivot = new Vector3()
        .setFromMatrixPosition(bone.matrixWorld)
        .applyMatrix4(inverse);
    return {
      bone,
      output: output.get(bone.name)!,
      settings,
      restPosition: bone.position.clone(),
      restRotation: bone.quaternion.clone(),
      parent: byBone.get(bone.parent as Bone),
      rest: tip.clone(),
      target: tip.clone(),
      position: tip.clone(),
      previous: tip.clone(),
      start: tip.clone(),
      pivot,
      restLength: tip.distanceTo(pivot),
      rotation: new Quaternion(),
      offset: new Quaternion(),
      anchor: bone.parent,
      contacting: false,
    };
  });
  const constraints: { a: number; b: number; length: number }[] = [],
    edges = new Set<string>();
  for (const [a, particle] of particles.entries())
    for (const name of particle.settings.neighbors) {
      const b = byName.get(name);
      if (b === undefined || a === b)
        throw new Error("Cloth constraints need another declared garment joint");
      const key = `${Math.min(a, b)}/${Math.max(a, b)}`;
      if (edges.has(key)) continue;
      edges.add(key);
      constraints.push({ a, b, length: particle.rest.distanceTo(particles[b]!.rest) });
    }
  const surfaces: {
      vertices: readonly [SurfaceVertex, SurfaceVertex, SurfaceVertex];
      triangle: Triangle;
      previous: Triangle;
      radius: number;
    }[] = [],
    vertexSet = new Set<SurfaceVertex>(),
    gradient = new Float64Array(particles.length);
  for (const source of meshes) {
    const mesh = fabric.get(source.geometry);
    if (!mesh) throw new Error("Cloth surface is unavailable on the sampling rig");
    const geometry = mesh.geometry,
      position = geometry.getAttribute("position"),
      indices = geometry.index,
      vertices = new Map<number, SurfaceVertex>();
    const vertex = (index: number) => {
      let held = vertices.get(index);
      if (held) return held;
      const influences: SurfaceVertex["influences"] = [];
      for (const [j, w] of [
        ["skinIndex", "skinWeight"],
        ["skinIndex1", "skinWeight1"],
      ] as const) {
        const joints = geometry.getAttribute(j),
          weights = geometry.getAttribute(w);
        if (!joints || !weights) continue;
        for (let component = 0; component < weights.itemSize; component++) {
          const bone = mesh.skeleton.bones[joints.getComponent(index, component)],
            particle = bone && byBone.get(bone),
            weight = weights.getComponent(index, component);
          if (particle !== undefined && weight > 0)
            influences.push({ particle, weight });
        }
      }
      held = {
        mesh,
        index,
        influences,
        base: new Vector3(),
        position: new Vector3(),
        previous: new Vector3(),
      };
      vertices.set(index, held);
      return held;
    };
    for (let i = 0; i + 2 < (indices?.count ?? position.count); i += 3) {
      const v = [
        vertex(indices?.getX(i) ?? i),
        vertex(indices?.getX(i + 1) ?? i + 1),
        vertex(indices?.getX(i + 2) ?? i + 2),
      ] as const;
      // The attached seam is kinematic and fitted with the garment. A face touching
      // a fixed seam cannot resolve body contact by moving its free corner alone.
      if (
        v.some(
          (point) =>
            point.influences.reduce((sum, link) => sum + link.weight, 0) < 0.9999,
        )
      )
        continue;
      for (const point of v) vertexSet.add(point);
      surfaces.push({
        vertices: v,
        triangle: new Triangle(v[0].position, v[1].position, v[2].position),
        previous: new Triangle(v[0].previous, v[1].previous, v[2].previous),
        radius: Math.max(
          ...v.flatMap((point) =>
            point.influences.map((link) => particles[link.particle]!.settings.radius),
          ),
        ),
      });
    }
  }
  const vertices = [...vertexSet];
  const updateVertex = (vertex: SurfaceVertex) => {
    vertex.position.copy(vertex.base);
    for (const link of vertex.influences) {
      const particle = particles[link.particle]!;
      vertex.position
        .addScaledVector(particle.position, link.weight)
        .addScaledVector(particle.target, -link.weight);
    }
  };
  const rootRotation = root.getWorldQuaternion(new Quaternion()).invert();
  for (const particle of particles) {
    while (particle.anchor.userData.characterCloth && particle.anchor.parent)
      particle.anchor = particle.anchor.parent;
    particle.anchor
      .getWorldQuaternion(parentRotation)
      .premultiply(rootRotation)
      .invert();
    particle.bone.getWorldQuaternion(turn).premultiply(rootRotation);
    particle.offset.copy(parentRotation).multiply(turn);
  }
  const apply = () => {
    for (const particle of particles) {
      const { bone } = particle,
        parent = bone.parent!;
      // All controls share the anatomical frame. Their translations deform the grid;
      // independently twisting neighbouring bind frames would pull interpolated fabric off that grid.
      particle.anchor.getWorldQuaternion(particle.rotation).multiply(particle.offset);
      point
        .copy(down)
        .multiplyScalar(particle.restLength)
        .applyQuaternion(particle.rotation);
      before.copy(particle.position).sub(point);
      parentInverse.copy(parent.matrixWorld).invert();
      bone.position.copy(before).applyMatrix4(parentInverse);
      parent.getWorldQuaternion(parentRotation).invert();
      bone.quaternion.copy(parentRotation).multiply(particle.rotation);
      bone.updateMatrixWorld(true);
    }
  };
  function* bake(clip: AnimationClip): Generator<void, ClothFrames | undefined> {
    const count = Math.ceil(clip.duration * 60) + 1;
    if (!Number.isFinite(clip.duration) || clip.duration <= 0 || count > 2048)
      throw new Error("Cloth motion exceeds its sampling budget");
    const data = new Float32Array(count * particles.length * 7),
      mixer = new AnimationMixer(root),
      placement = {
        position: root.position.clone(),
        rotation: root.rotation.clone(),
        scale: root.scale.clone(),
      },
      saved: { bone: Bone; position: Vector3; rotation: Quaternion; scale: Vector3 }[] =
        [];
    root.traverse((node) => {
      if (node.type === "Bone")
        saved.push({
          bone: node as Bone,
          position: node.position.clone(),
          rotation: node.quaternion.clone(),
          scale: node.scale.clone(),
        });
    });
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    let progress = 0;
    let slice = performance.now();
    const pose = (time: number) => {
      progress = time / clip.duration;
      action.enabled = true;
      action.paused = false;
      mixer.setTime(time);
      for (const particle of particles) {
        particle.bone.position.copy(particle.restPosition);
        particle.bone.quaternion.copy(particle.restRotation);
      }
      root.updateMatrixWorld(true);
      for (const particle of particles) {
        particle.target
          .set(0, -particle.settings.length, 0)
          .applyMatrix4(particle.bone.matrixWorld);
        if (particle.parent === undefined)
          particle.pivot.setFromMatrixPosition(particle.bone.matrixWorld);
      }
      contacts.update();
      for (const vertex of vertices) {
        vertex.base.fromBufferAttribute(
          vertex.mesh.geometry.getAttribute("position"),
          vertex.index,
        );
        applyCharacterBoneTransform.call(vertex.mesh, vertex.index, vertex.base, false);
        vertex.base.applyMatrix4(vertex.mesh.matrixWorld);
      }
    };
    const constrain = (a: Vector3, b: Vector3, length: number, pinned: boolean) => {
      direction.subVectors(b, a);
      const distance = direction.length();
      if (distance < 1e-9) return;
      direction.multiplyScalar(((distance - length) / distance) * (pinned ? 1 : 0.5));
      b.sub(direction);
      if (!pinned) a.add(direction);
    };
    const step = (dt: number) => {
      const attraction =
        clip.name === "die" ? 1 - MathUtils.smoothstep(progress, 0.15, 0.8) : 1;
      for (const particle of particles) {
        particle.contacting = false;
        particle.start.copy(particle.position);
        before.copy(particle.position);
        particle.position.addScaledVector(
          direction.subVectors(particle.position, particle.previous),
          0.9,
        );
        particle.position.y -= 9.81 * particle.settings.gravity * dt * dt;
        particle.position.addScaledVector(
          direction.subVectors(particle.target, particle.position),
          (40 + particle.settings.stiffness * 160) * attraction * dt * dt,
        );
        particle.previous.copy(before);
      }
      for (let iteration = 0; iteration < 12; iteration++) {
        for (const particle of particles)
          constrain(
            particle.parent === undefined
              ? particle.pivot
              : particles[particle.parent]!.position,
            particle.position,
            particle.restLength,
            particle.parent === undefined,
          );
        for (const edge of constraints)
          constrain(
            particles[edge.a]!.position,
            particles[edge.b]!.position,
            edge.length,
            false,
          );
        for (const particle of particles) {
          point.copy(particle.position);
          contacts.project(
            particle.start,
            particle.position,
            particle.rest,
            particle.settings.radius,
            true,
          );
          if (point.distanceToSquared(particle.position) > 1e-12)
            particle.contacting = true;
          particle.position.y = Math.max(particle.settings.radius, particle.position.y);
        }
        for (const surface of surfaces) {
          for (const vertex of surface.vertices) updateVertex(vertex);
          const contact = contacts.projectTriangle(
            surface.triangle,
            surface.previous,
            surface.radius,
          );
          if (!contact) continue;
          gradient.fill(0);
          for (let corner = 0; corner < 3; corner++)
            for (const link of surface.vertices[corner]!.influences)
              gradient[link.particle] =
                (gradient[link.particle] ?? 0) +
                link.weight * Math.max(0, contact.barycentric.getComponent(corner));
          let denominator = 0;
          for (const weight of gradient) denominator += weight * weight;
          if (denominator < 1e-10) continue;
          for (const [index, particle] of particles.entries()) {
            particle.position.addScaledVector(
              contact.correction,
              (gradient[index] ?? 0) / denominator,
            );
            if ((gradient[index] ?? 0) > 0) particle.contacting = true;
          }
        }
        for (const particle of particles)
          particle.position.y = Math.max(particle.settings.radius, particle.position.y);
      }
      // Body contact dissipates energy; repeated projections must not launch the fabric away from armour.
      for (const particle of particles)
        if (particle.contacting) particle.previous.lerp(particle.position, 0.6);
      for (const vertex of vertices) {
        updateVertex(vertex);
        vertex.previous.copy(vertex.position);
      }
    };
    try {
      pose(0);
      for (const particle of particles) {
        particle.position.copy(particle.target);
        particle.previous.copy(particle.target);
        particle.bone.getWorldQuaternion(particle.rotation);
      }
      for (const vertex of vertices) {
        updateVertex(vertex);
        vertex.previous.copy(vertex.position);
      }
      // Settle the starting garment before recording, without imposing a frame-history requirement on callers.
      for (let warm = 0; warm < 60; warm++) {
        step(1 / 120);
        if (performance.now() - slice >= 4) {
          yield;
          slice = performance.now();
        }
      }
      const dt = clip.duration / (count - 1) / 2;
      if (["idle", "walk", "combat"].includes(clip.name)) {
        for (let cycle = 0; cycle < 2; cycle++) {
          for (let frame = 1; frame < count; frame++) {
            for (let sub = 0; sub < 2; sub++) {
              pose(((frame - 1 + (sub + 1) / 2) / (count - 1)) * clip.duration);
              step(dt);
            }
            if (performance.now() - slice >= 4) {
              yield;
              slice = performance.now();
            }
          }
          pose(0);
        }
      }
      for (let frame = 0; frame < count; frame++) {
        if (frame)
          for (let sub = 0; sub < 2; sub++) {
            pose(((frame - 1 + (sub + 1) / 2) / (count - 1)) * clip.duration);
            step(dt);
          }
        // Physics uses particle positions directly; update the bone hierarchy only for stored poses.
        apply();
        for (const [index, particle] of particles.entries()) {
          const offset = (frame * particles.length + index) * 7;
          particle.bone.position.toArray(data, offset);
          particle.bone.quaternion.toArray(data, offset + 3);
        }
        if (performance.now() - slice >= 4) {
          yield;
          slice = performance.now();
        }
      }
      return { count, data };
    } finally {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      for (const state of saved) {
        state.bone.position.copy(state.position);
        state.bone.quaternion.copy(state.rotation);
        state.bone.scale.copy(state.scale);
      }
      root.position.copy(placement.position);
      // Reuse the probe from the same complete rest pose for each independent clip.
      root.rotation.copy(placement.rotation);
      root.scale.copy(placement.scale);
      root.updateMatrixWorld(true);
    }
  }
  type Job = {
    clip: AnimationClip;
    iterator: ReturnType<typeof bake>;
    done: boolean;
    error?: Error;
  };
  let active: Job | undefined,
    queue = Promise.resolve();
  const pending = new WeakMap<AnimationClip, Promise<void>>();
  const advance = (job: Job) => {
    try {
      const result = job.iterator.next();
      if (!result.done) return;
      if (!result.value) throw new Error("Cloth preparation did not produce a motion");
      frames.set(job.clip, result.value);
      job.done = true;
      if (active === job) active = undefined;
    } catch (error) {
      job.error =
        error instanceof Error ? error : new Error("Cloth preparation failed");
      job.done = true;
      if (active === job) active = undefined;
      throw job.error;
    }
  };
  const blendPoint = new Vector3(),
    blendTurn = new Quaternion();
  const applyFrames = (
    table: ClothFrames,
    clip: AnimationClip,
    seconds: number,
    influence: number,
  ) => {
    const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
      at =
        time > clip.duration && clip.name !== "die"
          ? time % clip.duration
          : Math.min(time, clip.duration),
      row = (at / clip.duration) * (table.count - 1),
      a = Math.floor(row),
      b = Math.min(a + 1, table.count - 1),
      alpha = row - a;
    for (const [index, particle] of particles.entries()) {
      const offsetA = (a * particles.length + index) * 7,
        offsetB = (b * particles.length + index) * 7;
      point
        .fromArray(table.data, offsetA)
        .lerp(blendPoint.fromArray(table.data, offsetB), alpha);
      turn
        .fromArray(table.data, offsetA + 3)
        .slerp(blendTurn.fromArray(table.data, offsetB + 3), alpha);
      particle.output.position.lerp(point, influence);
      particle.output.quaternion.slerp(turn, influence);
    }
  };
  return {
    /** Prepare sequential clips in bounded tasks without changing the displayed actor. */
    prepare: async (clips: readonly AnimationClip[]) => {
      await Promise.all(
        clips.map((clip) => {
          if (frames.has(clip)) return Promise.resolve();
          const held = pending.get(clip);
          if (held) return held;
          const promise = queue
            .then(async () => {
              controller.signal.throwIfAborted();
              if (frames.has(clip)) return;
              const job: Job = { clip, iterator: bake(clip), done: false };
              active = job;
              try {
                while (!job.done) {
                  controller.signal.throwIfAborted();
                  advance(job);
                  if (!job.done)
                    await new Promise<void>((resolve) => setTimeout(resolve, 0));
                }
                if (job.error) throw job.error;
              } finally {
                if (!job.done) job.iterator.return(undefined);
                if (active === job) active = undefined;
              }
            })
            .finally(() => pending.delete(clip));
          pending.set(clip, promise);
          queue = promise.catch(() => undefined);
          return promise;
        }),
      );
    },
    ready: (clip: AnimationClip) => frames.has(clip),
    dispose: () => {
      controller.abort();
      for (const skin of skins) skin.dispose();
    },
    sample: (
      clip: AnimationClip,
      seconds: number,
      secondary?: AnimationClip,
      weight = 0,
    ) => {
      let table = frames.get(clip);
      if (!table) {
        // Direct CPU consumers may sample without preloading. Finish the current
        // probe before reusing it; prepared render paths never take this fallback.
        while (active) advance(active);
        if (!frames.has(clip)) {
          const job: Job = { clip, iterator: bake(clip), done: false };
          while (!job.done) advance(job);
        }
        table = frames.get(clip)!;
      }
      applyFrames(table, clip, seconds, 1);
      const next = secondary && frames.get(secondary);
      if (next) applyFrames(next, secondary, seconds, weight);
      actor.updateMatrixWorld(true);
    },
  };
};

type ClothFrames = { count: number; data: Float32Array };

type SurfaceVertex = {
  mesh: SkinnedMesh;
  index: number;
  influences: { particle: number; weight: number }[];
  base: Vector3;
  position: Vector3;
  previous: Vector3;
};
