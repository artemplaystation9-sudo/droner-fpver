import {
  BackpackDroneBuildId,
  BatteryId,
  BiomeId,
  CrosshairStyleId,
  DroneLoadout,
  FpvTuning,
  LaunchPointId,
  LinkMode,
  MapId,
  MapSettings,
  MedalId,
  MissionId,
  OsdColorId,
  OsdSettings,
  PayloadId,
  PrimaryGameMode,
  SamBatteryType,
  TimeOfDayId,
  UavModelId,
  WarheadId,
  WeatherMode,
} from './types';
import {MusicTrack} from './utils/helper';

export interface PrimaryModePreset {
  id: PrimaryGameMode;
  code: string;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  badge: string;
}

export const PRIMARY_MODE_PRESETS: readonly PrimaryModePreset[] = [
  {
    id: 'fpv',
    code: 'РЕЖИМ 1',
    name: 'FPV-дрон и пехота',
    shortName: 'FPV / Пехота',
    subtitle: 'Рюкзак (1), M4A1 (2), засада (A/L), перехват',
    accentColor: '#10b981',
    badge: 'КЛАССИКА',
  },
  {
    id: 'air_defense',
    code: 'РЕЖИМ 2',
    name: 'Командир ПВО',
    shortName: 'ПВО',
    subtitle: 'Пэтриот, Панцирь-С1 и Гепард против волн БПЛА',
    accentColor: '#38bdf8',
    badge: 'ОБОРОНА',
  },
  {
    id: 'uav_operator',
    code: 'РЕЖИМ 3',
    name: 'Оператор БПЛА',
    shortName: 'БПЛА',
    subtitle: 'Пуск с катапульты, 7 моделей, ЛТЦ (F) от ПВО',
    accentColor: '#f59e0b',
    badge: 'УДАР / РАЗВ.',
  },
];

export interface UavModelPreset {
  id: UavModelId;
  name: string;
  shortName: string;
  role: string;
  cruiseSpeed: number;
  maxSpeed: number;
  minSpeed: number;
  turnRate: number;
  isRotorcraft: boolean;
  flares: number;
  ammo: number;
  hull: number;
  accentColor: string;
}

export const UAV_MODEL_PRESETS: readonly UavModelPreset[] = [
  {
    id: 'recon_scout',
    name: 'БПЛА-разведчик (Орлан)',
    shortName: 'Орлан',
    role: 'Разведка / оптика',
    cruiseSpeed: 36,
    maxSpeed: 54,
    minSpeed: 18,
    turnRate: 1.5,
    isRotorcraft: false,
    flares: 6,
    ammo: 2,
    hull: 100,
    accentColor: '#38bdf8',
  },
  {
    id: 'shahed',
    name: 'Дрон-камикадзе (Дельта-136)',
    shortName: 'Дельта-136',
    role: 'Барражирующий боеприпас',
    cruiseSpeed: 42,
    maxSpeed: 64,
    minSpeed: 22,
    turnRate: 1.25,
    isRotorcraft: false,
    flares: 4,
    ammo: 1,
    hull: 110,
    accentColor: '#f97316',
  },
  {
    id: 'lancet_x',
    name: 'Ударное крыло (Ланцет-X)',
    shortName: 'Ланцет-X',
    role: 'Высокоточный удар',
    cruiseSpeed: 46,
    maxSpeed: 76,
    minSpeed: 22,
    turnRate: 1.85,
    isRotorcraft: false,
    flares: 6,
    ammo: 1,
    hull: 90,
    accentColor: '#f59e0b',
  },
  {
    id: 'cruise_missile',
    name: 'Крылатая ракета / Реактивный БПЛА',
    shortName: 'Реактивный',
    role: 'Сверхзвуковой прорыв',
    cruiseSpeed: 68,
    maxSpeed: 105,
    minSpeed: 38,
    turnRate: 1.15,
    isRotorcraft: false,
    flares: 8,
    ammo: 1,
    hull: 120,
    accentColor: '#ef4444',
  },
  {
    id: 'hex_bomber',
    name: 'Тяжёлый гексакоптер-бомбер',
    shortName: 'Гекса-бомбер',
    role: 'Сброс 4 мин',
    cruiseSpeed: 24,
    maxSpeed: 38,
    minSpeed: 0,
    turnRate: 2.0,
    isRotorcraft: true,
    flares: 4,
    ammo: 4,
    hull: 130,
    accentColor: '#a855f7',
  },
  {
    id: 'fpv_carbon',
    name: '7" Карбоновый FPV-дрон',
    shortName: 'FPV 7"',
    role: 'Камикадзе / маневр',
    cruiseSpeed: 38,
    maxSpeed: 62,
    minSpeed: 0,
    turnRate: 2.4,
    isRotorcraft: true,
    flares: 4,
    ammo: 1,
    hull: 75,
    accentColor: '#10b981',
  },
  {
    id: 'interceptor_fpv',
    name: 'FPV-перехватчик (2×АКБ)',
    shortName: 'Перехватчик',
    role: 'Высокоскоростной FPV',
    cruiseSpeed: 52,
    maxSpeed: 88,
    minSpeed: 0,
    turnRate: 2.65,
    isRotorcraft: true,
    flares: 6,
    ammo: 2,
    hull: 80,
    accentColor: '#22d3ee',
  },
];

