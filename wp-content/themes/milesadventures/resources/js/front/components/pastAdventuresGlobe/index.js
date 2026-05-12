import Component from '@bythepixel/component-loader';
import {
  Scene,
  WebGLRenderer,
  PerspectiveCamera,
  SphereGeometry,
  MeshPhongMaterial,
  Mesh,
  CanvasTexture,
  Sprite,
  SpriteMaterial,
  Group,
  Vector2,
  Raycaster,
  SRGBColorSpace,
  AmbientLight,
  DirectionalLight,
} from 'three';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';

const TREE_SVG_INACTIVE = `<svg width="509" height="650" viewBox="0 0 509 650" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="220.473" y="508.786" width="69.3799" height="115.633" fill="#4E6B51"/><path d="M254.392 0L374.561 208.14H134.222L254.392 0Z" fill="#4E6B51"/><path d="M254.393 69.3798L414.619 346.899H94.1669L254.393 69.3798Z" fill="#4E6B51"/><path d="M254.393 140.76L474.703 522.349H34.0822L254.393 140.76Z" fill="#4E6B51"/></svg>`;
const TREE_SVG_ACTIVE = `<svg width="509" height="650" viewBox="0 0 509 650" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="220.473" y="508.786" width="69.3799" height="115.633" fill="#838588"/><path d="M254.392 0L374.561 208.14H134.222L254.392 0Z" fill="#838588"/><path d="M254.393 69.3798L414.619 346.899H94.1669L254.393 69.3798Z" fill="#838588"/><path d="M254.393 140.76L474.703 522.349H34.0822L254.393 140.76Z" fill="#838588"/></svg>`;

export default class PastAdventuresGlobe extends Component {
  static loaderPriority = 'in-view';
  static selector = '[data-comp-past-adventures-globe]';

  constructor(containerEl) {
    super(containerEl);

    this.slides = Array.from(this.$container.querySelectorAll('[data-slide]'));
    this.totalSlides = this.slides.length;
    this.currentIndex = 0;
    this.autoTimer = null;
    this.resumeTimer = null;
    this.isDragging = false;
    this.didDrag = false;
    this.prevMouse = { x: 0, y: 0 };
    this.targetRotation = { x: 0, y: 0 };
    this.currentRotation = { x: 0, y: 0 };
    this.pins = [];
    this.pulseRings = [];
    this.globeGroup = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.animFrameId = null;

    if (this.totalSlides === 0) return;

    this.initSlider();
    this.initGlobe();
    this.resumeAutoRotation();
  }

  initSlider() {
    this.prevBtn = this.$container.querySelector('[data-prev]');
    this.nextBtn = this.$container.querySelector('[data-next]');

    this.prevBtn.addEventListener('click', () => {
      this.goToSlide((this.currentIndex - 1 + this.totalSlides) % this.totalSlides);
      this.pauseAutoRotation();
    });

    this.nextBtn.addEventListener('click', () => {
      this.goToSlide((this.currentIndex + 1) % this.totalSlides);
      this.pauseAutoRotation();
    });
  }

  goToSlide(index) {
    this.slides[this.currentIndex].classList.remove('is-active');
    this.currentIndex = index;
    this.slides[this.currentIndex].classList.add('is-active');

    const slide = this.slides[this.currentIndex];
    const lat = parseFloat(slide.dataset.lat) || 0;
    const lng = parseFloat(slide.dataset.lng) || 0;
    this.setTargetRotation(lat, lng);
    this.updatePinScales();
    this.updatePulsePosition();
  }

  setTargetRotation(lat, lng) {
    // Three.js SphereGeometry places lng=-90° at the front (+Z).
    // Offset by -PI/2 to account for that, then rotate to bring lng to front.
    this.targetRotation.y = -(Math.PI / 2) - (lng * Math.PI / 180);
    // Positive X-rotation tilts north toward the camera.
    this.targetRotation.x = lat * Math.PI / 180;
  }

  updatePinScales() {
    this.pins.forEach((pin, i) => {
      const isActive = i === this.currentIndex;
      pin.scale.setScalar(0.05);
      if (this.activeMaterial && this.inactiveMaterial) {
        pin.material = isActive ? this.activeMaterial : this.inactiveMaterial;
      }
    });
  }

  createPulseRings() {
    const size = 128;
    const ringCanvas = document.createElement('canvas');
    ringCanvas.width = size;
    ringCanvas.height = size;
    const ctx = ringCanvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.35, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = size * 0.18;
    ctx.stroke();

    const ringTexture = new CanvasTexture(ringCanvas);

    for (let i = 0; i < 3; i++) {
      const mat = new SpriteMaterial({
        map: ringTexture,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        opacity: 0,
      });
      const sprite = new Sprite(mat);
      sprite.center.set(0.5, 0.5);
      this.pulseRings.push({ sprite, mat, offset: i / 3 });
      this.globeGroup.add(sprite);
    }

    this.updatePulsePosition();
  }

