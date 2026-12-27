export type GraphicsQuality = 'mobile' | 'low' | 'medium' | 'high' | 'ultra';
export type WeatherMode = 'clear' | 'golden' | 'rain' | 'snow';
export type SeasonMode = 'spring' | 'summer' | 'autumn' | 'winter';
export type KashmirItemId = 'kangri' | 'noonchai' | 'umbrella' | 'torch';
export type WeaponId = 'fists' | 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'sticky' | 'grappler';
export type VehicleKind =
  | 'ambassador'
  | 'snowmobile'
  | 'sumo'
  | 'splendor'
  | 'eauto'
  | 'smartbus'
  | 'tonga'
  | 'supercar'
  | 'suv'
  | 'hatchback'
  | 'auto'
  | 'police'
  | 'swat'
  | 'armored'
  | 'cruiser'
  | 'superbike'
  | 'shikara'
  | 'chopper';
export type ProtagonistId = 'ayaan' | 'zaid' | 'tariq';
export type EndingId = 'cold_snow' | 'the_deal' | 'zindabad_kashmir';

export interface RoadSegment {
  name: string;
  type: string;
  lanes: number;
  pts: [number, number][];
}

export interface GraphNode { id: number; x: number; z: number; }
export interface GraphEdge { a: number; b: number; len: number; road: number; }
export interface BuildingFootprint { poly: [number, number][]; height: number; roof: string; }
export interface WaterPolygon { name: string; kind: string; poly: [number, number][]; }
export interface PoiEntry { id?: string; name: string; kind: string; x: number; z: number; }

export interface KashmirMapData {
  origin: { lat: number; lon: number };
  stats: { roads: number; graphNodes: number; graphEdges: number; buildings: number; waterPolygons: number; pois: number };
  roads: RoadSegment[];
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  buildings: BuildingFootprint[];
  water: WaterPolygon[];
  pois: PoiEntry[];
}

export interface KashmirHeightmap {
  gridSize: number;
  halfWidth: number;
  halfDepth: number;
  heights: number[];
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  damage: number;
  fireRate: number;
  range: number;
  magSize: number;
  auto: boolean;
  icon: string;
}

export interface ProtagonistDef {
  id: ProtagonistId;
  name: string;
  home: string;
  role: string;
  specialName: string;
  pheranColor: number;
  tillaColor: number;
  skinHex: string;
  hasBeard: boolean;
  hasKarakuli: boolean;
  spawnX: number;
  spawnZ: number;
}

export interface KashGramMeme {
  id: string;
  title: string;
  caption: string;
  tag: string;
  accent: string;
}

export interface SaveState {
  cash: number;
  protagonist: ProtagonistId;
  missionIndex: number;
  completedMissions: string[];
  endingChosen: EndingId | null;
  grapplerUnlocked: boolean;
  propertiesOwned: string[];
  stuntsLanded: number;
  maxStarsSurvived: number;
  totalPlaySec: number;
  quality: GraphicsQuality;
  weather: WeatherMode;
  season?: SeasonMode;
  timeOfDay: number;
  touchControls: boolean;
  englishSlangMeanings: boolean;
  customPlate: string;
  sumoColor: number;
  sumoNeon: boolean;
  stocks: Record<string, number>;
}