export interface SamBatteryPreset {
  type: SamBatteryType;
  name: string;
  shortName: string;
  maxMissiles: number;
  reloadSec: number;
  missileSpeed: number;
  missileTurnRate: number;
  rangeM: number;
  proxRadius: number;
  hasCannon: boolean;
  accentColor: string;
}

export const SAM_BATTERY_PRESETS: readonly SamBatteryPreset[] = [
  {
    type: 'patriot',
    name: 'Пэтриот (PAC-3)',
    shortName: 'Пэтриот',
    maxMissiles: 4,
    reloadSec: 6.5,
    missileSpeed: 185,
    missileTurnRate: 4.8,
    rangeM: 680,
    proxRadius: 15,
    hasCannon: false,
    accentColor: '#38bdf8',
  },
  {
    type: 'pantsir',
    name: 'Панцирь-С1',
    shortName: 'Панцирь-С1',
    maxMissiles: 8,
    reloadSec: 5.0,
    missileSpeed: 145,
    missileTurnRate: 5.6,
    rangeM: 460,
    proxRadius: 12,
    hasCannon: true,
    accentColor: '#f59e0b',
  },
  {
    type: 'gepard',
    name: 'Гепард / ЗСУ-35',
    shortName: 'Гепард',
    maxMissiles: 4,
    reloadSec: 4.5,
    missileSpeed: 125,
    missileTurnRate: 6.0,
    rangeM: 320,
    proxRadius: 10,
    hasCannon: true,
    accentColor: '#10b981',
  },
];

export interface MapPreset {
  id: MapId;
  code: string;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
}

export const MAP_PRESETS: readonly MapPreset[] = [
  {
    id: 'forest',
    code: 'КАРТА 1',
    name: 'Лесные окопы и дорога',
    shortName: 'Лес и окопы',
    subtitle: 'Окопы 2.5м · Грязевая дорога',
    accentColor: '#10b981',
  },
  {
    id: 'city',
    code: 'КАРТА 2',
    name: 'Расширенный городской сектор',
    shortName: 'Город (×2)',
    subtitle: '28+ зданий · Мост · Подстанция',
    accentColor: '#f59e0b',
  },
  {
    id: 'refinery',
    code: 'КАРТА 3',
    name: 'НПЗ и асфальтовое шоссе',
    shortName: 'НПЗ и шоссе',
    subtitle: 'Резервуары · Колонны · Шоссе',
    accentColor: '#38bdf8',
  },
];

export interface BiomePreset {
  id: BiomeId;
  name: string;
  shortName: string;
  accentColor: string;
}

export const BIOME_PRESETS: readonly BiomePreset[] = [
  {
    id: 'summer',
    name: 'Поле и лес',
    shortName: 'ПОЛЕ',
    accentColor: '#8c7448',
  },
  {
    id: 'winter',
    name: 'Зимняя опушка',
    shortName: 'ЗИМА',
    accentColor: '#bae6fd',
  },
  {
    id: 'industrial',
    name: 'Осень у дороги',
    shortName: 'ОСЕНЬ',
    accentColor: '#f59e0b',
  },
];

export interface CampaignMission {
  id: MissionId;
  number: number;
  name: string;
  objectiveShort: string;
  briefing: string;
  biome: BiomeId;
  sector: number;
  launchPoint: LaunchPointId;
  timeOfDay: TimeOfDayId;
  weather: WeatherMode;
  defaultWarhead: WarheadId;
  timeLimitSec: number; // 0 = no limit
}

