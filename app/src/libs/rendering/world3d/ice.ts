import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

export const iceVertex = `
  attribute vec3 iceCell;
  varying vec3 vIceCell;
  varying vec3 vIcePosition;
`;

export const iceProjection = `
  vIceCell = vec3(iceCell.xy / 126.0, normal.y > 0.985 ? iceCell.z : -iceCell.z);
  vIcePosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

// Each opposing pair of hex sides shares a projected coordinate. The mask
// prevents interior seams and the distance is linear across the entire cell.
export const iceFunctions = `
  varying vec3 vIceCell;
  varying vec3 vIcePosition;
  uniform sampler2D worldIceReflection;
  uniform mat4 worldIceMatrix;
  uniform float worldIceHeight;
  uniform float worldIceOpacity;

  float iceBankDistance() {
    int banks = int(vIceCell.z + 0.5) - 1;
    if (banks == 0) return 2.0;
    vec3 n = vec3(vIceCell.y, vIceCell.x + 0.5 * vIceCell.y, vIceCell.x - 0.5 * vIceCell.y);
    float edge = 0.0;
    if ((banks & 1) != 0) edge = max(edge, n.x);
    if ((banks & 2) != 0) edge = max(edge, -n.x);
    if ((banks & 4) != 0) edge = max(edge, n.y);
    if ((banks & 8) != 0) edge = max(edge, n.z);
    if ((banks & 16) != 0) edge = max(edge, -n.z);
    if ((banks & 32) != 0) edge = max(edge, -n.y);
    return (1.0 - edge) * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2};
  }

  // Three frost fronts meet along branching seams. Each triangle shares
  // its random corner weights with its neighbours, including across hexes.
  vec2 iceFissures(vec2 p, vec2 grain) {
    vec2 grid = mat2(0.61, -0.36, 0.02, 0.71) * p + (grain - 0.44) * 0.09;
    vec2 cell = floor(grid) + vec2(17.0, 89.0);
    vec2 f = fract(grid);
    float third = 1.0 - f.x - f.y;
    float upper = step(0.0, -third);
    vec2 weights = mix(f, 1.0 - f.yx, upper);
    vec3 plate = bankSeed(cell + upper) * abs(third)
               + bankSeed(cell + vec2(1.0, 0.0)) * weights.x
               + bankSeed(cell + vec2(0.0, 1.0)) * weights.y;
    vec3 split = plate - plate.yzx;
    vec3 aa = max(fwidth(split), vec3(0.0004));
    vec3 visible = step(plate.zxy, max(plate, plate.yzx));
    // The thin film splinters into wider white chips at three-way junctions.
    float junction = 1.0 - smoothstep(0.009, 0.078, max(abs(split.x), abs(split.y)));
    vec3 width = min(aa * 2.2, vec3(0.0018 + 0.008 * junction) + aa * 0.76);
    vec3 rim = 1.0 - smoothstep(vec3(0.0), width, abs(split));
    vec3 intensity = smoothstep(vec3(0.23), vec3(0.52), grain.yxy);
    vec3 coverage = visible * min(vec3(1.0), (0.006 + 0.012 * junction) / aa);
    float line = dot(rim * intensity, coverage);
    float tilt = 0.0;
    if (worldSurfaceClose) {
      // Chipped facets catch light on either side of a fault. Use the same
      // plate boundaries so they fade with the hairline at grazing angles.
      vec3 chip = 1.0 - smoothstep(width, width + 0.016, abs(split));
      float grains = smoothstep(0.42, 0.58, grain.x);
      line += dot(chip, coverage) * (0.012 + 0.17 * grains + 0.085 * junction);
      if (worldHigh) {
        // The leading front defines one pane. Feather its tilt to zero at
        // the fracture so adjacent panes share the same anti-aliased rim.
        vec3 lead = plate - max(plate.yzx, plate.zxy);
        vec3 pane = smoothstep(vec3(0.0), max(aa, aa.zxy) + 0.03, lead);
        tilt = dot(pane, vec3(-0.9, 0.12, 0.95));
      }
    }
    return vec2(min(1.0, line), tilt);
  }

  // The top of a stone sits closer to the ice, so refraction shifts the
  // foot farther towards the viewer. Fade the contact before the cell edge.
  vec3 iceStones(vec3 gravel, vec2 bed, vec2 eye, float pool, float footprint, float scale) {
    vec2 grid = bed * scale;
    float aa = max(0.008, footprint * scale);
    vec3 pick = bankSeed(floor(grid));
    vec2 cell = fract(grid) - 0.5;
    vec2 p = cell + (pick.xy - 0.5) * 0.196;
    vec2 axis = normalize(vec2(1.0, pick.z * 1.86 - 0.93));
    vec2 q = vec2(dot(p,axis), dot(p,vec2(-axis.y,axis.x)));
    q.y *= 1.02 + 0.33 * pick.x;
    float radius = 0.251 + 0.101 * pick.y;
    float d = max(max(abs(q.x),abs(q.y)),dot(abs(q),vec2(0.67,0.79)));
    float rock = 1.0 - smoothstep(radius - aa, radius + aa, d);
    float crown = 1.0 - smoothstep(radius * 0.52 - aa, radius * 0.61 + aa, d + 0.45 * dot(p,eye));
    float face = smoothstep(-aa,aa, p.y - p.x*(pick.z - 0.5));
    float shade = 1.0 - smoothstep(0.0, 0.12 + aa, d - radius);
    float mask = (0.54 + 0.46 * pool) * (1.0 - smoothstep(0.10,0.23,aa));
    mask *= 1.0 - smoothstep(0.42,0.5,max(abs(cell.x),abs(cell.y)));
    vec3 stone = mix(vec3(0.104,0.069,0.06) * (0.3 + 0.94 * face), vec3(0.238,0.158,0.125), crown);
    stone *= 0.55 + 0.76 * pick.z;
    stone += vec3(0.62,0.45,0.29) * face * crown * (1.0 - crown);
    return mix(gravel * (1.0 - shade * mask * 0.52), stone, rock * mask);
  }

  vec3 iceColour(vec2 p, float shore, out float frost, out vec3 ripple) {
    // Keep fractures in world space across presets. Cull the seams first,
    // before evaluating the three plate seeds on a distant sheet.
    vec2 span = fwidth(p);
    float footprint = max(span.x, span.y);
    float seams = 0.0;
    vec3 grain = vec3(0.44);
    if (worldTerrainDetail > 0.0) {
      seams = worldSurfaceClose ? 1.0 - smoothstep(0.022, 0.084, footprint)
                                : 0.91 * (1.0 - smoothstep(0.013, 0.038, footprint));
      // Offset the surface grain across broad, oblique bands of clear ice.
      grain.x = texture2D(worldTerrainSurface, mat2(0.036,0.029,-0.025,0.047) * p).r;
      grain.y = texture2D(worldTerrainSurface, p / 4.13 + vec2(0.34,-0.21) * grain.x).r;
      if (worldSurfaceClose && seams > 0.0)
        grain.z = mix(grain.z, texture2D(worldTerrainSurface, p / 0.83).r, seams);
    }
    float detail = worldSurfaceClose ? seams : 0.0;
    float basin = smoothstep(0.31, 0.69, grain.x);
    vec3 deep = mix(vec3(0.003, 0.044, 0.084), vec3(0.009, 0.169, 0.222), basin);
    float margin = shore + (grain.x - 0.5) * 0.55 + (grain.y - 0.5) * 0.36 + (grain.z - 0.5) * 0.13;
    float shallow = 1.0 - smoothstep(0.16, 1.53, margin);
    vec3 colour = mix(deep, vec3(0.022, 0.232, 0.297), shallow * 0.84);
    colour *= 0.74 + grain.y * 0.52;
    float powder = smoothstep(0.51, 0.66, dot(grain, vec3(0.43,0.34,0.23)));
    float shelf = 1.0 - smoothstep(0.025, 0.16 + grain.z * 0.34, margin);
    frost = max(shelf, powder * 0.65);
    if (detail > 0.0) {
      if (shallow > 0.0) {
        // The bank is below the top sheet. Offset only the submerged stones
        // by the horizontal component of the refracted view ray.
        vec2 towardEye = isOrthographic ? vec2(viewMatrix[0].z,viewMatrix[2].z) : normalize(cameraPosition - vIcePosition).xz;
        vec2 bed = p - towardEye * 0.26 + grain.yz * (worldHigh ? 0.075 : 0.15);
        // Dark pockets between stones give the bank depth under the glass.
        float pool = smoothstep(0.27, 0.55, grain.y + 0.28 * (grain.z - 0.44));
        vec3 stones = colour * (0.26 + 0.78 * pool);
        float clarity = shallow;
        if (worldHigh) {
          const mat2 turn = mat2(0.8,-0.6,0.6,0.8);
          vec2 grid = turn * bed, eye = turn * towardEye;
          stones = iceStones(stones, grid, eye, pool, footprint, 2.12);
          stones = iceStones(stones, grid, eye, pool, footprint, 0.914);
          clarity = 1.0 - smoothstep(0.93,1.53,margin);
        } else {
          stones = beachPebbles(stones, bed * 2.85, 0.24 + 0.67 * pool);
          stones = beachPebbles(stones, bed * 1.18, 0.47 + grain.x * 0.72);
        }
        vec3 submerged = stones * vec3(0.22, 0.68, 0.89) + vec3(0.002, 0.024, 0.056);
        if (worldHigh) submerged += vec3(0.0,0.037,0.024) * smoothstep(0.038,0.12,stones.b);
        colour = mix(colour, submerged, clarity * detail);
        // Wind-driven snow breaks into patches along the outer shelf.
        float drift = 1.0 - smoothstep(0.05, 0.77, margin + 0.62 * (grain.y - 0.44));
        float rime = drift * smoothstep(0.42, 0.57, grain.z) * detail;
        frost = max(frost, rime);
        colour += vec3(0.29, 0.39, 0.45) * rime;
      }
      float lip = 1.0 - smoothstep(0.0, 0.036 + fwidth(margin), abs(margin - 0.19));
      colour += vec3(0.29, 0.38, 0.43) * lip * detail;
      // Patches of trapped air sit between clear blue lenses. The packed
      // fine grain already fades to its mean when the camera pulls back.
      float lens = smoothstep(0.28, 0.57, grain.y + 0.45 * (grain.x - 0.44));
      colour *= mix(vec3(1.0), mix(vec3(0.61, 0.6, 0.79), vec3(1.04, 1.13, 1.1), lens), detail);
      float sparkle = smoothstep(0.51, 0.695, grain.z) * smoothstep(0.39, 0.61, grain.y);
      colour += vec3(0.38, 0.58, 0.67) * sparkle * detail;
    }
    // Tiny chips interrupt the edge without dragging it across the lake.
    grain.x += (grain.z - 0.44) * 0.42 * detail;
    vec2 fault = seams > 0.0 ? iceFissures(p, grain.xy) * seams : vec2(0.0);
    float cracks = fault.x;
    if (worldHigh && detail > 0.0) {
      // Deeper panes expose blue water under the ice. Keep the snow shelf
      // and the stones visible where the sheet meets the bank.
      frost *= 1.0 - 0.73 * shallow * detail * smoothstep(0.26,0.54,margin);
      // Air along the fault catches light before the broad panes do. Keep
      // solid white snow and clear stretches at their original coverage.
      cracks += 0.72 * cracks * (1.0 - cracks);
      float pane = detail * (1.0 - 0.73 * shallow);
      colour *= 1.0 + pane * (vec3(-0.34,-0.18,-0.06) + vec3(0.26,0.33,0.16) * fault.y);
    }
    if (!worldSurfaceClose) {
      // Tint the clear lenses and trap pale bubbles along the fracture.
      // Both signals come from the two coarse samples on simple materials.
      float lens = smoothstep(0.32,0.63,grain.y + 0.38 * (grain.x - 0.44));
      colour *= mix(vec3(0.42,0.72,1.05),vec3(0.73,1.36,1.29),lens);
      colour += vec3(0.012,0.075,0.085) * fault.y * seams;
      cracks += 0.62 * cracks * (1.0 - cracks);
    }
    frost = max(frost, cracks);
    ripple = vec3(grain.yz - 0.44, fault.y);
    vec3 snow = vec3(0.53, 0.68, 0.77) * (0.54 + 0.94 * grain.z);
    return mix(colour, snow, frost) + vec3(0.88, 1.07, 1.36) * cracks;
  }
