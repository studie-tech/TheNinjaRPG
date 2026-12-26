import alea from "alea";
import {
  BackSide,
  Color,
  DataTexture,
  FogExp2,
  LinearFilter,
  Mesh,
  type PerspectiveCamera,
  RepeatWrapping,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { landscapeClimate } from "@/libs/rendering/world3d/winterLandscape";
import type { worldSunlight } from "@/libs/rendering/worldSunlight";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import type { RenderQuality } from "@/libs/visualEffects";

/** A camera-centred sky renders at the far plane after opaque geometry. The
 * ridges and clouds use directions, so rotating and crossing sectors never
 * expose a texture seam or a moving horizon. */
export const createSectorSky = (scene: Scene, signal: AbortSignal) => {
  const uniforms = {
    skyline: { value: createSkyline() },
    daylight: { value: 1 },
    reflectedSky: { value: false },
    moonlight: { value: 0 },
    arid: { value: 0 },
    snowline: { value: 0 },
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
    uniform bool reflectedSky;
    uniform sampler2D skyline;
    uniform float moonlight, daylight, haze, time, quality, arid, snowline;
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
    float fir(float u,float count,float y,float base,float variation){
      float i=fract(u)*count;
      float seed=hash(vec2(floor(i),12.));
      float height=base+seed*seed*variation;
      float p=y/height;
      float crown=abs(fract(i)-.41-seed*.18);
      float bough=(1.-p)*.32+(fract(4.*p))*.067;
      return clamp(y+(bough-crown)*.040,0.,height);
    }
    vec3 clouds(vec3 sky, vec3 ray, float twilight, float clear){
      // Project wind and light in the same cloud plane, including in the reflected view.
      vec2 p=ray.xz/(ray.y+.42)*4.46+vec2(time*.013,time*.004);
      mat2 turn=mat2(.8,.6,-.6,.8);
      float body=noise(p);
      vec2 curl=turn*p*2.35+5.9;
      if(quality>1.)curl+=clear*snowline*vec2(.45,-.66)*(body-.5);
      float billow=noise(curl);
      float fold=noise(turn*curl*2.39);
      float cloud=.56*body+.25*billow+.19*fold+haze*.18;
      float fringe=0.;
      if(quality>1.){
        // A broad bank sits over the snow. Clear summer skies open between
        // the billows while the same fine grain follows the wind in both.
        fringe=noise(curl*9.6+vec2(fold,billow)*1.9)-.5;
        // Open narrow gaps where the smaller tufts break away from the bank.
        float lobes=.463*body+.337*billow+.20*fold;
        lobes+=snowline*(.036*(fold-body)-.021);
        cloud=mix(cloud+.082*fringe,lobes+.042*fringe+.066-.116*snowline,clear);
      }
      float dense=quality>1. ? .568+.030*clear : .612;
      float cover=smoothstep(.499,dense,cloud)*smoothstep(.049,.15,ray.y);
      if(cover==0.)return sky;
      // Probe the density towards the sun.
      vec2 sun=.15*(lightDir.xz-ray.xz*(.51+lightDir.y));
      float grad=body-noise(p+sun);
      if(quality>1.)grad+=.45*(billow-noise(curl+turn*sun*1.52));
      float lit=smoothstep(-.081,.146,grad);
      float thick=smoothstep(.55,.84,cloud);
      float rim=lit*(1.-smoothstep(.548,.688,cloud));
      vec3 silver=mix(vec3(.073,.10,.215),vec3(1.13,1.15,1.21),daylight);
      vec3 base=mix(vec3(.016,.03,.075),vec3(.201,.312,.63),daylight);
      silver=mix(silver,vec3(1.24,.55,.44),twilight);
      base=mix(base,vec3(.096,.109,.24),twilight);
      if(quality>1.){
        // Thin cloud edges catch light while dense centres stay cool.
        float edge=1.-smoothstep(.544,.619,cloud);
        float warm=.15+.85*twilight;
        rim+=edge*(.13+.34*lit+.25*fringe);
        silver*=mix(vec3(1.),vec3(1.48,.93,.70),warm*daylight);
        base*=vec3(.58,.65,.90);
        lit=smoothstep(.10,.94,lit+.26*(fold-.5)+.24*fringe);
        // A bank turns into the sun along its density gradient. Keep the
        // cool blue along the downwind edge as the bright face moves.
        float under=smoothstep(.49,.74,.53*body+.47*billow+.14*(fold-.5));
        float summer=snowline*clear;
        float winter=clear-summer;
        float roll=1.48*grad+.205*(fold-billow)+.063*fringe;
        float broad=smoothstep(-.039,.142,roll);
        // Faint reflected light softens the dense heart of the cloud.
        float scatter=clamp(.42+2.03*grad+.32*(fold-.5)+.27*(billow-body)-.39*under+.22*fringe,0.,1.);
        float crest=smoothstep(.017,.148,roll+.051*(1.-under));
        float silverLining=1.-smoothstep(.525,.603,cloud);
        lit=mix(lit,.024+.53*broad+.399*scatter+.14*(1.-under),clear);
        rim=mix(rim,.054+.31*broad*(1.-under)+silverLining*(.25+1.31*crest+.75*lit),clear);
        base=mix(base,vec3(.039,.112,.311),summer);
        silver=mix(silver,vec3(1.47,1.31,1.25),summer);
        // Winter light reaches the underside above the snowy pass. The
        // reflected sky colours the unlit hollows, even at a low sun.
        float ember=winter*twilight;
        float amber=ember*(1.-smoothstep(.114,.29,ray.y));
        lit*=1.-.28*winter-.13*amber;
        rim+=amber*.58*silverLining;
        base=mix(base,vec3(.009,.051,.172),winter);
        silver=mix(silver,vec3(1.55,.61,.41),min(1.,ember*2.3));
      }
      vec3 light=mix(base,silver,.09+.79*lit*(1.-.25*thick));
      light+=silver*.41*rim;
      return mix(sky,light,cover*.96);
    }
    void main(){
      vec3 ray=normalize(vRay);
      float y=max(ray.y,0.);
      vec2 dir=normalize(ray.xz+vec2(.0001));
      // Low-angle light catches the edges of clouds before the sky darkens.
      float dusk=4.*daylight*(1.-daylight);
      float lowSun=daylight*(1.-smoothstep(.26,.69,lightDir.y))*(1.-haze);
      float twilight=mix(dusk,1.,lowSun*.48);
      vec3 zenith=mix(vec3(.004,.012,.048),vec3(.023,.16,.60),daylight);
      zenith=mix(zenith,vec3(.046,.074,.22),twilight);
      // Low sun warms the snowy horizon while the upper sky stays cold.
      float clearAir=quality>1.?daylight*(1.-haze):0.;
      float upland=clearAir*snowline;
      float winterGlow=0.;
      if(quality>1.){
        winterGlow=(1.-snowline)*lowSun;
        twilight=mix(twilight,1.,.75*winterGlow);
        zenith=mix(zenith,vec3(.019,.060,.254),(1.-snowline)*daylight);
        zenith=mix(zenith,vec3(.009,.124,.709),upland*.89);
      }
      vec3 colour=mix(horizon,zenith,1.-exp(-y*10.4));
      // The long path through the lower atmosphere scatters sunlight
      // well outside the solar disc. Let the opposite sky stay bluer.
      float scatter=0.;
      if(upland>0.){
        float bearing=.5+.5*dot(dir,lightDir.xz);
        scatter=upland*(.35+.65*bearing);
        float air=1.-smoothstep(.108,.297,y);
        colour+=vec3(.134,.149,.153)*scatter*air;
      }
      if(winterGlow>0.)colour*=1.-winterGlow*vec3(.99,.74,.24)*smoothstep(.119,.197,y);
      float dotSun=clamp(dot(ray,lightDir),0.,1.);
      vec3 glow=mix(vec3(.6,.81,1.),vec3(1.,.79,.48),daylight);
      colour+=glow*(.14+.24*twilight)*pow(dotSun,12.);
      colour+=glow*(.65*pow(dotSun,380.)+2.7*smoothstep(.99934,.99955,dotSun));
      float sunset=exp(-abs(y-.093-.10*winterGlow)*(20.+10.*winterGlow))*(1.+3.7*winterGlow);
      // Stretch the glow across the horizon behind the crests.
      float winter=clearAir-upland;
      vec3 dawn=vec3(.54,.137,.109)*sunset;
      if(winter>0.){
        float band=1.-smoothstep(.0,.098,abs(y-.139));
        dawn=mix(dawn,vec3(1.69,.55,.18)*band,winter);
        colour+=winterGlow*vec3(1.46,.391,.052)*(1.-smoothstep(.121,.179,y));
      }
      colour+=dawn*twilight*(.64+.36*dotSun);
      colour+=vec3(.063,.036,.086)*max(0.,1.-daylight*1.8)*sunset;
      if(daylight<.95 && y>.1){
        vec2 st=ray.xz/(y+.40)*185.;
        colour+=vec3(.9,.91,1.)*step(.979,hash(floor(st)))*(1.-smoothstep(.0,.255,length(fract(st)-.5)))*(1.-daylight);
      }
      // Tsukimori's moon sits behind the cloud deck and mountain cutout.
      if(moonlight>0. && y>.1){
        float dist=length(ray-normalize(vec3(-.26,.267,-1.)));
        float disk=1.-smoothstep(.068,.071,dist);
        float maria=quality>0. && disk>0.?noise(ray.xy*88.):.5;
        colour+=vec3(.46,.79,1.)*moonlight*(.44*exp(-dist*10.)+disk*(1.9-.81*maria));
      }
      if(y>.049 && quality>0.)colour=clouds(colour,ray,twilight,clearAir);
      colour=mix(colour,horizon,haze*(.45+.32*haze));
      if(ray.y<.192){
        float u=atan(-dir.x,-dir.y)*.15915494;
        vec4 cut=texture2D(skyline,vec2(u,.5));
        float ridge=cut.r*.19;
        if(arid>0.){
          // Cancel the fine facets shared by both channels before stepping
          // the plateau. Otherwise isolated peaks turn into vertical spikes.
          float mesa=cut.r-.108*(cut.g-.5);
          float shelf=.052+.018*(cut.b-.35)+.022*smoothstep(.475,.515,mesa)
            +.025*smoothstep(.562,.594,mesa)+.018*smoothstep(.663,.69,mesa)
            +.004*cut.g+.014*mesa;
          float spur=dir.x*dir.y;
          float plateau=.048*abs(2.*spur*(dir.x*dir.x-dir.y*dir.y)+.4*dir.x);
          // A broad, stepped cap is less prone to isolated spires where
          // only one sample of the underlying ridge reaches the top layer.
          float top=quality>1. ? .58*smoothstep(.635,.725,mesa) : smoothstep(.706,.776,mesa);
          shelf+=plateau*top;
          ridge=mix(ridge,shelf,arid);
        }
        if(quality>1.){
          // Vary the passes by bearing so that distant peaks read in
          // groups and their outline stays fixed through the day.
          float spine=4.*dir.x*dir.y*(dir.x*dir.x-dir.y*dir.y);
          float mass=smoothstep(.12,.95,abs(spine));
          ridge-=(1.-mass)*mix(.029,.013,arid)*smoothstep(.072,.15,ridge);
        }
        float fall=ridge-y;
        vec3 valley=horizon;
        if(clearAir>0.){
          // Scattering warms the view towards the sun. Let the opposite
          // slopes recede into blue and the lower valleys fill with dust.
          float bearing=.5+.5*dot(dir,lightDir.xz);
          vec3 highAir=mix(vec3(.070,.161,.382),vec3(.128,.084,.290),arid);
          valley=mix(horizon,highAir,.57+.31*upland);
          valley+=vec3(.47,.157,.065)*lowSun*mix(.17,1.,bearing)*max(1.-snowline,.5*arid);
          valley=mix(horizon,valley,clearAir);
        }
        if(clearAir>0. && fall<.001){
          // Expose a second range through the saddles. Rotate the same
          // wrapped profile to separate the peaks without a new texture.
          float bearing=u+.707;
          vec4 distant=texture2D(skyline,vec2(bearing,.5));
          float alpine=.19*mix(distant.r,smoothstep(0.,1.,distant.r),.78);
          float mesa=distant.r-.06*(distant.g-.5)-.055*abs(dir.x+dir.y);
          float table=.056+.032*(distant.b-.35)+.022*smoothstep(.46,.51,mesa)
            +.026*smoothstep(.56,.59,mesa)+.022*smoothstep(.68,.72,mesa)
            +.006*distant.g+.015*mesa;
          float depth=mix(alpine-.022,table-.008,arid)-y;
          if(depth>-.001){
            // Snow faces and sandstone walls pick up the same cross-light
            // as the near crest. Valley haze separates the two ranges.
            float shift=.002+.19*depth;
            vec4 cutaway=texture2D(skyline,vec2(bearing+shift,.5));
            // Bend the snow line with the adjacent ridge, softening the
            // channels at the crest and where the skyline wraps.
            float aspect=cutaway.r-distant.r;
            float grain=0.;
            if(arid>0.)grain=noise(vec2(324.*dir.x+147.*dir.y+52.*y,227.*y));
            if(arid<1.){
              float ledge=noise(vec2(1920.*u+sign(aspect)*167.*y+1.04*cutaway.g,
                                      104.*y+distant.g));
              float weight=smoothstep(.0,.015,abs(aspect))*(1.-smoothstep(.495,.5,abs(u)));
              grain=mix(mix(distant.g,ledge,weight*(.44+.27*smoothstep(0.,.014,depth))),grain,arid);
            }
            float slope=mix(smoothstep(-.032,.032,aspect+.107*(cutaway.g-.5)),
              smoothstep(-.065,.065,aspect+.042*(grain-.5)),arid);
            float side=dot(lightDir.xz,vec2(-dir.y,dir.x));
            float sun=mix(1.-slope,slope,smoothstep(-.25,.25,side));
            float dust=smoothstep(.002,.059,depth);
            float drift=.38*cutaway.g+.45*grain+.17*distant.g;
            float ice=depth-.012-.056*(drift-.25)+.013*(1.-sun);
            float cap=mix(1.-smoothstep(-.004,.006,ice+.013*(.75-grain)),
              1.-smoothstep(.003,.018,depth+.017*(.65-cutaway.g-.4*grain)),arid);
            // The broad slope determines the light. Small shelves break
            // up the snowfields and cast narrower shadows on the rock.
            float shelf=smoothstep(.35,.68,.59*grain+.41*cutaway.g);
            sun=clamp(.05+.9*sun+.24*(shelf-.5),0.,1.);
            vec3 stone=mix(vec3(.035,.062,.171),vec3(.218,.30,.57),sun);
            vec3 snow=mix(vec3(.16,.27,.54),vec3(.86,.95,1.17),sun);
            vec3 rock=mix(vec3(.049,.072,.191),vec3(.97,.317,.103),sun);
            rock+=vec3(.34,.21,.08)*(1.-smoothstep(.001,.007,depth));
            // Warm, tilted shelves catch light above the shadowed cliff face.
            float bed=fract(y*(49.-64.*y)+.81*distant.b+.10*grain+.14*cutaway.g+.26*dir.y);
            float lip=1.-smoothstep(.031,.153,abs(bed-.47));
            rock*=.57+.31*cutaway.g+.26*grain;
            rock+=vec3(.54,.249,.076)*lip*(.16+.84*sun)*(.35+1.23*grain);
            rock*=.71+.62*smoothstep(.24,.68,.69*cutaway.g+.31*grain);
            stone*=.77+.53*shelf;
            snow*=.65+.49*shelf;
            float rim=(1.-smoothstep(.001,.0035,depth))*cap*sun;
            vec3 range=mix(mix(stone,snow,cap),rock,arid);
            range*=mix(vec3(1.),vec3(.32,.43,.69),winter);
            range+=vec3(.29,.084,.052)*twilight*sun*cap;
            range+=vec3(.51,.21,.115)*rim;
            // The saddle range lies beyond the first bank of mist.
            float airDepth=.34+.41*dust-(.25*arid+.14*winter)*(1.-dust);
            airDepth*=1.-.36*clearAir*(1.-dust);
            range=mix(range,valley,airDepth+.43*upland*(1.-airDepth));
            // More skylight reaches the eye from the distant slopes.
            vec3 airTint=mix(horizon,vec3(.62,.27,.25),arid);
            airTint+=vec3(.19,.064,.035)*winterGlow;
            range=mix(range,airTint,clearAir*(.083+.42*dust));
            range+=vec3(.043,.057,.086)*scatter;
            // Thin air keeps the far ridges visible against the sunset.
            float visibility=mix(clearAir,1.,(1.-snowline)*dusk*(1.-haze));
            visibility*=smoothstep(-.001,.001,depth);
            colour=mix(colour,range,visibility);
          }
        }
        float flank=cut.g;
        float face=.5;
        float seam=flank;
        if(quality>0. && fall>-.003 && y>.036){
          // Probe both sides of the ridge above this pixel to orient the rock
          // faces and snow channels relative to the moving sun.
          float offset=.103*max(0.,fall)+.0017;
          vec4 left=texture2D(skyline,vec2(u-offset,.5));
          vec4 right=texture2D(skyline,vec2(u+offset,.5));
          float side=dot(lightDir.xz,vec2(-dir.y,dir.x));
          float slope=smoothstep(-.022,.025,right.r-left.r+.056*(cut.g-.5));
          face=mix(1.-slope,slope,smoothstep(-.25,.25,side));
          flank=mix(left.g,right.g,slope);
          float incline=quality>1.?1.-.76*arid:1.;
          float fault=noise(vec2(u*1940.+y*277.*incline,y*176.));
          seam=fault;
          if(quality>1.){
            // A broad cliff face turns more slowly than a sharp peak.
            if(arid>0.){
              float bank=smoothstep(-.15,.15,right.r-left.r+.33*(cut.g-.5));
              float aspect=mix(1.-bank,bank,smoothstep(-.25,.25,side));
              face=mix(face,aspect,arid*clearAir);
            }
            // Intersect the ridges with a shallower opposing grain.
            float crosscut=noise(vec2(u*2030.-y*357.*incline,y*220.));
            seam=mix(fault,crosscut,slope);
            seam=clamp(seam+.19*clearAir*(mix(crosscut,fault,slope)-.5),0.,1.);
          }
          seam=mix(seam,flank,smoothstep(.495,.50,abs(u)));
        }
        float ice=flank*.40+seam*.60;
        float snow;
        float line=smoothstep(.107,.157,y);
        if(quality>0.){
          // Long snow tongues cling to shaded gullies above the tree line.
          if(upland>0.)line=mix(line,smoothstep(.083,.142,y+.035*(ice-.49)),upland);
          snow=1.-smoothstep(.0,.003,fall-.041*ice+.009*(1.-face));
          snow=max(snow,smoothstep(.54,.70,ice)*smoothstep(.062,.134,y));
        }else{
          snow=smoothstep(.086,.098,y+ice*.040-fall*.55);
        }
        snow*=mix(1.,line,snowline);
        vec3 rock=mix(vec3(.015,.033,.092),vec3(.064,.112,.216),daylight);
        vec3 cap=mix(vec3(.23,.36,.66),vec3(1.06,1.19,1.43),daylight);
        float relief=.56+face*.86+.41*smoothstep(.36,.64,ice);
        vec3 peak=mix(rock*relief,cap*(.20+.62*face+.22*ice),snow);
        peak+=vec3(.32,.107,.041)*face*twilight*ice;
        if(quality>1. && arid<1.){
          float crest=1.-smoothstep(.0,.004,fall);
          peak*=mix(vec3(.52,.66,.92),vec3(1.),face);
          peak*=mix(vec3(1.),vec3(.23,.33,.55),winter);
          peak+=vec3(.42,.113,.047)*twilight*(snow*face+.69*crest);
          peak*=1.+clearAir*(smoothstep(.31,.61,ice)-.5)*.51;
          peak+=vec3(.87,.26,.12)*winterGlow*face*snow;
          peak+=vec3(.41,.19,.13)*clearAir*face*crest;
        }
        if(arid>0.){
          vec3 shade=mix(vec3(.045,.037,.102),vec3(.153,.065,.148),daylight);
          vec3 sunlit=mix(vec3(.118,.063,.133),vec3(.92,.304,.115),daylight);
          // A tilted bed of rock crosses several buttresses. Break the
          // exposed edges at the same faults that separate the sunlit faces.
          float bed=y*(63.-101.*y)+.58*cut.b+.69*dir.x*dir.y;
          float pillar=smoothstep(.37,.63,cut.g*.73+flank*.27);
          if(quality>1.)bed+=clearAir*(.28*(cut.g-.5)+.35*(flank-.5));
          float layer=fract(bed+.085*seam+.12*pillar);
          float stratum=smoothstep(.46,.61,layer)*(1.-smoothstep(.65,.83,layer));
          stratum*=.15+.85*smoothstep(.32,.68,flank+.24*(seam-.5));
          float ledge=1.-smoothstep(.001,.005,fall);
          vec3 sandstone=mix(shade,sunlit,.045+.58*face+.23*pillar+.145*flank);
          sandstone*=.58+.21*pillar+.20*seam;
          sandstone+=sunlit*(.39*ledge+stratum*(.11+.30*flank));
          if(quality>1.){
            float fissure=(1.-smoothstep(.19,.42,cut.g+.16*(seam-.5)))*(1.-ledge);
            float caprock=1.-smoothstep(.007,.012+.004*flank,fall);
            float joint=smoothstep(.21,.32,layer)*(1.-smoothstep(.32,.46,layer));
            sandstone=mix(sandstone,shade,.46*fissure+.22*joint+.12*(1.-caprock));
            sandstone+=vec3(.54,.27,.12)*daylight*(ledge+face*(.30*stratum+.42*caprock));
            // Scour channels down the cliff below its harder cap. A second
            // shelf disappears into the gullies where the cap breaks away.
            float channel=.67*cut.g+.24*flank+.09*seam;
            float erosion=fall+.046*(.51-channel)+.006*(.5-seam);
            float shelf=1.-smoothstep(.004,.012,erosion);
            float recess=1.-smoothstep(.001,.007,abs(erosion-.014));
            float sun=smoothstep(.19,.81,.76*face+.24*seam+.10*(flank-.5));
            float sill=1.-smoothstep(.001,.007,abs(erosion-.033+.013*(cut.b-.5)));
            vec3 cliff=mix(shade,sunlit,.14+.72*sun+.13*pillar);
            cliff*=.64+.18*flank+.23*pillar-.24*recess;
            cliff+=vec3(.69,.31,.09)*(shelf*(.16+.67*sun)+.37*ledge);
            cliff+=vec3(.28,.11,.04)*(sill*(.05+.71*pillar)+stratum*(1.-shelf)*sun*.37);
            sandstone=mix(sandstone,cliff,clearAir*.84);
          }
          peak=mix(peak,sandstone,arid);
        }
        float veil=.09+.43*haze+.37*(1.-smoothstep(.034,.12,y));
        if(clearAir>0.)veil+=.123*clearAir*smoothstep(.006,.084,fall+.014*(cut.b-.5));
        if(quality>1. && fall>-.001){
          // Lower ridges lose contrast first. Preserve the highest lit edges
          // while scattering the valley colour through the overlapping slopes.
          float summit=smoothstep(.102,.182,ridge);
          float groundMist=1.-smoothstep(.057,.158,y);
          float air=(.053+.19*(1.-summit)+.32*groundMist)*(.39+.61*snowline-.51*arid);
          vec3 moonMist=vec3(.039,.066,.148);
          vec3 vapour=mix(moonMist,valley,daylight);
          // Hold the cool shadows of the upper slopes above the mist.
          air*=1.-clearAir*(.27+.26*upland);
          peak=mix(peak,vapour,(1.-haze)*mix(.27+.25*groundMist,air,daylight));
          // Cross-light exposes the high walls. Keep their shade blue,
          // then soften both sides as they disappear into the valley.
          float flankLight=smoothstep(.22,.80,face+.3*(flank-.5));
          // Break up high snowfields where darker rock cuts across the slope.
          float drifts=smoothstep(.30,.64,seam+.32*(flank-.5));
          flankLight*=1.-.58*winter*(1.-drifts);
          float edge=1.-smoothstep(.0,.001+.008*seam,fall);
          vec3 warm=mix(vec3(1.05,1.,1.),vec3(1.35,.96,.63),arid);
          peak*=mix(vec3(1.),mix(vec3(.42,.55,.82),warm,flankLight),clearAir*(1.-groundMist));
          // Moonlit ribs stand out above the colder haze between ridges.
          float moon=(1.-daylight)*(1.-haze)*(1.-groundMist);
          peak+=vec3(.21,.36,.57)*moon*flankLight*(edge+.53*snow*drifts);
          peak+=vec3(.42,.265,.11)*(upland+winter*.47)*flankLight*(edge+.25*snow*(1.-arid));
          veil*=1.-clearAir*(.61+.17*arid)*(1.-groundMist);
          // Reflection from the desert floor warms the bases of cliffs
          // while snow reflects pink skylight above the valley.
          vec3 bounce=mix(vec3(.083,.012,.007)*winterGlow,vec3(.076,.03,.008),arid);
          peak+=bounce*clearAir*(1.-groundMist)*(.43+2.48*groundMist);
          // Keep the high, lit ribs crisp above the softer floor of each valley.
          vec3 dust=mix(vec3(.255,.349,.643),vec3(.58,.224,.233),arid);
          float drift=(.043+.17*groundMist+.083*(1.-flankLight))*(1.-.49*edge);
          peak=mix(peak,dust,drift*(.51*upland+.34*scatter));
          // Cross-light follows the broken ledges higher up the ridge.
          peak*=1.+clearAir*(.61*drifts-.44)*(1.-groundMist)*(1.-.76*arid);
          peak+=vec3(.56,.29,.12)*clearAir*flankLight*drifts*edge;
        }
        peak=mix(peak,valley,veil);
        colour=mix(colour,peak,smoothstep(-.001,.001,fall));
        vec3 foothills=mix(vec3(.021,.043,.115),vec3(.072,.139,.243),daylight);
        foothills=mix(foothills,mix(vec3(.060,.032,.066),vec3(.50,.209,.154),daylight),arid);
        float forest=cut.a*.138;
        vec3 glen=mix(foothills,horizon,.13+.56*haze+.17*flank);
        float base=ray.y-cut.b*.138;
        float bank=1.-smoothstep(-.001,.001,base);
        if(clearAir>0.){
          // Keep the hillside relief visible through the shallow mist.
          float hillside=smoothstep(-.002,.017,-base-.004*arid+.008*(cut.g-.5));
          float side=dot(lightDir.xz,vec2(-dir.y,dir.x));
          float sunny=smoothstep(-.15,.22,side*(cut.g-.5)+.4*(cut.b-.47));
          glen=mix(glen,valley,clearAir*(.19+.23*sunny));
          bank=mix(bank,hillside*(.86-.21*arid),clearAir);
        }
        colour=mix(colour,glen,bank);
        vec3 pine=mix(vec3(.008,.015,.045),vec3(.023,.069,.112),daylight);
        pine=mix(pine,mix(vec3(.038,.023,.049),vec3(.31,.168,.113),daylight),arid);
        if(quality>0. && arid<1. && y<.10){
          float grove=forest+.007+fir(u,781.,y-forest-.007,0.008,0.009);
          vec3 farPine=mix(pine,horizon,.23+.57*haze);
          if(clearAir>0.)farPine=mix(farPine,valley,clearAir*(.082+.16*cut.b));
          colour=mix(colour,farPine,(1.-arid)*(1.-smoothstep(-.001,.001,ray.y-grove)));
          forest+=(1.-arid)*fir(u,513.,y-forest,.004,.026);
        }
        if(clearAir>0.)pine=mix(pine,valley,clearAir*(.046+.12*cut.g));
        colour=mix(colour,mix(pine,horizon,.11+.61*haze),1.-smoothstep(-.001,.001,ray.y-forest));
        colour=mix(colour,horizon,.95*(1.-smoothstep(.013,.064,ray.y)));
      }
      // The reflection pass uses alpha for scene coverage. Keep the sky
      // colour in RGB so the ice can still reflect it between rooftops.
      gl_FragColor=vec4(colour,reflectedSky ? 0. : 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    }),
  );
  sky.name = "sector-sky";
  sky.frustumCulled = false;
  sky.onBeforeRender = (_renderer, _scene, camera) => {
    uniforms.reflectedSky.value = camera.userData.worldReflection === true;
  };
  sky.renderOrder = 900;
  sky.visible = false;
  sky.raycast = () => {};
  scene.add(sky);
  signal.addEventListener(
    "abort",
    () => {
      sky.removeFromParent();
      uniforms.skyline.value.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
    },
    { once: true },
  );
  const day = new Color("#91b2ec"),
    night = new Color("#586ca6"),
    dusk = new Color("#ffa097"),
    overcast = new Color(),
    sand = new Color("#ffd0a1"),
    wisteria = new Color(1.16, 0.71, 1.31),
    mist = new Color("#648ba5");
  let previous: Iterable<TerrainHex> | undefined;
  let climate: ReturnType<typeof landscapeClimate> = "temperate";
  let last: number | undefined;
  return (
    camera: PerspectiveCamera | undefined,
    sun: ReturnType<typeof worldSunlight>,
    weather: WorldWeather | undefined,
    seconds: number,
    quality: RenderQuality,
    grid?: Iterable<TerrainHex> | ReturnType<typeof landscapeClimate>,
    atmosphere?: "moonlight" | "wisteria",
  ) => {
    sky.visible = !!camera;
    if (!camera) return;
    if (typeof grid === "string") climate = grid;
    else if (grid && grid !== previous) {
      climate = landscapeClimate(grid);
      previous = grid;
    }
    const blend =
      last === undefined || seconds <= last ? 1 : Math.min(1, (seconds - last) * 1.6);
    last = seconds;
    const approach = (value: number, target: number) =>
      value + Math.min(blend, Math.max(-blend, target - value));
    uniforms.arid.value = approach(uniforms.arid.value, climate === "arid" ? 1 : 0);
    uniforms.snowline.value = approach(
      uniforms.snowline.value,
      climate === "winter" ? 0 : 1,
    );
    const strength =
      weather && weather.kind !== "clear" && Number.isFinite(weather.intensity)
        ? Math.min(1, Math.max(0, weather.intensity))
        : 0;
    const haze = weather?.kind === "clouds" ? strength * 0.42 : strength;
    uniforms.moonlight.value = approach(
      uniforms.moonlight.value,
      atmosphere === "moonlight" ? 1 - sun.day : 0,
    );
    uniforms.daylight.value = sun.day;
    uniforms.lightDir.value.set(sun.x, sun.z, -sun.y);
    uniforms.haze.value = haze;
    uniforms.time.value = seconds;
    uniforms.quality.value = quality === "high" ? 2 : quality === "low" ? 0 : 1;
    const skyColour = uniforms.horizon.value;
    skyColour
      .copy(night)
      .lerp(day, sun.day)
      .lerp(sand, 0.19 * uniforms.arid.value * sun.day)
      .lerp(dusk, 3.55 * sun.day * (1 - sun.day));
    // The distant meshes and the foot of the mountains share the fog colour.
    if (quality === "high") {
      const clear = sun.day * (1 - haze);
      skyColour.lerp(mist, (0.25 + 0.19 * uniforms.arid.value) * clear);
      // Sand lifts warm dust into the lower air. Winter ice reflects pink light.
      skyColour.lerp(sand, 0.34 * clear * uniforms.arid.value);
      // Thin desert dust leaves the shaded tree line visible in bright light.
      skyColour.multiplyScalar(1 - 0.17 * clear * uniforms.arid.value);
      skyColour.lerp(dusk, 0.11 * clear * (1 - uniforms.snowline.value));
    }
    overcast
      .set(weather?.kind === "sandstorm" ? "#d1ac78" : "#a2b3c7")
      .multiplyScalar(0.22 + 0.78 * sun.day);
    if (atmosphere === "wisteria") skyColour.multiply(wisteria);
    skyColour.lerp(overcast, haze);
    if (scene.fog instanceof FogExp2) scene.fog.color.copy(skyColour);
  };
};

/** One wrapped row of elevation samples. The channels describe the snow line,
 * broad facets, foothills, and the conifer line in angular space. */
const createSkyline = () => {
  const size = 2048;
  const random = alea("skyline");
  const ring = (count: number) => {
    const heights = Float32Array.from({ length: count }, () => random() - 0.5);
    return (u: number) => {
      const t = u * count;
      const i = Math.floor(t);
      const a = heights[i % count] ?? 0;
      return a + ((heights[(i + 1) % count] ?? 0) - a) * (t - i);
    };
  };
  const crest = ring(32),
    fold = ring(106),
    spur = ring(372),
    jag = ring(963);
  const hill = ring(23),
    wood = ring(62),
    belt = ring(214),
    fir = ring(561);
  // Vary both the height and angular spacing of the ridges around the horizon.
  const range = ring(10),
    bend = ring(9),
    divide = ring(31);
  const samples = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const u = i / size;
    const bearing = (1 + u + 0.057 * bend(u) + 0.013 * divide(u)) % 1;
    const summit = Math.abs(crest(bearing) * 2 + fold(bearing) * 0.43);
    const elevation = range(u);
    const cliff =
      0.426 +
      0.16 * elevation +
      (0.468 + 0.16 * elevation) * summit +
      0.076 * spur(u) +
      0.047 * jag(u);
    const near =
      0.47 + hill(u) * 0.21 + wood(u) * 0.11 + belt(u) * 0.068 + jag(u) * 0.021;
    const timber =
      0.311 + hill(u) * 0.13 + wood(u) * 0.103 + belt(u) * 0.076 + fir(u) * 0.066;
    samples[i * 4] = Math.min(255, Math.round(255 * cliff));
    samples[i * 4 + 1] = Math.round(255 * (0.5 + 0.68 * spur(u) + 0.29 * jag(u)));
    samples[i * 4 + 2] = Math.round(255 * near);
    samples[i * 4 + 3] = Math.round(255 * timber);
  }
  const texture = new DataTexture(samples, size, 1);
  texture.wrapS = RepeatWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
};