export const CAMPAIGN_MISSIONS: readonly CampaignMission[] = [
  {
    id: 'm1',
    number: 1,
    name: 'Засада у дороги',
    objectiveShort: 'Бронетехника',
    briefing:
      'Сядьте у опушки леса (A / L), дождитесь колонну на грязевой дороге и поразите головную машину.',
    biome: 'summer',
    sector: 1,
    launchPoint: 'ambush',
    timeOfDay: 'day',
    weather: 'clear',
    defaultWarhead: 'heat',
    timeLimitSec: 0,
  },
  {
    id: 'm2',
    number: 2,
    name: 'Глухой эфир',
    objectiveShort: 'Машина РЭБ',
    briefing:
      'Войдите в зону подавления и уничтожьте мобильный комплекс РЭБ на дороге до потери видеосвязи.',
    biome: 'summer',
    sector: 2,
    launchPoint: 'south',
    timeOfDay: 'sunset',
    weather: 'fog',
    defaultWarhead: 'heat',
    timeLimitSec: 0,
  },
  {
    id: 'm3',
    number: 3,
    name: 'Патрули в поле',
    objectiveShort: 'Парные патрули',
    briefing:
      'Обнаружьте и нейтрализуйте парные патрули пехоты, идущие по открытому полю вдоль леса.',
    biome: 'industrial',
    sector: 1,
    launchPoint: 'hilltop',
    timeOfDay: 'day',
    weather: 'clear',
    defaultWarhead: 'thermobaric',
    timeLimitSec: 0,
  },
  {
    id: 'm4',
    number: 4,
    name: 'Небесный охотник',
    objectiveShort: '2 БПЛА',
    briefing:
      'Перехватите 2 высотных БПЛА-разведчика до истечения таймера.',
    biome: 'winter',
    sector: 2,
    launchPoint: 'hilltop',
    timeOfDay: 'day',
    weather: 'clear',
    defaultWarhead: 'thermobaric',
    timeLimitSec: 180,
  },
  {
    id: 'm5',
    number: 5,
    name: 'Штурм колонны',
    objectiveShort: 'Бронеколонна',
    briefing:
      'Остановите тяжёлую бронеколонну под многослойными сетками и трассирующим огнём.',
    biome: 'winter',
    sector: 3,
    launchPoint: 'south',
    timeOfDay: 'sunset',
    weather: 'fog',
    defaultWarhead: 'heat',
    timeLimitSec: 0,
  },
];

export interface PayloadPreset {
  id: PayloadId;
  name: string;
  desc: string;
  blastMultiplier: number;
  weightMultiplier: number;
  twrMultiplier: number;
  radius: number;
  length: number;
  color: string;
}

export interface LinkModePreset {
  id: LinkMode;
  name: string;
  shortLabel: string;
  desc: string;
  maxCableM: number;
}

export const LINK_MODE_PRESETS: readonly LinkModePreset[] = [
  {
    id: 'radio',
    name: 'Радио VTX',
    shortLabel: 'VTX',
    desc: 'Стандартная связь + ретранслятор (R).',
    maxCableM: 0,
  },
  {
    id: 'fiber',
    name: 'Оптоволокно',
    shortLabel: 'ОПТ',
    desc: 'Катушка 1200 м · 100% иммунитет к РЭБ и рельефу.',
    maxCableM: 1200,
  },
];

export interface BatteryPreset {
  id: BatteryId;
  name: string;
  desc: string;
  drainMultiplier: number;
  twrBonus: number;
}

export interface TimeOfDayPreset {
  id: TimeOfDayId;
  name: string;
  sunScale: number;
  ambientScale: number;
  fogScale: number;
  skyZenithOverride?: string;
  skyHorizonOverride?: string;
  sunColorOverride?: string;
  fogColorOverride?: string;
  hemiSkyOverride?: string;
  hemiGroundOverride?: string;
}

export interface LaunchPointPreset {
  id: LaunchPointId;
  name: string;
  shortName: string;
  accentColor: string;
  startLanded: boolean;
}

export const LAUNCH_POINT_PRESETS: readonly LaunchPointPreset[] = [
  {
    id: 'south',
    name: 'Начало дороги',
    shortName: 'ДОРОГА',
    accentColor: '#10b981',
    startLanded: false,
  },
  {
    id: 'hilltop',
    name: 'Склон у леса',
    shortName: 'СКЛОН',
    accentColor: '#38bdf8',
    startLanded: true,
  },
  {
    id: 'ambush',
    name: 'Засада у опушки',
    shortName: 'ЗАСАДА',
    accentColor: '#f59e0b',
    startLanded: true,
  },
];

export interface PilotRankDef {
  minXp: number;
  name: string;
  badgeColor: string;
}

export const PILOT_RANKS: readonly PilotRankDef[] = [
  {minXp: 0, name: 'Курсант FPV', badgeColor: '#94a3b8'},
  {minXp: 500, name: 'Оператор БПЛА', badgeColor: '#38bdf8'},
  {minXp: 1500, name: 'Пилот-штурмовик', badgeColor: '#10b981'},
  {minXp: 3500, name: 'Охотник на броню', badgeColor: '#f59e0b'},
  {minXp: 7000, name: 'Мастер ночных вылетов', badgeColor: '#c084fc'},
  {minXp: 12000, name: 'Ас FPV', badgeColor: '#ef4444'},
];

