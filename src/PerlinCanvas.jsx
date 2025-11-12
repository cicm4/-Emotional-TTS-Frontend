import React, { useEffect, useRef } from "react";
import p5 from "p5";

/**
 * Renders a Perlin “sea” as a full-screen color field.
 * Params:
 *  - hue, saturation, brightness: set the base palette
 *  - rotationSpeed: controls animation speed (phase advance)
 */
export default function PerlinCanvas({ params }) {
    const hostRef = useRef(null);
    const instRef = useRef(null);
    const target = useRef({ hue:210, sat:45, bri:70, rot:0.4 });
    const clearFrames = useRef(0);

    // accept backend params and trigger a short hard-clear on big changes
    useEffect(() => {
        if (!params) return;
        const prev = target.current;
        const next = {
            hue: params.hue ?? prev.hue,
            sat: params.saturation ?? prev.sat,
            bri: params.brightness ?? prev.bri,
            rot: params.rotationSpeed ?? prev.rot,
        };
        const dh = Math.abs(((next.hue - prev.hue) % 360 + 540) % 360 - 180);
        const ds = Math.abs(next.sat - prev.sat);
        const db = Math.abs(next.bri - prev.bri);
        const dr = Math.abs(next.rot - prev.rot);
        target.current = next;
        if (dh > 4 || ds > 4 || db > 4 || dr > 0.08) clearFrames.current = 6;
    }, [params]);

    useEffect(() => {
        const sketch = (p) => {
            let w, h, t = 0;
            // cell size: smaller = more detail, higher cost
            let cell = 4;
            let cols = 0, rows = 0;
            // eased live values
            let hue = 210, sat = 45, bri = 70, rot = 0.4;

            p.setup = () => {
                w = p.windowWidth; h = p.windowHeight;
                p.pixelDensity(1);
                p.createCanvas(w, h).addClass("canvas");
                p.colorMode(p.HSB, 360, 100, 100, 1);
                p.noStroke();
                cols = Math.ceil(w / cell);
                rows = Math.ceil(h / cell);
                p.background(0, 0, 0, 1);
            };

            p.windowResized = () => {
                w = p.windowWidth; h = p.windowHeight;
                p.resizeCanvas(w, h);
                cols = Math.ceil(w / cell);
                rows = Math.ceil(h / cell);
                p.background(0, 0, 0, 1);
                clearFrames.current = 2;
            };

            const ease = (c, t, k = 0.1) => c + (t - c) * k;

            p.draw = () => {
                // ease palette towards target
                hue = ease(hue, target.current.hue);
                sat = ease(sat, target.current.sat);
                bri = ease(bri, target.current.bri);
                rot = ease(rot, target.current.rot);

                // animation speed from rotationSpeed (0..2)
                const phaseSpeed = 0.0008 + rot * 0.006;   // time evolution
                const hueSpread = 18 + rot * 10;           // how much hue varies across the field
                const briGain = 0.55 + rot * 0.25;         // brightness modulation depth

                // hard clear briefly after big changes, otherwise soft fade to allow trails
                if (clearFrames.current > 0) {
                    p.background(0, 0, 0, 1);
                    clearFrames.current -= 1;
                } else {
                    p.background(hue, sat * 0.35, Math.max(10, bri * 0.18), 0.12);
                }

                // spatial frequency of noise
                const nx = 1 / (w * 0.35);
                const ny = 1 / (h * 0.35);

                // draw coarse grid of rectangles colored by noise value
                for (let j = 0; j < rows; j++) {
                    const y = j * cell;
                    for (let i = 0; i < cols; i++) {
                        const x = i * cell;

                        // 3D noise (x,y,t) → v in [0,1]
                        const v = p.noise(x * nx, y * ny, t);

                        // map v to local palette around base hue/sat/bri
                        const localHue = (hue + (v - 0.5) * 2 * hueSpread + 360) % 360;
                        const localBri = p.constrain(bri * (0.6 + briGain * (v - 0.5)), 5, 100);

                        p.fill(localHue, sat, localBri, 1);
                        p.rect(x, y, cell + 1, cell + 1);
                    }
                }

                t += phaseSpeed;
            };
        };

        instRef.current = new p5(sketch, hostRef.current);
        return () => { instRef.current && instRef.current.remove(); };
    }, []);

    return <div ref={hostRef} />;
}
