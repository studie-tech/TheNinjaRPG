import type { IUniform, Material } from "three";
import { ShaderLib } from "three";

/** Run the material hook against fresh standard shader sources and uniforms without a GPU. */
export const compile = (material: Material) => {
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: {} as Record<string, IUniform>,
  };
  material.onBeforeCompile(
    shader as Parameters<Material["onBeforeCompile"]>[0],
    {} as never,
  );
  return shader;
};