export interface MedalDef {
  id: MedalId;
  name: string;
  color: string;
}

export const MEDAL_DEFS: readonly MedalDef[] = [
  {id: 'direct_ace', name: 'Снайпер', color: '#f59e0b'},
  {id: 'net_piercer', name: 'Пробитие', color: '#fb923c'},
  {id: 'ambush_ghost', name: 'Тень', color: '#10b981'},
  {id: 'ew_hunter', name: 'Чистый эфир', color: '#c084fc'},
  {id: 'air_intercept', name: 'Перехват', color: '#38bdf8'},
  {id: 'long_sortie', name: 'Дальний', color: '#e2e8f0'},
];

export interface WarheadPreset {
  id: WarheadId;
  name: string;
  shortLabel: string;
  desc: string;
  blastMultiplier: number;
  piercesNets: boolean;
  accentColor: string;
}

export const WARHEAD_PRESETS: readonly WarheadPreset[] = [
  {
    id: 'heat',
    name: 'ПГ-7В (БЧ-К)',
    shortLabel: 'ПГ-7В',
    desc: 'Кумулятивная коническая БЧ с медными усиками.',
    blastMultiplier: 0.74,
    piercesNets: true,
    accentColor: '#f59e0b',
  },
  {
    id: 'thermobaric',
    name: 'Термобарический (ОФ)',
    shortLabel: 'ОФ-ТБ',
    desc: 'Ребристый металлический цилиндр большого радиуса.',
    blastMultiplier: 1.78,
    piercesNets: false,
    accentColor: '#dc2626',
  },
  {
    id: 'bomber',
    name: 'Сбросник (ВОГ ×2)',
    shortLabel: 'ВОГ×2',
    desc: 'Сервоклешня с двумя оперенными минами.',
    blastMultiplier: 1.15,
    piercesNets: false,
    accentColor: '#38bdf8',
  },
];

export const PAYLOAD_PRESETS: readonly PayloadPreset[] = [
  {
    id: 'light',
    name: 'Перехватчик',
    desc: 'Сверхбыстрый и маневренный.',
    blastMultiplier: 0.72,
    weightMultiplier: 0.8,
    twrMultiplier: 1.32,
    radius: 0.066,
    length: 0.33,
    color: '#525b54',
  },
  {
    id: 'standard',
    name: 'Универсальный',
    desc: 'Сбалансированный вес и тяга.',
    blastMultiplier: 1.0,
    weightMultiplier: 1.0,
    twrMultiplier: 1.0,
    radius: 0.088,
    length: 0.42,
    color: '#4e544d',
  },
  {
    id: 'heavy',
    name: 'Тяжёлый FPV',
    desc: 'Тяжёлая инерция и большой заряд.',
    blastMultiplier: 1.75,
    weightMultiplier: 1.32,
    twrMultiplier: 0.8,
    radius: 0.118,
    length: 0.5,
    color: '#42453e',
  },
];

export const BATTERY_PRESETS: readonly BatteryPreset[] = [
  {
    id: 'balanced',
    name: 'Баланс (4S Li-Ion)',
    desc: 'Оптимальное время полёта и динамика.',
    drainMultiplier: 1.0,
    twrBonus: 1.0,
  },
  {
    id: 'endurance',
    name: 'Дальность (6S Long)',
    desc: 'Увеличенный ресурс на 38%.',
    drainMultiplier: 0.62,
    twrBonus: 0.92,
  },
  {
    id: 'sprint',
    name: 'Форсаж (6S LiPo)',
    desc: 'Повышенная тяговооружённость.',
    drainMultiplier: 1.32,
    twrBonus: 1.18,
  },
];

export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPreset[] = [
  {
    id: 'day',
    name: 'День',
    sunScale: 1.08,
    ambientScale: 1.02,
    fogScale: 0.9,
  },
  {
    id: 'sunset',
    name: 'Закат',
    sunScale: 1.12,
    ambientScale: 0.96,
    fogScale: 1.05,
    skyZenithOverride: '#3b4e7a',
    skyHorizonOverride: '#f09c67',
    sunColorOverride: '#ffb36b',
    fogColorOverride: '#d4a688',
    hemiSkyOverride: '#f2a57c',
    hemiGroundOverride: '#4d3b2c',
  },
  {
    id: 'night',
    name: 'Ночь',
    sunScale: 0.84, // stays >= 3.0 floor with base sunIntensity
    ambientScale: 0.94, // stays >= 1.5 floor with base ambientIntensity
    fogScale: 1.18,
    skyZenithOverride: '#16243d',
    skyHorizonOverride: '#2d4061',
    sunColorOverride: '#a9c7f0',
    fogColorOverride: '#2b394f',
    hemiSkyOverride: '#49658c',
    hemiGroundOverride: '#1e2833',
  },
];