  updatePulsePosition() {
    if (!this.pulseRings.length) return;
    const slide = this.slides[this.currentIndex];
    if (!slide) return;
    const lat = parseFloat(slide.dataset.lat) || 0;
    const lng = parseFloat(slide.dataset.lng) || 0;
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lng + 180) * (Math.PI / 180);
    const r = 1.01;
    const x = -r * Math.sin(phi) * Math.cos(theta);
    const y = r * Math.cos(phi);
    const z = r * Math.sin(phi) * Math.sin(theta);
    this.pulseRings.forEach(({ sprite }) => sprite.position.set(x, y, z));
  }

  pauseAutoRotation() {
    clearInterval(this.autoTimer);
    clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => this.resumeAutoRotation(), 10000);
  }

  resumeAutoRotation() {
    clearInterval(this.autoTimer);
    this.autoTimer = setInterval(() => {
      this.goToSlide((this.currentIndex + 1) % this.totalSlides);
    }, 3000);
  }

  initGlobe() {
    const canvas = this.$container.querySelector('[data-globe-canvas]');
    const wrap = this.$container.querySelector('[data-globe-wrap]');
    if (!canvas || !wrap) return;

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(49, 1, 0.1, 100);
    this.camera.position.z = 2.5;

    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);

    this.globeGroup = new Group();
    this.scene.add(this.globeGroup);

    // Ambient keeps the dark side from going fully black; directional adds the top-right highlight.
    // Both lights are added to the scene (not the globe group) so they stay fixed as the globe rotates.
    const ambientLight = new AmbientLight(0xffffff, 1.0);
    this.scene.add(ambientLight);
    const sunLight = new DirectionalLight(0xffffff, 0.8);
    sunLight.position.set(2, 2.5, 2);
    this.scene.add(sunLight);

    const globeTexture = this.createGlobeTexture();
    globeTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const globeMesh = new Mesh(
      new SphereGeometry(1, 128, 96),
      new MeshPhongMaterial({ map: globeTexture, specular: 0x333333, shininess: 25 })
    );
    this.globeGroup.add(globeMesh);

    this.createPins();
    this.createPulseRings();
    this.bindGlobeEvents(canvas);

    const firstSlide = this.slides[0];
    if (firstSlide) {
      const lat = parseFloat(firstSlide.dataset.lat) || 0;
      const lng = parseFloat(firstSlide.dataset.lng) || 0;
      this.targetRotation = {
        x: lat * Math.PI / 180,
        y: -(Math.PI / 2) - lng * Math.PI / 180,
      };
      this.currentRotation = { ...this.targetRotation };
    }

    // ResizeObserver provides reliable dimensions and starts the loop on first fire
    const ro = new ResizeObserver((entries) => {
      const { width: w, height: h } = entries[0].contentRect;
      if (!w || !h) return;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (!this.animFrameId) {
        this.animate();
      }
    });
    ro.observe(wrap);
  }

  createGlobeTexture() {
    const texWidth = 2048;
    const texHeight = 1024;
    const offscreen = document.createElement('canvas');
    offscreen.width = texWidth;
    offscreen.height = texHeight;
    const ctx = offscreen.getContext('2d');

    // Ocean — matches the WebGL clear colour and globe-wrap background
    ctx.fillStyle = '#323232';
    ctx.fillRect(0, 0, texWidth, texHeight);

    // Continents — noticeably lighter so the globe reads as a globe
    const land = feature(worldAtlas, worldAtlas.objects.land);
    ctx.fillStyle = '#4f4f4f';

    const drawRing = (ring) => {
      // Normalize: eliminate antimeridian jumps so the ring is continuous.
      // Any point that jumps >180° from the previous is shifted ±360° to stay adjacent.
      const norm = [[ring[0][0], ring[0][1]]];
      for (let i = 1; i < ring.length; i++) {
        let lng = ring[i][0];
        const prev = norm[i - 1][0];
        while (lng - prev > 180) lng -= 360;
        while (lng - prev < -180) lng += 360;
        norm.push([lng, ring[i][1]]);
      }

      // Draw three times with ±360° offsets. Canvas clips anything off-bounds.
      // The -360 pass brings any >180° longitude back onto the left side of the map;
      // the +360 pass does the same for any <-180° longitude.
      // GeoJSON rings are closed (first === last), so closePath is always zero-length — no artifact.
      [0, -360, 360].forEach((offset) => {
        ctx.beginPath();
        norm.forEach(([lng, lat], i) => {
          const x = (lng + offset + 180) * (texWidth / 360);
          const y = (90 - lat) * (texHeight / 180);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fill();
      });
    };

    const features = land.features || (land.geometry ? [land] : []);
    features.forEach((feat) => {
      const geom = feat.geometry;
      if (!geom) return;
      if (geom.type === 'MultiPolygon') {
        geom.coordinates.forEach((polygon) => polygon.forEach(drawRing));
      } else if (geom.type === 'Polygon') {
        geom.coordinates.forEach(drawRing);
      }
    });

    const texture = new CanvasTexture(offscreen);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }

  createPins() {
    const svgToTexture = (svgStr) => new Promise((resolve) => {
      const blob = new Blob([svgStr], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const pinCanvas = document.createElement('canvas');
        pinCanvas.width = 64;
        pinCanvas.height = 82;
        pinCanvas.getContext('2d').drawImage(img, 0, 0, 64, 82);
        URL.revokeObjectURL(url);
        resolve(new CanvasTexture(pinCanvas));
      };
      img.src = url;
    });

    Promise.all([svgToTexture(TREE_SVG_INACTIVE), svgToTexture(TREE_SVG_ACTIVE)]).then(([inactiveTex, activeTex]) => {
      this.inactiveMaterial = new SpriteMaterial({ map: inactiveTex, depthTest: true, transparent: true, opacity: 0.825 });
      this.activeMaterial = new SpriteMaterial({ map: activeTex, depthTest: true });

      this.slides.forEach((slide, i) => {
        const lat = parseFloat(slide.dataset.lat) || 0;
        const lng = parseFloat(slide.dataset.lng) || 0;

        const phi = (90 - lat) * (Math.PI / 180);
        const theta = (lng + 180) * (Math.PI / 180);
        const r = 1.01;

        const x = -r * Math.sin(phi) * Math.cos(theta);
        const y = r * Math.cos(phi);
        const z = r * Math.sin(phi) * Math.sin(theta);

        const isActive = i === this.currentIndex;
        const sprite = new Sprite(isActive ? this.activeMaterial : this.inactiveMaterial);
        sprite.position.set(x, y, z);
        sprite.center.set(0.5, 0);
        sprite.userData.index = i;
        sprite.scale.setScalar(0.05);

        this.pins.push(sprite);
        this.globeGroup.add(sprite);
      });
    });
  }

  bindGlobeEvents(canvas) {
    canvas.addEventListener('mousedown', (e) => this.onDragStart(e.clientX, e.clientY));
    window.addEventListener('mousemove', (e) => this.onDragMove(e.clientX, e.clientY));
    window.addEventListener('mouseup', () => this.onDragEnd());
    canvas.addEventListener('click', (e) => this.onCanvasClick(e));

    canvas.addEventListener('touchstart', (e) => {
      this.onDragStart(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      this.onDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('touchend', () => this.onDragEnd());
  }

  onDragStart(x, y) {
    this.isDragging = true;
    this.didDrag = false;
    this.prevMouse = { x, y };
    this.pauseAutoRotation();
  }

  onDragMove(x, y) {
    if (!this.isDragging) return;
    const dx = x - this.prevMouse.x;
    const dy = y - this.prevMouse.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.didDrag = true;
    const speed = 0.005;
    this.currentRotation.x += dy * speed;
    this.currentRotation.y += dx * speed;
    this.targetRotation.x += dy * speed;
    this.targetRotation.y += dx * speed;
    this.prevMouse = { x, y };
  }

  onDragEnd() {
    this.isDragging = false;
  }

  onCanvasClick(e) {
    if (this.didDrag || this.pins.length === 0) return;
    const rect = e.target.getBoundingClientRect();
    const mouse = new Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new Raycaster();
    raycaster.setFromCamera(mouse, this.camera);
    const hits = raycaster.intersectObjects(this.pins);
    if (hits.length > 0) {
      this.goToSlide(hits[0].object.userData.index);
      this.pauseAutoRotation();
    }
  }

  animate() {
    this.animFrameId = requestAnimationFrame(() => this.animate());
    const lerpFactor = 0.05;
    this.currentRotation.x += (this.targetRotation.x - this.currentRotation.x) * lerpFactor;
    this.currentRotation.y += (this.targetRotation.y - this.currentRotation.y) * lerpFactor;
    if (this.globeGroup) {
      this.globeGroup.rotation.x = this.currentRotation.x;
      this.globeGroup.rotation.y = this.currentRotation.y;
    }

    // Pulse rings: each ring expands and fades over 1.5s, staggered by half a cycle
    const t = performance.now() / 9000;
    this.pulseRings.forEach(({ sprite, mat, offset }) => {
      const progress = (t + offset) % 1;
      const eased = 1 - Math.pow(1 - progress, 2);
      sprite.scale.setScalar(0.02 + eased * 0.07);
      mat.opacity = (1 - progress) * 0.45;
    });

    this.renderer.render(this.scene, this.camera);
  }
}