`;

// Raised ledges encode centimetres below the top. Coastal ice starts at sea level.
// Offset along Z, between the hex diagonals, so no wall stretches the grain into lines.
const iceWall = `
  if (vIceCell.z < -0.5) {
    float depth = vTransition.b > 0.99 && vTransition.a < 0.01
      ? vTransition.r * 2.55 : max(0.0, -vBank.y);
    float cap = smoothstep(0.15, 0.79, vTerrainSurface.z);
    vec2 grain = vec2(0.44);
    if (worldTerrainDetail > 0.0) {
      vec2 p = vIcePosition.xz;
      grain.x = texture2D(worldTerrainSurface, p / 1.84 + vec2(0.0, 0.86 * depth)).r;
      if (worldSurfaceClose)
        grain.y = texture2D(worldTerrainSurface, p / 0.53 - vec2(0.0, 3.2 * depth)).r;
    }
    float drift = dot(grain - 0.44, vec2(0.14,0.09));
    float frost = 1.0 - smoothstep(0.0, 0.068, depth - drift);
    float scatter = smoothstep(0.16, 0.74, grain.x + 0.28 * (grain.y - 0.44));
    vec3 wall = mix(vec3(0.022,0.103,0.182), vec3(0.082,0.266,0.39), scatter);
    wall *= 1.0 - 0.52 * smoothstep(0.015,0.36,depth - drift);
    diffuseColor.rgb = mix(wall, vec3(0.46,0.69,0.81), 0.59 * frost + 0.21 * cap);
    roughnessFactor = 0.69;
  }