export const DEFAULT_TUNING: FpvTuning = {
  rates: 1.0,
  throttleExpo: 0.35,
  cameraFov: 96,
};

export const DEFAULT_OSD_SETTINGS: OsdSettings = {
  showHorizon: true,
  showBattery: true,
  showFiber: true,
  showLink: true,
  showAltTape: true,
  showHomeArrow: true,
  showFullTelemetry: false,
  crosshairStyle: 'ring',
  color: 'white',
};

export const OSD_COLOR_PRESETS: readonly {
  id: OsdColorId;
  name: string;
  hex: string;
  accentHex: string;
}[] = [
  {id: 'white', name: 'Белый', hex: '#f8fafc', accentHex: '#fbbf24'},
  {id: 'amber', name: 'Янтарный', hex: '#fcd34d', accentHex: '#fb923c'},
  {id: 'green', name: 'Такт. зелёный', hex: '#86efac', accentHex: '#4ade80'},
];

export const CROSSHAIR_STYLE_PRESETS: readonly {
  id: CrosshairStyleId;
  name: string;
}[] = [
  {id: 'ring', name: 'Кольцо'},
  {id: 'cross', name: 'Перекрестие'},
  {id: 'dot', name: 'Точка'},
  {id: 'chevron', name: 'Шеврон'},
];

export interface SquadTemplate {
  slot: 0 | 1 | 2;
  roleShort: string;
  roleName: string;
  payload: PayloadId;
  warhead: WarheadId;
  battery: BatteryId;
}

export const SQUAD_TEMPLATES: readonly SquadTemplate[] = [
  {
    slot: 0,
    roleShort: 'СБР',
    roleName: 'Разведчик / Сбросник',
    payload: 'standard',
    warhead: 'bomber',
    battery: 'endurance',
  },
  {
    slot: 1,
    roleShort: 'ПЕР-1',
    roleName: 'Перехватчик №1',
    payload: 'light',
    warhead: 'heat',
    battery: 'sprint',
  },
  {
    slot: 2,
    roleShort: 'ПЕР-2',
    roleName: 'Перехватчик №2',
    payload: 'heavy',
    warhead: 'thermobaric',
    battery: 'balanced',
  },
];

export interface BackpackDroneBuildPreset {
  id: BackpackDroneBuildId;
  name: string;
  shortTag: string;
  payload: PayloadId;
  warhead: WarheadId;
  battery: BatteryId;
  linkMode: LinkMode;
  accentColor: string;
}

export const BACKPACK_DRONE_BUILDS: readonly BackpackDroneBuildPreset[] = [
  {
    id: 'kamikaze',
    name: 'Камикадзе',
    shortTag: 'ПГ-7В',
    payload: 'light',
    warhead: 'heat',
    battery: 'sprint',
    linkMode: 'radio',
    accentColor: '#f59e0b',
  },
  {
    id: 'bomber',
    name: 'Сбросник',
    shortTag: 'ВОГ×2',
    payload: 'standard',
    warhead: 'bomber',
    battery: 'endurance',
    linkMode: 'radio',
    accentColor: '#38bdf8',
  },
  {
    id: 'fiber',
    name: 'Оптоволокно',
    shortTag: '1200 м',
    payload: 'standard',
    warhead: 'thermobaric',
    battery: 'balanced',
    linkMode: 'fiber',
    accentColor: '#22d3ee',
  },
];

export interface WeatherPreset {
  id: WeatherMode;
  name: string;
  desc: string;
}

export const WEATHER_PRESETS: readonly WeatherPreset[] = [
  {id: 'clear', name: 'Ясно', desc: 'Чистое небо и яркие тени.'},
  {id: 'rain', name: 'Дождь', desc: 'Пасмурный ливень и мокрая земля.'},
  {id: 'fog', name: 'Туман', desc: 'Густая дымка.'},
];

export const DEFAULT_LOADOUT: DroneLoadout = {
  flightMode: 'acro',
  payload: 'light',
  warhead: 'thermobaric',
  battery: 'balanced',
  linkMode: 'radio',
  rateScale: 1.0,
  invertY: false,
};

export const DEFAULT_MAP_SETTINGS: MapSettings = {
  primaryMode: 'fpv',
  selectedUavModel: 'recon_scout',
  mapId: 'forest',
  sector: 1,
  biome: 'summer',
  mode: 'freeflight',
  missionId: 'm1',
  launchPoint: 'south',
  timeOfDay: 'day',
  weather: 'clear',
  fogScale: 1.0,
  uavCount: 2,
  copeCagesEnabled: true,
  infantryEnabled: false,
  gatesEnabled: true,
};

