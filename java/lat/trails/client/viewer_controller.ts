import { checkExhaustive, checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import {
  asFuture,
  Future,
  rejectedFuture,
  resolvedFuture,
} from 'external/dev_april_corgi+/js/common/futures';
import { Timer } from 'external/dev_april_corgi+/js/common/timer';
import * as corgi from 'external/dev_april_corgi+/js/corgi';
import { Controller, Response } from 'external/dev_april_corgi+/js/corgi/controller';
import { CorgiEvent, DOM_MOUSE, DOM_POINTER } from 'external/dev_april_corgi+/js/corgi/events';
import { HistoryService } from 'external/dev_april_corgi+/js/corgi/history/history_service';
import { DialogService } from 'external/dev_april_corgi+/js/emu/dialog';
import { ACTION, CHANGED, PRESSED } from 'external/dev_april_corgi+/js/emu/events';
import { MenuEntries } from 'external/dev_april_corgi+/js/emu/menu/menu_controller';
import { MenuClassNames } from 'external/dev_april_corgi+/js/emu/menu/menu_element';
import { MenuHandle, MenuService } from 'external/dev_april_corgi+/js/emu/menu/menu_service';

import { S2LatLng, S2LatLngRect } from 'java/org/trailcatalog/s2';
import { projectS2LatLng } from 'js/map/camera';
import { MAPTERHORN_COPYRIGHT } from 'js/map/common/copyrights';
import { LatLngZoom, Vec2 } from 'js/map/common/types';
import { MAP_MOVED, UNCLAIMED_CLICKED } from 'js/map/events';
import { Layer } from 'js/map/layer';
import { LabelObstacles } from 'js/map/layers/label_placer';
import { SkyboxLayer } from 'js/map/layers/skybox_layer';
import { MapController } from 'js/map/map_controller';
import { ANTARCTIC_CAP, ARCTIC_CAP } from 'js/map/layers/mbtile_layer';
import { PolarCapLayer } from 'js/map/layers/polar_cap_layer';
import { Elevations } from 'js/map/workers/elevation/elevations';
import { LocationIndex } from 'js/map/workers/routing/location_index';
import { Z_BOTTOM } from 'js/map/z';
import { getUnitSystem, setUnitSystem, UnitSystem } from 'js/units/formatters';
import {
  Collection,
  DeleteAccountResponse,
  DeleteCollectionResponse,
  GetAccountResponse,
  GetCollectionResponse,
  GetCurrentUserResponse,
  GetShapeResponse,
  GetTimeZoneResponse,
  SearchResultKind,
  SetViewStateResponse,
} from 'trails_lat/proto/data_pb';

import { AccountDialog, ConfirmDeleteAccountDialog } from './account/account_dialog';
import { CollectionSettingsDialog } from './account/collection_settings_dialog';
import { canEdit } from './data/collection_data';
import { requestData } from './data/data';
import { isInApp } from './host/app_host';
import { CollectionLayer } from './layers/collection_layer';
import { FeatureLayer } from './layers/feature_layer';
import { LayerCatalog, SKY_LAYER_ID } from './layers/layer_catalog';
import { PointCollectionLayer } from './layers/point_collection_layer';
import { LocationLayer } from './layers/location_layer';
import { ShapeLayer } from './layers/shape_layer';
import {
  getChoice,
  getObjectLatLngDegrees,
  getPicksIn,
  Inspection,
  inspectObject,
  inspectShape,
  Pick,
  toDegrees,
} from './inspect';
import { COMPACT_QUERY } from './layout';
import { LoginDeclinedError, LoginService, logOut } from './login/login_service';
import {
  FEATURE_CLICKED,
  FEATURE_CONTEXT_MENU,
  FEATURE_EDITED,
  FEATURE_HOVERED,
  FIELD_EDITED,
  FIELD_ICON_CLICKED,
  LayerObject,
  LINE_DRAWN,
  LineSpot,
  MARKER_DRAWN,
  POINT_PLACED,
  POLYGON_DRAWN,
  SKY_PINS_MOVED,
  Tool,
} from './model/events';
import {
  COLLECTION_UPLOADED,
  CollectionModel,
  SAVE_FAILED,
} from './model/collection_model';
import { SaveFailure } from './model/outbox';
import { Change, FeatureStore } from './model/feature_store';
import {
  EditableFeature,
  EditableLine,
  EditablePolygon,
  EditableShape,
  FeatureData,
  isShape,
  pointIcon,
  snapshot,
} from './model/features';
import { getImageIcon, uploadImage } from './model/images';
import { saveLastCamera, saveLastCollection, setCameraParams } from './last_view';
import { Locator, Position } from './locator';
import { Recorder, RecordingState } from './recorder';
import { exportFiles, importFiles, pickImportFiles, Transfer } from './transfer';
import { titleField, withDefaults } from './model/schema';
import {
  fromWallClock,
  isKnownZone,
  readZoneChoice,
  setShownZone,
  writeZoneChoice,
  ZoneChoice,
} from './sky/time_zones';
import { DrawingLayer } from './tools/drawing_layer';
import {
  insertVertex,
  joinLines,
  minVertexCount,
  reverseLine,
  splitLine,
} from './tools/line_edits';
import { LineRefiner } from './tools/line_refiner';
import { MarkerToolLayer } from './tools/marker_tool_layer';
import { haversineMeters, pathLengthMeters, profileSamples } from './tools/measurements';
import { PointToolLayer } from './tools/point_tool_layer';
import { ConfirmDialog, DeleteAccountFailedDialog } from './ui/dialogs';
import {
  CollectionStatus,
  FeatureListState,
  InspectedObject,
  topLevelFolderIds,
} from './ui/feature_list';
import { IconPickerDialog } from './ui/icon_picker';
import {
  applyLayerSettings,
  ControlValues,
  diffLayerSettings,
  findLayerNode,
  layerDefaultsOf,
  LayerEntry,
  layerEntries,
  LayerNode,
  LayerSetting,
  LayerSettings,
  LayerTreeState,
  updateLayerNode,
} from './ui/layer_tree';
import { GradeLimitState, MeasureState } from './ui/measure_panel';
import { MENU_CLASSES } from './ui/menubar';
import {
  isFollowing,
  LayersSegment,
  Library,
  LocateStatus,
  MobileState,
  Tab,
} from './ui/mobile_shell';
import {
  collectionMenu,
  editMenu,
  fileMenu,
  guestMenu,
  HELP_MENU,
  userMenu,
  viewMenu,
} from './ui/menus';
import { choiceItem, PICK_MENU_CLASSES, readingItem } from './ui/pick_menu';
import { LineProfileState } from './ui/profile_chart';
import { LineProfiler, MeasureProfiler } from './ui/profiles';
import { SearchHit, SearchQuery, SearchState } from './ui/search_box';
import { STEP_MS, TimelineState } from './ui/timeline';
import { ToastService } from './ui/toasts';
import { getTools } from './ui/toolbar';
import { DEFAULT_COLOR, DEFAULT_ICON, getLineKind, pointLook } from './workers/collection_schema';

const MINUTE_MS = 60 * 1000;
const PLAY_INTERVAL_MS = 100;
// Close enough to see which trail we're on
const LOCATE_MIN_ZOOM = 15;
const FORECAST_PLAY_TICKS = 5;
// Flattens the points and line and polygon vertices of some features into lat,lng pairs in
// degrees.
function featureLatLngDegrees(features: Iterable<EditableFeature>): number[] {
  const latLngDegrees = [];
  for (const feature of features) {
    if (feature.kind === 'point') {
      latLngDegrees.push(feature.latE7 / 1e7, feature.lngE7 / 1e7);
    } else if (isShape(feature)) {
      for (let i = 0; i < feature.latLngE7.length; i += 2) {
        latLngDegrees.push(feature.latLngE7[i] / 1e7, feature.latLngE7[i + 1] / 1e7);
      }
    }
  }
  return latLngDegrees;
}

// Join with and the elevation profile take route lines, not marker strokes
function isRouteLine(feature: EditableFeature|undefined): feature is EditableLine {
  return feature?.kind === 'line' && getLineKind(feature.data) === 'line';
}

export interface Args {
  // The id of the open collection or none
  collection: string|undefined;
}

export interface State {
  collection: Collection|undefined;
  collectionStatus: CollectionStatus;
  features: FeatureListState;
  // Set while files the collection can import are dragged over the viewer
  fileDragged: boolean;
  // The map layer object open in the dialog, when no feature is selected
  inspected: InspectedObject|undefined;
  // The placed part of the area under construction, as interleaved lat then lng degrees
  drawnArea: Float64Array|undefined;
  // How far the line, polygon, or measurement under construction reaches, shown beside the
  // pointer. In pixels from the viewer's top left.
  drawnLength: {x: number; y: number; meters: number}|undefined;
  // The line Join with started from, which the next line clicked joins
  joining: string|undefined;
  layers: LayerTreeState;
  // The profile of the selected feature or the inspected object, when that is a line
  lineProfile: LineProfileState|undefined;
  measure: MeasureState;
  // Set while edits haven't reached the server
  unsaved: SaveFailure|undefined;
  // The track the app is recording, if any
  recording: RecordingState|undefined;
  // Set once the app has told us it isn't recording. The server render and its hydration leave it
  // false because they can't know whether the page is in the app.
  canRecord: boolean;
  // The selection when it's the recorder's track, which the store doesn't hold
  recordingLine: EditableLine|undefined;
  locate: LocateStatus;
  // What the terrain tool routes within
  grades: GradeLimitState;
  history: {canUndo: boolean; canRedo: boolean};
  mobile: MobileState;
  search: SearchState;
  self: Future<GetCurrentUserResponse>;
  time: TimelineState;
  tool: Tool;
}

type Deps = typeof ViewerController.deps;

export class ViewerController extends Controller<Args, Deps, HTMLElement, State> {

  static deps() {
    return {
      controllers: {
        map: MapController,
      },
      models: {
        collection: CollectionModel,
      },
      services: {
        dialog: DialogService,
        history: HistoryService,
        login: LoginService,
        menu: MenuService,
        toast: ToastService,
      },
    };
  }

  private readonly mapController: MapController;
  private readonly dialog: DialogService;
  private readonly history: HistoryService;
  private readonly menu: MenuService;
  private readonly toast: ToastService;
  private readonly featureLayer: FeatureLayer;
  private readonly lineLayer: DrawingLayer;
  private readonly polygonLayer: DrawingLayer;
  private readonly measureLayer: DrawingLayer;
  private readonly terrainLayer: DrawingLayer;
  private readonly pointLayer: PointToolLayer;
  private readonly shapeLayer: ShapeLayer;
  private readonly recorder: Recorder|undefined;
  private readonly locationLayer: LocationLayer;
  private readonly locator: Locator;
  private readonly markerLayer: MarkerToolLayer;
  private readonly polarCapLayer: PolarCapLayer;
  private readonly skyboxLayer: SkyboxLayer;
  private readonly catalog: LayerCatalog;
  private readonly clock: Timer;
  private readonly player: Timer;
  private playTicks: number;
  // The layer entries on the map, so that setMapLayers can tell which were just turned on
  private shownIds: Set<string>;
  private readonly store: FeatureStore;
  private readonly elevations: Elevations;
  private readonly measureProfiler: MeasureProfiler;
  private readonly lineProfiler: LineProfiler;
  private selected: string|undefined;
  // Kept for centering on, which needs the geometry the dialog's state leaves out, along with how
  // to stop its layer drawing it as selected. Loads for it check that it's still the same record.
  private inspected: {latLngDegrees: () => number[]; unmark: () => void}|undefined;
  // Moves with every click, search pick, and selection, so that a slow query for an earlier one is
  // dropped
  private pickGeneration: number;
  // The pick menu and the camera when it opened. The map reports a move whenever it settles, even
  // when the camera stayed put, and only a real move takes the menu away from its click.
  private picked: {camera: LatLngZoom; menu: MenuHandle}|undefined;
  private zoneChoice: ZoneChoice;
  // Moves with every zone lookup, so that a slow answer for where the map was is dropped
  private zoneGeneration: number;
  private readonly searchQuery: SearchQuery;
  private readonly collection: CollectionModel;
  // The hidden features and layer edits when the open collection started loading, so that a toggle
  // made while it loaded isn't undone by what the response read
  private loadStart: {hidden: ReadonlySet<string>; layerEdits: number}|undefined;
  // The feature being dragged in the list
  private draggedFeature: string|undefined;
  // Where the pointer last was, in pixels from the viewer's top left
  private pointer: [number, number]|undefined;
  private readonly login: LoginService;
  // What the layer tree starts as, which saved layer settings are relative to
  private readonly layerDefaults: Map<string, LayerSetting>;
  // Moves with every layer toggle or control change, so that a collection's saved layers don't
  // undo one made while it loaded
  private layerEdits: number;
  // Serialized so that an older view state cannot land after a newer one
  private viewStateWrites: Promise<void>;
  // The menubar item whose menu is open or loading. A File menu still waiting on ListCollections
  // when another menu takes over sees it change and stays closed.
  private menuTrigger: Element|undefined;
  // The open menu, whether the menubar's, a context menu, or a click's pick menu
  private openedMenu: MenuHandle|undefined;
  // A failure the dialog is already up for stays quiet, or else every retry that fails for the
  // same reason stacks another one on the page.
  private warnedUnsaved: boolean;

  constructor(response: Response<ViewerController>) {
    super(response);
    this.mapController = response.deps.controllers.map;
    this.dialog = response.deps.services.dialog;
    this.history = response.deps.services.history;
    this.menu = response.deps.services.menu;
    this.toast = response.deps.services.toast;
    this.login = response.deps.services.login;
    this.collection = response.deps.models.collection;
    this.loadStart = undefined;
    this.store = this.collection.store;
    this.registerDisposer(this.login.listen(self => {
      this.updateState({
        ...this.state,
        self: resolvedFuture(self),
      });
      if (this.state.mobile.tab === 'library') {
        this.loadLibrary();
      }
    }));
    this.viewStateWrites = Promise.resolve();
    this.elevations = new Elevations();
    this.measureProfiler =
        new MeasureProfiler(
            this.elevations,
            () => toDegrees(this.measuringLayer().placedPoints()),
            () => this.state.measure,
            measure => {
              this.updateState({...this.state, measure});
            });
    this.lineProfiler =
        new LineProfiler(
            this.elevations,
            () => this.state.lineProfile,
            lineProfile => {
              this.updateState({...this.state, lineProfile});
            });
    this.selected = undefined;
    this.inspected = undefined;
    this.pickGeneration = 0;
    this.picked = undefined;
    this.zoneChoice = readZoneChoice();
    this.zoneGeneration = 0;
    this.searchQuery =
        new SearchQuery(
            () => {
              const center = this.mapController.camera.center;
              const corner = this.mapController.viewportBounds.lo();
              const radiusMeters =
                  haversineMeters(
                      center.latDegrees(),
                      center.lngDegrees(),
                      corner.latDegrees(),
                      corner.lngDegrees());
              return {center, radiusMeters};
            },
            () => this.state.search,
            search => {
              this.updateState({...this.state, search});
            });
    this.draggedFeature = undefined;
    this.pointer = undefined;
    this.warnedUnsaved = false;
    this.menuTrigger = undefined;
    this.openedMenu = undefined;

    // One index for every layer, so that the drawing tools snap onto and route across drawn
    // lines and paths alike.
    const locations = new LocationIndex();
    const labelObstacles = new LabelObstacles();
    // One cache, so that measuring a line just drawn doesn't fetch its lines again
    const refiner = new LineRefiner();
    const camera = this.mapController.camera;
    const renderer = this.mapController.renderer;
    // Line profiles and new vertices sample their elevations from Mapterhorn
    this.featureLayer =
        new FeatureLayer(
            [MAPTERHORN_COPYRIGHT],
            this.store,
            locations,
            refiner,
            camera,
            renderer,
            labelObstacles);
    this.registerDisposable(this.featureLayer);
    this.featureLayer.setHidden(this.state.features.hidden);
    this.lineLayer =
        new DrawingLayer(
            'line',
            locations,
            refiner,
            camera,
            renderer,
            () => {
              this.measureChanged();
              this.drawnLengthChanged();
            },
            [MAPTERHORN_COPYRIGHT]);
    this.registerDisposable(this.lineLayer);
    this.polygonLayer =
        new DrawingLayer(
            'polygon',
            locations,
            refiner,
            camera,
            renderer,
            () => {
              this.drawnAreaChanged();
              this.drawnLengthChanged();
            });
    this.registerDisposable(this.polygonLayer);
    this.measureLayer =
        new DrawingLayer(
            'measure',
            locations,
            refiner,
            camera,
            renderer,
            () => {
              this.measureChanged();
              this.drawnLengthChanged();
            },
            [MAPTERHORN_COPYRIGHT]);
    this.registerDisposable(this.measureLayer);
    // A line mode, because finishing a route is how to keep it
    this.terrainLayer =
        new DrawingLayer(
            'line',
            locations,
            refiner,
            camera,
            renderer,
            () => {
              this.measureChanged();
              this.drawnLengthChanged();
            },
            [MAPTERHORN_COPYRIGHT],
            (from, to) => {
              const {climbPercent, descentPercent} = this.state.grades;
              return this.elevations.route(
                  from, to, {climb: climbPercent / 100, descent: descentPercent / 100});
            },
            () => this.store.isReadOnly());
    this.registerDisposable(this.terrainLayer);
    this.pointLayer = new PointToolLayer();
    this.registerDisposable(this.pointLayer);
    this.markerLayer = new MarkerToolLayer(camera, renderer);
    this.registerDisposable(this.markerLayer);
    this.shapeLayer = new ShapeLayer(camera, renderer);
    this.registerDisposable(this.shapeLayer);
    this.locationLayer = new LocationLayer(renderer);
    this.registerDisposable(this.locationLayer);
    this.recorder = Recorder.connect(this.collection, {
      trackStarted: () => {
        this.follow();
      },
      trackShown: line => {
        this.reveal(line.id);
      },
      changed: () => {
        this.refreshRecording(checkExists(this.recorder));
      },
      locationDenied: () => {
        this.toast.show('Recording needs permission to use your precise location');
      },
    });
    if (this.recorder) {
      this.registerDisposable(this.recorder);
    }
    this.locator = new Locator({
      positionChanged: position => {
        this.positionChanged(position);
      },
      headingChanged: heading => {
        this.locationLayer.setHeading(heading);
      },
      locationDenied: () => {
        if (isFollowing(this.state.locate)) {
          this.toast.show('Following you needs permission to use your precise location');
        }
        this.setLocate('off');
      },
    }, /* allowedWithoutClick= */ isInApp() || matchMedia(COMPACT_QUERY).matches);
    this.registerDisposable(this.locator);

    this.registerListener(window, 'keydown', e => {
      this.keyPressed(e);
    });
    const compact = matchMedia(COMPACT_QUERY);
    const compactChanged = () => {
      this.setCompact(compact.matches);
    };
    compact.addEventListener('change', compactChanged);
    this.registerDisposer(() => {
      compact.removeEventListener('change', compactChanged);
    });
    compactChanged();
    // On the root, which hears a move before the map's own listener on document does, so the
    // drawing's change sees where the pointer is now.
    this.registerListener(this.root, 'pointermove', e => {
      const bounds = this.root.getBoundingClientRect();
      this.pointer = [e.clientX - bounds.left, e.clientY - bounds.top];
    });

    this.polarCapLayer =
        new PolarCapLayer(ARCTIC_CAP, ANTARCTIC_CAP, this.mapController.renderer);
    this.registerDisposable(this.polarCapLayer);
    this.skyboxLayer = new SkyboxLayer(Z_BOTTOM, this.mapController.renderer);
    this.registerDisposable(this.skyboxLayer);

    this.shownIds = new Set();
    this.catalog =
        new LayerCatalog(
            locations,
            labelObstacles,
            camera,
            this.elevations,
            renderer,
            () => this.state.layers.nodes,
            () => {
              this.updateTimeline({});
            });
    this.registerDisposable(this.catalog);
    const nodes = this.catalog.nodes;
    this.layerDefaults = layerDefaultsOf(nodes);
    this.layerEdits = 0;
    this.updateState({
      ...this.state,
      layers: {nodes, expanded: new Set(['osm', 'satellite', 'topography', 'us'])},
    });
    this.updateTimeline({now: Date.now()});
    this.updateZone(camera.center);
    this.catalog.start();
    this.playTicks = 0;
    this.player = new Timer(PLAY_INTERVAL_MS, () => {
      this.advanceTimeline();
    });
    this.registerDisposable(this.player);
    this.clock = new Timer(MINUTE_MS, () => {
      if (this.state.time.at === undefined) {
        this.catalog.setTime(undefined);
      }
      this.updateTimeline({now: Date.now()});
    });
    this.registerDisposable(this.clock);
    this.clock.start();
    this.setMapLayers(nodes);

    const collection = response.args.collection;
    // A collection made on this device is only in the outbox, so the server render fails on it.
    this.collection.start(collection);
    saveLastCollection(collection);

    const parameters = new URL(window.location.href).searchParams;
    let selected = false;
    for (const [name, kind] of SELECTION_PARAMETERS) {
      const id = parameters.get(name);
      if (id && /^\d+$/.test(id)) {
        // A collection has its own bound to show, and the URL's camera already says where to look.
        this.openSelection({kind, id: BigInt(id)}, !collection && !parameters.has('lat'));
        selected = true;
        break;
      }
    }

    // The app opens on the bare root, where the nearest thing to look at is where we are.
    if (isInApp() && !collection && !selected && !parameters.has('lat')) {
      this.follow();
    }
  }

  // Opens whatever collection the URL names, including after the back and forward buttons.
  updateArgs(newArgs: Args): void {
    if (newArgs.collection === this.collection.getId()) {
      return;
    }

    const id = newArgs.collection;
    this.select(undefined);
    this.setHidden([]);
    // Before opening, because the load's broadcasts land inline once the controller exists
    this.updateState({
      ...this.state,
      collection: this.state.collection?.id === id ? this.state.collection : undefined,
      collectionStatus: 'loaded',
      features: {...this.state.features, expanded: new Set()},
    });
    this.collection.open(id);
    this.refreshUnsaved();
    saveLastCollection(id);
    this.leaveDrawingToolIfReadOnly();
  }

  onFeaturesChanged(): void {
    this.featureLayer.refresh();
    this.refreshFeatureList();
  }

  onFeaturesSaved(): void {
    this.refreshUnsaved();
  }

  onCollectionCreated(e: CustomEvent<{collection: Collection}>): void {
    this.showNewCollection(e.detail.collection);
    this.toast.show('Created a new collection');
  }

  // The server created the open collection, which we made on this device.
  onCollectionUploaded(e: CorgiEvent<typeof COLLECTION_UPLOADED>): void {
    this.showNewCollection(e.detail.collection);
  }

  // Points the page at a new collection, and saves the view state that saveViewState skips while
  // the collection is local.
  private showNewCollection(collection: Collection): void {
    this.updateState({...this.state, collection});
    this.history.replaceTo(`/collection/${collection.id}`);
    saveLastCollection(collection.id);
    this.saveViewState();
  }

  onCollectionLoading(): void {
    this.loadStart = {hidden: this.state.features.hidden, layerEdits: this.layerEdits};
    this.updateState({...this.state, collectionStatus: 'loading'});
    this.refreshUnsaved();
    // Following would hold the camera on us rather than letting it jump to the collection.
    if (isFollowing(this.state.locate)) {
      this.setLocate('off');
    }
  }

  onCollectionLoaded(e: CustomEvent<{response: GetCollectionResponse|undefined}>): void {
    const response = e.detail.response;
    if (!response) {
      this.loadStart = undefined;
      this.updateState({...this.state, collectionStatus: 'failed'});
      return;
    }

    this.updateState({
      ...this.state,
      collection: response.collection,
      collectionStatus: 'loaded',
    });
    this.refreshUnsaved();
    if (this.state.features.hidden === this.loadStart?.hidden) {
      this.setHidden(response.hiddenFeatureIds);
    }
    if (this.layerEdits === this.loadStart?.layerEdits) {
      this.setLayerSettings(response.layers ? JSON.parse(response.layers) as LayerSettings : {});
    }
    this.loadStart = undefined;
    this.expand(
        topLevelFolderIds(this.store.all(), this.store.schema(), this.state.features.hidden));
    this.leaveDrawingToolIfReadOnly();
  }

  // Only a save the server refused gets a dialog, because the others fix themselves or wait on a
  // login the menubar already asks for. Dismissing the dialog arms it again, so a later failure is
  // not silent.
  onSaveFailed(e: CorgiEvent<typeof SAVE_FAILED>): void {
    this.refreshUnsaved();
    if (e.detail.failure !== 'rejected' || this.warnedUnsaved) {
      return;
    }

    this.warnedUnsaved = true;
    const dismissed = () => {
      this.warnedUnsaved = false;
    };
    this.dialog.display(ConfirmDialog({
      action: 'Discard changes',
      cancel: 'Keep',
      message:
          'The server refused your changes. They stay on this device and save with your next '
              + 'edit.',
      title: 'Saving failed',
    })).then(() => {
      dismissed();
      this.collection.discardUnsaved();
    }, dismissed);
  }

  // Selects the new line, like onPointPlaced, so that the panel is open to name it.
  onLineDrawn(e: CorgiEvent<typeof LINE_DRAWN>): void {
    this.addLine(e.detail.latLngE7, {});
  }

  // Selects the new polygon, like onPointPlaced, so that the panel is open to name it.
  onPolygonDrawn(e: CorgiEvent<typeof POLYGON_DRAWN>): void {
    const polygon: EditablePolygon = {
      kind: 'polygon',
      id: crypto.randomUUID(),
      version: 0n,
      data: {},
      latLngE7: e.detail.latLngE7,
    };
    this.addFeature(polygon);
  }

  // Selects the new stroke, like onPointPlaced, so that the panel is open to name it.
  onMarkerDrawn(e: CorgiEvent<typeof MARKER_DRAWN>): void {
    this.addLine(e.detail.latLngE7, {marker_zoom: e.detail.zoom});
  }

  // Selects the new point so that the panel is open to name it, and stays in the tool so that
  // several can go down in a row.
  onPointPlaced(e: CorgiEvent<typeof POINT_PLACED>): void {
    const point: EditableFeature = {
      kind: 'point',
      id: crypto.randomUUID(),
      version: 0n,
      data: {},
      latE7: e.detail.latE7,
      lngE7: e.detail.lngE7,
      elevationCentimeters: undefined,
    };
    this.addFeature(point);
  }

  onFeatureClicked(e: CorgiEvent<typeof FEATURE_CLICKED>): void {
    this.clickFeature(e.detail.id);
  }

  // Selects or opens the one thing a click landed on, or else offers what it landed on beside what
  // the shown layers read there. A click on nothing clears the selection.
  onUnclaimedClicked(e: CorgiEvent<typeof UNCLAIMED_CLICKED>): void {
    if (this.state.tool !== 'pointer') {
      return;
    }

    const {point, px} = e.detail;
    this.pickGeneration += 1;
    const generation = this.pickGeneration;
    const joining = this.state.joining;
    // Join with waits on another line, so nothing else is worth offering.
    const shown = joining === undefined ? this.getShownEntries(this.state.layers.nodes) : [];
    const readings: Array<{name: string; value: string}> = [];
    for (const {readout} of shown) {
      const value = readout?.read(point);
      if (readout && value !== undefined) {
        readings.push({name: readout.name, value});
      }
    }
    for (const entry of shown) {
      readings.push(...entry.readings?.(point) ?? []);
    }
    const features: Pick[] =
        this.featureLayer.featuresAt(projectS2LatLng(point))
            .filter(f =>
                joining === undefined
                    || (isRouteLine(f) && f.id !== joining && this.store.get(f.id) !== undefined))
            .map(feature => ({kind: 'feature', feature}));
    const others = shown.map(entry => getPicksIn(entry, point));
    Promise.all(others).then(found => {
      if (generation !== this.pickGeneration) {
        return;
      }

      const picks = [...features, ...found.flat()];
      if (picks.length === 0) {
        this.clickFeature(undefined);
      } else if (picks.length === 1 && readings.length === 0) {
        this.openPick(picks[0]);
      }
      // Opening one thing beside a menu of readings reads as two answers to one click, so the
      // person chooses whenever the menu has more than one row.
      const choices = picks.length + readings.length > 1 ? picks : [];
      if (readings.length === 0 && choices.length === 0) {
        return;
      }

      const items: MenuEntries = choices.map(pick =>
          choiceItem(
              getChoice(pick, this.store.schema()),
              () => {
                this.openPick(pick);
              },
              active => {
                this.highlightPick(pick, active);
              }));
      if (choices.length > 0 && readings.length > 0) {
        items.push({kind: 'divider'});
      }
      items.push(...readings.map(readingItem));
      this.picked = {
        camera: this.mapController.cameraLlz,
        menu: this.openContextMenu(items, px, PICK_MENU_CLASSES),
      };
    });
  }

  private openPick(pick: Pick): void {
    if (pick.kind === 'feature') {
      this.clickFeature(pick.feature.id);
      return;
    }

    if (pick.kind === 'object') {
      const {entry, layer, object} = pick;
      this.openObject(entry, object, () => {
        layer.selectObject(undefined);
      });
      layer.selectObject(object);
    } else if (pick.kind === 'point') {
      const {entry, layer, point} = pick;
      this.openObject(entry, {kind: 'point', value: point}, () => {
        layer.selectPoint(undefined);
      });
      layer.selectPoint(point);
    } else {
      checkExhaustive(pick);
    }
  }

  private highlightPick(pick: Pick, on: boolean): void {
    if (pick.kind === 'feature') {
      this.setHovered(on ? pick.feature.id : undefined);
    } else if (pick.kind === 'object') {
      pick.layer.highlightObject(on ? pick.object : undefined);
    } else if (pick.kind === 'point') {
      pick.layer.highlightPoint(on ? pick.point : undefined);
    } else {
      checkExhaustive(pick);
    }
  }

  // Joins the line clicked while Join with is waiting on one. Anything else cancels the join and
  // selects as usual.
  private clickFeature(id: string|undefined): void {
    const from = this.state.joining;
    const a = from !== undefined ? this.store.get(from) : undefined;
    const b = id !== undefined ? this.store.get(id) : undefined;
    if (isRouteLine(a) && isRouteLine(b) && a.id !== b.id) {
      this.store.apply([
        {id: a.id, before: snapshot(a), after: joinLines(a, b)},
        {id: b.id, before: snapshot(b), after: undefined},
      ]);
      id = a.id;
    }

    this.reveal(id);
  }

  // Opens the folders above what the map selected and scrolls to it, so that the list shows it.
  private reveal(id: string|undefined): void {
    this.expand(this.store.getAncestors(id));
    this.select(id);
    if (id !== undefined) {
      // After the render that puts the row in the list
      requestAnimationFrame(() => {
        this.root.querySelector(`div[data-id="${id}"]`)?.scrollIntoView({block: 'nearest'});
      });
    }
  }

  private openObject(entry: LayerEntry, object: LayerObject, unmark: () => void): void {
    this.select(undefined);
    this.inspected = {latLngDegrees: () => getObjectLatLngDegrees(object), unmark};
    this.showInspection(inspectObject(entry, object));
  }

  private showInspection({inspected, path}: Inspection): void {
    this.updateState({...this.state, inspected});
    if (path) {
      this.lineProfiler.forObject(path);
    }
  }

  onFeatureEdited(e: CorgiEvent<typeof FEATURE_EDITED>): void {
    const {before, after, vertex} = e.detail;
    const changes = [{id: after.id, before, after}];
    if (vertex === undefined) {
      this.store.apply(changes);
    } else {
      this.applyPlacingVertices(changes, [{id: after.id, index: vertex}]);
    }
  }

  onFeatureContextMenu(e: CorgiEvent<typeof FEATURE_CONTEXT_MENU>): void {
    const {id, spot, px} = e.detail;
    this.reveal(id);
    const feature = id !== undefined ? this.store.get(id) : undefined;
    const editable = feature !== undefined && !this.store.isReadOnly();
    const items: MenuEntries = [];
    if (editable && feature.kind === 'line' && spot) {
      const count = feature.latLngE7.length / 2;
      items.push({
        kind: 'menu_item',
        label: 'Split here',
        disabled: spot.kind === 'vertex' && (spot.index === 0 || spot.index === count - 1),
        action: () => {
          this.splitLineAt(feature.id, spot);
        },
      });
      items.push({
        kind: 'menu_item',
        label: 'Reverse direction',
        action: () => {
          this.editShape(feature.id, reverseLine);
        },
      });
      if (isRouteLine(feature)) {
        items.push({
          kind: 'menu_item',
          label: 'Join with…',
          disabled: !this.store.lines().some(l => isRouteLine(l) && l.id !== feature.id),
          action: () => {
            this.updateState({...this.state, joining: feature.id});
          },
        });
      }
    }
    if (editable && isShape(feature) && spot?.kind === 'vertex' && spot.handle) {
      items.push({
        kind: 'menu_item',
        label: 'Delete vertex',
        disabled: feature.latLngE7.length / 2 <= minVertexCount(feature),
        action: () => {
          this.featureLayer.deleteVertex(spot.index, this.mapController);
        },
      });
    }
    if (editable) {
      items.push({
        kind: 'menu_item',
        label: 'Duplicate',
        action: () => {
          this.duplicateFeature(feature.id);
        },
      });
    }
    const [latE7, lngE7] = coordinatesOf(feature, spot, e.detail.latE7, e.detail.lngE7);
    items.push({
      kind: 'menu_item',
      label: 'Copy coordinates',
      action: () => {
        const text = `${(latE7 / 1e7).toFixed(6)}, ${(lngE7 / 1e7).toFixed(6)}`;
        navigator.clipboard.writeText(text).catch(e => {
          console.error(e);
        });
      },
    });
    if (editable) {
      items.push({kind: 'divider'});
      items.push({
        kind: 'menu_item',
        label: 'Delete',
        action: () => {
          this.deleteClicked();
        },
      });
    }

    this.openContextMenu(items, px);
  }

  onFeatureHovered(e: CorgiEvent<typeof FEATURE_HOVERED>): void {
    this.setHovered(e.detail.id);
  }

  featureClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.clickFeature(checkExists(e.actionElement.data('id')).string());
  }

  featureDragStarted(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const id = checkExists(e.actionElement.data('id')).string();
    this.draggedFeature = id;
    const transfer = (e.detail as DragEvent).dataTransfer;
    if (transfer) {
      // Firefox refuses to start a drag that carries no data.
      transfer.setData('text/plain', id);
      transfer.effectAllowed = 'move';
    }
  }

  // Corgi stops a DOM event at the first handler, so the feature tree passes file drags on to the
  // viewer's handlers or else files dropped on it never import.
  featureDraggedOver(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.dragOver(e, this.dropFolderFor(e));
  }

  featureTreeDraggedOver(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.dragOver(e, undefined);
  }

  // Clears the target once the drag leaves the tree. Moving between rows leaves one row for
  // another inside it, which keeps the target.
  featureTreeDragLeft(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.filesDragLeft(e);
    const related = e.detail.relatedTarget;
    if (!(related instanceof Node) || !e.actionElement.element().contains(related)) {
      this.setDropTarget(undefined);
    }
  }

  featureDropped(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.drop(e, this.dropFolderFor(e));
  }

  featureTreeDropped(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.drop(e, undefined);
  }

  // Covers the whole viewer, so a drop anywhere imports instead of opening the file in the tab. A
  // photo dropped off the map goes in the middle of the map.
  filesDraggedOver(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const transfer = (e.detail as DragEvent).dataTransfer;
    if (transfer && isFileDrag(e) && !this.store.isReadOnly()) {
      e.detail.preventDefault();
      transfer.dropEffect = 'copy';
      this.setFileDragged(true);
    }
  }

  // Moving between the viewer's children leaves one for another inside it, which keeps the drag.
  filesDragLeft(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const related = e.detail.relatedTarget;
    if (!(related instanceof Node) || !this.root.contains(related)) {
      this.setFileDragged(false);
    }
  }

  filesDropped(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.setFileDragged(false);
    const transfer = (e.detail as DragEvent).dataTransfer;
    if (!transfer || !isFileDrag(e) || this.store.isReadOnly()) {
      return;
    }
    e.detail.preventDefault();
    const dropped = this.mapController.getLatLngUnder(e.detail as DragEvent);
    importFiles(this.getTransfer(), Array.from(transfer.files), dropped);
  }

  featureDragEnded(): void {
    this.draggedFeature = undefined;
    this.setDropTarget(undefined);
  }

  folderToggled(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const id = checkExists(e.actionElement.data('id')).string();
    const expanded = new Set(this.state.features.expanded);
    if (!expanded.delete(id)) {
      expanded.add(id);
    }
    this.updateState({...this.state, features: {...this.state.features, expanded}});
  }

  featureRowEntered(e: CorgiEvent<typeof DOM_POINTER>): void {
    this.setHovered(checkExists(e.actionElement.data('id')).string());
  }

  featureRowLeft(): void {
    this.setHovered(undefined);
  }

  toolPanelClosed(): void {
    this.setTool('pointer');
  }

  // Keeps the tool, like finishing on the last vertex does.
  finishDrawingClicked(): void {
    this.drawingLayer()?.save(this.mapController, () => {});
  }

  undoPointClicked(): void {
    this.drawingLayer()?.popVertex();
  }

  maxClimbChanged(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.setGrade(e, 'climbPercent');
  }

  maxDescentChanged(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.setGrade(e, 'descentPercent');
  }

  profileHovered(e: CorgiEvent<typeof DOM_POINTER>): void {
    const line = checkExists(e.actionElement.data('source')).string() === 'line';
    const samples = line ? this.lineProfiler.samples : this.measureProfiler.samples;
    const shown = line ? this.state.lineProfile : this.state.measure.profile;
    if (!samples || samples.distanceMeters.length === 0 || shown?.status !== 'loaded') {
      return;
    }

    // The chart scales its viewBox to its width, so the pointer's share of the plot is its share
    // of the distance.
    const svg = e.actionElement.element();
    const bounds = svg.getBoundingClientRect();
    const width = checkExists(e.actionElement.data('width')).number();
    const left = checkExists(e.actionElement.data('left')).number() * bounds.width / width;
    const right = checkExists(e.actionElement.data('right')).number() * bounds.width / width;
    const fraction =
        Math.min(1, Math.max(0, (e.detail.clientX - bounds.left - left) / (right - left)));
    const distances = samples.distanceMeters;
    const target = fraction * distances[distances.length - 1];
    let index = 0;
    while (index + 1 < distances.length && distances[index + 1] <= target) {
      index += 1;
    }
    const ll =
        S2LatLng.fromDegrees(
            samples.latLngDegrees[2 * index], samples.latLngDegrees[2 * index + 1]);
    const hovered = {...shown, hovered: index};
    (line ? this.featureLayer : this.measuringLayer()).setMarker(projectS2LatLng(ll));
    this.updateState(
        line
            ? {...this.state, lineProfile: hovered}
            : {...this.state, measure: {...this.state.measure, profile: hovered}});
  }

  profileLeft(): void {
    this.lineLayer.setMarker(undefined);
    this.measureLayer.setMarker(undefined);
    this.terrainLayer.setMarker(undefined);
    this.featureLayer.setMarker(undefined);
    this.updateState({
      ...this.state,
      lineProfile: withoutHover(this.state.lineProfile),
      measure: {...this.state.measure, profile: withoutHover(this.state.measure.profile)},
    });
  }

  // Switches tools only once the line lands, because switching clears a drawing still waiting on
  // its routes.
  saveMeasurementClicked(): void {
    this.measuringLayer().save(this.mapController, () => {
      this.setTool('pointer');
    });
  }

  visibilityToggled(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const id = checkExists(e.actionElement.data('id')).string();
    const hidden = new Set(this.state.features.hidden);
    if (!hidden.delete(id)) {
      hidden.add(id);
    }
    this.setHidden(hidden);
    this.saveViewState();
  }

  newFolderClicked(): void {
    this.addFeature({kind: 'folder', id: crypto.randomUUID(), version: 0n, data: {}});
  }

  nameChanged(e: CorgiEvent<typeof CHANGED>): void {
    const name = e.detail.value;
    this.editSelectedData(data => ({...data, name: name || undefined}), 'name');
  }

  fieldEdited(e: CorgiEvent<typeof FIELD_EDITED>): void {
    this.editField(e.detail.field.id, e.detail.value);
  }

  // A folder centers on everything inside it.
  centerClicked(): void {
    const selected =
        (this.selected !== undefined ? this.store.get(this.selected) : undefined)
            ?? this.state.recordingLine;
    const features =
        !selected
            ? []
            : selected.kind === 'folder' ? this.store.descendants(selected.id) : [selected];
    const latLngDegrees = featureLatLngDegrees(features);
    latLngDegrees.push(...(this.inspected?.latLngDegrees() ?? []));
    this.fitCamera(latLngDegrees);
  }

  // Moves the camera to show every point in a flat lat,lng array, or nowhere when it's empty.
  private fitCamera(latLngDegrees: number[]): void {
    let bound = S2LatLngRect.empty();
    for (let i = 0; i < latLngDegrees.length; i += 2) {
      bound = bound.addLatLng(S2LatLng.fromDegrees(latLngDegrees[i], latLngDegrees[i + 1]));
    }
    if (bound.isEmpty()) {
      return;
    }

    // A low longitude above the high one crosses the antimeridian, which setCamera handles. It
    // tells a rect from a center by the brand, so the brand has to exist at runtime.
    this.mapController.setCamera({
      low: [bound.latLo().degrees(), bound.lngLo().degrees()],
      high: [bound.latHi().degrees(), bound.lngHi().degrees()],
      brand: 'LatLngRect',
    });
  }

  deselectClicked(): void {
    this.clickFeature(undefined);
  }

  fieldIconClicked(e: CorgiEvent<typeof FIELD_ICON_CLICKED>): void {
    const id = e.detail.field.id;
    const selected = this.selected !== undefined ? this.store.get(this.selected) : undefined;
    if (!selected) {
      return;
    }

    const counts = new Map<string, number>();
    for (const feature of this.store.all()) {
      const value = feature.data[id];
      const icon = typeof value === 'string' ? pointIcon(value) : DEFAULT_ICON;
      if (icon !== DEFAULT_ICON) {
        counts.set(icon, (counts.get(icon) ?? 0) + 1);
      }
    }

    const current = selected.data[id];
    const fill =
        selected.kind === 'point' ? pointLook(this.store.schema(), selected.data)?.fill : undefined;
    this.dialog.display(IconPickerDialog({
      color: fill ?? DEFAULT_COLOR,
      current: typeof current === 'string' ? current : undefined,
      onChosen: icon => {
        // An upload can finish after somebody closed the picker and selected something else.
        if (this.selected === selected.id) {
          this.editField(id, icon);
        }
      },
      upload: file => this.uploadIcon(file),
      used: [...counts].sort((a, b) => b[1] - a[1]).map(([icon]) => icon),
    })).catch(() => {});
  }

  folderChanged(e: CorgiEvent<typeof CHANGED>): void {
    const folder = e.detail.value;
    if (folder) {
      this.expand([folder]);
    }
    this.editSelectedData(data => ({...data, folder_id: folder || undefined}));
  }

  // Selects the copy, like addFeature, which also shows that it landed.
  onFeatureSaved(e: CustomEvent<{id: string}>): void {
    this.reveal(e.detail.id);
  }

  deleteClicked(): void {
    const feature = this.selected !== undefined ? this.store.get(this.selected) : undefined;
    if (!feature || this.store.isReadOnly()) {
      return;
    }

    // A folder's descendants come deepest first and then the folder itself, so each folder is
    // empty by the time its delete lands.
    const doomed =
        feature.kind === 'folder' ? [...this.store.descendants(feature.id), feature] : [feature];
    const count = doomed.length - 1;
    const items = `${count} ${count === 1 ? 'item' : 'items'}`;
    const confirmed =
        count > 0
            ? this.dialog.display(ConfirmDialog({
              action: 'Delete',
              message: `This also deletes the ${items} inside it.`,
              title: 'Delete this folder?',
            }))
            : Promise.resolve();
    confirmed.then(() => {
      this.store.apply(doomed.map(f => ({id: f.id, before: snapshot(f), after: undefined})));
      this.select(undefined);
    }, () => {});
  }

  // Moves the sun and moon as the timeline drags, and leaves the weather for timeChosen because
  // each forecast step the drag passes would fetch a new set of tiles.
  timeScrubbed(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const at = (e.actionElement.element() as HTMLInputElement).valueAsNumber;
    this.player.stop();
    this.catalog.previewTime(at);
    this.updateTimeline({at, playing: false});
  }

  timeChosen(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const at = (e.actionElement.element() as HTMLInputElement).valueAsNumber;
    this.setTime(at);
  }

  // The input gives a local time without a zone, which is in the zone the timeline shows.
  timeTyped(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const at =
        fromWallClock(
            (e.actionElement.element() as HTMLInputElement).value, this.state.time.zone);
    if (Number.isNaN(at)) {
      return;
    }
    this.setTime(at);
  }

  timeNowClicked(): void {
    this.player.stop();
    this.setTime(undefined, {now: Date.now(), playing: false});
  }

  timePlayClicked(): void {
    const time = this.state.time;
    if (time.playing) {
      this.player.stop();
      this.updateTimeline({playing: false});
      return;
    }
    const at = time.at ?? Date.now();
    this.updateTimeline({at: at === time.end ? time.start : at, playing: true});
    this.player.start();
  }

  // The layer already moved its pins, so configuring it with them changes nothing.
  onSkyPinsMoved(e: CorgiEvent<typeof SKY_PINS_MOVED>): void {
    const entry = checkExists(findLayerNode(this.state.layers.nodes, SKY_LAYER_ID)) as LayerEntry;
    this.setLayerValues(entry, {...entry.values, ...e.detail});
  }

  onMove(e: CorgiEvent<typeof MAP_MOVED>): void {
    const {center, panned, zoom} = e.detail;
    if (panned && isFollowing(this.state.locate)) {
      this.setLocate('off');
    }
    const picked = this.picked?.camera;
    if (
        picked
            && (picked.lat !== center.latDegrees()
                || picked.lng !== center.lngDegrees()
                || picked.zoom !== zoom)) {
      // Another menu may have replaced the pick menu since, and that one stays.
      if (this.openedMenu === this.picked?.menu) {
        this.closeMenu();
      }
      this.picked = undefined;
    }
    const url = new URL(window.location.href);
    const camera = {lat: center.latDegrees(), lng: center.lngDegrees(), zoom};
    setCameraParams(url, camera);
    this.history.silentlyReplaceUrl(url.toString());
    saveLastCamera(camera);
    this.updateZone(center);
  }

  // A group's row opens it and a layer's row shows it, since a group has nothing else to click for.
  layerRowClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const node = this.layerNodeOf(e);
    if (node.kind === 'group') {
      this.toggleLayerExpanded(node.id);
    } else {
      this.setLayerEnabled(node.id, !node.enabled);
    }
  }

  layerExpandToggled(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.toggleLayerExpanded(this.layerNodeOf(e).id);
  }

  layerVisibilityToggled(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const node = this.layerNodeOf(e);
    this.setLayerEnabled(node.id, !node.enabled);
  }

  layerControlChanged(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const entry = this.layerNodeOf(e);
    if (entry.kind !== 'layer') {
      throw new Error(`Group ${entry.id} has no controls`);
    }

    const key = checkExists(e.actionElement.data('key')).string();
    const control = checkExists(entry.controls.find(c => c.key === key));
    const input = e.actionElement.element() as HTMLInputElement;
    let value;
    if (control.kind === 'checkbox') {
      value = checkExists(e.actionElement.data('on')).string() === 'true';
    } else if (control.kind === 'date') {
      value = input.value;
    } else if (control.kind === 'percent') {
      value = input.valueAsNumber;
      if (!(value >= 0 && value <= 100)) {
        return;
      }
    } else if (control.kind === 'select') {
      value = (e.actionElement.element() as HTMLSelectElement).value;
    } else {
      throw checkExhaustive(control);
    }

    this.setLayerValues(entry, {...entry.values, [key]: value});
    // The Sentinel layers credit the years they search
    this.mapController.copyrightsChanged();
  }

  menubarMenuClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.menubarMenu(
        checkExists(e.actionElement.data('menu')).string(), e.actionElement.element());
  }

  menubarMenuEntered(e: CorgiEvent<typeof DOM_POINTER>): void {
    const trigger = e.actionElement.element();
    // Only a menubar menu has a trigger, and a context or pick menu stays put.
    if (
        !this.openedMenu?.isOpen
            || this.menuTrigger === undefined
            || this.menuTrigger === trigger) {
      return;
    }

    this.menubarMenu(checkExists(e.actionElement.data('menu')).string(), trigger);
  }

  mobileTabClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const tab = checkExists(e.actionElement.data('tab')).string() as Tab;
    if (tab === 'library') {
      this.loadLibrary();
    }
    this.showTab(tab);
  }

  mobileLayersClicked(): void {
    if (this.state.mobile.layersOpen) {
      this.setLayers(false, this.state.mobile.layersSegment);
    } else {
      this.setLayers(true, this.state.collection ? 'collection' : 'layers');
    }
  }

  mobileLayersClosed(): void {
    this.setLayers(false, this.state.mobile.layersSegment);
  }

  mobileLayersSegmentClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const segment = checkExists(e.actionElement.data('segment')).string() as LayersSegment;
    this.setLayers(true, segment);
  }

  mobileCollectionChipClicked(): void {
    this.setLayers(true, 'collection');
  }

  mobileCollectionClosed(): void {
    this.setLayers(false, 'layers');
    this.history.goTo('/');
  }

  mobileToolsClicked(): void {
    this.setToolsOpen(!this.state.mobile.toolsOpen);
  }

  mobileToolsClosed(): void {
    this.setToolsOpen(false);
  }

  recordClicked(): void {
    this.recorder?.start();
  }

  locateClicked(): void {
    if (isFollowing(this.state.locate)) {
      this.setLocate('off');
    } else {
      this.follow();
    }
  }

  stopRecordingClicked(): void {
    this.dialog.display(ConfirmDialog({
      action: 'Stop',
      message: 'A stopped track can\'t be continued.',
      title: 'Stop recording?',
    })).then(() => {
      this.recorder?.stop();
    }, () => {});
  }

  undoEditClicked(): void {
    this.store.undo();
  }

  redoEditClicked(): void {
    this.store.redo();
  }

  mobileToolClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    this.setToolsOpen(false);
    this.setTool(checkExists(e.actionElement.data('tool')).string() as Tool);
  }

  libraryCollectionClicked(e: CorgiEvent<typeof DOM_MOUSE>): void {
    const id = checkExists(e.actionElement.data('collection')).string();
    const {listing} = checkExists(this.state.mobile.library).value();
    const collection =
        checkExists([...listing.collections, ...listing.shared].find(c => c.id === id));
    this.showTab('map');
    this.openCollection(collection);
  }

  toolClicked(e: CorgiEvent<typeof ACTION>): void {
    this.setTool(checkExists(e.actionElement.data('tool')).string() as Tool);
  }

  loginClicked(): void {
    this.login.requireLogin().catch(e => {
      if (!(e instanceof LoginDeclinedError)) {
        console.error(e);
      }
    });
  }

  private menubarMenu(menu: string, trigger: Element): void {
    if (!this.claimMenu(trigger)) {
      return;
    }

    const collectionItems = collectionMenu(this.hasSettings(), this.store.isReadOnly(), {
      openSettings: () => this.openSettings(),
      importFiles: () => pickImportFiles(this.getTransfer()),
      exportFiles: () => exportFiles(this.getTransfer(), this.state.collection?.name),
    });
    if (menu === 'file') {
      // Offline with no listing cached, the menu still opens for New and the collection's items.
      this.collection.outbox.listCollections()
          .catch(e => {
            console.error(e);
            return {collections: [], shared: []};
          })
          .then(listing => {
            const items = fileMenu(listing, collectionItems, {
              newCollection: () => this.history.goTo('/'),
              openCollection: collection => this.openCollection(collection),
            });
            this.openMenu(items, trigger);
          });
    } else if (menu === 'edit') {
      this.openMenu(editMenu(this.store), trigger);
    } else if (menu === 'collection') {
      this.openMenu(collectionItems, trigger);
    } else if (menu === 'view') {
      this.openMenu(this.getViewMenu(), trigger);
    } else if (menu === 'help') {
      this.openMenu(HELP_MENU, trigger);
    } else if (menu === 'user') {
      this.openMenu(
          userMenu(
              () => {
                this.openAccount();
              },
              this.state.mobile.compact ? this.getPhoneMenu() : []),
          trigger);
    } else if (menu === 'guest') {
      this.openMenu(
          guestMenu(
              () => {
                this.loginClicked();
              },
              this.getPhoneMenu()),
          trigger);
    }
  }

  // Settings change the collection on the server, which one made offline doesn't have yet.
  private hasSettings(): boolean {
    return this.state.collection !== undefined && !this.collection.isLocal();
  }

  // The phone layout has no View or Help menus, so the account menu carries their items.
  private getPhoneMenu(): MenuEntries {
    return [...this.getViewMenu(), {kind: 'divider'}, ...HELP_MENU];
  }

  private getViewMenu(): MenuEntries {
    return viewMenu(
        getUnitSystem(),
        system => this.setUnitSystem(system),
        this.zoneChoice,
        zone => this.chooseZone(zone),
        this.locator.isShowingLocation(),
        show => this.locator.setShowLocation(show));
  }

  // A drawing tool would draw what the store drops.
  private leaveDrawingToolIfReadOnly(): void {
    const tool = this.state.tool;
    if (this.store.isReadOnly() && !getTools(/* readOnly= */ true).some(t => t.tool === tool)) {
      this.setTool('pointer');
    }
  }

  private setCompact(compact: boolean): void {
    if (compact !== this.state.mobile.compact) {
      this.updateState({...this.state, mobile: {...this.state.mobile, compact}});
    }
  }

  private setLayers(layersOpen: boolean, layersSegment: LayersSegment): void {
    this.updateState({...this.state, mobile: {...this.state.mobile, layersOpen, layersSegment}});
  }

  // Asks every time because the listing belongs to whoever is logged in and goes stale with every
  // write. The request cache answers a repeat until a login or a write clears it.
  private loadLibrary(): void {
    const outbox = this.collection.outbox;
    const loading: Future<Library> =
        asFuture(outbox.listCollections().then(listing => ({
          listing,
          unsaved: outbox.getUnsavedIds(),
        })));
    this.setLibrary(loading);
    // We store a new settled future because vdom caching sees the same Future object as unchanged
    // props and keeps rendering the loading page. A newer request wins over this one, or else the
    // listing from before a login could land last.
    loading.then(
        response => {
          if (this.state.mobile.library === loading) {
            this.setLibrary(resolvedFuture(response));
          }
        },
        e => {
          console.error(e);
          if (this.state.mobile.library === loading) {
            this.setLibrary(rejectedFuture(e));
          }
        });
  }

  private setLibrary(library: Future<Library>): void {
    this.updateState({...this.state, mobile: {...this.state.mobile, library}});
  }

  private setToolsOpen(toolsOpen: boolean): void {
    this.updateState({...this.state, mobile: {...this.state.mobile, toolsOpen}});
  }

  private showTab(tab: Tab): void {
    this.updateState({...this.state, mobile: {...this.state.mobile, tab}});
  }

  // Deactivates before activating, because the drawing layers share the index's routing switch.
  private setTool(tool: Tool): void {
    this.stopJoining();
    this.lineLayer.setActive(false);
    this.polygonLayer.setActive(false);
    this.measureLayer.setActive(false);
    this.terrainLayer.setActive(false);
    this.pointLayer.setActive(tool === 'point');
    this.markerLayer.setActive(tool === 'marker');
    this.featureLayer.setInteractive(tool === 'pointer');
    this.featureLayer.setPointsDraggable(tool === 'point');
    this.catalog.setInteractive(tool === 'pointer');
    // Refreshes the credits, because the drawing layers' only count while they are active
    this.setMapLayers(this.state.layers.nodes);
    if (tool === 'line') {
      this.lineLayer.setActive(true);
    } else if (tool === 'polygon') {
      this.polygonLayer.setActive(true);
    } else if (tool === 'measure') {
      this.measureLayer.setActive(true);
    } else if (tool === 'terrain') {
      this.terrainLayer.setActive(true);
    }
    this.updateState({
      ...this.state,
      tool,
    });
  }

  // Skipped while typing, so that the browser's own undo still works in text fields.
  private keyPressed(e: KeyboardEvent): void {
    // A map layer already handled it, like Delete removing a vertex from the line being edited
    if (e.defaultPrevented) {
      return;
    }

    // A dialog's button has focus outside the root, and the edit would land behind the dialog.
    const target = e.target;
    if (
        (target instanceof Node && target !== document.body && !this.root.contains(target))
            || target instanceof HTMLInputElement
            || target instanceof HTMLTextAreaElement
            || target instanceof HTMLSelectElement
            || (target instanceof HTMLElement && target.isContentEditable)) {
      return;
    }

    // Menus close on keyup, so one still open at keydown is what Escape is for.
    if (e.key === 'Escape' && !this.openedMenu?.isOpen) {
      if (this.state.tool !== 'pointer') {
        this.setTool('pointer');
      } else if (this.state.joining !== undefined) {
        this.stopJoining();
      } else {
        this.clickFeature(undefined);
      }
      e.preventDefault();
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.tool === 'pointer') {
      if (this.selected !== undefined) {
        this.deleteClicked();
        e.preventDefault();
      }
      return;
    }

    if (!(e.ctrlKey || e.metaKey) || e.altKey) {
      return;
    }

    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      this.store.undo();
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      this.store.redo();
    } else {
      return;
    }
    e.preventDefault();
  }

  // Without elevations, because the profile samples the DEM along a line that has none, and
  // elevations read at the vertices alone would draw each segment as a straight slope.
  private addLine(latLngE7: Int32Array, data: FeatureData): void {
    const line: EditableLine = {
      kind: 'line',
      id: crypto.randomUUID(),
      version: 0n,
      data,
      latLngE7,
      elevationCentimeters: undefined,
      timeSeconds: undefined,
    };
    this.addFeature(line);
  }

  // Keeps the map on where we are, watching it if we weren't already.
  private follow(): void {
    const position = this.locator.getPosition();
    if (position) {
      this.centerOn(position, /* closeIn= */ true);
      this.setLocate('following');
    } else {
      this.setLocate('finding');
    }
  }

  private setLocate(locate: LocateStatus): void {
    if (this.state.locate !== locate) {
      this.updateState({...this.state, locate});
    }
    this.mapController.setCenterLocked(isFollowing(locate));
    this.locator.setFollowing(isFollowing(locate));
  }

  private positionChanged(position: Position|undefined): void {
    if (!position) {
      this.locationLayer.clear();
      return;
    }
    this.locationLayer.setPosition(position);
    const locate = this.state.locate;
    if (locate === 'finding') {
      this.follow();
    } else if (locate === 'following' && !this.mapController.isMoving()) {
      // Moving the camera mid-drag would yank the map out from under a finger, and the drag
      // unfollows when it settles.
      this.centerOn(position, /* closeIn= */ false);
    }
  }

  // Follows by keeping the zoom, so that a pinch while following sticks.
  private centerOn(position: Position, closeIn: boolean): void {
    const camera = this.mapController.camera;
    const zoom = camera.zoom;
    // A move under a pixel shows nothing, and skipping it keeps GPS jitter from running MAP_MOVED
    // and every layer's viewportChanged.
    const [x0, y0] = camera.centerPixel;
    const [x1, y1] =
        projectS2LatLng(S2LatLng.fromDegrees(position.latDegrees, position.lngDegrees));
    if (!closeIn && Math.hypot(x1 - x0, y1 - y0) * camera.worldRadius < 1) {
      return;
    }
    this.mapController.setCamera({
      lat: position.latDegrees,
      lng: position.lngDegrees,
      zoom: closeIn ? Math.max(zoom, LOCATE_MIN_ZOOM) : zoom,
    });
  }

  private refreshUnsaved(): void {
    const unsaved = this.collection.getFailure();
    if (this.state.unsaved !== unsaved) {
      this.updateState({...this.state, unsaved});
    }
  }

  private refreshRecording(recorder: Recorder): void {
    this.featureLayer.setTrack(recorder.getShown());
    const recording = recorder.getState();
    this.updateState({
      ...this.state,
      ...this.getSelectedLine(),
      recording,
      canRecord: !recording,
    });
  }

  // The selected line's profile, and the shown track when it's the one selected since the store
  // doesn't hold it
  private getSelectedLine(): {
    lineProfile: State['lineProfile'];
    recordingLine: State['recordingLine'];
  } {
    const live = this.selected !== undefined ? this.store.get(this.selected) : undefined;
    const shown = this.recorder?.getShown();
    const recordingLine = !live && shown?.id === this.selected ? shown : undefined;
    return {recordingLine, lineProfile: this.lineProfileFor(live ?? recordingLine)};
  }

  private getTransfer(): Transfer {
    const {collection, dialog, toast} = this;
    return {collection, dialog, toast, center: () => this.mapController.camera.center};
  }

  private uploadIcon(file: File): Promise<string> {
    return this.collection.current()
        .then(collection => uploadImage(collection, file))
        .then(({id}) => getImageIcon(id));
  }

  // Starts a feature somebody made in the selected folder, or else beside the selected feature,
  // with its fields' defaults, and selects it.
  private addFeature(feature: EditableFeature): void {
    const parent = this.getFolderAt(this.selected);
    if (parent !== undefined) {
      feature.data.folder_id = parent;
    }
    feature.data = withDefaults(this.store.schema(), feature);
    this.store.apply([{id: feature.id, before: undefined, after: feature}]);
    this.reveal(feature.id);
  }

  // Resolves undefined when the tiles could not be fetched.
  private sampleVertices(latLngE7: Int32Array): Promise<Int32Array|undefined> {
    const degrees = Float64Array.from(latLngE7, e7 => e7 / 1e7);
    return this.elevations.sample(degrees, profileSamples(degrees).zoom)
        .then(meters => Int32Array.from(meters, m => Math.round(m * 100)), () => undefined);
  }

  private measureChanged(): void {
    this.measureProfiler.changed(
        this.state.tool === 'terrain' ? this.terrainLayer.routeStatus() : undefined);
  }

  // The line, measure, and terrain tools share the panel and its state, and only one is active at a
  // time.
  private measuringLayer(): DrawingLayer {
    const tool = this.state.tool;
    return tool === 'line' ? this.lineLayer
        : tool === 'terrain' ? this.terrainLayer
        : this.measureLayer;
  }

  private drawingLayer(): DrawingLayer|undefined {
    const tool = this.state.tool;
    return tool === 'polygon' ? this.polygonLayer
        : tool === 'line' || tool === 'measure' || tool === 'terrain' ? this.measuringLayer()
        : undefined;
  }

  // Compares before updating, because every pointer move changes the layer without moving a vertex.
  private drawnAreaChanged(): void {
    const drawing = this.polygonLayer.placedPoints();
    const ring = drawing.length > 0 ? toDegrees(drawing) : undefined;
    const shown = this.state.drawnArea;
    if (
        ring?.length === shown?.length
            && (!ring || !shown || ring.every((v, i) => v === shown[i]))) {
      return;
    }
    this.updateState({...this.state, drawnArea: ring});
  }

  // Ignores what isn't a positive number, like an emptied field.
  private setGrade(e: CorgiEvent<typeof DOM_MOUSE>, key: keyof GradeLimitState): void {
    const percent = Number((e.actionElement.element() as HTMLInputElement).value);
    if (!(percent > 0) || percent === this.state.grades[key]) {
      return;
    }

    this.updateState({...this.state, grades: {...this.state.grades, [key]: percent}});
    this.terrainLayer.reroute();
  }

  // A folder itself, or else the folder a feature is in
  private getFolderAt(id: string|undefined): string|undefined {
    const feature = id !== undefined ? this.store.get(id) : undefined;
    return feature?.kind === 'folder' ? feature.id : feature && this.store.parentOf(feature);
  }

  private setHovered(id: string|undefined): void {
    if (id === this.state.features.hovered) {
      return;
    }

    this.featureLayer.setHovered(id);
    this.updateState({
      ...this.state,
      features: {
        ...this.state.features,
        hovered: id,
        hoveredAncestors: new Set(this.store.getAncestors(id)),
      },
    });
  }


  // Closes whatever map layer object is open, because the dialog shows one thing at a time. The
  // profile marker goes too, because its chart leaves without a pointerleave, and so does Join
  // with, because it joins onto the line that was selected.
  private select(id: string|undefined): void {
    this.pickGeneration += 1;
    this.stopJoining();
    this.selected = id;
    this.featureLayer.setSelected(id);
    this.featureLayer.setMarker(undefined);
    this.inspected?.unmark();
    this.inspected = undefined;
    if (this.state.inspected) {
      this.updateState({...this.state, inspected: undefined});
    }
    this.refreshFeatureList();
  }

  // An inspected object's profile belongs to openObject, and a marker stroke has none because it
  // marks up the map rather than following the ground.
  private lineProfileFor(live: EditableFeature|undefined): LineProfileState|undefined {
    if (isRouteLine(live)) {
      return this.lineProfiler.forLine(live);
    } else if (this.state.inspected?.kind === 'line') {
      return this.state.lineProfile;
    }
    this.lineProfiler.forget();
    return undefined;
  }

  searchChanged(e: CorgiEvent<typeof CHANGED>): void {
    this.updateState({...this.state, search: {...this.state.search, query: e.detail.value}});
    this.searchQuery.trigger();
  }

  searchFocused(): void {
    this.searchQuery.trigger();
  }

  searchBlurred(): void {
    this.searchQuery.close();
  }

  searchKeyPressed(e: CorgiEvent<typeof PRESSED>): void {
    const {results, highlighted} = this.state.search;
    if (!results) {
      return;
    }

    if (e.detail.key === 'Escape') {
      this.searchBlurred();
    } else if (e.detail.key === 'ArrowDown' || e.detail.key === 'ArrowUp') {
      const step = e.detail.key === 'ArrowDown' ? 1 : -1;
      const next = Math.max(0, Math.min(results.length - 1, highlighted + step));
      this.updateState({...this.state, search: {...this.state.search, highlighted: next}});
    }
  }

  searchSubmitted(): void {
    const {results, highlighted} = this.state.search;
    const hit = results?.[highlighted];
    if (hit) {
      this.pickSearchHit(hit);
    }
  }

  searchResultPicked(e: CorgiEvent<typeof DOM_POINTER>): void {
    const index = Number(checkExists(e.actionElement.data('index')).string());
    const hit = this.state.search.results?.[index];
    if (hit) {
      this.pickSearchHit(hit);
    }
  }

  private pickSearchHit(hit: SearchHit): void {
    this.searchQuery.close();
    this.showTab('map');
    this.fitCamera([...hit.low, ...hit.high]);
    if (hit.result) {
      this.openSelection(hit.result, /* fit= */ false);
    } else {
      this.pickGeneration += 1;
    }
  }

  // Selects a search result the way clicking it on the map would, and names it in the URL.
  private openSelection(result: {kind: SearchResultKind; id: bigint}, fit: boolean): void {
    this.pickGeneration += 1;
    const generation = this.pickGeneration;
    const loading: Future<GetShapeResponse> =
        requestData('lat.trails.DataService/GetShape', {kind: result.kind, id: result.id});
    loading.then(
        response => {
          if (generation === this.pickGeneration) {
            this.openShape(result, response, fit);
          }
        },
        e => {
          console.error(e);
        });
  }

  private openShape(
      result: {kind: SearchResultKind; id: bigint},
      response: GetShapeResponse,
      fit: boolean): void {
    const bound = response.bound;
    const corners =
        bound
            ? [bound.lowLatDegrees, bound.lowLngDegrees, bound.highLatDegrees, bound.highLngDegrees]
            : [];
    if (fit) {
      this.fitCamera(corners);
    }
    this.select(undefined);
    this.inspected = {
      latLngDegrees: () => corners,
      unmark: () => {
        this.shapeLayer.setShape(undefined);
        this.setSelectionParameter(undefined);
      },
    };
    this.setSelectionParameter(result);
    const inspection = inspectShape(result, response);
    if (inspection) {
      this.shapeLayer.setShape(inspection.shape);
      this.showInspection(inspection);
    }
  }

  private setSelectionParameter(result: {kind: SearchResultKind; id: bigint}|undefined): void {
    const url = new URL(window.location.href);
    for (const [name, kind] of SELECTION_PARAMETERS) {
      if (kind === result?.kind) {
        url.searchParams.set(name, String(result.id));
      } else {
        url.searchParams.delete(name);
      }
    }
    this.history.silentlyReplaceUrl(url.toString());
  }

  // Merged per field, so that dragging across the color picker is one undo
  private editField(id: string, value: boolean|number|string|undefined): void {
    this.editSelectedData(data => ({...data, [id]: value}), `field:${id}`);
  }

  private editSelectedData(update: (data: FeatureData) => FeatureData, mergeKey?: string): void {
    const live = this.selected !== undefined ? this.store.get(this.selected) : undefined;
    if (!live) {
      return;
    }

    const before = snapshot(live);
    const after = {...snapshot(live), data: stripUndefined(update({...live.data}))};
    // Merged per feature, so that typing in one name and then another stay two undos
    this.store.apply(
        [{id: live.id, before, after}],
        mergeKey !== undefined ? `${mergeKey}:${live.id}` : undefined);
  }

  // The folder a drop onto this row lands in. A row that is not a folder passes it to the folder
  // it is in, so dropping onto a sibling moves nothing.
  private dropFolderFor(e: CorgiEvent<typeof DOM_MOUSE>): string|undefined {
    return this.getFolderAt(checkExists(e.actionElement.data('id')).string());
  }

  // Whether the dragged feature may go into folder. A folder cannot move into itself or anything
  // under it.
  private canDropInto(folder: string|undefined): boolean {
    const dragged = this.draggedFeature;
    if (dragged === undefined) {
      return false;
    }
    return folder === undefined
        || (folder !== dragged && !this.store.getAncestors(folder).includes(dragged));
  }

  // Marks folder as the target when the drop is allowed. The browser only drops where dragover
  // called preventDefault.
  private dragOver(e: CorgiEvent<typeof DOM_MOUSE>, folder: string|undefined): void {
    if (isFileDrag(e)) {
      this.filesDraggedOver(e);
      return;
    }
    if (!this.canDropInto(folder)) {
      this.setDropTarget(undefined);
      return;
    }

    const drag = e.detail as DragEvent;
    drag.preventDefault();
    if (drag.dataTransfer) {
      drag.dataTransfer.dropEffect = 'move';
    }
    this.setDropTarget({folder});
  }

  private drop(e: CorgiEvent<typeof DOM_MOUSE>, folder: string|undefined): void {
    if (isFileDrag(e)) {
      this.filesDropped(e);
      return;
    }
    const dragged = this.draggedFeature;
    const live = dragged !== undefined ? this.store.get(dragged) : undefined;
    if (!live || !this.canDropInto(folder)) {
      return;
    }

    e.detail.preventDefault();
    this.draggedFeature = undefined;
    this.setDropTarget(undefined);
    if (folder !== undefined) {
      this.expand([folder]);
    }
    if (this.store.parentOf(live) === folder) {
      return;
    }

    const before = snapshot(live);
    const after = {...snapshot(live), data: stripUndefined({...live.data, folder_id: folder})};
    this.store.apply([{id: live.id, before, after}]);
  }

  private setFileDragged(fileDragged: boolean): void {
    if (this.state.fileDragged !== fileDragged) {
      this.updateState({...this.state, fileDragged});
    }
  }

  private setDropTarget(target: {folder: string|undefined}|undefined): void {
    const was = this.state.features.dropTarget;
    if (target?.folder !== was?.folder || !target !== !was) {
      this.updateState({...this.state, features: {...this.state.features, dropTarget: target}});
    }
  }

  // Follows the pointer with the length drawn so far, which includes the segment to it. A polygon's
  // includes the way back to its first vertex, so it reads as the perimeter.
  private drawnLengthChanged(): void {
    const layer = this.drawingLayer();
    const pointer = this.pointer;
    const drawnLength =
        layer?.followsPointer() && pointer
            ? {x: pointer[0], y: pointer[1], meters: pathLengthMeters(toDegrees(layer.points()))}
            : undefined;
    const shown = this.state.drawnLength;
    if (
        drawnLength?.x === shown?.x
            && drawnLength?.y === shown?.y
            && drawnLength?.meters === shown?.meters) {
      return;
    }
    this.updateState({...this.state, drawnLength});
  }

  private stopJoining(): void {
    if (this.state.joining !== undefined) {
      this.updateState({...this.state, joining: undefined});
    }
  }

  // Splits at a vertex, adding one first when the spot is partway along a segment.
  private splitLineAt(id: string, spot: LineSpot): void {
    const live = this.store.get(id);
    if (live?.kind !== 'line') {
      return;
    }

    const line =
        spot.kind === 'segment' ? insertVertex(live, spot.index, spot.latE7, spot.lngE7) : live;
    const halves =
        splitLine(
            line, spot.index, crypto.randomUUID(), titleField(this.store.schema(), line));
    if (!halves) {
      return;
    }

    const [first, second] = halves;
    const changes = [
      {id: live.id, before: snapshot(live), after: first},
      {id: second.id, before: undefined, after: second},
    ];
    if (spot.kind === 'segment') {
      this.applyPlacingVertices(
          changes, [{id: live.id, index: spot.index}, {id: second.id, index: 0}]);
    } else {
      this.store.apply(changes);
    }
  }

  // Applies an edit that moved or added vertices, then gives each one on a line with elevations
  // of its own the DEM's elevation as part of the same edit. Every other line samples the DEM for
  // its profile anyway.
  //
  // An edit landing before the DEM answers keeps the patch from merging, so the patch becomes an
  // undo of its own. The DEM usually answers well before anyone can edit again.
  private applyPlacingVertices(
      changes: Change[], placed: Array<{id: string; index: number}>): void {
    const mergeKey = `placed:${crypto.randomUUID()}`;
    this.store.apply(changes, mergeKey);
    const targets = placed.flatMap(({id, index}) => {
      const line = this.store.get(id);
      return line?.kind === 'line' && line.elevationCentimeters
          ? [{id, index, latLngE7: line.latLngE7}]
          : [];
    });
    if (targets.length === 0) {
      return;
    }

    const latLngE7 = Int32Array.from(
        targets.flatMap(({index, latLngE7}) => [latLngE7[2 * index], latLngE7[2 * index + 1]]));
    this.sampleVertices(latLngE7).then(centimeters => {
      if (!centimeters) {
        return;
      }

      const patches = targets.flatMap(({id, index, latLngE7}, i) => {
        const live = this.store.get(id);
        // Geometry edits replace the array rather than writing through it, so the same array means
        // the line has kept its shape since.
        if (live?.kind !== 'line' || live.latLngE7 !== latLngE7 || !live.elevationCentimeters) {
          return [];
        }

        const elevationCentimeters = live.elevationCentimeters.slice();
        elevationCentimeters[index] = centimeters[i];
        return [{id, before: snapshot(live), after: {...snapshot(live), elevationCentimeters}}];
      });
      this.store.apply(patches, mergeKey);
    });
  }

  private editShape(id: string, edit: (shape: EditableShape) => EditableShape|undefined): void {
    const live = this.store.get(id);
    const after = isShape(live) ? edit(live) : undefined;
    if (live && after) {
      this.store.apply([{id, before: snapshot(live), after}]);
    }
  }

  // Selects the copy, because it lands exactly on the original and would otherwise look like
  // nothing happened.
  private duplicateFeature(id: string): void {
    const live = this.store.get(id);
    if (!live) {
      return;
    }

    const copy = {...snapshot(live), id: crypto.randomUUID(), version: 0n};
    const field = titleField(this.store.schema(), copy);
    const title = field !== undefined ? copy.data[field] : undefined;
    if (field !== undefined && typeof title === 'string' && title) {
      copy.data[field] = `${title} copy`;
    }
    // Not addFeature, whose defaults would refill the fields the user cleared
    this.store.apply([{id: copy.id, before: undefined, after: copy}]);
    this.reveal(copy.id);
  }

  // Hands the list copies, because the store edits features in place and corgi skips rendering a
  // component whose props are the same objects as last time.
  private refreshFeatureList(): void {
    const live = this.selected !== undefined ? this.store.get(this.selected) : undefined;
    const selected = live && snapshot(live);
    this.updateState({
      ...this.state,
      features: {
        ...this.state.features,
        all: [...this.store.all()].map(snapshot),
        schema: this.store.schema(),
        selected,
        selectedDescendants:
            selected?.kind === 'folder' ? this.store.descendants(selected.id).length : 0,
        hoveredAncestors: new Set(this.store.getAncestors(this.state.features.hovered)),
      },
      history: {canUndo: this.store.canUndo, canRedo: this.store.canRedo},
      ...this.getSelectedLine(),
    });
  }

  // Shows the name from the listing while the rest loads.
  private openCollection(collection: Collection): void {
    if (collection.id === this.collection.getId()) {
      return;
    }

    // The route's render reads the listing's bound for its camera, so the state has to land first.
    this.updateState({...this.state, collection}).then(() => {
      this.history.goTo(`/collection/${collection.id}`);
    });
  }

  private openSettings(): void {
    const collection = this.state.collection;
    if (!collection) {
      return;
    }

    let current = collection;
    // One undo for every schema edit made while the dialog is open
    const mergeKey = `settings:${crypto.randomUUID()}`;
    this.dialog.display(CollectionSettingsDialog({
      collection,
      editable: !this.store.isReadOnly(),
      schema: this.store.schema(),
      onDelete: () => this.deleteCollection(current),
      onSchemaChanged: schema => {
        this.store.setSchema(schema, mergeKey);
      },
      onUpdated: updated => {
        current = updated;
        if (this.state.collection?.id === updated.id) {
          this.updateState({...this.state, collection: updated});
        }
      },
      uploadIcon: file => this.uploadIcon(file),
    })).catch(() => {});
  }

  private deleteCollection(collection: Collection): Promise<boolean> {
    const count = [...this.store.all()].length;
    const message =
        count > 0
            ? `This deletes the ${count} ${count === 1 ? 'item' : 'items'} in it for everyone `
                + 'it is shared with.'
            : 'This cannot be undone.';
    return this.dialog.display(
        ConfirmDialog({action: 'Delete', message, title: `Delete ${collection.name}?`}))
        .then(() => {
          const deleted: Future<DeleteCollectionResponse> =
              requestData('lat.trails.DataService/DeleteCollection', {id: collection.id});
          return deleted;
        }, () => undefined)
        .then(response => {
          if (response) {
            // Replaced rather than pushed so that back doesn't land on the deleted collection
            this.history.replaceTo('/');
            this.toast.show(`Deleted ${collection.name}`);
          }
          return !!response;
        })
        .catch(e => {
          console.error(e);
          this.toast.show(`Deleting ${collection.name} failed`);
          return false;
        });
  }

  // Shows the account, and deletes it once both dialogs are confirmed.
  private openAccount(): void {
    const account: Future<GetAccountResponse> =
        requestData('lat.trails.DataService/GetAccount', {});
    Promise.all([this.state.self, account])
        .then(([self, response]) =>
            // Both dialogs reject when dismissed
            this.dialog.display(AccountDialog({account: response, user: checkExists(self.user)}))
                .then(() => this.dialog.display(ConfirmDeleteAccountDialog({account: response})))
                .then(() => {
                  const deleted: Future<DeleteAccountResponse> =
                      requestData('lat.trails.DataService/DeleteAccount', {});
                  return deleted;
                })
                .then(
                    () => {
                      // The login cookie still names the deleted user until /logout clears it.
                      logOut();
                    },
                    e => {
                      // A dismissed dialog rejects with nothing
                      if (e) {
                        console.error(e);
                        this.dialog.display(DeleteAccountFailedDialog({})).catch(() => {});
                      }
                    }))
        .catch(e => {
          console.error(e);
        });
  }

  private setHidden(ids: Iterable<string>): void {
    const hidden = new Set(ids);
    this.featureLayer.setHidden(hidden);
    this.updateState({...this.state, features: {...this.state.features, hidden}});
  }

  private expand(ids: Iterable<string>): void {
    const expanded = new Set([...this.state.features.expanded, ...ids]);
    this.updateState({...this.state, features: {...this.state.features, expanded}});
  }

  // Viewers get no view state, so they start from the owner's every time they open the collection.
  private saveViewState(): void {
    const collection = this.state.collection;
    // File > Open puts the listing's collection in state before its hidden ids load.
    //
    // TODO(april): a collection made offline keeps its view state only until the page closes.
    if (
        !canEdit(collection)
            || this.state.collectionStatus !== 'loaded'
            || this.collection.isLocal()) {
      return;
    }

    const request = {
      collectionId: collection.id,
      hiddenFeatureIds: [...this.state.features.hidden],
      layers: JSON.stringify(diffLayerSettings(this.state.layers.nodes, this.layerDefaults)),
    };
    this.viewStateWrites = this.viewStateWrites
        .then(() => {
          const saved: Future<SetViewStateResponse> =
              requestData('lat.trails.DataService/SetViewState', request);
          return saved;
        })
        .then(() => {}, e => {
          console.error(e);
        });
  }

  // Closes whatever menu is open and makes trigger's the one to open. Answers false when trigger's
  // own menu was the open one, so that clicking it again only closes it.
  private claimMenu(trigger: Element): boolean {
    const toggled = this.openedMenu?.isOpen && this.menuTrigger === trigger;
    this.closeMenu();
    this.menuTrigger = toggled ? undefined : trigger;
    return !toggled;
  }

  private closeMenu(): void {
    this.openedMenu?.close();
    this.openedMenu = undefined;
    this.menuTrigger = undefined;
  }

  // Opens a menu at px, which is relative to the map's canvas.
  private openContextMenu(
      items: MenuEntries, px: Vec2, classes: MenuClassNames = MENU_CLASSES): MenuHandle {
    this.closeMenu();
    const canvas = checkExists(this.root.querySelector('canvas')).getBoundingClientRect();
    const root = this.root.getBoundingClientRect();
    const menu =
        this.menu.open(
            items,
            {x: canvas.left - root.left + px[0], y: canvas.top - root.top + px[1]},
            this.root,
            {anchor: 'top_left', classes});
    this.openedMenu = menu;
    return menu;
  }

  // Skips a trigger that lost its claim or whose menu an earlier load already opened.
  private openMenu(items: MenuEntries, trigger: Element): void {
    if (this.menuTrigger !== trigger || this.openedMenu?.isOpen) {
      return;
    }

    const bound = trigger.getBoundingClientRect();
    this.openedMenu =
        this.menu.open(
            items,
            {x: bound.left, y: bound.bottom},
            this.root,
            {anchor: 'top_left', classes: MENU_CLASSES, trigger});
  }

  // The formatters read the unit system from a global rather than from props, so a rerender with
  // caching on would skip every element whose props are unchanged.
  private setUnitSystem(system: UnitSystem): void {
    setUnitSystem(system);
    const nodes =
        updateLayerNode(
            this.state.layers.nodes,
            'topography/contours',
            node => ({...node as LayerEntry, layer: this.catalog.contours[system]}));
    corgi.vdomCaching.disable();
    this.updateState({...this.state, layers: {...this.state.layers, nodes}}).then(() => {
      corgi.vdomCaching.enable();
    });
    this.setMapLayers(nodes);
  }

  private chooseZone(choice: ZoneChoice): void {
    this.zoneChoice = choice;
    writeZoneChoice(choice);
    this.updateZone(this.mapController.camera.center);
  }

  private updateZone(center: S2LatLng): void {
    this.zoneGeneration += 1;
    if (this.zoneChoice === 'device') {
      this.showZone(undefined);
      return;
    }
    const generation = this.zoneGeneration;
    // Rounded to about a kilometer so that the cache answers a map that barely moved
    const loading: Future<GetTimeZoneResponse> =
        requestData('lat.trails.DataService/GetTimeZone', {
          latDegrees: Math.round(center.latDegrees() * 100) / 100,
          lngDegrees: Math.round(center.lngDegrees() * 100) / 100,
        });
    loading.then(response => {
      if (generation !== this.zoneGeneration) {
        return;
      }
      this.showZone(isKnownZone(response.zone) ? response.zone : undefined);
    }, e => {
      console.error(e);
    });
  }

  private showZone(zone: string|undefined): void {
    if (zone === this.state.time.zone) {
      return;
    }
    setShownZone(zone);
    corgi.vdomCaching.disable();
    this.updateState({...this.state, time: {...this.state.time, zone}}).then(() => {
      corgi.vdomCaching.enable();
    });
  }

  private layerNodeOf(e: CorgiEvent<typeof DOM_MOUSE>): LayerNode {
    const id = checkExists(e.actionElement.data('id')).string();
    return checkExists(findLayerNode(this.state.layers.nodes, id));
  }

  private toggleLayerExpanded(id: string): void {
    const expanded = new Set(this.state.layers.expanded);
    if (!expanded.delete(id)) {
      expanded.add(id);
    }
    this.updateState({...this.state, layers: {...this.state.layers, expanded}});
  }

  private setLayerValues(entry: LayerEntry, values: ControlValues): void {
    this.updateState({
      ...this.state,
      layers: {
        ...this.state.layers,
        nodes: updateLayerNode(this.state.layers.nodes, entry.id, () => ({...entry, values})),
      },
    });
    entry.configure?.(values);
    this.layerEdits += 1;
    this.saveViewState();
  }

  private setLayerEnabled(id: string, enabled: boolean): void {
    const nodes = updateLayerNode(this.state.layers.nodes, id, node => ({...node, enabled}));
    this.updateState({
      ...this.state,
      layers: {...this.state.layers, nodes},
    });
    this.setMapLayers(nodes);
    this.layerEdits += 1;
    this.saveViewState();
  }

  private setLayerSettings(settings: LayerSettings): void {
    const before = this.state.layers.nodes;
    const nodes = applyLayerSettings(before, this.layerDefaults, settings);
    for (const {entry} of layerEntries(nodes)) {
      const previous = findLayerNode(before, entry.id) as LayerEntry;
      if (entry.values !== previous.values) {
        entry.configure?.(entry.values);
      }
    }
    this.updateState({...this.state, layers: {...this.state.layers, nodes}});
    this.setMapLayers(nodes);
  }

  private setTime(at: number|undefined, changes: Partial<TimelineState> = {}): void {
    this.catalog.setTime(at);
    this.updateTimeline({...changes, at});
  }

  private updateTimeline(changes: Partial<TimelineState>): void {
    const forecast = this.isForecast();
    this.updateState({
      ...this.state,
      time: {
        ...this.state.time,
        ...changes,
        start: this.catalog.forecastStart,
        end: this.catalog.forecastEnd,
      },
    });
    if (this.isForecast() !== forecast) {
      this.setMapLayers(this.state.layers.nodes);
    }
  }

  // Stops at the end of the forecast when it plays within it, because past it the weather would
  // disappear. A time outside of the forecast plays on for the sun and moon.
  //
  // Each tick holds until every timed layer has loaded for the current time. A forecast on the map
  // also plays a step at a time and holds each step for a few ticks more, so every step is on
  // screen long enough to see.
  private advanceTimeline(): void {
    const time = this.state.time;
    const from = time.at ?? Date.now();
    const timed = this.getShownEntries(this.state.layers.nodes).filter(e => e.timed);
    const forecasts = timed.filter(e => e.nextTime);
    if (timed.some(entry => entry.layer.loadingData())) {
      this.playTicks = 0;
      return;
    }
    const steps =
        forecasts.map(entry => entry.nextTime?.(from)).filter(step => step !== undefined);
    this.playTicks += 1;
    if (steps.length > 0 && this.playTicks % FORECAST_PLAY_TICKS !== 0) {
      return;
    }
    const at = steps.length > 0 ? Math.min(...steps) : from + STEP_MS;
    if (from <= time.end && at > time.end && time.start <= from) {
      this.player.stop();
      this.setTime(time.end, {playing: false});
      return;
    }
    this.setTime(at);
  }

  private isForecast(): boolean {
    const at = this.state.time.at ?? Date.now();
    return this.catalog.forecastStart <= at && at <= this.catalog.forecastEnd;
  }

  private getShownEntries(nodes: LayerNode[]): LayerEntry[] {
    const forecast = this.isForecast();
    return layerEntries(nodes)
        .filter(({entry, shown}) => shown && (entry.timed !== 'forecast' || forecast))
        .map(({entry}) => entry);
  }

  private setMapLayers(nodes: LayerNode[]): void {
    const entries = layerEntries(nodes);
    for (const {entry, shown} of entries) {
      if (entry.layer instanceof CollectionLayer) {
        // A hidden layer's geometry would otherwise answer hovers and catch the line tool.
        entry.layer.setIndexed(shown);
      } else if (entry.layer instanceof PointCollectionLayer) {
        entry.layer.setShown(shown);
      }
    }
    const shownEntries = this.getShownEntries(nodes);
    for (const entry of shownEntries) {
      if (!this.shownIds.has(entry.id)) {
        entry.onShown?.(this.mapController);
      }
    }
    this.shownIds = new Set(shownEntries.map(entry => entry.id));
    // The map draws by z, so this order only decides who hears events first. Nodes sit on
    // everything they share the map with and claim what lands on an icon.
    const shown = shownEntries.map(entry => entry.layer);
    this.mapController.setLayers(
        [
          this.pointLayer,
          this.markerLayer,
          this.shapeLayer,
          this.locationLayer,
          this.lineLayer,
          this.polygonLayer,
          this.measureLayer,
          this.terrainLayer,
          this.featureLayer as Layer,
        ]
            .concat(shown.filter(layer => layer instanceof PointCollectionLayer))
            .concat(shown.filter(layer => !(layer instanceof PointCollectionLayer)))
            .concat([this.polarCapLayer, this.skyboxLayer]));
  }
}

