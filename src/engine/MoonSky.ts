import * as THREE from "three";
import { EARTH_RADIUS_UNITS, LUNAR_PLANETS, MARS_PLANETS, SUN_RADIUS_UNITS, lunarSkyAt, marsSkyAt } from "../world/lunarSky";

export const SKY_CREDIT = "Blue Marble · NASA Earth Observatory | Stars · d3-celestial";

const SKY_RADIUS = 1700;
const EARTH_RENDER_DISTANCE = 1250;
const SUN_RENDER_DISTANCE = 1400;
const PLANET_RENDER_DISTANCE = 1500;

export type SkyBody = "Sun" | "Earth" | (typeof LUNAR_PLANETS)[number];

const PLANET_COLORS: Readonly<Record<(typeof LUNAR_PLANETS)[number], number>> = {
  Mercury: 0xc9c4c0,
  Venus: 0xfff2ce,
  Mars: 0xffa17e,
  Jupiter: 0xfff4df,
  Saturn: 0xe3cb9b,
  Uranus: 0x81bcc5,
};

export interface SkyLabelTarget {
  body: SkyBody;
  position: THREE.Vector3;
  radius: number;
  visible: boolean;
}

export class MoonSky extends THREE.Group {
  private readonly catalogRequest = new AbortController();
  private readonly earthTexture = new THREE.TextureLoader().load("/maps/earth-blue-marble.webp");
  private readonly earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: {
        surface: { value: this.earthTexture },
        sunDirection: { value: new THREE.Vector3() },
      },
      vertexShader: `
        varying vec2 surfaceUv;
        varying vec3 worldNormal;
        void main() {
          surfaceUv = uv;
          worldNormal = mat3(modelMatrix) * normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D surface;
        uniform vec3 sunDirection;
        varying vec2 surfaceUv;
        varying vec3 worldNormal;
        void main() {
          float solarAltitude = dot(normalize(worldNormal), sunDirection);
          float diffuse = max(0.0, solarAltitude);
          vec3 color = texture2D(surface, surfaceUv).rgb;
          gl_FragColor = vec4(color * diffuse, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  private readonly stars = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, vertexColors: true }),
  );
  private readonly sun = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff7e7, toneMapped: false }),
  );
  private readonly planetPositions: THREE.BufferAttribute;
  private readonly planets = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true }),
  );
  readonly labelTargets: SkyLabelTarget[];
  private readonly earthOffset = new THREE.Vector3();
  private skyTime = Number.NaN;
  private ephemeris: ReturnType<typeof lunarSkyAt> | undefined;
  private readonly fromMars: boolean;

  marsCenter(): THREE.Vector3 {
    return (this.ephemeris ?? lunarSkyAt(new Date())).planets[LUNAR_PLANETS.findIndex(body => body === "Mars")];
  }

  constructor(fromMars = false) {
    super();
    this.fromMars = fromMars;
    const planetBodies = fromMars ? MARS_PLANETS : LUNAR_PLANETS;
    this.labelTargets = [
      { body: "Sun", position: this.sun.position, radius: 0, visible: true },
      { body: "Earth", position: this.earth.position, radius: 0, visible: false },
      ...planetBodies.map(body => ({ body, position: new THREE.Vector3(), radius: 0, visible: true })),
    ];
    this.planetPositions = new THREE.BufferAttribute(new Float32Array(planetBodies.length * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.stars.material.transparent = fromMars;
    this.stars.material.depthWrite = !fromMars;
    this.earthTexture.colorSpace = THREE.SRGBColorSpace;
    this.earth.visible = false;
    this.stars.visible = false;
    const colors = planetBodies.flatMap(body => new THREE.Color(PLANET_COLORS[body]).toArray());
    this.planets.geometry.setAttribute("position", this.planetPositions);
    this.planets.geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    // The bounds move with the camera; the mesh contains only the planet points.
    this.planets.frustumCulled = false;
    this.planets.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <alphatest_fragment>", `
        vec2 disc = gl_PointCoord - vec2(0.5);
        if (dot(disc, disc) > 0.25) discard;
        #include <alphatest_fragment>
      `);
    };
    this.add(this.stars, this.earth, this.sun, this.planets);
    void this.loadStars();
  }

  setStarOpacity(opacity: number) {
    this.stars.material.opacity = opacity;
  }

  private async loadStars() {
    const { signal } = this.catalogRequest;
    try {
      const response = await fetch("/maps/stars-mag6.json", { signal });
      if (!response.ok) throw new Error(`Star catalog response: ${response.status}`);
      const catalog: [number, number, number][] = await response.json();
      if (signal.aborted) return;
      const positions = new Float32Array(catalog.length * 3);
      const colors = new Float32Array(catalog.length * 3);
      for (const [index, [ra, dec, magnitude]] of catalog.entries()) {
        const longitude = THREE.MathUtils.degToRad(ra);
        const latitude = THREE.MathUtils.degToRad(dec);
        const equatorialRadius = SKY_RADIUS * Math.cos(latitude);
        positions.set([
          equatorialRadius * Math.cos(longitude),
          equatorialRadius * Math.sin(longitude),
          SKY_RADIUS * Math.sin(latitude),
        ], index * 3);
        const brightness = Math.min(1, 0.72 * 10 ** (-0.2 * magnitude));
        colors.set([brightness, brightness, brightness], index * 3);
      }
      this.stars.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      this.stars.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      this.stars.visible = true;
    } catch (error) {
      if (!signal.aborted) console.warn("Could not load lunar sky star catalog", error);
    }
  }

  update(cameraPosition: THREE.Vector3, now = Date.now(), distanceScale = 1) {
    const second = Math.floor(now / 1000);
    if (!this.ephemeris || this.skyTime !== second) {
      this.skyTime = second;
      const date = new Date(second * 1000);
      this.ephemeris = this.fromMars ? marsSkyAt(date) : lunarSkyAt(date);
      this.stars.quaternion.copy(this.ephemeris.stars);
      this.earth.quaternion.copy(this.ephemeris.earthOrientation);
      this.earth.material.uniforms.sunDirection.value.copy(this.ephemeris.sunFromEarth);
    }
    this.stars.position.copy(cameraPosition);
    this.stars.scale.setScalar(distanceScale);

    // Compress distance after subtracting the observer so parallax and angular size stay correct.
    this.earthOffset.copy(this.ephemeris.earthCenter).sub(cameraPosition);
    const scale = EARTH_RENDER_DISTANCE * distanceScale / this.earthOffset.length();
    this.earth.position.copy(cameraPosition).addScaledVector(this.earthOffset, scale);
    this.earth.scale.setScalar(Math.max(EARTH_RADIUS_UNITS * scale, this.fromMars ? 2 * distanceScale : 0));
    this.earth.visible = !!this.earthTexture.image;
    this.labelTargets[1].radius = this.earth.scale.x;
    this.labelTargets[1].visible = this.earth.visible;

    const sunOffset = this.sun.position.copy(this.ephemeris.sunCenter).sub(cameraPosition);
    const sunScale = SUN_RENDER_DISTANCE * distanceScale / sunOffset.length();
    this.sun.scale.setScalar(SUN_RADIUS_UNITS * sunScale);
    this.labelTargets[0].radius = this.sun.scale.x;
    sunOffset.multiplyScalar(sunScale).add(cameraPosition);

    for (const [index, center] of this.ephemeris.planets.entries()) {
      const point = this.labelTargets[index + 2].position.copy(center).sub(cameraPosition)
        .setLength(PLANET_RENDER_DISTANCE * distanceScale).add(cameraPosition);
      this.planetPositions.setXYZ(index, point.x, point.y, point.z);
    }
    this.planetPositions.needsUpdate = true;
    return this.ephemeris.sunCenter;
  }

  dispose() {
    this.catalogRequest.abort();
    this.earthTexture.dispose();
    this.earth.geometry.dispose();
    this.earth.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.sun.geometry.dispose();
    this.sun.material.dispose();
    this.planets.geometry.dispose();
    this.planets.material.dispose();
  }
}