export const THEME = {
  primary: '#f59e0b',
  danger: '#ef4444',
  success: '#10b981',
  jammer: '#a855f7',
  hudText: '#fef3c7',
  fontFamily: "'Chakra Petch', 'Russo One', system-ui, sans-serif",
  monoFont: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
};

export interface SectorTheme {
  id: number;
  name: string;
  backgroundColor: string;
  skyZenith: string;
  skyHorizon: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  ambientColor: string;
  ambientIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  floorBase: string;
  floorAccent: string;
  floorNeedle: string;
  pineColors: [string, string, string];
  birchColors: [string, string];
  grassColor: string;
  rockColor: string;
  drones: number;
}

export const SECTORS: readonly SectorTheme[] = [
  {
    id: 1,
    name: 'Лесные окопы',
    backgroundColor: '#9aa5b0',
    skyZenith: '#687480',
    skyHorizon: '#9aa5b0',
    fogColor: '#9aa5b0',
    fogNear: 130,
    fogFar: 860,
    ambientColor: '#cfd9e2',
    ambientIntensity: 1.62,
    sunColor: '#e6edf2',
    sunIntensity: 3.28,
    sunPos: [210, 108, 125],
    hemiSkyColor: '#9aa5b0',
    hemiGroundColor: '#4d463c',
    hemiIntensity: 1.55,
    floorBase: '#8c7448',
    floorAccent: '#344522',
    floorNeedle: '#6e5c3e',
    pineColors: ['#2d451d', '#375224', '#415d2b'],
    birchColors: ['#486230', '#3a5226'],
    grassColor: '#46562d',
    rockColor: '#5c6160',
    drones: -1,
  },
  {
    id: 2,
    name: 'Северная просека',
    backgroundColor: '#94a0aa',
    skyZenith: '#56636e',
    skyHorizon: '#94a0aa',
    fogColor: '#94a0aa',
    fogNear: 130,
    fogFar: 820,
    ambientColor: '#c9d5e0',
    ambientIntensity: 1.56,
    sunColor: '#ffd9a6',
    sunIntensity: 3.38,
    sunPos: [225, 92, -95],
    hemiSkyColor: '#8eb0d2',
    hemiGroundColor: '#564935',
    hemiIntensity: 1.52,
    floorBase: '#8c7448',
    floorAccent: '#324222',
    floorNeedle: '#6e5c3e',
    pineColors: ['#2f471e', '#385422', '#44632c'],
    birchColors: ['#4d6b32', '#646b33'],
    grassColor: '#4d5d2f',
    rockColor: '#605e5b',
    drones: -1,
  },
  {
    id: 3,
    name: 'Дальний рубеж',
    backgroundColor: '#8e9ba6',
    skyZenith: '#4f5c68',
    skyHorizon: '#8e9ba6',
    fogColor: '#8e9ba6',
    fogNear: 125,
    fogFar: 800,
    ambientColor: '#c5d1dc',
    ambientIntensity: 1.56,
    sunColor: '#ffdfc0',
    sunIntensity: 3.42,
    sunPos: [-215, 95, -135],
    hemiSkyColor: '#8caac9',
    hemiGroundColor: '#524938',
    hemiIntensity: 1.5,
    floorBase: '#836c42',
    floorAccent: '#2f401f',
    floorNeedle: '#5e503c',
    pineColors: ['#2f471e', '#344f21', '#415d29'],
    birchColors: ['#4a6530', '#3a5425'],
    grassColor: '#45542c',
    rockColor: '#595d5f',
    drones: -1,
  },
];

