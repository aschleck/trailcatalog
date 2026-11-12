import { checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import { HEADING_STEP_DEGREES } from 'java/lat/trails/wire/wire';
import { S2LatLng, SimpleS2 } from 'java/org/trailcatalog/s2';
import { projectS2LatLng } from 'js/map/camera';
import { RgbaU32, Vec2 } from 'js/map/common/types';
import { Layer } from 'js/map/layer';
import { BillboardProgram } from 'js/map/rendering/billboard_program';
import { Planner } from 'js/map/rendering/planner';
import { Drawable } from 'js/map/rendering/program';
import { Renderer } from 'js/map/rendering/renderer';
import { Z_USER_DATA_HIGHLIGHT } from 'js/map/z';

const BLUE = '#1a73e8';

// Three cells: the accuracy disc, the heading cone, and the dot
const ATLAS_SIZE = [3, 1] as Vec2;
const CELL_PX = 128;
const DOT_SIZE_PX = 20;
const CONE_SIZE_PX = 72;
const HEADING_STEP_RADIANS = HEADING_STEP_DEGREES * Math.PI / 180;

// Over everything else we draw, because it's where we are
const Z_DISC = Z_USER_DATA_HIGHLIGHT + 0.5;
const Z_CONE = Z_DISC + 0.01;
const Z_DOT = Z_DISC + 0.02;

const WHITE = 0xFFFFFFFF as RgbaU32;

/** Draws where the device is, how sure it is, and which way it points. */
export class LocationLayer extends Layer {

  private readonly glGeometry: WebGLBuffer;
  private readonly glAtlas: WebGLTexture;
  private readonly geometry: ArrayBuffer;
  private drawables: Drawable[];
  private position: {mercator: Vec2; accuracy: number}|undefined;
  // Clockwise from north in radians
  private heading: number|undefined;

  constructor(private readonly renderer: Renderer) {
    super(/* copyright= */ []);
    this.geometry = new ArrayBuffer(3 * BillboardProgram.bytesNeeded());
    this.glGeometry = renderer.createDataBuffer(this.geometry.byteLength);
    this.glAtlas = renderer.createTexture();
    renderer.uploadTexture(drawAtlas(), this.glAtlas);
    this.registerDisposer(() => {
      renderer.deleteBuffer(this.glGeometry);
      renderer.deleteTexture(this.glAtlas);
    });
    this.drawables = [];
    this.position = undefined;
    this.heading = undefined;
  }

  // Takes a locator.ts#Position, which this package can't import.
  setPosition({accuracyMeters, latDegrees, lngDegrees}: {
    accuracyMeters: number;
    latDegrees: number;
    lngDegrees: number;
  }): void {
    const lat = latDegrees * Math.PI / 180;
    // Mercator runs from -1 to 1 around the world, so a meter is 1 / (pi * R) of it at the equator
    // and grows by 1 / cos(lat) away from it.
    // => 2 / (2 * pi * R * cos(lat))
    const metersToMercator = 1 / (Math.PI * SimpleS2.EARTH_RADIUS_METERS * Math.cos(lat));
    this.position = {
      mercator: projectS2LatLng(S2LatLng.fromDegrees(latDegrees, lngDegrees)),
      accuracy: accuracyMeters * metersToMercator,
    };
    this.plan();
  }

  // The compass reports at the display's frame rate, so we only redraw a turn that shows.
  setHeading(heading: number|undefined): void {
    const last = this.heading;
    if (
        heading !== undefined
            && last !== undefined
            && Math.abs(Math.atan2(Math.sin(heading - last), Math.cos(heading - last)))
                < HEADING_STEP_RADIANS) {
      return;
    }
    this.heading = heading;
    this.plan();
  }

  clear(): void {
    this.position = undefined;
    this.plan();
  }

  override render(planner: Planner): void {
    planner.add(this.drawables);
  }

  private plan(): void {
    this.drawables = [];
    const position = this.position;
    if (position) {
      let offset = 0;
      const add = (size: Vec2, angle: number, z: number, cell: number) => {
        const planned =
            this.renderer.billboardProgram.plan(
                position.mercator,
                /* offsetPx= */ [0, 0],
                size,
                angle,
                WHITE,
                z,
                cell,
                ATLAS_SIZE,
                this.geometry,
                offset,
                this.glGeometry,
                this.glAtlas);
        offset += planned.byteSize;
        this.drawables.push(planned.drawable);
      };
      const diameter = 2 * position.accuracy;
      // BillboardProgram reads a size under 1 as mercator rather than pixels.
      if (diameter < 1) {
        add([diameter, diameter], 0, Z_DISC, 0);
      }
      if (this.heading !== undefined) {
        add([CONE_SIZE_PX, CONE_SIZE_PX], -this.heading, Z_CONE, 1);
      }
      add([DOT_SIZE_PX, DOT_SIZE_PX], 0, Z_DOT, 2);
      this.renderer.uploadData(this.geometry, offset, this.glGeometry);
    }
    this.redraw();
  }
}

// Renderer blends as if colors were premultiplied by alpha, and a canvas uploads them straight, so
// a translucent blue would add its full color to the map and wash it out. We premultiply here.
function drawAtlas(): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE[0] * CELL_PX;
  canvas.height = CELL_PX;
  const context = checkExists(canvas.getContext('2d'));
  const r = CELL_PX / 2;

  // The accuracy disc, which a thin rim keeps visible over a busy map
  context.fillStyle = `${BLUE}26`;
  context.strokeStyle = `${BLUE}80`;
  context.lineWidth = 2;
  context.beginPath();
  context.arc(r, r, r - 1, 0, 2 * Math.PI);
  context.fill();
  context.stroke();

  // The heading cone, pointing up from the center of its cell
  const cone = CELL_PX;
  context.fillStyle = `${BLUE}59`;
  context.beginPath();
  context.moveTo(cone + r, r);
  context.arc(cone + r, r, r, -Math.PI / 2 - Math.PI / 6, -Math.PI / 2 + Math.PI / 6);
  context.closePath();
  context.fill();

  // The dot, with a white rim so it reads over the blue around it
  const dot = 2 * CELL_PX;
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.arc(dot + r, r, r, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = BLUE;
  context.beginPath();
  context.arc(dot + r, r, r * 0.72, 0, 2 * Math.PI);
  context.fill();

  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    data[i] *= alpha;
    data[i + 1] *= alpha;
    data[i + 2] *= alpha;
  }
  return image;
}