`;

// On a partial thaw the open water is on the same reflection plane. Its
// existing wave coordinates disturb the mirror while the sheet stays fixed.
const openWater = `
  if (liquid > 0.0 && worldSurfaceClose && worldIceOpacity > 0.0 &&
      abs(vIcePosition.y - worldIceHeight) < 0.01) {
    float range = dot(vViewPosition, vViewPosition);
    float bank = vWaterLive > 0.5 ? smoothstep(0.0, 0.26, vWaterShore) : 1.0;
    openLake = bank * (1.0 - smoothstep(400.0, 1296.0, range));
    iceDistortion = mix(iceDistortion, current * vec2(0.009, 0.047), liquid);
  }
`;

/** Generate the surface shader for continuous ice or a mixed shoreline. */
export const iceSurface = (kind: "sheet" | "mixed" | "frozen") => `
  float iceFrost = 0.0;
  float iceTilt = 0.0;
  float openLake = 0.0;
  ${kind === "mixed" ? "float sheet = 1.0 - liquid;" : "const float sheet = 1.0;"}
  vec2 iceDistortion = vec2(0.0);
  if (vIceCell.z > 0.5) {
    float shore = iceBankDistance();
    ${kind === "sheet" ? `shore = min(shore, vBank.x * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2});` : ""}
    ${
      kind === "mixed"
        ? `
    // The six bank flags include open water. Fade the shallow bed and
    // snow shelf into deep water as the sheet approaches the thaw line.
    vec3 basin = diffuseColor.rgb;
    if (detailedThaw) {
      shore += (1.0 - vWaterShore) * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2};
    }`
        : ""
    }
    vec3 ripple;
    diffuseColor.rgb = iceColour(vIcePosition.xz, shore, iceFrost, ripple);
    iceDistortion = ripple.xy * vec2(0.004, 0.014);
    if (worldHigh && worldSurfaceClose) {
      // Uneven ice breaks up reflected lanterns without moving the cracks.
      iceTilt = ripple.z * (1.0 + ripple.x * 1.5);
      iceDistortion += vec2(ripple.y * 0.003, iceTilt * 0.003 + ripple.y * 0.017);
    }
    ${
      kind === "mixed"
        ? `
    if (detailedThaw) {
      // Broken rims stay fixed while the exposed water moves. The fine
      // chips share the two scales of grain used for the sheet's fractures.
      float cut = clamp(0.082 + dot(ripple.xy, vec2(0.39, 0.25)), 0.022, 0.21);
      float d = vWaterShore - cut;
      float aa = max(fwidth(vWaterShore), 0.003);
      float slush = smoothstep(-0.15, 0.16, ripple.y + 0.63 * ripple.x);
      float edge = 1.0 - smoothstep(0.0, 0.016 + aa + 0.032 * slush, abs(d));
      float crust = edge * (0.26 + 0.74 * slush) * (1.0 - smoothstep(0.029, 0.10, aa));
      crust *= smoothstep(0.0, 0.065, vWaterShore);
      diffuseColor.rgb = mix(basin, diffuseColor.rgb, sheet);
      diffuseColor.rgb += vec3(0.39, 0.56, 0.65) * crust;
      iceFrost = max(iceFrost * sheet, crust);
    } else {
      float wet = vWaterShore + dot(ripple.xy, vec2(2.18, 0.86)) * (1.0 - vWaterShore);
      float thaw = 1.0 - smoothstep(0.01, 0.31, wet);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.017, 0.106, 0.143), thaw * 0.89);
      iceFrost *= 1.0 - thaw;
    }`
        : ""
    }
    // Frosted shallows scatter reflected light close to the bank.
    iceFrost = max(iceFrost, 0.42 * (1.0 - smoothstep(0.09, 1.12, shore)));
    roughnessFactor = mix(0.22, 0.83, iceFrost);
  }
  ${kind === "sheet" ? iceWall : kind === "mixed" ? openWater : ""}