/** Compute effective visual theme when Winter Snow or Ruined Industrial biome overrides sector defaults. */
export function resolveBiomeTheme(sector: number, biome: BiomeId): SectorTheme {
  const base = SECTORS[Math.max(0, Math.min(SECTORS.length - 1, sector - 1))];
  if (biome === 'winter') {
    return {
      ...base,
      backgroundColor: '#c9dceb',
      skyZenith: '#5f87ad',
      skyHorizon: '#dfe9f2',
      fogColor: '#d7e2ec',
      fogNear: 190,
      fogFar: 1100,
      ambientColor: '#eef5fc',
      ambientIntensity: 1.75,
      sunColor: '#f6f9ff',
      sunIntensity: 3.65,
      hemiSkyColor: '#bdd6ed',
      hemiGroundColor: '#9fb1c2',
      hemiIntensity: 1.45,
      floorBase: '#dce6f0',
      floorAccent: '#b8c9da',
      floorNeedle: '#cad8e6',
      pineColors: ['#b7c8d6', '#d8e4ee', '#314f44'],
      birchColors: ['#cdd9e4', '#9fb0bf'],
      grassColor: '#b8c9d8',
      rockColor: '#68737d',
    };
  }
  if (biome === 'industrial') {
    return {
      ...base,
      backgroundColor: '#a6aeb5',
      skyZenith: '#5a6875',
      skyHorizon: '#bfc4c7',
      fogColor: '#b3b7ba',
      fogNear: 170,
      fogFar: 1020,
      ambientColor: '#dfe3e6',
      ambientIntensity: 1.65,
      sunColor: '#ffeed6',
      sunIntensity: 3.55,
      hemiSkyColor: '#9eaab5',
      hemiGroundColor: '#524e48',
      hemiIntensity: 1.3,
      floorBase: '#696c6b',
      floorAccent: '#525554',
      floorNeedle: '#786858',
      pineColors: ['#314034', '#3f4f40', '#4d5d4b'],
      birchColors: ['#6e6b58', '#80765c'],
      grassColor: '#5a6049',
      rockColor: '#5d6061',
    };
  }
  return base;
}

export const TOTAL_LEVELS = SECTORS.length;

