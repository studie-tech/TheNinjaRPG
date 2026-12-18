import {
  BackSide,
  Color,
  FogExp2,
  Mesh,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import type { worldSunlight } from "@/libs/rendering/worldSunlight";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import type { RenderQuality } from "@/libs/visualEffects";

/** A camera-centred sky renders at the far plane after opaque geometry. The
 * ridges and clouds use directions, so rotating and crossing sectors never
 * expose a texture seam or a moving horizon. */
export const createSectorSky = (scene: Scene, signal: AbortSignal) => {
  const uniforms = {
    daylight: { value: 1 },
    haze: { value: 0 },
    time: { value: 0 },
    quality: { value: 1 },
    lightDir: { value: new Vector3() },
    horizon: { value: new Color() },
  };
  const sky = new Mesh(
    new SphereGeometry(1, 36, 22),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms,
      vertexShader: `
    varying vec3 vRay;
    void main() {
      vRay=position;
      vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      gl_Position=clip.xyww;
    }`,
      fragmentShader: `
    varying vec3 vRay;
    uniform vec3 lightDir, horizon;
    uniform float daylight, haze, time, quality;
    float hash(vec2 p){
      vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      a+=dot(a,a.yzx+33.33);
      return fract((a.x+a.y)*a.z);
    }
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                 mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
    }
    float layers(vec2 p){
      float a=noise(p)*.57+noise(p*2.15+8.7)*.29;
      if(quality>0.)a+=noise(p*4.25)*.14;
      if(quality>1.)a+=noise(p*9.15)*.055;
      return a;
    }
    void main(){
      vec3 ray=normalize(vRay);
      float y=max(ray.y,0.);
      vec2 dir=normalize(ray.xz+vec2(.0001));
      float twilight=4.*daylight*(1.-daylight);
      vec3 zenith=mix(vec3(.006,.013,.054),vec3(.044,.30,.71),daylight);
      vec3 colour=mix(horizon,zenith,smoothstep(0.,.86,sqrt(y)));
      float dotSun=clamp(dot(ray,lightDir),0.,1.);
      vec3 glow=mix(vec3(.6,.81,1.),vec3(1.,.79,.48),daylight);
      colour+=glow*(.18+.28*twilight)*pow(dotSun,12.);
      colour+=glow*(.65*pow(dotSun,380.)+2.7*smoothstep(.99934,.99955,dotSun));
      if(daylight<.95 && y>.1){
        vec2 st=ray.xz/(y+.40)*185.;
        colour+=vec3(.9,.91,1.)*step(.987,hash(floor(st)))*(1.-smoothstep(.0,.19,length(fract(st)-.5)))*(1.-daylight);
      }
      if(y>.035 && quality>0.){
        vec2 p=ray.xz/(y+.085)*1.25+vec2(time*.013,time*.004);
        float cloud=layers(p)+haze*.18;
        float edge=smoothstep(.44,.55,cloud);
        float shade=smoothstep(.54,.8,cloud);
        vec3 cloudLight=mix(vec3(.07,.10,.19),vec3(1.6,1.52,1.38),daylight);
        vec3 cloudDark=mix(vec3(.02,.034,.08),vec3(.38,.56,.73),daylight);
        colour=mix(colour,mix(cloudLight,cloudDark,shade),edge*smoothstep(.035,.18,y)*.92);
      }
      colour=mix(colour,horizon,haze*.72);
      if(ray.y<.27){
        float ridge=.025+.195*layers(dir*6.8+3.1)+noise(dir*53.)*.014;
        float nearRidge=.012+.084*layers(dir*9.2+20.)+.007*noise(dir*170.);
        vec3 rock=mix(vec3(.025,.034,.08),vec3(.15,.295,.42),daylight);
        vec3 top=mix(rock,horizon,smoothstep(.128,.182,ray.y+.022*noise(dir*97.))*.83);
        colour=mix(colour,mix(top,horizon,.47+.41*haze),1.-smoothstep(ridge-.001,ridge+.001,ray.y));
        vec3 forest=mix(vec3(.018,.022,.05),vec3(.075,.21,.23),daylight);
        colour=mix(colour,mix(forest,horizon,.32+.47*haze),1.-smoothstep(nearRidge-.001,nearRidge+.001,ray.y));
        colour=mix(colour,horizon,.6*(1.-smoothstep(-.02,.08,ray.y)));
      }
      gl_FragColor=vec4(colour,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    }),
  );
  sky.name = "sector-sky";
  sky.frustumCulled = false;
  sky.renderOrder = 900;
  sky.visible = false;
  sky.raycast = () => {};
  scene.add(sky);
  signal.addEventListener(
    "abort",
    () => {
      sky.removeFromParent();
      sky.geometry.dispose();
      sky.material.dispose();
    },
    { once: true },
  );
  const day = new Color("#bce0f6"),
    night = new Color("#38416d"),
    dusk = new Color("#ffc18c"),
    overcast = new Color();
  return (
    camera: PerspectiveCamera | undefined,
    sun: ReturnType<typeof worldSunlight>,
    weather: WorldWeather | undefined,
    seconds: number,
    quality: RenderQuality,
  ) => {
    sky.visible = !!camera;
    if (!camera) return;
    const strength =
      weather && weather.kind !== "clear"
        ? Math.min(1, Math.max(0, weather.intensity))
        : 0;
    const haze = weather?.kind === "clouds" ? strength * 0.42 : strength;
    uniforms.daylight.value = sun.day;
    uniforms.lightDir.value.set(sun.x, sun.z, -sun.y);
    uniforms.haze.value = haze;
    uniforms.time.value = seconds;
    uniforms.quality.value = quality === "high" ? 2 : quality === "auto" ? 1 : 0;
    const skyColour = uniforms.horizon.value;
    skyColour
      .copy(night)
      .lerp(day, sun.day)
      .lerp(dusk, 3.55 * sun.day * (1 - sun.day));
    overcast
      .set(weather?.kind === "sandstorm" ? "#d1ac78" : "#a2b3c7")
      .multiplyScalar(0.22 + 0.78 * sun.day);
    skyColour.lerp(overcast, haze);
    if (scene.fog instanceof FogExp2) scene.fog.color.copy(skyColour);
  };
};
