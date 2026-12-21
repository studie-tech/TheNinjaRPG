import type { Camera } from "three";
import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import { createStatusMeterState } from "@/libs/rendering/statusMeterState";

/** Draw every fighter's unlit resource/threat rows in one instanced pass, independent of outfit materials. */
export const createWorldCombatMeters = () => {
  const container = new Group(),
    geometry = new PlaneGeometry(1, 1),
    material = new MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
  const records = new Map<string, MeterRecord>();
  let capacity = 256,
    disposed = false;
  const makeMesh = () => {
    const result = new InstancedMesh(geometry, material, capacity);
    result.name = "combat-resource-meters";
    result.renderOrder = 1000;
    result.frustumCulled = false;
    result.instanceMatrix.setUsage(DynamicDrawUsage);
    result.setColorAt(0, new Color());
    result.instanceColor?.setUsage(DynamicDrawUsage);
    result.count = 0;
    container.add(result);
    return result;
  };
  let mesh = makeMesh();
  const matrix = new Matrix4(),
    quaternion = new Quaternion(),
    right = new Vector3(),
    up = new Vector3(),
    position = new Vector3(),
    scale = new Vector3(),
    color = new Color();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    records.clear();
    mesh.dispose();
    geometry.dispose();
    material.dispose();
  };
  return {
    container,
    dispose,
    /** A replay seek replaces the frame without presenting damage from the skipped turns. */
    settle: () => {
      for (const record of records.values()) record.health.drain(0, true);
    },
    set: (
      id: string,
      values: {
        health: number;
        stamina?: number;
        chakra?: number;
        threat?: number;
        highest?: boolean;
      },
    ) => {
      if (disposed) return;
      let record = records.get(id);
      if (!record) {
        record = {
          health: createStatusMeterState(),
          stamina: createStatusMeterState(),
          chakra: createStatusMeterState(),
          threat: createStatusMeterState(),
          hasStamina: false,
          hasChakra: false,
          highest: false,
          heightPixels: 0,
        };
        records.set(id, record);
      }
      record.health.set(values.health);
      record.stamina.set(values.stamina ?? 0);
      record.chakra.set(values.chakra ?? 0);
      record.threat.set(values.threat ?? 0);
      record.hasStamina = values.stamina !== undefined;
      record.hasChakra = values.chakra !== undefined;
      record.highest = values.highest ?? false;
    },
    heightPixels: (id: string) => records.get(id)?.heightPixels ?? 0,
    remove: (id: string) => records.delete(id),
    /** Face the display camera and keep the fill visible inside its border at any zoom. */
    render: (
      fighters: Iterable<CombatMeterFighter>,
      camera: Camera,
      pixelsPerMetre: number,
      deltaMs: number,
      reducedMotion: boolean,
      pixelRatio = 1,
    ) => {
      if (disposed) return false;
      camera.getWorldQuaternion(quaternion);
      right.set(1, 0, 0).applyQuaternion(quaternion);
      up.set(0, 1, 0).applyQuaternion(quaternion);
      // Two backing pixels leave over one solid pixel inside the 18% borders.
      const rowPixels = Math.max(3, 2 / pixelRatio);
      const height = Math.max(0.075, rowPixels / Math.max(0.001, pixelsPerMetre)),
        width = Math.max(0.95, 28 / Math.max(0.001, pixelsPerMetre)),
        border = height * 0.18;
      let count = 0,
        draining = false;
      const rectangle = (
        head: { x: number; y: number; z: number },
        x: number,
        y: number,
        w: number,
        h: number,
        tint: number,
      ) => {
        if (w <= 0 || h <= 0) return;
        if (count === capacity) {
          const previous = mesh;
          capacity *= 2;
          mesh = makeMesh();
          for (let index = 0; index < count; index++) {
            previous.getMatrixAt(index, matrix);
            mesh.setMatrixAt(index, matrix);
            previous.getColorAt(index, color);
            mesh.setColorAt(index, color);
          }
          previous.removeFromParent();
          previous.dispose();
        }
        position
          .set(head.x, head.y, head.z)
          .addScaledVector(right, x)
          .addScaledVector(up, y);
        scale.set(w, h, 1);
        mesh.setMatrixAt(count, matrix.compose(position, quaternion, scale));
        mesh.setColorAt(count++, color.setHex(tint));
      };
      const row = (
        head: { x: number; y: number; z: number },
        value: ReturnType<typeof createStatusMeterState>,
        index: number,
        tint: number,
        trail = false,
        highest = false,
      ) => {
        const y = height * (0.5 + index * 1.25),
          inner = width - border * 2;
        rectangle(head, 0, y, width, height, highest ? 0xf59e0b : 0x101919);
        rectangle(head, 0, y, inner, height - border * 2, 0x68706b);
        rectangle(
          head,
          -inner / 2 + (inner * value.value) / 2,
          y,
          inner * value.value,
          height - border * 2,
          tint,
        );
        if (trail && value.trail > value.value)
          rectangle(
            head,
            -inner / 2 + (inner * (value.value + value.trail)) / 2,
            y,
            inner * (value.trail - value.value),
            height - border * 2,
            0xffe08a,
          );
      };
      for (const fighter of fighters) {
        const record = records.get(fighter.id);
        if (!record) continue;
        const lost = record.health.drain(deltaMs, reducedMotion || !fighter.visible);
        draining ||= lost;
        record.heightPixels = 0;
        if (!fighter.visible) continue;
        // Anchor the bottom edge above the head. On narrow screens the minimum
        // pixel size of a stack can exceed the height of the fighter's face.
        const resources = fighter.show || lost;
        let rows = resources
          ? 1 + Number(record.hasStamina) + Number(record.hasChakra)
          : 0;
        const totalRows = rows + Number(record.threat.value > 0);
        if (!totalRows) continue;
        record.heightPixels = (1 + (totalRows - 1) * 1.25) * height * pixelsPerMetre;
        if (resources) {
          row(fighter.head, record.health, --rows, 0xb22222, true);
          if (record.hasStamina) row(fighter.head, record.stamina, --rows, 0x008000);
          if (record.hasChakra) row(fighter.head, record.chakra, --rows, 0x0000ff);
        }
        if (record.threat.value > 0)
          row(
            fighter.head,
            record.threat,
            totalRows - 1,
            record.highest ? 0xf59e0b : 0xfbbf24,
            false,
            record.highest,
          );
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return draining;
    },
  };
};

type MeterRecord = {
  health: ReturnType<typeof createStatusMeterState>;
  stamina: ReturnType<typeof createStatusMeterState>;
  chakra: ReturnType<typeof createStatusMeterState>;
  threat: ReturnType<typeof createStatusMeterState>;
  hasStamina: boolean;
  hasChakra: boolean;
  highest: boolean;
  heightPixels: number;
};

/** Camera-facing resource anchor supplied by each physical fighter. */
export type CombatMeterFighter = {
  id: string;
  head: { x: number; y: number; z: number };
  visible: boolean;
  show: boolean;
};
