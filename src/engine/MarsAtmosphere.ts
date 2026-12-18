import * as THREE from "three";

const NIGHT = new THREE.Color(0x090b14);
const DUSK = new THREE.Color(0x725044);
const DAY = new THREE.Color(0xaf8257);

export function marsDaylight(sunElevation: number) {
  return {
    day: THREE.MathUtils.smoothstep(sunElevation, -0.11, 0.22),
    dusk: THREE.MathUtils.smoothstep(sunElevation, -0.21, -0.03),
    blue: (1 - THREE.MathUtils.smoothstep(Math.abs(sunElevation), 0.025, 0.18))
      * THREE.MathUtils.smoothstep(sunElevation, -0.18, -0.035),
  };
}

export class MarsAtmosphere extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  readonly hazeColor = new THREE.Color();
  private readonly localUp = new THREE.Vector3();

  constructor() {
    super(new THREE.SphereGeometry(1740, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        groundUp: { value: new THREE.Vector3() },
        sunDirection: { value: new THREE.Vector3() },
        haze: { value: new THREE.Color() },
        night: { value: NIGHT },
        blue: { value: new THREE.Color(0x88adf2) },
        twilight: { value: 0 },
        strength: { value: 0 },
      },
      vertexShader: `
        varying vec3 skyRay;
        void main() {
          skyRay = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 skyRay;
        uniform vec3 groundUp, sunDirection, haze, night, blue;
        uniform float twilight, strength;
        void main() {
          vec3 ray = normalize(skyRay);
          float height = max(dot(ray, groundUp), 0.0);
          vec3 color = haze * mix(1.0, 0.58, height);
          float sunGlow = pow(max(dot(ray, sunDirection), 0.0), 55.0);
          color = mix(color, blue, 0.82 * twilight * sunGlow);
          gl_FragColor = vec4(mix(night, color, strength), 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    this.renderOrder = -100;
    this.frustumCulled = false;
  }

  update(observer: THREE.Vector3, sunCenter: THREE.Vector3, strength: number) {
    const { uniforms } = this.material;
    const sun = uniforms.sunDirection.value as THREE.Vector3;
    sun.copy(sunCenter).sub(observer).normalize();
    this.localUp.copy(observer).normalize();
    const { day, dusk, blue } = marsDaylight(this.localUp.dot(sun));
    this.position.copy(observer);
    this.hazeColor.copy(NIGHT).lerp(DUSK, dusk).lerp(DAY, day);
    uniforms.groundUp.value.copy(this.localUp);
    uniforms.haze.value.copy(this.hazeColor);
    uniforms.twilight.value = blue;
    uniforms.strength.value = strength;
    return day;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