function withoutHover(profile: LineProfileState|undefined): LineProfileState|undefined {
  return profile?.status === 'loaded' ? {...profile, hovered: undefined} : profile;
}

// The point's own spot, the spot on a line or ring nearest the click, or else the click
function coordinatesOf(
    feature: EditableFeature|undefined,
    spot: LineSpot|undefined,
    latE7: number,
    lngE7: number): [number, number] {
  if (feature?.kind === 'point') {
    return [feature.latE7, feature.lngE7];
  } else if (isShape(feature) && spot?.kind === 'vertex') {
    return [feature.latLngE7[2 * spot.index], feature.latLngE7[2 * spot.index + 1]];
  } else if (spot?.kind === 'segment') {
    return [spot.latE7, spot.lngE7];
  }
  return [latE7, lngE7];
}

function stripUndefined(data: FeatureData): FeatureData {
  const stripped: FeatureData = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      stripped[key] = value;
    }
  }
  return stripped;
}

// The URL parameter that names a selected search result by its SearchResult id, like
// ?trail=4111743
const SELECTION_PARAMETERS = [
  ['boundary', SearchResultKind.BOUNDARY],
  ['point', SearchResultKind.POINT],
  ['trail', SearchResultKind.TRAIL],
] as const;

function isFileDrag(e: CorgiEvent<typeof DOM_MOUSE>): boolean {
  return !!(e.detail as DragEvent).dataTransfer?.types.includes('Files');
}
