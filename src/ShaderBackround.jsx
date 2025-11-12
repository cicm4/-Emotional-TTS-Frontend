import { useEffect, useRef } from "react";
import p5lib from "p5";

// Simple pass-through vertex and fbm-like fragment with time & rotation
const VERT = `
attribute vec3 aPosition;
void main() {
  gl_Position = vec4(aPosition, 1.0);
}
`;

// HSV helpers and fbm noise (cheap)
const FRAG = `
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform vec4 u_hsbr; // hue[0..360], sat[0..1], bri[0..1], rotSpeed[rad/s]
uniform float u_hue_jitter; // small color breathing

// hash/noise
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  float a=hash(i), b=hash(i+vec2(1.,0.)), c=hash(i+vec2(0.,1.)), d=hash(i+vec2(1.,1.));
  vec2 u=f*f*(3.-2.*f);
  return mix(a,b,u.x)+ (c-a)*u.y*(1.-u.x)+ (d-b)*u.x*u.y;
}
float fbm(vec2 p){
  float v=0.0, a=0.5;
  for(int i=0;i<5;i++){
    v += a*noise(p); p*=2.02; a*=0.5;
  }
  return v;
}

// hsv -> rgb
vec3 hsv2rgb(vec3 c){
  vec3 p = abs(fract(vec3(c.x)*6.0 + vec3(0.,4.,2.)) * 2.0 - 1.0);
  return c.z * mix(vec3(1.), clamp(p - 1.0 + c.y, 0.0, 1.0), c.y);
}

void main(){
  vec2 uv = (gl_FragCoord.xy / u_res.xy) * 2.0 - 1.0;
  uv.x *= u_res.x / u_res.y;

  float t = u_time * 0.10;
  float rot = u_hsbr.w * u_time * 0.25; // slow rotation
  float cs = cos(rot), sn = sin(rot);
  mat2 R = mat2(cs,-sn,sn,cs);
  uv = R * uv;

  // domain warp
  vec2 p = uv * 1.5;
  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, -t)));
  vec2 r = vec2(fbm(p + 4.0*q + vec2(1.7, 9.2) + t),
                fbm(p + 4.0*q + vec2(8.3, 2.8) - t));

  float n = fbm(p + 4.0*r);
  float m = fbm(p*0.5 - 3.0*q + 2.0*t);

  // hue breathing around base hue
  float baseHue = (u_hsbr.x + u_hue_jitter * 360.0 * (n-0.5)) / 360.0;
  float sat = clamp(u_hsbr.y * (0.8 + 0.2*m), 0.0, 1.0);
  float bri = clamp(u_hsbr.z * (0.75 + 0.25*n), 0.0, 1.0);

  vec3 col = hsv2rgb(vec3(fract(baseHue), sat, bri));
  gl_FragColor = vec4(col, 1.0);
}
`;

export default function ShaderBackground({
                                             width,
                                             height,
                                             hsbr,          // {hue:0..360, saturation:0..100, brightness:0..100, rotationSpeed:0..2}
                                             lerpSpeed=0.08 // smoothing toward target
                                         }) {
    const hostRef = useRef(null);
    const p5Ref = useRef(null);
    const shaderRef = useRef(null);
    const targetRef = useRef({h:210,s:0.45,b:0.70,r:0.4});
    const currentRef = useRef({h:210,s:0.45,b:0.70,r:0.4});

    // update target on prop change
    useEffect(() => {
        if (!hsbr) return;
        targetRef.current = {
            h: hsbr.hue,
            s: Math.max(0, Math.min(1, hsbr.saturation/100)),
            b: Math.max(0, Math.min(1, hsbr.brightness/100)),
            r: Math.max(0, Math.min(2, hsbr.rotationSpeed)),
        };
    }, [hsbr]);

    useEffect(() => {
        const sketch = (p) => {
            let sh;

            p.setup = () => {
                p.pixelDensity(1);
                p.createCanvas(width || window.innerWidth, height || window.innerHeight, p.WEBGL);
                sh = p.createShader(VERT, FRAG);
                shaderRef.current = sh;
                p.noStroke();
            };

            p.windowResized = () => {
                p.resizeCanvas(width || window.innerWidth, height || window.innerHeight);
            };

            p.draw = () => {
                // smooth toward target to avoid jumps
                const cur = currentRef.current, tgt = targetRef.current;
                cur.h = cur.h + (tgt.h - cur.h) * lerpSpeed;
                cur.s = cur.s + (tgt.s - cur.s) * lerpSpeed;
                cur.b = cur.b + (tgt.b - cur.b) * lerpSpeed;
                cur.r = cur.r + (tgt.r - cur.r) * lerpSpeed;

                p.shader(sh);
                sh.setUniform("u_res", [p.width, p.height]);
                sh.setUniform("u_time", p.millis()/1000.0);
                sh.setUniform("u_hsbr", [cur.h, cur.s, cur.b, cur.r]);
                sh.setUniform("u_hue_jitter", 0.06); // subtle variation
                p.rect(-p.width/2, -p.height/2, p.width, p.height);
            };
        };

        const inst = new p5lib(sketch, hostRef.current);
        p5Ref.current = inst;
        return () => {
            try { inst.remove(); } catch { /* empty */ }
        };
    }, [width, height, lerpSpeed]);

    return <div ref={hostRef} style={{position:"fixed", inset:0, zIndex:-1}} />;
}