/** Game configuration schema. */
export const CONFIG = {
  // --- Game ---
  title: {
    value: 'Вектор Удара',
    type: 'string',
    label: 'Название игры',
    group: 'Game',
  },

  // --- Camera (14mm Ultra-Wide FPV Action Lens) ---
  fov: {
    value: 92,
    type: 'number',
    label: 'Поле зрения (FOV, 14mm)',
    group: 'Camera',
    min: 72,
    max: 112,
    step: 2,
  },
  boostFovAdd: {
    value: 16,
    type: 'number',
    label: 'Расширение FOV на форсаже',
    group: 'Camera',
    min: 6,
    max: 24,
    step: 1,
  },
  cameraX: {
    value: 0,
    type: 'number',
    label: 'Camera X',
    group: 'Camera',
  },
  cameraY: {
    value: 92,
    type: 'number',
    label: 'Camera Y',
    group: 'Camera',
  },
  cameraZ: {
    value: 265,
    type: 'number',
    label: 'Camera Z',
    group: 'Camera',
  },

  // --- Visuals ---
  backgroundColor: {
    value: '#9aa5b0',
    type: 'color',
    label: 'Background Color',
    group: 'Visuals',
  },
  ambientColor: {
    value: '#cfd8df',
    type: 'color',
    label: 'Ambient Light Color',
    group: 'Visuals',
  },
  ambientIntensity: {
    value: 1.72,
    type: 'number',
    label: 'Ambient Intensity',
    group: 'Visuals',
    min: 1.5,
    max: 5,
    step: 0.1,
  },
  sunColor: {
    value: '#e6ecf2',
    type: 'color',
    label: 'Sun Color',
    group: 'Visuals',
  },
  sunIntensity: {
    value: 3.18,
    type: 'number',
    label: 'Sun Intensity',
    group: 'Visuals',
    min: 3.0,
    max: 10,
    step: 0.1,
  },
  hemiSkyColor: {
    value: '#9aa5b0',
    type: 'color',
    label: 'Hemisphere Sky Color',
    group: 'Visuals',
  },
  hemiGroundColor: {
    value: '#43484a',
    type: 'color',
    label: 'Hemisphere Ground Color',
    group: 'Visuals',
  },
  hemiIntensity: {
    value: 1.42,
    type: 'number',
    label: 'Hemisphere Intensity',
    group: 'Visuals',
    min: 0.4,
    max: 2.5,
    step: 0.1,
  },

  // --- Physics / Drone ---
  gravity: {
    value: -9.81,
    type: 'number',
    label: 'Gravity',
    group: 'Physics',
    min: -30,
    max: 0,
    step: 0.5,
  },
  cruiseSpeed: {
    value: 44,
    type: 'number',
    label: 'Крейсерская скорость',
    group: 'Drone',
    min: 20,
    max: 68,
    step: 1,
  },
  boostSpeedMultiplier: {
    value: 1.7,
    type: 'number',
    label: 'Множитель форсажа',
    group: 'Drone',
    min: 1.2,
    max: 2.5,
    step: 0.05,
  },
  yawTurnRate: {
    value: 2.35,
    type: 'number',
    label: 'Скорость разворота',
    group: 'Drone',
    min: 1.0,
    max: 4.0,
    step: 0.1,
  },
  pitchTurnRate: {
    value: 1.65,
    type: 'number',
    label: 'Чувствительность тангажа',
    group: 'Drone',
    min: 0.8,
    max: 3.0,
    step: 0.05,
  },
  blastRadius: {
    value: 11.5,
    type: 'number',
    label: 'Радиус подрыва',
    group: 'Rules',
    min: 6,
    max: 18,
    step: 0.5,
  },
  batteryDrainPerSec: {
    value: 1.1,
    type: 'number',
    label: 'Расход батареи (%/с)',
    group: 'Rules',
    min: 0.3,
    max: 5,
    step: 0.1,
  },
  maxAltitude: {
    value: 175,
    type: 'number',
    label: 'Потолок высоты',
    group: 'World',
    min: 100,
    max: 220,
    step: 5,
  },
  arenaRadius: {
    value: 920,
    type: 'number',
    label: 'Радиус полигона',
    group: 'World',
    min: 400,
    max: 980,
    step: 20,
  },
  boostSeconds: {
    value: 1.8,
    type: 'number',
    label: 'Длительность форсажа (с)',
    group: 'Drone',
    min: 0.8,
    max: 3.2,
    step: 0.1,
  },
  boostCooldownSeconds: {
    value: 2.8,
    type: 'number',
    label: 'Перезарядка форсажа (с)',
    group: 'Drone',
    min: 1.2,
    max: 6.0,
    step: 0.1,
  },
  infiniteDrones: {
    value: true,
    type: 'boolean',
    label: 'Бесконечные дроны',
    group: 'Rules',
  },
  infantryFireDamage: {
    value: 14,
    type: 'number',
    label: 'Урон пули пехоты',
    group: 'Rules',
    min: 5,
    max: 35,
    step: 1,
  },

  // --- Controls ---
  mouseSensitivity: {
    value: 1.2,
    type: 'number',
    label: 'Чувствительность мыши',
    group: 'CONTROLS',
    min: 0.4,
    max: 2.5,
    step: 0.05,
  },
  mouseDeadZone: {
    value: 0.06,
    type: 'number',
    label: 'Мёртвая зона мыши',
    group: 'CONTROLS',
    min: 0.0,
    max: 0.25,
    step: 0.01,
  },
  touchDeadZone: {
    value: 0.14,
    type: 'number',
    label: 'Мёртвая зона стика',
    group: 'CONTROLS',
    min: 0.05,
    max: 0.25,
    step: 0.01,
  },
  touchSteerExpo: {
    value: 1.55,
    type: 'number',
    label: 'Экспонента стика',
    group: 'CONTROLS',
    min: 1.0,
    max: 2.4,
    step: 0.05,
  },
  steerRate: {
    value: 11.0,
    type: 'number',
    label: 'Отклик управления',
    group: 'CONTROLS',
    min: 4,
    max: 20,
    step: 0.5,
  },
  steerReturnRate: {
    value: 13.5,
    type: 'number',
    label: 'Возврат в центр',
    group: 'CONTROLS',
    min: 4,
    max: 24,
    step: 0.5,
  },
  stickRadiusPx: {
    value: 58,
    type: 'number',
    label: 'Радиус стика',
    group: 'CONTROLS',
    min: 44,
    max: 76,
    step: 2,
  },
  autoAccelerateOnTouch: {
    value: true,
    type: 'boolean',
    label: 'Автокрейсер на сенсоре',
    group: 'CONTROLS',
  },
  invertMouseY: {
    value: false,
    type: 'boolean',
    label: 'Инверсия мыши по Y',
    group: 'CONTROLS',
  },
  screenShakeIntensity: {
    value: 1.0,
    type: 'number',
    label: 'Тряска камеры',
    group: 'Visuals',
    min: 0,
    max: 1.8,
    step: 0.1,
  },

  // --- System ---
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'System',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'System',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'System',
  },

  // --- Audio ---
  backgroundMusicUrl: {
    value:
      'https://storage.googleapis.com/assets-gen-playground/musiclibrary/nitro_circuit.mp3',
    type: 'string',
    label: 'Background Music URL',
    group: 'Audio',
  },
  defaultMusicVolume: {
    value: 0.22,
    type: 'number',
    label: 'Громкость музыки',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  defaultSfxVolume: {
    value: 0.65,
    type: 'number',
    label: 'Громкость эффектов',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
};

const {playgroundConfig} = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], {value});
    }
  }
}

export type ConfigKey = keyof typeof CONFIG;

export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

export const PRESETS = {};

export const AVAILABLE_MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: 'nitro_circuit',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/nitro_circuit.mp3',
    description: 'Fast drum and bass for high-speed FPV action.',
  },
  {
    name: 'grid_runner',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/grid_runner.mp3',
    description: 'High-energy cyber action track.',
  },
  {
    name: 'rock_riff',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/rock_riff.mp3',
    description: 'Driving rock riff.',
  },
];