`;

// The reflected image is linear. Keep it upstream of fog, tone mapping and
// display conversion and fade the border where the distorted UV leaves the lake.
export const iceLight = `
  if (vIceCell.z > 0.5 || openLake > 0.0) {
    float grazing = 1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0);
    float fresnel = grazing * grazing * grazing;
    vec3 reflected = outgoingLight;
    vec3 lake = outgoingLight * mix(vec3(1.0), vec3(0.24,0.35,0.44), worldIceOpacity);
    if (sheet > 0.0) {
      // A broad sun highlight must not wash out the ice sheet from above.
      vec3 sun = max(vec3(0.0),reflectedLight.directSpecular);
      outgoingLight -= sheet * sun * sun / (sun + 0.14);
      vec3 sky = vec3(0.21,0.33,0.51) * min(irradiance, vec3(1.0));
      reflected = outgoingLight + sky * (0.035 + 0.24 * fresnel);
      if (worldSurfaceClose && worldTerrainDetail > 0.0) {
        if (worldHigh) {
          // Clear ice absorbs the warm end of the spectrum below the surface.
          // Leave snow, lifted facets and the village reflection above it.
          float depth = (1.0 - iceFrost) * (1.0 - fresnel);
          reflected *= 1.0 - vec3(0.84,0.18,0.07) * depth;
          reflected += sky * (0.43 * grazing * max(0.0, iceTilt));
          // Light scattered below the cracks gives deep blue ice a cyan core.
          reflected += depth * vec3(0.004,0.032,0.042) * min(irradiance,vec3(1.0));
        }
        // Green-blue light scatters back through the shallow layers.
        float transmission = smoothstep(0.06,0.28,diffuseColor.g) * (1.0 - fresnel);
        reflected += min(irradiance,vec3(0.49)) * vec3(0.011,0.23,0.093) * transmission;
      }
    }
    reflected = mix(lake, reflected, sheet);
    if (worldIceOpacity > 0.0 && abs(vIcePosition.y - worldIceHeight) < 0.01) {
      vec4 projected = worldIceMatrix * vec4(vIcePosition, 1.0);
      if (projected.w > 0.0) {
        vec2 uv = projected.xy / projected.w + iceDistortion * (0.32 + 1.34 * grazing);
        vec2 edge = min(uv, 1.0 - uv);
        float inside = smoothstep(0.0, 0.018, min(edge.x,edge.y));
        vec4 reflection = texture2D(worldIceReflection, uv);
        vec3 mirror = reflection.rgb;
        // Retain warm windows and dark silhouettes, tempering reflected clouds.
        float clouds = smoothstep(0.19,0.74,min(mirror.r,min(mirror.g,mirror.b)));
        // The rough sheet scatters broad reflections more than open water.
        float scatter = sheet * (0.13 + 0.38 * iceFrost);
        float strength = mix(0.045 + 0.19 * fresnel, 0.012 + 0.051 * fresnel, clouds);
        // Frozen panes scatter the sky more than reflected architecture.
        strength *= (1.0 - scatter) * (1.0 - 0.18 * sheet * (1.0 - reflection.a));
        // The rough facets split warm lamp reflections into glints at grazing angles.
        float warm = smoothstep(0.21,0.82,mirror.r - mirror.b) * (1.0 - clouds);
        float glint = 1.0 + grazing * clamp(iceDistortion.y * 45.0, -0.44, 0.52);
        if (worldHigh && worldSurfaceClose) {
          // Only the foreground can cast amber glints. The sky has zero
          // coverage, even when a sunset cloud has the colour of a lamp.
          warm *= smoothstep(0.005, 0.12, mirror.g - mirror.b);
          warm += 0.62 * sheet * warm * (1.0 - warm);
          warm *= reflection.a;
          // Dark foreground silhouettes displace the blue subsurface light.
          // Leave sky and frosted margins diffuse.
          strength += 0.55 * reflection.a * sheet * (1.0 - clouds) * (1.0 - scatter);
          mirror *= 1.0 + vec3(0.13,0.39,0.21) * warm * sheet;
        }
        mirror *= mix(vec3(0.48, 0.76, 0.94), vec3(1.17, 0.92, 0.66) * glint, warm);
        reflected = mix(reflected, mirror, mix(strength,0.74,warm) * inside * worldIceOpacity);
      }
    }
    float coverage = mix(openLake, 1.0 - iceFrost, sheet);
    outgoingLight = mix(outgoingLight, reflected, coverage);
  }
`;
