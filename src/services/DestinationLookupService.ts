/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PlacardType, FlightPlacardEntry, SavedArrangement } from '../types/placard';
import { DxbRawFlight } from '../types/flight';
import { getGlobalLiveFlights, getActivePlacardState, getDisplayedDepartureFlights } from '../utils/liveFlightsStore';
import { flightFeedCache } from '../utils/flightFeedCache';
import { FlightLookupErrorDetail, ComprehensiveFlightValidationReport } from '../types/dxbOpsDeveloper';
import { parseFeedTimestampToDxb, normalizeGateCode, GateSynchronizationService } from './GateSynchronizationService';
import {
  cleanGateOrStand,
  selectMasterDepartureRecord,
  resolveMasterFlightOperationalDetails,
  parseCanonicalFlightQuery,
  isExactCanonicalFlightMatch,
} from '../utils/flightUtils';
import { resolveDepartureMapping } from '../utils/standGateMapping';
import { FlightRoutingService } from './FlightRoutingService';
import { FlightNormalizationLookupService } from './FlightNormalizationLookupService';

export interface FlightLookupResult {
  recordId?: string;
  airlineCode: string;
  flightNumber: string;
  fullFlightNumber: string;
  destinationCode: string;
  fullDestination: string;
  gate?: string;
  etd?: string;
  stand?: string;
  feedUtcTimestamp?: string;
  feedDxbTimestamp?: string;
  foundInLiveFlights: boolean;
  source: 'Live Feed' | 'Loaded Flight Data' | 'Canonical Reference Dictionary' | 'Custom Accumulator Store' | 'Flight Routing Manager';
  timestamp: string;
  status: 'SUCCESS' | 'ERROR';
  expectedDestination?: string;
  details?: string;
  mappedGate?: string;
  mappedStand?: string;
  flightStatus?: string;
  countdownText?: string;
  rawFlight?: DxbRawFlight;
  arrivalDepartureFlag?: string;
  hasConflict?: boolean;
  conflictMessage?: string;
  routingSource?: string;
  diagnosticsWarning?: string;
}

export interface FlightLookupLogEntry {
  id: string;
  flightEntered: string;
  destinationReturned: string;
  fullDestination: string;
  expectedDestination?: string;
  dataSource: 'Live Feed' | 'Loaded Flight Data' | 'Canonical Reference Dictionary' | 'Custom Accumulator Store' | 'Flight Routing Manager';
  lookupTime: string;
  timestamp: number;
  status: 'SUCCESS' | 'ERROR';
  flag?: 'Lookup Error' | 'Normal';
  errorDetails?: string;
}

export interface FlightMappingHealthReport {
  scannedAt: string;
  totalScanned: number;
  status: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  accuracyRate: number;
  duplicatesCount: number;
  incorrectMappingsCount: number;
  missingCodesCount: number;
  invalidCodesCount: number;
  duplicates: Array<{ flightNumber: string; destinations: string[]; source: string }>;
  incorrectMappings: Array<{ flightNumber: string; returnedCode: string; expectedCode: string; details: string }>;
  missingCodes: Array<{ flightNumber: string; source: string }>;
  invalidCodes: Array<{ flightNumber: string; code: string; source: string }>;
  summary: string;
}

/**
 * Approved operational destination reference database.
 * Comprehensive authorized destinations for Emirates, flydubai, and global partner operations at DXB.
 * Includes complete coverage across Europe, CIS, Central Asia, Middle East, Indian Subcontinent,
 * Far East, Australia/Oceania, Americas, and Africa.
 */
export const APPROVED_DESTINATIONS: Record<string, string> = {
  // CIS, Belarus, Russia & Central Asia
  MSQ: 'MINSK',
  GME: 'GOMEL',
  BQT: 'BREST',
  VTB: 'VITEBSK',
  SVO: 'MOSCOW, SHEREMETYEVO',
  DME: 'MOSCOW, DOMODEDOVO',
  VKO: 'MOSCOW, VNUKOVO',
  ZIA: 'MOSCOW, ZHUKOVSKY',
  LED: 'SAINT PETERSBURG, PULKOVO',
  AER: 'SOCHI',
  KZN: 'KAZAN',
  SVX: 'YEKATERINBURG',
  OVB: 'NOVOSIBIRSK',
  UFA: 'UFA',
  KUF: 'SAMARA',
  MRV: 'MINERALNYE VODY',
  MCX: 'MAKHACHKALA',
  ROV: 'ROSTOV-ON-DON',
  VOG: 'VOLGOGRAD',
  GOJ: 'NIZHNY NOVGOROD',
  PEE: 'PERM',
  CEK: 'CHELYABINSK',
  TJM: 'TYUMEN',
  OMS: 'OMSK',
  SGC: 'SURGUT',
  KJA: 'KRASNOYARSK',
  IKT: 'IRKUTSK',
  VVO: 'VLADIVOSTOK',
  KHV: 'KHABAROVSK',
  ALA: 'ALMATY',
  NQZ: 'ASTANA',
  TSE: 'ASTANA',
  CIT: 'SHYMKENT',
  SCO: 'AKTAU',
  GUW: 'ATYRAU',
  AKX: 'AKTOBE',
  KGF: 'KARAGANDA',
  KSN: 'KOSTANAY',
  PWQ: 'PAVLODAR',
  URA: 'ORAL',
  UKK: 'UST-KAMENOGORSK',
  TAS: 'TASHKENT',
  SKD: 'SAMARKAND',
  BHK: 'BUKHARA',
  FEG: 'FERGANA',
  NMA: 'NAMANGAN',
  UGC: 'URGENCH',
  NCU: 'NUKUS',
  TMJ: 'TERMEZ',
  FRU: 'BISHKEK',
  BSZ: 'BISHKEK',
  OSS: 'OSH',
  DYU: 'DUSHANBE',
  LBD: 'KHUJAND',
  ASB: 'ASHGABAT',
  KRW: 'TURKMENBASHI',
  CRZ: 'TURKMENABAT',
  MYP: 'MARY',
  EVN: 'YEREVAN',
  TBS: 'TBILISI',
  BUS: 'BATUMI',
  KUT: 'KUTAISI',
  GYD: 'BAKU',
  GRV: 'GROZNY',
  KRR: 'KRASNODAR',
  OGZ: 'VLADIKAVKAZ',
  KVD: 'GANJA',
  GBB: 'QABALA',

  // Middle East & GCC
  DXB: 'DUBAI INTERNATIONAL',
  DWC: 'DUBAI, AL MAKTOUM',
  AUH: 'ABU DHABI',
  SHJ: 'SHARJAH',
  RKT: 'RAS AL KHAIMAH',
  FJR: 'FUJAIRAH',
  AAN: 'AL AIN',
  DOH: 'DOHA, HAMAD',
  BAH: 'BAHRAIN',
  KWI: 'KUWAIT CITY',
  RUH: 'RIYADH, KING KHALID',
  JED: 'JEDDAH, KING ABDULAZIZ',
  DMM: 'DAMMAM, KING FAHD',
  MED: 'MEDINA, PRINCE MOHAMMAD',
  TIF: 'TAIF',
  AHB: 'ABHA',
  ELQ: 'GASSIM',
  YNB: 'YANBU',
  GIZ: 'JIZAN',
  HOF: 'AL AHSA',
  TUU: 'TABUK',
  HAS: 'HAIL',
  NUM: 'NEOM',
  ULH: 'AL ULA',
  ABT: 'AL BAHAH',
  BHH: 'BISHA',
  WAE: 'WADI AL DAWASIR',
  DWD: 'DAWADMI',
  AJF: 'JOUF',
  URY: 'GURAYAT',
  RAH: 'RAFHA',
  RAE: 'ARAR',
  AQI: 'AL QAISUMAH',
  SHW: 'SHARURAH',
  EJH: 'AL WAJH',
  MCT: 'MUSCAT',
  TLV: 'TEL AVIV',
  SLL: 'SALALAH',
  OHS: 'SOHAR',
  KHS: 'KHASAB',
  DQM: 'DUQM',
  AMM: 'AMMAN, QUEEN ALIA',
  AQJ: 'AQABA',
  BEY: 'BEIRUT, RAFIC HARIRI',
  BGW: 'BAGHDAD',
  BSR: 'BASRA',
  EBL: 'ERBIL',
  NJF: 'NAJAF',
  ISU: 'SULAYMANIYAH',
  DAM: 'DAMASCUS',
  ALP: 'ALEPPO',
  LTK: 'LATAKIA',
  IKA: 'TEHRAN, IMAM KHOMEINI',
  THR: 'TEHRAN',
  MHD: 'MASHHAD',
  SYZ: 'SHIRAZ',
  ISF: 'ISFAHAN',
  TBZ: 'TABRIZ',
  BND: 'BANDAR ABBAS',
  AWZ: 'AHVAZ',
  LRR: 'LAR',
  KIH: 'KISH ISLAND',
  GSM: 'QESHM ISLAND',
  KER: 'KERMAN',
  ZAH: 'ZAHEDAN',
  ABD: 'ABADAN',
  BUZ: 'BUSHEHR',
  KSH: 'KERMANSHAH',
  RAS: 'RASHT',
  AZD: 'YAZD',
  ADE: 'ADEN',
  SAH: 'SANAA',
  RIY: 'RIYAN',
  GXF: 'SAYUN',
  SCT: 'SOCOTRA',
  KBL: 'KABUL',
  KHT: 'KHOST',
  MZR: 'MAZAR-I-SHARIF',
  KDH: 'KANDAHAR',

  // Indian Subcontinent
  BOM: 'MUMBAI, CHHATRAPATI SHIVAJI',
  DEL: 'DELHI, INDIRA GANDHI',
  BLR: 'BENGALURU, KEMPEGOWDA',
  MAA: 'CHENNAI',
  HYD: 'HYDERABAD, RAJIV GANDHI',
  COK: 'KOCHI',
  TRV: 'THIRUVANANTHAPURAM',
  CCU: 'KOLKATA',
  AMD: 'AHMEDABAD',
  GOI: 'GOA, DABOLIM',
  GOX: 'GOA, MANOHAR',
  IXE: 'MANGALORE',
  CJB: 'COIMBATORE',
  LKO: 'LUCKNOW',
  IXC: 'CHANDIGARH',
  CCJ: 'KOZHIKODE',
  CNN: 'KANNUR',
  PNQ: 'PUNE',
  JAI: 'JAIPUR',
  NAG: 'NAGPUR',
  IDR: 'INDORE',
  BBI: 'BHUBANESWAR',
  PAT: 'PATNA',
  GAU: 'GUWAHATI',
  IXB: 'BAGDOGRA',
  VNS: 'VARANASI',
  IXR: 'RANCHI',
  ATQ: 'AMRITSAR',
  SXR: 'SRINAGAR',
  IXJ: 'JAMMU',
  IXZ: 'PORT BLAIR',
  BDQ: 'VADODARA',
  STV: 'SURAT',
  RAJ: 'RAJKOT',
  HSR: 'HISAR',
  TIR: 'TIRUPATI',
  TRZ: 'TIRUCHIRAPPALLI',
  IXM: 'MADURAI',
  VTZ: 'VISAKHAPATNAM',
  VGA: 'VIJAYAWADA',
  IXL: 'LEH',
  DED: 'DEHRADUN',
  IXD: 'ALLAHABAD',
  GAY: 'GAYA',
  UDR: 'UDAIPUR',
  JDH: 'JODHPUR',
  BHO: 'BHOPAL',
  IXU: 'AURANGABAD',
  RPR: 'RAIPUR',
  KHI: 'KARACHI, JINNAH',
  LHE: 'LAHORE, ALLAMA IQBAL',
  ISB: 'ISLAMABAD',
  SKT: 'SIALKOT',
  MUX: 'MULTAN',
  LYP: 'FAISALABAD',
  FSD: 'FAISALABAD',
  UET: 'QUETTA',
  PEW: 'PESHAWAR',
  SKZ: 'SUKKUR',
  BHV: 'BAHAWALPUR',
  RYK: 'RAHIM YAR KHAN',
  GWD: 'GWADAR',
  DAC: 'DHAKA, HAZRAT SHAHJALAL',
  CGP: 'CHITTAGONG',
  ZYL: 'SYLHET',
  SPD: 'SAIDPUR',
  CXB: 'COX S BAZAR',
  CMB: 'COLOMBO, BANDARANAIKE',
  HRI: 'HAMBANTOTA',
  JAF: 'JAFFNA',
  MLE: 'MALE, VELANA',
  GAN: 'GAN ISLAND',
  KTM: 'KATHMANDU, TRIBHUVAN',
  PKR: 'POKHARA',
  PHH: 'POKHARA',
  BWA: 'BHAIRAHAWA',
  PBH: 'PARO',

  // Europe & Mediterranean
  LHR: 'LONDON, HEATHROW',
  LGW: 'LONDON, GATWICK',
  STN: 'LONDON, STANSTED',
  LTN: 'LONDON, LUTON',
  LCY: 'LONDON, CITY',
  SEN: 'LONDON, SOUTHEND',
  MAN: 'MANCHESTER',
  BHX: 'BIRMINGHAM',
  EDI: 'EDINBURGH',
  GLA: 'GLASGOW',
  NCL: 'NEWCASTLE',
  LPL: 'LIVERPOOL',
  LBA: 'LEEDS BRADFORD',
  BRS: 'BRISTOL',
  CWL: 'CARDIFF',
  BFS: 'BELFAST INTERNATIONAL',
  BHD: 'BELFAST CITY',
  ABZ: 'ABERDEEN',
  INV: 'INVERNESS',
  DUB: 'DUBLIN',
  SNN: 'SHANNON',
  ORK: 'CORK',
  CDG: 'PARIS, CHARLES DE GAULLE',
  ORY: 'PARIS, ORLY',
  NCE: 'NICE, COTE D AZUR',
  LYS: 'LYON',
  MRS: 'MARSEILLE',
  TLS: 'TOULOUSE',
  BOD: 'BORDEAUX',
  NTE: 'NANTES',
  SXB: 'STRASBOURG',
  LIL: 'LILLE',
  MLH: 'MULHOUSE',
  FRA: 'FRANKFURT',
  MUC: 'MUNICH',
  HAM: 'HAMBURG',
  DUS: 'DUSSELDORF',
  BER: 'BERLIN, BRANDENBURG',
  STR: 'STUTTGART',
  CGN: 'COLOGNE, BONN',
  HAJ: 'HANNOVER',
  NUE: 'NUREMBERG',
  LEJ: 'LEIPZIG',
  DRS: 'DRESDEN',
  BRE: 'BREMEN',
  FMO: 'MUNSTER',
  AMS: 'AMSTERDAM, SCHIPHOL',
  RTM: 'ROTTERDAM',
  EIN: 'EINDHOVEN',
  BRU: 'BRUSSELS',
  CRL: 'CHARLEROI',
  LGG: 'LIEGE',
  LUX: 'LUXEMBOURG',
  GVA: 'GENEVA',
  ZRH: 'ZURICH',
  BSL: 'BASEL',
  VIE: 'VIENNA',
  SZG: 'SALZBURG',
  INN: 'INNSBRUCK',
  GRZ: 'GRAZ',
  KLU: 'KLAGENFURT',
  MXP: 'MILAN, MALPENSA',
  LIN: 'MILAN, LINATE',
  BGY: 'MILAN, BERGAMO',
  FCO: 'ROME, FIUMICINO',
  CIA: 'ROME, CIAMPINO',
  VCE: 'VENICE, MARCO POLO',
  TSF: 'TREVISO',
  BLQ: 'BOLOGNA',
  NAP: 'NAPLES',
  CTA: 'CATANIA',
  PMO: 'PALERMO',
  FLR: 'FLORENCE',
  PSA: 'PISA',
  TRN: 'TURIN',
  VRN: 'VERONA',
  GOA: 'GENOA',
  BRI: 'BARI',
  BDS: 'BRINDISI',
  CAG: 'CAGLIARI',
  OLB: 'OLBIA',
  BCN: 'BARCELONA',
  MAD: 'MADRID, BARAJAS',
  AGP: 'MALAGA',
  ALC: 'ALICANTE',
  VLC: 'VALENCIA',
  SVQ: 'SEVILLE',
  BIO: 'BILBAO',
  PMI: 'PALMA DE MALLORCA',
  IBZ: 'IBIZA',
  MAH: 'MENORCA',
  TFS: 'TENERIFE SOUTH',
  TFN: 'TENERIFE NORTH',
  LPA: 'GRAN CANARIA',
  ACE: 'LANZAROTE',
  FUE: 'FUERTEVENTURA',
  LIS: 'LISBON, HUMBERTO DELGADO',
  OPO: 'PORTO',
  FAO: 'FARO',
  FNC: 'FUNCHAL',
  ATH: 'ATHENS, ELEFTHERIOS VENIZELOS',
  SKG: 'THESSALONIKI',
  HER: 'HERAKLION',
  CHQ: 'CHANIA',
  RHO: 'RHODES',
  CFU: 'CORFU',
  KGS: 'KOS',
  JMK: 'MYKONOS',
  JTR: 'SANTORINI',
  ZTH: 'ZAKYNTHOS',
  LCA: 'LARNACA',
  PFO: 'PAPHOS',
  MLA: 'MALTA',
  IST: 'ISTANBUL',
  SAW: 'ISTANBUL, SABIHA GOKCEN',
  ISL: 'ISTANBUL, ATATURK',
  AYT: 'ANTALYA',
  ESB: 'ANKARA',
  ADB: 'IZMIR',
  DLM: 'DALAMAN',
  BJV: 'BODRUM',
  ADA: 'ADANA',
  GZT: 'GAZIANTEP',
  TZX: 'TRABZON',
  ASR: 'KAYSERI',
  NAV: 'NEVSEHIR',
  KYA: 'KONYA',
  WAW: 'WARSAW, CHOPIN',
  KRK: 'KRAKOW',
  KTW: 'KATOWICE',
  POZ: 'POZNAN',
  WRO: 'WROCLAW',
  GDN: 'GDANSK',
  RZE: 'RZESZOW',
  PRG: 'PRAGUE, VACLAV HAVEL',
  BRQ: 'BRNO',
  OSR: 'OSTRAVA',
  BTS: 'BRATISLAVA',
  KSC: 'KOSICE',
  BUD: 'BUDAPEST, FERENC LISZT',
  DEB: 'DEBRECEN',
  CPH: 'COPENHAGEN',
  BLL: 'BILLUND',
  AAL: 'AALBORG',
  ARN: 'STOCKHOLM, ARLANDA',
  BMA: 'STOCKHOLM, BROMMA',
  GOT: 'GOTHENBURG',
  MMX: 'MALMO',
  OSL: 'OSLO, GARDERMOEN',
  BGO: 'BERGEN',
  SVG: 'STAVANGER',
  TRD: 'TRONDHEIM',
  TOS: 'TROMSO',
  HEL: 'HELSINKI',
  TMP: 'TAMPERE',
  TKU: 'TURKU',
  OUL: 'OULU',
  RVN: 'ROVANIEMI',
  KEF: 'REYKJAVIK, KEFLAVIK',
  TLL: 'TALLINN',
  RIX: 'RIGA',
  VNO: 'VILNIUS',
  KUN: 'KAUNAS',
  OTP: 'BUCHAREST',
  CLJ: 'CLUJ-NAPOCA',
  TSR: 'TIMISOARA',
  IAS: 'IASI',
  SOF: 'SOFIA',
  VAR: 'VARNA',
  BOJ: 'BURGAS',
  BEG: 'BELGRADE',
  INI: 'NIS',
  ZAG: 'ZAGREB',
  DBV: 'DUBROVNIK',
  SPU: 'SPLIT',
  PUY: 'PULA',
  ZAD: 'ZADAR',
  SJJ: 'SARAJEVO',
  TZL: 'TUZLA',
  BNX: 'BANJA LUKA',
  OMO: 'MOSTAR',
  LJU: 'LJUBLJANA',
  SKP: 'SKOPJE',
  OHD: 'OHRID',
  PRN: 'PRISTINA',
  TIA: 'TIRANA',
  TGD: 'PODGORICA',
  TIV: 'TIVAT',
  KIV: 'CHISINAU',
  RMO: 'CHISINAU',
  KBP: 'KYIV, BORYSPIL',
  IEV: 'KYIV, ZHULIANY',
  ODS: 'ODESA',
  LWO: 'LVIV',
  HRK: 'KHARKIV',
  DNK: 'DNIPRO',

  // Asia & Far East
  NRT: 'TOKYO, NARITA',
  HND: 'HANEDA',
  TYO: 'TOKYO',
  KIX: 'OSAKA',
  NGO: 'NAGOYA',
  FUK: 'FUKUOKA',
  CTS: 'SAPPORO',
  OKA: 'OKINAWA',
  ICN: 'SEOUL, INCHEON',
  GMP: 'SEOUL, GIMPO',
  PUS: 'BUSAN',
  CJU: 'JEJU',
  BKK: 'BANGKOK',
  DMK: 'BANGKOK, DON MUEANG',
  HKT: 'PHUKET',
  CNX: 'CHIANG MAI',
  KBV: 'KRABI',
  USM: 'KOH SAMUI',
  UTP: 'UTAPAO, PATTAYA',
  CEI: 'CHIANG RAI',
  HKG: 'HONG KONG',
  MFM: 'MACAU',
  SIN: 'SINGAPORE',
  KUL: 'KUALA LUMPUR',
  PEN: 'PENANG',
  JHB: 'JOHOR BAHRU',
  LGK: 'LANGKAWI',
  BKI: 'KOTA KINABALU',
  KCH: 'KUCHING',
  MNL: 'MANILA',
  CEB: 'CEBU',
  CRK: 'CLARK',
  DVO: 'DAVAO',
  ILO: 'ILOILO',
  KLO: 'KALIBO',
  MPH: 'CATICLAN, BORACAY',
  DPS: 'BALI, DENPASAR',
  CGK: 'JAKARTA, SOEKARNO-HATTA',
  SUB: 'SURABAYA',
  KNO: 'MEDAN',
  YOG: 'YOGYAKARTA',
  YIA: 'YOGYAKARTA',
  LOP: 'LOMBOK',
  UPG: 'MAKASSAR',
  BPN: 'BALIKPAPAN',
  HAN: 'HANOI, NOI BAI',
  SGN: 'HO CHI MINH CITY',
  DAD: 'DA NANG',
  CXR: 'CAM RANH, NHA TRANG',
  PQC: 'PHU QUOC',
  TPE: 'TAIPEI, TAOYUAN',
  TSA: 'TAIPEI, SONGSHAN',
  KHH: 'KAOHSIUNG',
  PEK: 'BEIJING, CAPITAL',
  PKX: 'BEIJING, DAXING',
  PVG: 'SHANGHAI, PUDONG',
  SHA: 'SHANGHAI, HONGQIAO',
  CAN: 'GUANGZHOU, BAIYUN',
  SZX: 'SHENZHEN',
  CTU: 'CHENGDU',
  TFU: 'CHENGDU, TIANFU',
  CKG: 'CHONGQING',
  XIY: 'XI AN',
  WUH: 'WUHAN',
  CSX: 'CHANGSHA',
  HGH: 'HANGZHOU',
  NKG: 'NANJING',
  TAO: 'QINGDAO',
  XMN: 'XIAMEN',
  FOC: 'FUZHOU',
  KMG: 'KUNMING',
  CGO: 'ZHENGZHOU',
  DLC: 'DALIAN',
  TSN: 'TIANJIN',
  HRB: 'HARBIN',
  SHE: 'SHENYANG',
  HAK: 'HAIKOU',
  SYX: 'SANYA',
  URC: 'URUMQI',
  KTI: 'PHNOM PENH, TECHO INTERNATIONAL',
  PNH: 'PHNOM PENH',
  REP: 'SIEM REAP',
  SAI: 'SIEM REAP, ANGKOR',
  RGN: 'YANGON',
  MDL: 'MANDALAY',
  VTE: 'VIENTIANE',
  LPQ: 'LUANG PRABANG',
  BWN: 'BRUNEI',
  ULN: 'ULAANBAATAR',

  // Australia & New Zealand (Oceania)
  SYD: 'SYDNEY',
  MEL: 'MELBOURNE',
  BNE: 'BRISBANE',
  PER: 'PERTH',
  ADL: 'ADELAIDE',
  OOL: 'GOLD COAST',
  CNS: 'CAIRNS',
  DRW: 'DARWIN',
  CBR: 'CANBERRA',
  HBA: 'HOBART',
  AKL: 'AUCKLAND',
  CHC: 'CHRISTCHURCH',
  WLG: 'WELLINGTON',
  ZQN: 'QUEENSTOWN',
  NAN: 'NADI, FIJI',
  POM: 'PORT MORESBY',
  PPT: 'PAPEETE, TAHITI',

  // Americas
  JFK: 'NEW YORK, JOHN F. KENNEDY',
  EWR: 'NEWARK, LIBERTY',
  LGA: 'NEW YORK, LA GUARDIA',
  LAX: 'LOS ANGELES',
  SFO: 'SAN FRANCISCO',
  ORD: 'CHICAGO, O HARE',
  DFW: 'DALLAS, FORT WORTH',
  IAH: 'HOUSTON, GEORGE BUSH',
  SEA: 'SEATTLE, TACOMA',
  BOS: 'BOSTON, LOGAN',
  IAD: 'WASHINGTON, DULLES',
  DCA: 'WASHINGTON, REAGAN',
  MCO: 'ORLANDO',
  MIA: 'MIAMI',
  ATL: 'ATLANTA',
  PHL: 'PHILADELPHIA',
  CLT: 'CHARLOTTE',
  DEN: 'DENVER',
  LAS: 'LAS VEGAS',
  PHX: 'PHOENIX',
  SAN: 'SAN DIEGO',
  DTW: 'DETROIT',
  MSP: 'MINNEAPOLIS',
  SLC: 'SALT LAKE CITY',
  TPA: 'TAMPA',
  FLL: 'FORT LAUDERDALE',
  BNA: 'NASHVILLE',
  AUS: 'AUSTIN',
  SAT: 'SAN ANTONIO',
  MSY: 'NEW ORLEANS',
  RDU: 'RALEIGH-DURHAM',
  PDX: 'PORTLAND',
  HNL: 'HONOLULU',
  ANC: 'ANCHORAGE',
  YUL: 'MONTREAL, TRUDEAU',
  YYZ: 'TORONTO, PEARSON',
  YVR: 'VANCOUVER',
  YYC: 'CALGARY',
  YEG: 'EDMONTON',
  YOW: 'OTTAWA',
  YHZ: 'HALIFAX',
  YWG: 'WINNIPEG',
  MEX: 'MEXICO CITY',
  CUN: 'CANCUN',
  GDL: 'GUADALAJARA',
  MTY: 'MONTERREY',
  TIJ: 'TIJUANA',
  PTY: 'PANAMA CITY',
  SJO: 'SAN JOSE',
  GUA: 'GUATEMALA CITY',
  SAL: 'SAN SALVADOR',
  HAV: 'HAVANA',
  SDQ: 'SANTO DOMINGO',
  PUJ: 'PUNTA CANA',
  SJU: 'SAN JUAN',
  KIN: 'KINGSTON',
  MBJ: 'MONTEGO BAY',
  NAS: 'NASSAU',
  BGI: 'BRIDGETOWN, BARBADOS',
  POS: 'PORT OF SPAIN, TRINIDAD',
  GRU: 'SAO PAULO, GUARULHOS',
  GIG: 'RIO DE JANEIRO, GALEAO',
  BSB: 'BRASILIA',
  CNF: 'BELO HORIZONTE',
  SSA: 'SALVADOR',
  FOR: 'FORTALEZA',
  REC: 'RECIFE',
  POA: 'PORTO ALEGRE',
  CWB: 'CURITIBA',
  EZE: 'BUENOS AIRES, EZEIZA',
  AEP: 'BUENOS AIRES, AEROPARQUE',
  COR: 'CORDOBA',
  ROS: 'ROSARIO',
  MDZ: 'MENDOZA',
  SCL: 'SANTIAGO, ARTURO MERINO BENITEZ',
  BOG: 'BOGOTA, EL DORADO',
  MDE: 'MEDELLIN',
  CLO: 'CALI',
  CTG: 'CARTAGENA',
  BAQ: 'BARRANQUILLA',
  LIM: 'LIMA',
  UIO: 'QUITO',
  GYE: 'GUAYAQUIL',
  LPB: 'LA PAZ',
  VVI: 'SANTA CRUZ',
  ASU: 'ASUNCION',
  MVD: 'MONTEVIDEO',
  CCS: 'CARACAS',

  // Africa
  CAI: 'CAIRO',
  ALY: 'ALEXANDRIA',
  HBE: 'ALEXANDRIA, BORG EL ARAB',
  SPX: 'SPHINX',
  SSH: 'SHARM EL SHEIKH',
  HRG: 'HURGHADA',
  LXR: 'LUXOR',
  ASW: 'ASWAN',
  ATZ: 'ASYUT',
  RMF: 'MARSA ALAM',
  TUN: 'TUNIS, CARTHAGE',
  DJE: 'DJERBA',
  MIR: 'MONASTIR',
  SFA: 'SFAX',
  NBE: 'ENFIDHA',
  ALG: 'ALGIERS, HOUARI BOUMEDIENE',
  ORN: 'ORAN',
  CZL: 'CONSTANTINE',
  CMN: 'CASABLANCA, MOHAMMED V',
  RAK: 'MARRAKECH',
  AGA: 'AGADIR',
  TNG: 'TANGIER',
  FEZ: 'FES',
  RBA: 'RABAT',
  TIP: 'TRIPOLI',
  MJI: 'TRIPOLI, MITIGA',
  BEN: 'BENGHAZI',
  MRA: 'MISRATA',
  KRT: 'KHARTOUM',
  PZU: 'PORT SUDAN',
  JNB: 'JOHANNESBURG, O.R. TAMBO',
  CPT: 'CAPE TOWN',
  DUR: 'DURBAN, KING SHAKA',
  PLZ: 'GQEBERHA',
  ELS: 'EAST LONDON',
  BFN: 'BLOEMFONTEIN',
  GRJ: 'GEORGE',
  NBO: 'NAIROBI',
  MBA: 'MOMBASA',
  KIS: 'KISUMU',
  ZNZ: 'ZANZIBAR',
  DAR: 'DAR ES SALAAM',
  JRO: 'KILIMANJARO',
  MWZ: 'MWANZA',
  EBB: 'ENTEBBE',
  KGL: 'KIGALI',
  BJM: 'BUJUMBURA',
  ADD: 'ADDIS ABABA, BOLE',
  DIR: 'DIRE DAWA',
  JUB: 'JUBA',
  ASM: 'ASMARA',
  JIB: 'DJIBOUTI',
  HGA: 'HARGEISA',
  MGQ: 'MOGADISHU',
  KMU: 'KISMAYO',
  LOS: 'LAGOS, MURTALA MUHAMMED',
  ABV: 'ABUJA, NNAMDI AZIKIWE',
  KAN: 'KANO',
  PHC: 'PORT HARCOURT',
  ACC: 'ACCRA, KOTOKA',
  ABJ: 'ABIDJAN',
  DKR: 'DAKAR',
  DSS: 'DAKAR, BLAISE DIAGNE',
  BKO: 'BAMAKO',
  OUA: 'OUAGADOUGOU',
  NIM: 'NIAMEY',
  NDJ: 'N DJAMENA',
  CKY: 'CONAKRY',
  FNA: 'FREETOWN',
  ROB: 'MONROVIA',
  BJL: 'BANJUL',
  COO: 'COTONOU',
  LFW: 'LOME',
  LUN: 'LUSAKA',
  NLA: 'NDOLA',
  LVI: 'LIVINGSTONE',
  HRE: 'HARARE',
  VFA: 'VICTORIA FALLS',
  BUQ: 'BULAWAYO',
  WDH: 'WINDHOEK',
  GBE: 'GABORONE',
  MPM: 'MAPUTO',
  LAD: 'LUANDA',
  NBJ: 'LUANDA',
  LBV: 'LIBREVILLE',
  BZV: 'BRAZZAVILLE',
  PNR: 'POINTE-NOIRE',
  FIH: 'KINSHASA',
  FBM: 'LUBUMBASHI',
  DLA: 'DOUALA',
  NSI: 'YAOUNDE',
  SSG: 'MALABO',
  MRU: 'MAURITIUS, SIR SEEWOOSAGUR',
  SEZ: 'SEYCHELLES',
  HAH: 'MORONI',
  TNR: 'ANTANANARIVO',
  NOS: 'NOSY BE',
  RUN: 'REUNION',
  DZA: 'DZAOUDZI',
};

export type PlacardSeparator =
  | "DOUBLE_SLASH"
  | "HYPHEN"
  | "SLASH"
  | "COMMA"
  | "SPACE"
  | "NONE";

export interface NormalizedPlacardDestination {
  rawInput: string;
  normalizedInput: string;
  type: PlacardType;
  separator: PlacardSeparator;
  destinationCodes: string[];
  resolvedDestinations: string[];
  validationErrors: string[];
}

export class DestinationLookupService {
  /**
   * Looks up the authorized full destination for single or multi-sector destination codes.
   * Multi-sector codes can be separated by '/', '-', or ','.
   * Examples:
   *  - 'MSQ' => 'MINSK'
   *  - 'NRT' => 'TOKYO'
   *  - 'BKK/HKG' => 'BANGKOK, HONG KONG'
   *  - 'BCN/MEX' => 'BARCELONA, MEXICO CITY'
   *  - 'SYD/CHC' => 'SYDNEY, CHRISTCHURCH'
   *  - 'CEB/CRK' => 'CEBU, CLARK'
   *
   * If any sector code is invalid or missing from authorized records, returns 'Destination Not Available'.
   */
  /**
   * Look up a single city/sector code from authorized reference
   */
  private static CUSTOM_DESTS_KEY = 'dxb_ops_custom_destinations_accumulator_v1';
  private static CUSTOM_FLIGHTS_KEY = 'dxb_ops_custom_flights_accumulator_v1';
  private static lookupCache = new Map<string, { result: FlightLookupResult | null; timestamp: number }>();
  private static readonly LOOKUP_CACHE_TTL_MS = 15000;

  public static clearLookupCache(): void {
    DestinationLookupService.lookupCache.clear();
  }

  public static getCustomDestinations(): Record<string, string> {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(this.CUSTOM_DESTS_KEY);
        if (stored) {
          return JSON.parse(stored);
        }
      }
    } catch {}
    return {};
  }

  public static addCustomDestination(code: string, cityName: string): void {
    if (!code || !cityName) return;
    const cleanCode = code.trim().toUpperCase();
    const cleanName = cityName.trim().toUpperCase();
    const current = this.getCustomDestinations();
    current[cleanCode] = cleanName;
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(this.CUSTOM_DESTS_KEY, JSON.stringify(current));
      }
    } catch {}
  }

  public static getCombinedDestinations(): Record<string, string> {
    const custom = this.getCustomDestinations();
    return { ...APPROVED_DESTINATIONS, ...custom };
  }

  public static getCustomFlights(): Record<string, { code: string; name: string }> {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(this.CUSTOM_FLIGHTS_KEY);
        if (stored) {
          return JSON.parse(stored);
        }
      }
    } catch {}
    return {};
  }

  public static addCustomFlight(flightNum: string, code: string, name: string): void {
    if (!flightNum || !code) return;
    const validation = FlightNormalizationLookupService.validateFlightInput(flightNum);
    const cleanFlt =
      validation.status === 'valid' && validation.canonicalFlightKey
        ? validation.canonicalFlightKey
        : flightNum.trim().toUpperCase().replace(/\s+/g, '');
    const cleanCode = code.trim().toUpperCase();
    const cleanName = (name || code).trim().toUpperCase();
    const current = this.getCustomFlights();
    current[cleanFlt] = { code: cleanCode, name: cleanName };
    this.addCustomDestination(cleanCode, cleanName);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(this.CUSTOM_FLIGHTS_KEY, JSON.stringify(current));
      }
    } catch {}
  }

  public static lookupSingleSector(sector: string): string {
    const clean = sector.trim().toUpperCase();
    if (!clean) return '';
    if (clean === '____' || clean.startsWith('__') || clean === 'WAITING FOR PAIR' || clean === 'WAITING FOR PAIR...') {
      return '';
    }

    const combinedDests = this.getCombinedDestinations();
    let authorizedName = combinedDests[clean];
    if (!authorizedName) {
      // 1. Direct case-insensitive key search
      const keyMatch = Object.keys(combinedDests).find(
        (k) => k.toUpperCase() === clean
      );
      if (keyMatch) {
        authorizedName = combinedDests[keyMatch];
      }
    }

    if (!authorizedName) {
      // 2. Check if sector matches an approved destination name value directly or partially
      const directMatch = Object.entries(combinedDests).find(([_, name]) => {
        const upper = name.toUpperCase();
        const primary = upper.split(',')[0].trim();
        return (
          upper === clean ||
          primary === clean ||
          upper.startsWith(clean + ',') ||
          upper.startsWith(clean + ' ')
        );
      });
      if (directMatch) {
        authorizedName = directMatch[1];
      }
    }

    if (!authorizedName) {
      return 'Destination Not Available';
    }

    // Return only the primary city name (e.g. 'MINSK' => 'MINSK', 'TOKYO, NARITA' => 'TOKYO')
    return authorizedName.split(',')[0].trim();
  }

  /**
   * Unified shared placard destination normalization, separator priority detection,
   * and separate destination token resolution.
   */
  public static normalizePlacardDestination(rawInput: string | undefined | null): NormalizedPlacardDestination {
    const raw = rawInput || '';
    const normalizedInput = raw
      .replace(/\u00A0/g, ' ')
      .replace(/[\t\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

    if (!normalizedInput) {
      return {
        rawInput: raw,
        normalizedInput: '',
        type: 'CONNECTIONS',
        separator: 'NONE',
        destinationCodes: [],
        resolvedDestinations: [],
        validationErrors: [],
      };
    }

    let separator: PlacardSeparator = 'NONE';
    let type: PlacardType = 'CONNECTIONS';
    let codes: string[] = [];

    // Priority 1: // (DOUBLE_SLASH) -> MISCONNECT
    if (normalizedInput.includes('//')) {
      separator = 'DOUBLE_SLASH';
      type = 'MISCONNECT';
      codes = normalizedInput.split('//').map(c => c.trim()).filter(Boolean);
    } 
    // Priority 2: - (HYPHEN) -> INTERCEPT RUSH
    else if (normalizedInput.includes('-')) {
      separator = 'HYPHEN';
      type = 'INTERCEPT RUSH';
      codes = normalizedInput.split('-').map(c => c.trim()).filter(Boolean);
    } 
    // Priority 3: / (SLASH) -> RUSH CONNECTION
    else if (normalizedInput.includes('/')) {
      separator = 'SLASH';
      type = 'RUSH CONNECTION';
      codes = normalizedInput.split('/').map(c => c.trim()).filter(Boolean);
    } 
    // Priority 4: , (COMMA) -> CONNECTION
    else if (normalizedInput.includes(',')) {
      separator = 'COMMA';
      type = 'CONNECTION';
      codes = normalizedInput.split(',').map(c => c.trim()).filter(Boolean);
    } 
    // Priority 5: SPACE -> CONNECTION
    else {
      const parts = normalizedInput.split(' ').map(c => c.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.every(t => /^[A-Z]{3,4}$/.test(t) || APPROVED_DESTINATIONS[t] || this.lookupSingleSector(t) !== 'Destination Not Available')) {
        separator = 'SPACE';
        type = 'CONNECTION';
        codes = parts;
      } else {
        separator = 'NONE';
        type = 'CONNECTIONS';
        codes = [normalizedInput];
      }
    }

    const validationErrors: string[] = [];
    const resolvedDestinations = codes.map(code => {
      const res = this.lookupSingleSector(code);
      if (res === 'Destination Not Available') {
        validationErrors.push(`Destination not available for code: ${code}`);
      }
      return res;
    });

    return {
      rawInput: raw,
      normalizedInput,
      type,
      separator,
      destinationCodes: codes,
      resolvedDestinations,
      validationErrors,
    };
  }

  /**
   * Unified lookup utilizing normalizePlacardDestination to split before resolution
   */
  public static lookup(code: string | undefined | null): string {
    if (!code) {
      return '';
    }
    const trimmed = code.trim();
    if (!trimmed) {
      return '';
    }
    if (trimmed.toUpperCase() === 'CONFLICT' || trimmed.toUpperCase() === 'ROUTING CONFIGURATION CONFLICT') {
      return 'Routing Configuration Conflict';
    }

    const norm = this.normalizePlacardDestination(code);
    if (norm.validationErrors.length > 0 || norm.resolvedDestinations.includes('Destination Not Available')) {
      return 'Destination Not Available';
    }

    if (norm.separator === 'DOUBLE_SLASH') {
      return norm.resolvedDestinations.join(' // ');
    }
    if (norm.separator === 'HYPHEN') {
      return norm.resolvedDestinations.join(' - ');
    }
    if (norm.separator === 'SLASH') {
      return norm.resolvedDestinations.join(' / ');
    }
    if (norm.separator === 'COMMA' || norm.separator === 'SPACE') {
      return norm.resolvedDestinations.join(', ');
    }

    return norm.resolvedDestinations[0] || this.lookupSingleSector(trimmed.toUpperCase());
  }

  /**
   * Automatically determine placard type and header title based on
   * separator used in destination codes.
   */
  public static detectPlacardType(
    destCodeOrCodes: string | string[]
  ): {
    placardType: PlacardType;
    headerTitle: string;
    hasSeparator: boolean;
    separator: '//' | '-' | '/' | ',' | 'SPACE' | null;
  } {
    const codes = Array.isArray(destCodeOrCodes) ? destCodeOrCodes : [destCodeOrCodes];
    const raw = codes.find(c => Boolean(c && String(c).trim())) || '';
    const norm = this.normalizePlacardDestination(raw);

    let sep: '//' | '-' | '/' | ',' | 'SPACE' | null = null;
    if (norm.separator === 'DOUBLE_SLASH') sep = '//';
    else if (norm.separator === 'HYPHEN') sep = '-';
    else if (norm.separator === 'SLASH') sep = '/';
    else if (norm.separator === 'COMMA') sep = ',';
    else if (norm.separator === 'SPACE') sep = 'SPACE';

    return {
      placardType: norm.type,
      headerTitle: norm.type === 'MISCONNECT' ? 'MISCONNECT' : norm.type === 'INTERCEPT RUSH' ? 'INTERCEPT RUSH' : norm.type === 'RUSH CONNECTION' ? 'RUSH CONNECTION' : norm.type === 'CONNECTION' ? 'CONNECTION' : 'CONNECTIONS',
      hasSeparator: norm.separator !== 'NONE',
      separator: sep,
    };
  }

  /**
   * Helper to parse and resolve split left/right destinations for MISCONNECT layout.
   * Rules:
   * - First destination before // aligned LEFT.
   * - Second destination after // aligned RIGHT.
   * - Full placard width.
   * - No commas shown.
   * - No slashes shown.
   * - No separators shown.
   */
  public static parseMisconnectDestinations(
    destinationCode?: string,
    fullDestination?: string
  ): { left: string; right: string } | null {
    if (destinationCode && destinationCode.includes('//')) {
      const parts = destinationCode.split('//').map((p) => p.trim());
      const leftCode = parts[0] || '';
      const rightCode = parts[1] || '';

      let leftName = (leftCode === '____' || leftCode.startsWith('__') || leftCode.toUpperCase() === 'WAITING FOR PAIR')
        ? ''
        : (this.lookupSingleSector(leftCode) || leftCode);
      let rightName = (rightCode === '____' || rightCode.startsWith('__') || rightCode.toUpperCase() === 'WAITING FOR PAIR')
        ? ''
        : (this.lookupSingleSector(rightCode) || rightCode);

      if (fullDestination && (fullDestination.includes('//') || fullDestination.includes(' / '))) {
        const fullParts = fullDestination.includes('//')
          ? fullDestination.split('//').map((p) => p.trim())
          : fullDestination.split(' / ').map((p) => p.trim());
        if (fullParts[0] && fullParts[0].toUpperCase() !== 'WAITING FOR PAIR') leftName = fullParts[0];
        if (fullParts[1] && fullParts[1].toUpperCase() !== 'WAITING FOR PAIR') rightName = fullParts[1];
      }

      if (leftName.toUpperCase().includes('WAITING FOR PAIR') || leftName.toUpperCase().includes('DUBAI INTERNATIONAL') || leftName.toUpperCase() === 'DUBAI') leftName = '';
      if (rightName.toUpperCase().includes('WAITING FOR PAIR') || rightName.toUpperCase().includes('DUBAI INTERNATIONAL') || rightName.toUpperCase() === 'DUBAI') rightName = '';

      return {
        left: leftName.toUpperCase(),
        right: rightName.toUpperCase(),
      };
    }

    if (fullDestination && fullDestination.includes('//')) {
      const fullParts = fullDestination.split('//').map((p) => p.trim());
      let l = (fullParts[0] || '').trim().toUpperCase();
      let r = (fullParts[1] || '').trim().toUpperCase();
      if (l === 'WAITING FOR PAIR' || l.includes('DUBAI INTERNATIONAL') || l === 'DUBAI') l = '';
      if (r === 'WAITING FOR PAIR' || r.includes('DUBAI INTERNATIONAL') || r === 'DUBAI') r = '';
      return {
        left: l,
        right: r,
      };
    }

    return null;
  }

  /**
   * Helper to normalize flight numbers (e.g., 'ek 318' => 'EK318', '318' with default EK => 'EK318')
   */
  public static normalizeFlightNumber(flightNum: string, defaultAirline = 'EK'): string {
    if (!flightNum) return '';
    const res = FlightNormalizationLookupService.normalizeAndValidateFlight(flightNum, { defaultAirline, allowBareDigits: true });
    return res.isValid ? res.canonicalFlightKey : flightNum.trim().toUpperCase();
  }

  /**
   * Helper to normalize gate numbers (e.g. 'a3' => 'A03', 'b12a' => 'B12A')
   * Preserves meaningful gate suffixes.
   */
  public static normalizeGate(gate: string): string {
    if (!gate) return '';
    const clean = gate.trim().toUpperCase().replace(/\s+/g, '');
    // If gate is like A3 -> convert to A03, but preserve A12, B12A, C01
    const match = clean.match(/^([A-Z])(\d+)([A-Z]*)$/);
    if (match) {
      const concourse = match[1];
      const num = parseInt(match[2], 10);
      const suffix = match[3] || '';
      const formattedNum = num < 10 ? `0${num}` : `${num}`;
      return `${concourse}${formattedNum}${suffix}`;
    }
    return clean;
  }

  /**
  * Looks up destination code and full city name for a flight number (Flight Number Mode).
  */
  public static lookupFlight(flightNumber: string, _index = -1): { code: string; name: string } {
    const cleanFlt = flightNumber ? flightNumber.trim().toUpperCase().replace(/\s+/g, '') : '';
    const validation = FlightNormalizationLookupService.validateFlightInput(cleanFlt);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      return { code: '____', name: '' };
    }

    // Centralized Flight Routing Service Single Source of Truth
    const central = FlightRoutingService.resolveRouting(validation.canonicalFlightKey);
    if (central?.hasConflict) {
      return {
        code: 'CONFLICT',
        name: central.conflictMessage || 'Routing Configuration Conflict',
      };
    }
    if (central && central.canonicalRouting && central.canonicalRouting !== '____') {
      return {
        code: central.canonicalRouting,
        name: central.fullDestination,
      };
    }

    return this.lookupStaticDictionary(validation.canonicalFlightKey, -1);
  }

  /**
   * Recursion-safe static flight reference lookup.
   * Never calls FlightRoutingService so it is safe to call from FlightRoutingService.resolveRouting.
   */
  public static getStaticFlightReference(flightQuery: string): { code: string; name: string } | null {
    if (!flightQuery || typeof flightQuery !== 'string') return null;
    const validation = FlightNormalizationLookupService.validateFlightInput(flightQuery);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) return null;

    const canonical = this.CANONICAL_FLIGHT_DESTINATIONS;
    if (canonical[validation.canonicalFlightKey]) return canonical[validation.canonicalFlightKey];
    if (canonical[validation.normalizedInput]) return canonical[validation.normalizedInput];

    const staticHit = this.lookupStaticDictionary(validation.canonicalFlightKey, -1);
    if (staticHit && staticHit.code && staticHit.code !== '____') {
      return staticHit;
    }
    return null;
  }

  private static lookupStaticDictionary(flightNumber: string, _index = -1): { code: string; name: string } {
    const cleanFlt = flightNumber ? flightNumber.trim().toUpperCase().replace(/\s+/g, '') : '';
    if (!cleanFlt) {
      return { code: '____', name: '' };
    }

    const validation = FlightNormalizationLookupService.validateFlightInput(cleanFlt);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      return { code: '____', name: '' };
    }

    // Canonical Reference Flights Database (Turn 9 Official Paging Placard Matrix & Network Benchmark)
    const DICT: Record<string, { code: string; name: string }> = {
      // Europe & UK
      'EK0001': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK001': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK1': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0002': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK002': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK2': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0003': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK003': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK3': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0005': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK005': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK5': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0007': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK007': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK7': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0009': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK009': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK9': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK0011': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK011': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK11': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK0015': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK015': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK15': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK0016': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK016': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK16': { code: 'LGW', name: 'LONDON GATWICK' },
      'EK0017': { code: 'MAN', name: 'MANCHESTER' },
      'EK017': { code: 'MAN', name: 'MANCHESTER' },
      'EK17': { code: 'MAN', name: 'MANCHESTER' },
      'EK0019': { code: 'MAN', name: 'MANCHESTER' },
      'EK019': { code: 'MAN', name: 'MANCHESTER' },
      'EK19': { code: 'MAN', name: 'MANCHESTER' },
      'EK0021': { code: 'MAN', name: 'MANCHESTER' },
      'EK021': { code: 'MAN', name: 'MANCHESTER' },
      'EK21': { code: 'MAN', name: 'MANCHESTER' },
      'EK0023': { code: 'EDI', name: 'EDINBURGH' },
      'EK023': { code: 'EDI', name: 'EDINBURGH' },
      'EK23': { code: 'EDI', name: 'EDINBURGH' },
      'EK0027': { code: 'GLA', name: 'GLASGOW' },
      'EK027': { code: 'GLA', name: 'GLASGOW' },
      'EK27': { code: 'GLA', name: 'GLASGOW' },
      'EK0029': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK029': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK29': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0031': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK031': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK31': { code: 'LHR', name: 'LONDON HEATHROW' },
      'EK0035': { code: 'NCL', name: 'NEWCASTLE' },
      'EK035': { code: 'NCL', name: 'NEWCASTLE' },
      'EK35': { code: 'NCL', name: 'NEWCASTLE' },
      'EK0037': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK037': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK37': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK0039': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK039': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK39': { code: 'BHX', name: 'BIRMINGHAM' },
      'EK0043': { code: 'FRA', name: 'FRANKFURT' },
      'EK043': { code: 'FRA', name: 'FRANKFURT' },
      'EK43': { code: 'FRA', name: 'FRANKFURT' },
      'EK0045': { code: 'FRA', name: 'FRANKFURT' },
      'EK045': { code: 'FRA', name: 'FRANKFURT' },
      'EK45': { code: 'FRA', name: 'FRANKFURT' },
      'EK0047': { code: 'FRA', name: 'FRANKFURT' },
      'EK047': { code: 'FRA', name: 'FRANKFURT' },
      'EK47': { code: 'FRA', name: 'FRANKFURT' },
      'EK0049': { code: 'MUC', name: 'MUNICH' },
      'EK049': { code: 'MUC', name: 'MUNICH' },
      'EK49': { code: 'MUC', name: 'MUNICH' },
      'EK0051': { code: 'MUC', name: 'MUNICH' },
      'EK051': { code: 'MUC', name: 'MUNICH' },
      'EK51': { code: 'MUC', name: 'MUNICH' },
      'EK0055': { code: 'DUS', name: 'DUSSELDORF' },
      'EK055': { code: 'DUS', name: 'DUSSELDORF' },
      'EK55': { code: 'DUS', name: 'DUSSELDORF' },
      'EK0057': { code: 'DUS', name: 'DUSSELDORF' },
      'EK057': { code: 'DUS', name: 'DUSSELDORF' },
      'EK57': { code: 'DUS', name: 'DUSSELDORF' },
      'EK0059': { code: 'HAM', name: 'HAMBURG' },
      'EK059': { code: 'HAM', name: 'HAMBURG' },
      'EK59': { code: 'HAM', name: 'HAMBURG' },
      'EK0061': { code: 'HAM', name: 'HAMBURG' },
      'EK061': { code: 'HAM', name: 'HAMBURG' },
      'EK61': { code: 'HAM', name: 'HAMBURG' },
      'EK0065': { code: 'STN', name: 'LONDON STANSTED' },
      'EK065': { code: 'STN', name: 'LONDON STANSTED' },
      'EK65': { code: 'STN', name: 'LONDON STANSTED' },
      'EK0067': { code: 'STN', name: 'LONDON STANSTED' },
      'EK067': { code: 'STN', name: 'LONDON STANSTED' },
      'EK67': { code: 'STN', name: 'LONDON STANSTED' },
      'EK0071': { code: 'CDG', name: 'PARIS' },
      'EK071': { code: 'CDG', name: 'PARIS' },
      'EK71': { code: 'CDG', name: 'PARIS' },
      'EK0072': { code: 'CDG', name: 'PARIS' },
      'EK072': { code: 'CDG', name: 'PARIS' },
      'EK72': { code: 'CDG', name: 'PARIS' },
      'EK0073': { code: 'CDG', name: 'PARIS' },
      'EK073': { code: 'CDG', name: 'PARIS' },
      'EK73': { code: 'CDG', name: 'PARIS' },
      'EK0075': { code: 'CDG', name: 'PARIS' },
      'EK075': { code: 'CDG', name: 'PARIS' },
      'EK75': { code: 'CDG', name: 'PARIS' },
      'EK0076': { code: 'CDG', name: 'PARIS' },
      'EK076': { code: 'CDG', name: 'PARIS' },
      'EK76': { code: 'CDG', name: 'PARIS' },
      'EK0077': { code: 'NCE', name: 'NICE' },
      'EK077': { code: 'NCE', name: 'NICE' },
      'EK77': { code: 'NCE', name: 'NICE' },
      'EK0081': { code: 'LYS', name: 'LYON' },
      'EK081': { code: 'LYS', name: 'LYON' },
      'EK81': { code: 'LYS', name: 'LYON' },
      'EK0083': { code: 'GVA', name: 'GENEVA' },
      'EK083': { code: 'GVA', name: 'GENEVA' },
      'EK83': { code: 'GVA', name: 'GENEVA' },
      'EK0085': { code: 'ZRH', name: 'ZURICH' },
      'EK085': { code: 'ZRH', name: 'ZURICH' },
      'EK85': { code: 'ZRH', name: 'ZURICH' },
      'EK0087': { code: 'ZRH', name: 'ZURICH' },
      'EK087': { code: 'ZRH', name: 'ZURICH' },
      'EK87': { code: 'ZRH', name: 'ZURICH' },
      'EK0089': { code: 'GVA', name: 'GENEVA' },
      'EK089': { code: 'GVA', name: 'GENEVA' },
      'EK89': { code: 'GVA', name: 'GENEVA' },
      'EK0091': { code: 'MXP', name: 'MILAN' },
      'EK091': { code: 'MXP', name: 'MILAN' },
      'EK91': { code: 'MXP', name: 'MILAN' },
      'EK0093': { code: 'BLQ', name: 'BOLOGNA' },
      'EK093': { code: 'BLQ', name: 'BOLOGNA' },
      'EK93': { code: 'BLQ', name: 'BOLOGNA' },
      'EK0095': { code: 'FCO', name: 'ROME' },
      'EK095': { code: 'FCO', name: 'ROME' },
      'EK95': { code: 'FCO', name: 'ROME' },
      'EK0097': { code: 'FCO', name: 'ROME' },
      'EK097': { code: 'FCO', name: 'ROME' },
      'EK97': { code: 'FCO', name: 'ROME' },
      'EK0101': { code: 'MXP', name: 'MILAN' },
      'EK101': { code: 'MXP', name: 'MILAN' },
      'EK0109': { code: 'LCA/MLA', name: 'LARNACA, MALTA' },
      'EK109': { code: 'LCA/MLA', name: 'LARNACA, MALTA' },
      'EK0111': { code: 'BUD', name: 'BUDAPEST' },
      'EK111': { code: 'BUD', name: 'BUDAPEST' },
      'EK0117': { code: 'IST', name: 'ISTANBUL' },
      'EK117': { code: 'IST', name: 'ISTANBUL' },
      'EK0121': { code: 'IST', name: 'ISTANBUL' },
      'EK121': { code: 'IST', name: 'ISTANBUL' },
      'EK0123': { code: 'IST', name: 'ISTANBUL' },
      'EK123': { code: 'IST', name: 'ISTANBUL' },
      'EK0125': { code: 'VIE', name: 'VIENNA' },
      'EK125': { code: 'VIE', name: 'VIENNA' },
      'EK0127': { code: 'VIE', name: 'VIENNA' },
      'EK127': { code: 'VIE', name: 'VIENNA' },
      'EK0129': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK129': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK0131': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK131': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK0133': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK133': { code: 'DME', name: 'MOSCOW DOMODEDOVO' },
      'EK0135': { code: 'VCE', name: 'VENICE' },
      'EK135': { code: 'VCE', name: 'VENICE' },
      'EK0139': { code: 'PRG', name: 'PRAGUE' },
      'EK139': { code: 'PRG', name: 'PRAGUE' },
      'EK0141': { code: 'MAD', name: 'MADRID' },
      'EK141': { code: 'MAD', name: 'MADRID' },
      'EK0143': { code: 'MAD', name: 'MADRID' },
      'EK143': { code: 'MAD', name: 'MADRID' },
      'EK0145': { code: 'AMS', name: 'AMSTERDAM' },
      'EK145': { code: 'AMS', name: 'AMSTERDAM' },
      'EK0147': { code: 'AMS', name: 'AMSTERDAM' },
      'EK147': { code: 'AMS', name: 'AMSTERDAM' },
      'EK0149': { code: 'AMS', name: 'AMSTERDAM' },
      'EK149': { code: 'AMS', name: 'AMSTERDAM' },
      'EK0151': { code: 'CPH', name: 'COPENHAGEN' },
      'EK151': { code: 'CPH', name: 'COPENHAGEN' },
      'EK0157': { code: 'ARN', name: 'STOCKHOLM' },
      'EK157': { code: 'ARN', name: 'STOCKHOLM' },
      'EK0159': { code: 'OSL', name: 'OSLO' },
      'EK159': { code: 'OSL', name: 'OSLO' },
      'EK0161': { code: 'DUB', name: 'DUBLIN' },
      'EK161': { code: 'DUB', name: 'DUBLIN' },
      'EK0163': { code: 'DUB', name: 'DUBLIN' },
      'EK163': { code: 'DUB', name: 'DUBLIN' },
      'EK0167': { code: 'HEL', name: 'HELSINKI' },
      'EK167': { code: 'HEL', name: 'HELSINKI' },
      'EK0168': { code: 'HEL', name: 'HELSINKI' },
      'EK168': { code: 'HEL', name: 'HELSINKI' },
      'EK0175': { code: 'LED', name: 'SAINT PETERSBURG' },
      'EK175': { code: 'LED', name: 'SAINT PETERSBURG' },
      'EK0179': { code: 'WAW', name: 'WARSAW' },
      'EK179': { code: 'WAW', name: 'WARSAW' },
      'EK0181': { code: 'BRU', name: 'BRUSSELS' },
      'EK181': { code: 'BRU', name: 'BRUSSELS' },
      'EK0183': { code: 'BRU', name: 'BRUSSELS' },
      'EK183': { code: 'BRU', name: 'BRUSSELS' },
      'EK0184': { code: 'MAD', name: 'MADRID' },
      'EK184': { code: 'MAD', name: 'MADRID' },
      'EK0185': { code: 'BCN', name: 'BARCELONA' },
      'EK185': { code: 'BCN', name: 'BARCELONA' },
      'EK0187': { code: 'BCN', name: 'BARCELONA' },
      'EK187': { code: 'BCN', name: 'BARCELONA' },
      'EK0191': { code: 'LIS', name: 'LISBON' },
      'EK191': { code: 'LIS', name: 'LISBON' },
      'EK0193': { code: 'LIS', name: 'LISBON' },
      'EK193': { code: 'LIS', name: 'LISBON' },

      // Americas
      'EK0201': { code: 'JFK', name: 'NEW YORK' },
      'EK201': { code: 'JFK', name: 'NEW YORK' },
      'EK0203': { code: 'JFK', name: 'NEW YORK' },
      'EK203': { code: 'JFK', name: 'NEW YORK' },
      'EK0205': { code: 'MXP/JFK', name: 'MILAN, NEW YORK' },
      'EK205': { code: 'MXP/JFK', name: 'MILAN, NEW YORK' },
      'EK0209': { code: 'ATH/EWR', name: 'ATHENS, NEWARK' },
      'EK209': { code: 'ATH/EWR', name: 'ATHENS, NEWARK' },
      'EK0211': { code: 'IAH', name: 'HOUSTON' },
      'EK211': { code: 'IAH', name: 'HOUSTON' },
      'EK0212': { code: 'IAH', name: 'HOUSTON' },
      'EK212': { code: 'IAH', name: 'HOUSTON' },
      'EK0213': { code: 'MIA/BOG', name: 'MIAMI, BOGOTA' },
      'EK213': { code: 'MIA/BOG', name: 'MIAMI, BOGOTA' },
      'EK0215': { code: 'LAX', name: 'LOS ANGELES' },
      'EK215': { code: 'LAX', name: 'LOS ANGELES' },
      'EK0219': { code: 'MCO', name: 'ORLANDO' },
      'EK219': { code: 'MCO', name: 'ORLANDO' },
      'EK0220': { code: 'MCO', name: 'ORLANDO' },
      'EK220': { code: 'MCO', name: 'ORLANDO' },
      'EK0221': { code: 'DFW', name: 'DALLAS' },
      'EK221': { code: 'DFW', name: 'DALLAS' },
      'EK0225': { code: 'SFO', name: 'SAN FRANCISCO' },
      'EK225': { code: 'SFO', name: 'SAN FRANCISCO' },
      'EK0229': { code: 'SEA', name: 'SEATTLE' },
      'EK229': { code: 'SEA', name: 'SEATTLE' },
      'EK0231': { code: 'IAD', name: 'WASHINGTON' },
      'EK231': { code: 'IAD', name: 'WASHINGTON' },
      'EK0235': { code: 'ORD', name: 'CHICAGO' },
      'EK235': { code: 'ORD', name: 'CHICAGO' },
      'EK0237': { code: 'BOS', name: 'BOSTON' },
      'EK237': { code: 'BOS', name: 'BOSTON' },
      'EK0241': { code: 'YYZ', name: 'TORONTO' },
      'EK241': { code: 'YYZ', name: 'TORONTO' },
      'EK0243': { code: 'YUL', name: 'MONTREAL' },
      'EK243': { code: 'YUL', name: 'MONTREAL' },
      'EK0247': { code: 'GIG/EZE', name: 'RIO, BUENOS AIRES' },
      'EK247': { code: 'GIG/EZE', name: 'RIO, BUENOS AIRES' },
      'EK0248': { code: 'GIG/EZE', name: 'RIO, BUENOS AIRES' },
      'EK248': { code: 'GIG/EZE', name: 'RIO, BUENOS AIRES' },
      'EK0255': { code: 'BCN/MEX', name: 'BARCELONA, MEXICO CITY' },
      'EK255': { code: 'BCN/MEX', name: 'BARCELONA, MEXICO CITY' },
      'EK0256': { code: 'GRU', name: 'SAO PAULO' },
      'EK256': { code: 'GRU', name: 'SAO PAULO' },
      'EK0261': { code: 'GRU', name: 'SAO PAULO' },
      'EK261': { code: 'GRU', name: 'SAO PAULO' },

      // Asia & Far East
      'EK0302': { code: 'PVG', name: 'SHANGHAI' },
      'EK302': { code: 'PVG', name: 'SHANGHAI' },
      'EK0304': { code: 'PVG', name: 'SHANGHAI' },
      'EK304': { code: 'PVG', name: 'SHANGHAI' },
      'EK0306': { code: 'PEK', name: 'BEIJING' },
      'EK306': { code: 'PEK', name: 'BEIJING' },
      'EK0308': { code: 'PEK', name: 'BEIJING' },
      'EK308': { code: 'PEK', name: 'BEIJING' },
      'EK0310': { code: 'HGH', name: 'HANGZHOU' },
      'EK310': { code: 'HGH', name: 'HANGZHOU' },
      'EK0311': { code: 'HGH', name: 'HANGZHOU' },
      'EK311': { code: 'HGH', name: 'HANGZHOU' },
      'EK0312': { code: 'HND', name: 'TOKYO HANEDA' },
      'EK312': { code: 'HND', name: 'TOKYO HANEDA' },
      'EK0314': { code: 'SIN', name: 'SINGAPORE' },
      'EK314': { code: 'SIN', name: 'SINGAPORE' },
      'EK0316': { code: 'KIX', name: 'OSAKA KANSAI' },
      'EK316': { code: 'KIX', name: 'OSAKA KANSAI' },
      'EK0318': { code: 'NRT', name: 'TOKYO NARITA' },
      'EK318': { code: 'NRT', name: 'TOKYO NARITA' },
      'EK0322': { code: 'ICN', name: 'SEOUL' },
      'EK322': { code: 'ICN', name: 'SEOUL' },
      'EK0328': { code: 'SZX', name: 'SHENZHEN' },
      'EK328': { code: 'SZX', name: 'SHENZHEN' },
      'EK0329': { code: 'SZX', name: 'SHENZHEN' },
      'EK329': { code: 'SZX', name: 'SHENZHEN' },
      'EK0332': { code: 'MNL', name: 'MANILA' },
      'EK332': { code: 'MNL', name: 'MANILA' },
      'EK0334': { code: 'MNL', name: 'MANILA' },
      'EK334': { code: 'MNL', name: 'MANILA' },
      'EK0336': { code: 'MNL', name: 'MANILA' },
      'EK336': { code: 'MNL', name: 'MANILA' },
      'EK0338': { code: 'CEB/CRK', name: 'CEBU, CLARK' },
      'EK338': { code: 'CEB/CRK', name: 'CEBU, CLARK' },
      'EK0342': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK342': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK0344': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK344': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK0346': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK346': { code: 'KUL', name: 'KUALA LUMPUR' },
      'EK0348': { code: 'SIN/PNH', name: 'SINGAPORE, PHNOM PENH' },
      'EK348': { code: 'SIN/PNH', name: 'SINGAPORE, PHNOM PENH' },
      'EK0352': { code: 'SIN', name: 'SINGAPORE' },
      'EK352': { code: 'SIN', name: 'SINGAPORE' },
      'EK0354': { code: 'SIN', name: 'SINGAPORE' },
      'EK354': { code: 'SIN', name: 'SINGAPORE' },
      // CGK Jakarta (Turn 9 official table: EK356 & EK358)
      'EK0356': { code: 'CGK', name: 'JAKARTA' },
      'EK356': { code: 'CGK', name: 'JAKARTA' },
      'EK0358': { code: 'CGK', name: 'JAKARTA' },
      'EK358': { code: 'CGK', name: 'JAKARTA' },
      'EK0362': { code: 'CAN', name: 'GUANGZHOU' },
      'EK362': { code: 'CAN', name: 'GUANGZHOU' },
      'EK0363': { code: 'CAN', name: 'GUANGZHOU' },
      'EK363': { code: 'CAN', name: 'GUANGZHOU' },
      'EK0366': { code: 'TPE', name: 'TAIPEI' },
      'EK366': { code: 'TPE', name: 'TAIPEI' },
      'EK0368': { code: 'DPS', name: 'BALI DENPASAR' },
      'EK368': { code: 'DPS', name: 'BALI DENPASAR' },
      'EK0370': { code: 'BKK/DAD/SAI', name: 'BANGKOK, DA NANG, SIEM REAP' },
      'EK370': { code: 'BKK/DAD/SAI', name: 'BANGKOK, DA NANG, SIEM REAP' },
      'EK0371': { code: 'BKK/DAD/SAI', name: 'BANGKOK, DA NANG, SIEM REAP' },
      'EK371': { code: 'BKK/DAD/SAI', name: 'BANGKOK, DA NANG, SIEM REAP' },
      'EK0372': { code: 'BKK', name: 'BANGKOK' },
      'EK372': { code: 'BKK', name: 'BANGKOK' },
      'EK0374': { code: 'BKK', name: 'BANGKOK' },
      'EK374': { code: 'BKK', name: 'BANGKOK' },
      'EK0376': { code: 'BKK', name: 'BANGKOK' },
      'EK376': { code: 'BKK', name: 'BANGKOK' },
      'EK0378': { code: 'HKT', name: 'PHUKET' },
      'EK378': { code: 'HKT', name: 'PHUKET' },
      'EK0380': { code: 'HKG', name: 'HONG KONG' },
      'EK380': { code: 'HKG', name: 'HONG KONG' },
      'EK0382': { code: 'HKG', name: 'HONG KONG' },
      'EK382': { code: 'HKG', name: 'HONG KONG' },
      'EK0384': { code: 'BKK/HKG', name: 'BANGKOK, HONG KONG' },
      'EK384': { code: 'BKK/HKG', name: 'BANGKOK, HONG KONG' },
      'EK0386': { code: 'TPE', name: 'TAIPEI' },
      'EK386': { code: 'TPE', name: 'TAIPEI' },
      'EK0392': { code: 'SGN', name: 'HO CHI MINH CITY' },
      'EK392': { code: 'SGN', name: 'HO CHI MINH CITY' },
      'EK0394': { code: 'HAN', name: 'HANOI' },
      'EK394': { code: 'HAN', name: 'HANOI' },
      'EK0396': { code: 'HKT', name: 'PHUKET' },
      'EK396': { code: 'HKT', name: 'PHUKET' },
      'EK0398': { code: 'DPS', name: 'BALI DENPASAR' },
      'EK398': { code: 'DPS', name: 'BALI DENPASAR' },
      'EK0399': { code: 'DPS', name: 'BALI DENPASAR' },
      'EK399': { code: 'DPS', name: 'BALI DENPASAR' },

      // Oceania
      'EK0404': { code: 'MEL', name: 'MELBOURNE' },
      'EK404': { code: 'MEL', name: 'MELBOURNE' },
      'EK0406': { code: 'MEL', name: 'MELBOURNE' },
      'EK406': { code: 'MEL', name: 'MELBOURNE' },
      'EK0408': { code: 'MEL', name: 'MELBOURNE' },
      'EK408': { code: 'MEL', name: 'MELBOURNE' },
      'EK0412': { code: 'SYD/CHC', name: 'SYDNEY, CHRISTCHURCH' },
      'EK412': { code: 'SYD/CHC', name: 'SYDNEY, CHRISTCHURCH' },
      'EK0414': { code: 'SYD/CHC', name: 'SYDNEY, CHRISTCHURCH' },
      'EK414': { code: 'SYD/CHC', name: 'SYDNEY, CHRISTCHURCH' },
      'EK0416': { code: 'SYD', name: 'SYDNEY' },
      'EK416': { code: 'SYD', name: 'SYDNEY' },
      'EK0420': { code: 'PER', name: 'PERTH' },
      'EK420': { code: 'PER', name: 'PERTH' },
      'EK0424': { code: 'PER', name: 'PERTH' },
      'EK424': { code: 'PER', name: 'PERTH' },
      'EK0430': { code: 'BNE', name: 'BRISBANE' },
      'EK430': { code: 'BNE', name: 'BRISBANE' },
      'EK0434': { code: 'BNE', name: 'BRISBANE' },
      'EK434': { code: 'BNE', name: 'BRISBANE' },
      'EK0440': { code: 'ADL', name: 'ADELAIDE' },
      'EK440': { code: 'ADL', name: 'ADELAIDE' },
      'EK0448': { code: 'AKL', name: 'AUCKLAND' },
      'EK448': { code: 'AKL', name: 'AUCKLAND' },

      // Indian Subcontinent & South Asia
      'EK0500': { code: 'BOM', name: 'MUMBAI' },
      'EK500': { code: 'BOM', name: 'MUMBAI' },
      'EK0502': { code: 'BOM', name: 'MUMBAI' },
      'EK502': { code: 'BOM', name: 'MUMBAI' },
      'EK0504': { code: 'BOM', name: 'MUMBAI' },
      'EK504': { code: 'BOM', name: 'MUMBAI' },
      'EK0506': { code: 'BOM', name: 'MUMBAI' },
      'EK506': { code: 'BOM', name: 'MUMBAI' },
      'EK0508': { code: 'BOM', name: 'MUMBAI' },
      'EK508': { code: 'BOM', name: 'MUMBAI' },
      'EK0510': { code: 'DEL', name: 'DELHI' },
      'EK510': { code: 'DEL', name: 'DELHI' },
      'EK0512': { code: 'DEL', name: 'DELHI' },
      'EK512': { code: 'DEL', name: 'DELHI' },
      'EK0514': { code: 'DEL', name: 'DELHI' },
      'EK514': { code: 'DEL', name: 'DELHI' },
      'EK0516': { code: 'DEL', name: 'DELHI' },
      'EK516': { code: 'DEL', name: 'DELHI' },
      'EK0522': { code: 'TRV', name: 'THIRUVANANTHAPURAM' },
      'EK522': { code: 'TRV', name: 'THIRUVANANTHAPURAM' },
      'EK0524': { code: 'HYD', name: 'HYDERABAD' },
      'EK524': { code: 'HYD', name: 'HYDERABAD' },
      'EK0526': { code: 'HYD', name: 'HYDERABAD' },
      'EK526': { code: 'HYD', name: 'HYDERABAD' },
      'EK0528': { code: 'HYD', name: 'HYDERABAD' },
      'EK528': { code: 'HYD', name: 'HYDERABAD' },
      'EK0530': { code: 'COK', name: 'KOCHI' },
      'EK530': { code: 'COK', name: 'KOCHI' },
      'EK0532': { code: 'COK', name: 'KOCHI' },
      'EK532': { code: 'COK', name: 'KOCHI' },
      'EK0538': { code: 'AMD', name: 'AHMEDABAD' },
      'EK538': { code: 'AMD', name: 'AHMEDABAD' },
      'EK0540': { code: 'AMD', name: 'AHMEDABAD' },
      'EK540': { code: 'AMD', name: 'AHMEDABAD' },
      'EK0542': { code: 'MAA', name: 'CHENNAI' },
      'EK542': { code: 'MAA', name: 'CHENNAI' },
      'EK0544': { code: 'MAA', name: 'CHENNAI' },
      'EK544': { code: 'MAA', name: 'CHENNAI' },
      'EK0546': { code: 'MAA', name: 'CHENNAI' },
      'EK546': { code: 'MAA', name: 'CHENNAI' },
      'EK0564': { code: 'BLR', name: 'BENGALURU' },
      'EK564': { code: 'BLR', name: 'BENGALURU' },
      'EK0566': { code: 'BLR', name: 'BENGALURU' },
      'EK566': { code: 'BLR', name: 'BENGALURU' },
      'EK0568': { code: 'BLR', name: 'BENGALURU' },
      'EK568': { code: 'BLR', name: 'BENGALURU' },
      'EK0570': { code: 'CCU', name: 'KOLKATA' },
      'EK570': { code: 'CCU', name: 'KOLKATA' },
      // DHAKA (DAC) - Authoritative operational rotation: EK582, EK584, EK585, EK586
      'EK0582': { code: 'DAC', name: 'DHAKA' },
      'EK582': { code: 'DAC', name: 'DHAKA' },
      'EK0584': { code: 'DAC', name: 'DHAKA' },
      'EK584': { code: 'DAC', name: 'DHAKA' },
      'EK0585': { code: 'DAC', name: 'DHAKA' },
      'EK585': { code: 'DAC', name: 'DHAKA' },
      'EK0586': { code: 'DAC', name: 'DHAKA' },
      'EK586': { code: 'DAC', name: 'DHAKA' },

      // Pakistan
      'EK0600': { code: 'KHI', name: 'KARACHI' },
      'EK600': { code: 'KHI', name: 'KARACHI' },
      'EK0601': { code: 'KHI', name: 'KARACHI' },
      'EK601': { code: 'KHI', name: 'KARACHI' },
      'EK0602': { code: 'KHI', name: 'KARACHI' },
      'EK602': { code: 'KHI', name: 'KARACHI' },
      'EK0603': { code: 'KHI', name: 'KARACHI' },
      'EK603': { code: 'KHI', name: 'KARACHI' },
      'EK0604': { code: 'KHI', name: 'KARACHI' },
      'EK604': { code: 'KHI', name: 'KARACHI' },
      'EK0605': { code: 'KHI', name: 'KARACHI' },
      'EK605': { code: 'KHI', name: 'KARACHI' },
      'EK0606': { code: 'KHI', name: 'KARACHI' },
      'EK606': { code: 'KHI', name: 'KARACHI' },
      'EK0607': { code: 'KHI', name: 'KARACHI' },
      'EK607': { code: 'KHI', name: 'KARACHI' },
      'EK0608': { code: 'KHI', name: 'KARACHI' },
      'EK608': { code: 'KHI', name: 'KARACHI' },
      'EK0609': { code: 'KHI', name: 'KARACHI' },
      'EK609': { code: 'KHI', name: 'KARACHI' },
      'EK0610': { code: 'ISB', name: 'ISLAMABAD' },
      'EK610': { code: 'ISB', name: 'ISLAMABAD' },
      'EK0612': { code: 'ISB', name: 'ISLAMABAD' },
      'EK612': { code: 'ISB', name: 'ISLAMABAD' },
      'EK0614': { code: 'ISB', name: 'ISLAMABAD' },
      'EK614': { code: 'ISB', name: 'ISLAMABAD' },
      'EK0618': { code: 'SKT', name: 'SIALKOT' },
      'EK618': { code: 'SKT', name: 'SIALKOT' },
      'EK0620': { code: 'SKT', name: 'SIALKOT' },
      'EK620': { code: 'SKT', name: 'SIALKOT' },
      'EK0622': { code: 'LHE', name: 'LAHORE' },
      'EK622': { code: 'LHE', name: 'LAHORE' },
      'EK0624': { code: 'LHE', name: 'LAHORE' },
      'EK624': { code: 'LHE', name: 'LAHORE' },
      'EK0636': { code: 'PEW', name: 'PESHAWAR' },
      'EK636': { code: 'PEW', name: 'PESHAWAR' },

      // Sri Lanka & Maldives
      'EK0648': { code: 'CMB', name: 'COLOMBO' },
      'EK648': { code: 'CMB', name: 'COLOMBO' },
      'EK0650': { code: 'CMB', name: 'COLOMBO' },
      'EK650': { code: 'CMB', name: 'COLOMBO' },
      'EK0652': { code: 'CMB/MLE', name: 'COLOMBO, MALE' },
      'EK652': { code: 'CMB/MLE', name: 'COLOMBO, MALE' },
      'EK0654': { code: 'CMB', name: 'COLOMBO' },
      'EK654': { code: 'CMB', name: 'COLOMBO' },
      'EK0656': { code: 'MLE', name: 'MALE' },
      'EK656': { code: 'MLE', name: 'MALE' },
      'EK0658': { code: 'MLE', name: 'MALE' },
      'EK658': { code: 'MLE', name: 'MALE' },
      'EK0660': { code: 'MLE', name: 'MALE' },
      'EK660': { code: 'MLE', name: 'MALE' },

      // Africa & Indian Ocean
      'EK0701': { code: 'MRU', name: 'MAURITIUS' },
      'EK701': { code: 'MRU', name: 'MAURITIUS' },
      'EK0703': { code: 'MRU', name: 'MAURITIUS' },
      'EK703': { code: 'MRU', name: 'MAURITIUS' },
      'EK0705': { code: 'SEZ', name: 'SEYCHELLES' },
      'EK705': { code: 'SEZ', name: 'SEYCHELLES' },
      'EK0707': { code: 'SEZ/TNR', name: 'SEYCHELLES, ANTANANARIVO' },
      'EK707': { code: 'SEZ/TNR', name: 'SEYCHELLES, ANTANANARIVO' },
      'EK0709': { code: 'MRU', name: 'MAURITIUS' },
      'EK709': { code: 'MRU', name: 'MAURITIUS' },
      'EK0713': { code: 'LUN/HRE', name: 'LUSAKA, HARARE' },
      'EK713': { code: 'LUN/HRE', name: 'LUSAKA, HARARE' },
      'EK0717': { code: 'NBO', name: 'NAIROBI' },
      'EK717': { code: 'NBO', name: 'NAIROBI' },
      'EK0718': { code: 'NBO', name: 'NAIROBI' },
      'EK718': { code: 'NBO', name: 'NAIROBI' },
      'EK0719': { code: 'NBO', name: 'NAIROBI' },
      'EK719': { code: 'NBO', name: 'NAIROBI' },
      'EK0721': { code: 'NBO', name: 'NAIROBI' },
      'EK721': { code: 'NBO', name: 'NAIROBI' },
      'EK0723': { code: 'ADD', name: 'ADDIS ABABA' },
      'EK723': { code: 'ADD', name: 'ADDIS ABABA' },
      'EK0725': { code: 'DAR', name: 'DAR ES SALAAM' },
      'EK725': { code: 'DAR', name: 'DAR ES SALAAM' },
      'EK0730': { code: 'EBB', name: 'ENTEBBE' },
      'EK730': { code: 'EBB', name: 'ENTEBBE' },
      'EK0747': { code: 'TUN', name: 'TUNIS' },
      'EK747': { code: 'TUN', name: 'TUNIS' },
      'EK0751': { code: 'CMN', name: 'CASABLANCA' },
      'EK751': { code: 'CMN', name: 'CASABLANCA' },
      'EK0757': { code: 'ALG', name: 'ALGIERS' },
      'EK757': { code: 'ALG', name: 'ALGIERS' },
      'EK0761': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK761': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK0763': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK763': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK0765': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK765': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK0767': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK767': { code: 'JNB', name: 'JOHANNESBURG' },
      'EK0770': { code: 'CPT', name: 'CAPE TOWN' },
      'EK770': { code: 'CPT', name: 'CAPE TOWN' },
      'EK0772': { code: 'CPT', name: 'CAPE TOWN' },
      'EK772': { code: 'CPT', name: 'CAPE TOWN' },
      'EK0775': { code: 'DUR', name: 'DURBAN' },
      'EK775': { code: 'DUR', name: 'DURBAN' },
      'EK0783': { code: 'LOS', name: 'LAGOS' },
      'EK783': { code: 'LOS', name: 'LAGOS' },
      'EK0787': { code: 'ACC/ABJ', name: 'ACCRA, ABIDJAN' },
      'EK787': { code: 'ACC/ABJ', name: 'ACCRA, ABIDJAN' },
      'EK0793': { code: 'LAD', name: 'LUANDA' },
      'EK793': { code: 'LAD', name: 'LUANDA' },
      'EK0797': { code: 'CKY/DSS', name: 'CONAKRY, DAKAR' },
      'EK797': { code: 'CKY/DSS', name: 'CONAKRY, DAKAR' },

      // Middle East & GCC
      'EK0801': { code: 'JED', name: 'JEDDAH' },
      'EK801': { code: 'JED', name: 'JEDDAH' },
      'EK0803': { code: 'JED', name: 'JEDDAH' },
      'EK803': { code: 'JED', name: 'JEDDAH' },
      'EK0805': { code: 'JED', name: 'JEDDAH' },
      'EK805': { code: 'JED', name: 'JEDDAH' },
      'EK0807': { code: 'MED', name: 'MEDINA' },
      'EK807': { code: 'MED', name: 'MEDINA' },
      'EK0809': { code: 'MED', name: 'MEDINA' },
      'EK809': { code: 'MED', name: 'MEDINA' },
      'EK0813': { code: 'RUH', name: 'RIYADH' },
      'EK813': { code: 'RUH', name: 'RIYADH' },
      'EK0815': { code: 'RUH', name: 'RIYADH' },
      'EK815': { code: 'RUH', name: 'RIYADH' },
      'EK0817': { code: 'RUH', name: 'RIYADH' },
      'EK817': { code: 'RUH', name: 'RIYADH' },
      'EK0819': { code: 'RUH', name: 'RIYADH' },
      'EK819': { code: 'RUH', name: 'RIYADH' },
      'EK0821': { code: 'DMM', name: 'DAMMAM' },
      'EK821': { code: 'DMM', name: 'DAMMAM' },
      'EK0823': { code: 'DMM', name: 'DAMMAM' },
      'EK823': { code: 'DMM', name: 'DAMMAM' },
      'EK0825': { code: 'DMM', name: 'DAMMAM' },
      'EK825': { code: 'DMM', name: 'DAMMAM' },
      'EK0827': { code: 'DMM', name: 'DAMMAM' },
      'EK827': { code: 'DMM', name: 'DAMMAM' },
      'EK0833': { code: 'BAH', name: 'BAHRAIN' },
      'EK833': { code: 'BAH', name: 'BAHRAIN' },
      'EK0835': { code: 'BAH', name: 'BAHRAIN' },
      'EK835': { code: 'BAH', name: 'BAHRAIN' },
      'EK0837': { code: 'BAH', name: 'BAHRAIN' },
      'EK837': { code: 'BAH', name: 'BAHRAIN' },
      'EK0839': { code: 'BAH', name: 'BAHRAIN' },
      'EK839': { code: 'BAH', name: 'BAHRAIN' },
      'EK0853': { code: 'KWI', name: 'KUWAIT' },
      'EK853': { code: 'KWI', name: 'KUWAIT' },
      'EK0855': { code: 'KWI', name: 'KUWAIT' },
      'EK855': { code: 'KWI', name: 'KUWAIT' },
      'EK0857': { code: 'KWI', name: 'KUWAIT' },
      'EK857': { code: 'KWI', name: 'KUWAIT' },
      'EK0859': { code: 'KWI', name: 'KUWAIT' },
      'EK859': { code: 'KWI', name: 'KUWAIT' },
      'EK0866': { code: 'MCT', name: 'MUSCAT' },
      'EK866': { code: 'MCT', name: 'MUSCAT' },
      'EK0871': { code: 'KWI', name: 'KUWAIT' },
      'EK871': { code: 'KWI', name: 'KUWAIT' },
      'EK0903': { code: 'AMM', name: 'AMMAN' },
      'EK903': { code: 'AMM', name: 'AMMAN' },
      'EK0905': { code: 'AMM', name: 'AMMAN' },
      'EK905': { code: 'AMM', name: 'AMMAN' },
      'EK0921': { code: 'CAI', name: 'CAIRO' },
      'EK921': { code: 'CAI', name: 'CAIRO' },
      'EK0923': { code: 'CAI', name: 'CAIRO' },
      'EK923': { code: 'CAI', name: 'CAIRO' },
      'EK0925': { code: 'CAI', name: 'CAIRO' },
      'EK925': { code: 'CAI', name: 'CAIRO' },
      'EK0927': { code: 'CAI', name: 'CAIRO' },
      'EK927': { code: 'CAI', name: 'CAIRO' },
      'EK0928': { code: 'CAI', name: 'CAIRO' },
      'EK928': { code: 'CAI', name: 'CAIRO' },
      'EK0943': { code: 'BGW', name: 'BAGHDAD' },
      'EK943': { code: 'BGW', name: 'BAGHDAD' },
      'EK0947': { code: 'BSR', name: 'BASRA' },
      'EK947': { code: 'BSR', name: 'BASRA' },
      'EK0953': { code: 'BEY', name: 'BEIRUT' },
      'EK953': { code: 'BEY', name: 'BEIRUT' },
      'EK0957': { code: 'BEY', name: 'BEIRUT' },
      'EK957': { code: 'BEY', name: 'BEIRUT' },
      'EK0971': { code: 'IKA', name: 'TEHRAN' },
      'EK971': { code: 'IKA', name: 'TEHRAN' },
      'EK0977': { code: 'IKA', name: 'TEHRAN' },
      'EK977': { code: 'IKA', name: 'TEHRAN' },
      'EK0979': { code: 'IKA', name: 'TEHRAN' },
      'EK979': { code: 'IKA', name: 'TEHRAN' },

      // Flydubai Key Network
      'FZ0501': { code: 'KHI', name: 'KARACHI' },
      'FZ501': { code: 'KHI', name: 'KARACHI' },
      'FZ0717': { code: 'SJJ', name: 'SARAJEVO' },
      'FZ717': { code: 'SJJ', name: 'SARAJEVO' },
      'FZ0001': { code: 'DOH', name: 'DOHA' },
      'FZ001': { code: 'DOH', name: 'DOHA' },
      'FZ0055': { code: 'KWI', name: 'KUWAIT' },
      'FZ055': { code: 'KWI', name: 'KUWAIT' },
      'FZ0101': { code: 'BAH', name: 'BAHRAIN' },
      'FZ101': { code: 'BAH', name: 'BAHRAIN' },
      'FZ0725': { code: 'TBS', name: 'TBILISI' },
      'FZ725': { code: 'TBS', name: 'TBILISI' },
      'FZ0789': { code: 'EVN', name: 'YEREVAN' },
      'FZ789': { code: 'EVN', name: 'YEREVAN' },
      'FZ0803': { code: 'RUH', name: 'RIYADH' },
      'FZ803': { code: 'RUH', name: 'RIYADH' },
      'FZ0143': { code: 'IST', name: 'ISTANBUL' },
      'FZ143': { code: 'IST', name: 'ISTANBUL' },
      'FZ0451': { code: 'CMB', name: 'COLOMBO' },
      'FZ451': { code: 'CMB', name: 'COLOMBO' },
    };

    if (DICT[validation.canonicalFlightKey]) {
      return DICT[validation.canonicalFlightKey];
    }
    if (DICT[validation.normalizedInput]) {
      return DICT[validation.normalizedInput];
    }

    return { code: '____', name: '' };
  }

  /**
   * Authoritative Canonical Reference Map for direct validation and accuracy auditing.
   */
  public static get CANONICAL_FLIGHT_DESTINATIONS(): Record<string, { code: string; name: string }> {
    return {
      EK600: { code: 'KHI', name: 'KARACHI' },
      EK585: { code: 'DAC', name: 'DHAKA' },
      EK584: { code: 'DAC', name: 'DHAKA' },
      EK582: { code: 'DAC', name: 'DHAKA' },
      EK586: { code: 'DAC', name: 'DHAKA' },
      EK302: { code: 'PVG', name: 'SHANGHAI' },
      EK414: { code: 'SYD', name: 'SYDNEY' },
      EK538: { code: 'AMD', name: 'AHMEDABAD' },
      EK717: { code: 'NBO', name: 'NAIROBI' },
      EK504: { code: 'BOM', name: 'MUMBAI' },
      EK72: { code: 'CDG', name: 'PARIS' },
      EK903: { code: 'AMM', name: 'AMMAN' },
      EK624: { code: 'LHE', name: 'LAHORE' },
      EK356: { code: 'CGK', name: 'JAKARTA' },
      EK358: { code: 'CGK', name: 'JAKARTA' },
      EK318: { code: 'NRT', name: 'TOKYO' },
      EK316: { code: 'KIX', name: 'OSAKA' },
      EK384: { code: 'BKK', name: 'BANGKOK' },
      EK612: { code: 'ISB', name: 'ISLAMABAD' },
      EK145: { code: 'AMS', name: 'AMSTERDAM' },
      EK354: { code: 'SIN', name: 'SINGAPORE' },
      EK306: { code: 'PEK', name: 'BEIJING' },
      EK382: { code: 'HKG', name: 'HONG KONG' },
      EK526: { code: 'HYD', name: 'HYDERABAD' },
      EK394: { code: 'HAN', name: 'HANOI' },
      EK332: { code: 'MNL', name: 'MANILA' },
      EK346: { code: 'KUL', name: 'KUALA LUMPUR' },
      EK366: { code: 'TPE', name: 'TAIPEI' },
      EK376: { code: 'BKK', name: 'BANGKOK' },
      EK772: { code: 'CPT', name: 'CAPE TOWN' },
      EK767: { code: 'JNB', name: 'JOHANNESBURG' },
      EK184: { code: 'MAD', name: 'MADRID' },
      EK256: { code: 'GRU', name: 'SAO PAULO' },
      EK1: { code: 'LHR', name: 'LONDON HEATHROW' },
      EK3: { code: 'LHR', name: 'LONDON HEATHROW' },
      EK11: { code: 'LGW', name: 'LONDON GATWICK' },
      EK201: { code: 'JFK', name: 'NEW YORK' },
      EK801: { code: 'JED', name: 'JEDDAH' },
      EK813: { code: 'RUH', name: 'RIYADH' },
      EK835: { code: 'BAH', name: 'BAHRAIN' },
      EK859: { code: 'KWI', name: 'KUWAIT' },
      EK866: { code: 'MCT', name: 'MUSCAT' },
      EK652: { code: 'CMB/MLE', name: 'COLOMBO, MALE' },
      EK0652: { code: 'CMB/MLE', name: 'COLOMBO, MALE' },
      FZ501: { code: 'KHI', name: 'KARACHI' },
      FZ717: { code: 'SJJ', name: 'SARAJEVO' },
      // Canonical zero-padded 4-digit keys
      EK0001: { code: 'LHR', name: 'LONDON HEATHROW' },
      EK0003: { code: 'LHR', name: 'LONDON HEATHROW' },
      EK0011: { code: 'LGW', name: 'LONDON GATWICK' },
      EK0072: { code: 'CDG', name: 'PARIS' },
      EK0145: { code: 'AMS', name: 'AMSTERDAM' },
      EK0184: { code: 'MAD', name: 'MADRID' },
      EK0201: { code: 'JFK', name: 'NEW YORK' },
      EK0256: { code: 'GRU', name: 'SAO PAULO' },
      EK0302: { code: 'PVG', name: 'SHANGHAI' },
      EK0306: { code: 'PEK', name: 'BEIJING' },
      EK0316: { code: 'KIX', name: 'OSAKA' },
      EK0318: { code: 'NRT', name: 'TOKYO' },
      EK0332: { code: 'MNL', name: 'MANILA' },
      EK0346: { code: 'KUL', name: 'KUALA LUMPUR' },
      EK0354: { code: 'SIN', name: 'SINGAPORE' },
      EK0356: { code: 'CGK', name: 'JAKARTA' },
      EK0358: { code: 'CGK', name: 'JAKARTA' },
      EK0366: { code: 'TPE', name: 'TAIPEI' },
      EK0376: { code: 'BKK', name: 'BANGKOK' },
      EK0382: { code: 'HKG', name: 'HONG KONG' },
      EK0384: { code: 'BKK', name: 'BANGKOK' },
      EK0394: { code: 'HAN', name: 'HANOI' },
      EK0414: { code: 'SYD', name: 'SYDNEY' },
      EK0504: { code: 'BOM', name: 'MUMBAI' },
      EK0526: { code: 'HYD', name: 'HYDERABAD' },
      EK0538: { code: 'AMD', name: 'AHMEDABAD' },
      EK0582: { code: 'DAC', name: 'DHAKA' },
      EK0584: { code: 'DAC', name: 'DHAKA' },
      EK0585: { code: 'DAC', name: 'DHAKA' },
      EK0586: { code: 'DAC', name: 'DHAKA' },
      EK0600: { code: 'KHI', name: 'KARACHI' },
      EK0612: { code: 'ISB', name: 'ISLAMABAD' },
      EK0624: { code: 'LHE', name: 'LAHORE' },
      EK0717: { code: 'NBO', name: 'NAIROBI' },
      EK0767: { code: 'JNB', name: 'JOHANNESBURG' },
      EK0772: { code: 'CPT', name: 'CAPE TOWN' },
      EK0801: { code: 'JED', name: 'JEDDAH' },
      EK0813: { code: 'RUH', name: 'RIYADH' },
      EK0835: { code: 'BAH', name: 'BAHRAIN' },
      EK0859: { code: 'KWI', name: 'KUWAIT' },
      EK0866: { code: 'MCT', name: 'MUSCAT' },
      EK0903: { code: 'AMM', name: 'AMMAN' },
      FZ0501: { code: 'KHI', name: 'KARACHI' },
      FZ0717: { code: 'SJJ', name: 'SARAJEVO' },
    };
  }

  public static getCanonicalDestination(flightQuery: string): { code: string; name: string } | null {
    if (!flightQuery) return null;

    const validation = FlightNormalizationLookupService.validateFlightInput(flightQuery);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) return null;

    // Prioritize centralized managed routing overrides / seasonal / manual control settings
    const managed = FlightRoutingService.resolveManagedRoutingOnly(validation.canonicalFlightKey);
    if (managed && !managed.hasConflict && managed.canonicalRouting && managed.canonicalRouting !== '____') {
      return {
        code: managed.canonicalRouting,
        name: managed.fullDestination,
      };
    }

    const canonical = this.CANONICAL_FLIGHT_DESTINATIONS;
    if (canonical[validation.canonicalFlightKey]) return canonical[validation.canonicalFlightKey];
    if (canonical[validation.normalizedInput]) return canonical[validation.normalizedInput];

    const staticHit = this.getStaticFlightReference(validation.canonicalFlightKey);
    if (staticHit && staticHit.code && staticHit.code !== '____') {
      return staticHit;
    }

    return null;
  }

  /**
   * EXACT MATCHING RULE
   * Enforces strict, zero-fuzzy, zero-partial flight number matching.
   * Eliminates 585 matching EK1585 or EK5850.
   */
  public static isExactFlightMatch(
    f: DxbRawFlight,
    targetAirline: string,
    targetFlightNumber: string,
    targetNumVal?: number
  ): boolean {
    if (!f || !f.flightNumber) return false;

    const fAirline = (f.airlineCode_iata || '').trim().toUpperCase();
    const rawFlightStr = f.flightNumber.trim().toUpperCase().replace(/\s+/g, '');
    const prefixMatch = rawFlightStr.match(/^([A-Z]{2,3})/);
    const detectedFlightAirline = prefixMatch ? prefixMatch[1] : fAirline;

    // Strict airline code match: never crosses carriers (EK vs FZ vs BA)
    if (detectedFlightAirline && detectedFlightAirline !== targetAirline) {
      return false;
    }
    if (!detectedFlightAirline && fAirline && fAirline !== targetAirline) {
      return false;
    }

    const cleanTargetFlt = targetFlightNumber.replace(/^[A-Z]{2,3}/i, '').replace(/\s+/g, '');
    const targetDigits = cleanTargetFlt.replace(/\D/g, '');
    const targetSuffix = cleanTargetFlt.replace(/^\d+/, '');
    const targetVal = targetNumVal !== undefined ? targetNumVal : parseInt(targetDigits, 10);

    const cleanCandFlt = rawFlightStr.replace(/^[A-Z]{2,3}/i, '').replace(/Z$/i, '').trim();
    const candDigits = cleanCandFlt.replace(/\D/g, '');
    const candSuffix = cleanCandFlt.replace(/^\d+/, '');

    if (!candDigits || !targetDigits) return false;

    const candVal = parseInt(candDigits, 10);

    // EXACT numerical match (prevents 585 matching 1585, 5850, 58)
    if (candVal !== targetVal) {
      return false;
    }

    // Exact string digits match without leading zeroes
    if (candDigits.replace(/^0+/, '') !== targetDigits.replace(/^0+/, '')) {
      return false;
    }

    // Suffix match (e.g. 585A != 585)
    if (candSuffix !== targetSuffix) {
      return false;
    }

    return true;
  }

  public static extractFlightLookupResult(
    matchedFlight: DxbRawFlight,
    airlineCode: string,
    rawNumber: string,
    source: FlightLookupResult['source']
  ): FlightLookupResult | null {
    const isArrival = matchedFlight.arrivalDepartureFlag === 'A' || matchedFlight.aviation === 'arrival';

    let rawCode = isArrival
      ? (matchedFlight.origin_iata || matchedFlight.destination_iata || '').toUpperCase()
      : (matchedFlight.destination_iata || matchedFlight.origin_iata || '').toUpperCase();

    if (rawCode === 'DXB' || rawCode === 'DWC') {
      const altCode = ((isArrival ? matchedFlight.destination_iata : matchedFlight.origin_iata) || '').toUpperCase();
      if (altCode && altCode !== 'DXB' && altCode !== 'DWC') {
        rawCode = altCode;
      } else {
        const nonDxb = [matchedFlight.origin_iata, matchedFlight.destination_iata]
          .map((c) => (c || '').toUpperCase().trim())
          .find((c) => c && c !== 'DXB' && c !== 'DWC');
        rawCode = nonDxb || '';
      }
    }

    let destCode = (rawCode === 'DXB' || rawCode === 'DWC') ? '' : rawCode;
    let fullDest = '';

    if (destCode) {
      const lookupName = DestinationLookupService.lookup(destCode);
      if (
        lookupName &&
        lookupName !== 'Destination Not Available' &&
        lookupName !== 'DUBAI INTERNATIONAL' &&
        lookupName !== 'DUBAI' &&
        lookupName !== 'DUBAI, AL MAKTOUM'
      ) {
        fullDest = lookupName;
      }
    }

    if (!fullDest) {
      const rawName = isArrival
        ? (matchedFlight.originName || matchedFlight.destinationName || '')
        : (matchedFlight.destinationName || matchedFlight.originName || '');
      const cleanName = rawName.split(',')[0].trim().toUpperCase();
      if (
        cleanName &&
        cleanName !== 'DUBAI INTERNATIONAL' &&
        cleanName !== 'DUBAI' &&
        cleanName !== 'DUBAI, AL MAKTOUM'
      ) {
        fullDest = cleanName;
      }
    }

    if (destCode === 'DXB' || fullDest === 'DUBAI INTERNATIONAL' || fullDest === 'DUBAI') {
      destCode = '';
      fullDest = '';
    }

    const targetFullNum = `${airlineCode}${rawNumber}`;
    let hasConflict = false;
    let conflictMessage: string | undefined;
    let routingSource: string | undefined;
    let diagnosticsWarning: string | undefined;

    if (!isArrival) {
      const centralized = FlightRoutingService.resolveRouting(
        targetFullNum,
        undefined,
        destCode || rawCode || undefined
      );
      routingSource = centralized.source;
      diagnosticsWarning = centralized.diagnosticsWarning;

      if (centralized.hasConflict) {
        hasConflict = true;
        conflictMessage = centralized.conflictMessage || 'Routing Configuration Conflict';
        destCode = 'CONFLICT';
        fullDest = conflictMessage;
      } else if (centralized.canonicalRouting && centralized.canonicalRouting !== '____') {
        destCode = centralized.canonicalRouting;
        if (centralized.fullDestination && centralized.fullDestination !== 'Destination Not Available') {
          fullDest = centralized.fullDestination;
        }
      }
    }

    if (!destCode && !fullDest) return null;

    // Authoritative operational timestamp: ATD/ATOT -> ETD -> STD (departures).
    const rawTime = isArrival
      ? (matchedFlight.actualOnBlockTime || matchedFlight.actualLandingTime || matchedFlight.estimatedOnBlockTime || matchedFlight.scheduledOnblockTime || '')
      : (matchedFlight.actualOffBlockTime || matchedFlight.actualTakeOffTime || matchedFlight.estimatedOffBlockTime || matchedFlight.scheduledoffblockTime || '');

    const { feedUtc, feedDxb } = parseFeedTimestampToDxb(rawTime);
    const masterDetails = resolveMasterFlightOperationalDetails(matchedFlight);

    // ETD when valid/applicable, otherwise STD (never the actual time for the ETD label).
    const etdSource = matchedFlight.estimatedOffBlockTime || matchedFlight.scheduledoffblockTime || rawTime;
    let etd = '';
    if (etdSource) {
      const match = etdSource.match(/T(\d{2}:\d{2})/);
      if (match) etd = match[1];
    }

    return {
      recordId: masterDetails.recordId,
      airlineCode,
      flightNumber: rawNumber,
      fullFlightNumber: targetFullNum,
      destinationCode: destCode || '____',
      fullDestination: fullDest,
      gate: masterDetails.gate,
      etd,
      stand: masterDetails.stand,
      mappedGate: masterDetails.mappedGate,
      mappedStand: masterDetails.mappedStand,
      flightStatus: masterDetails.status,
      countdownText: masterDetails.countdownText,
      feedUtcTimestamp: feedUtc,
      feedDxbTimestamp: feedDxb,
      foundInLiveFlights: true,
      source,
      timestamp: feedDxb,
      status: hasConflict ? 'ERROR' : 'SUCCESS',
      rawFlight: matchedFlight,
      arrivalDepartureFlag: matchedFlight.arrivalDepartureFlag || (matchedFlight.aviation === 'departure' ? 'D' : 'A'),
      hasConflict,
      conflictMessage,
      routingSource,
      diagnosticsWarning,
    };
  }

  // ============================================================================
  // FLIGHT LOOKUP ACCURACY LOGGING ENGINE
  // ============================================================================
  private static LOOKUP_LOGS_KEY = 'dxb_ops_flight_lookup_logs_v1';
  private static LOOKUP_ERRORS_KEY = 'dxb_ops_flight_lookup_errors_v1';

  public static getLookupLogs(): FlightLookupLogEntry[] {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(this.LOOKUP_LOGS_KEY);
        if (stored) return JSON.parse(stored);
      }
    } catch {}
    return [];
  }

  public static getLookupErrors(): FlightLookupLogEntry[] {
    return this.getLookupLogs().filter((l) => l.status === 'ERROR' || l.flag === 'Lookup Error');
  }

  public static getLookupErrorDetails(): FlightLookupErrorDetail[] {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(this.LOOKUP_ERRORS_KEY);
        if (stored) return JSON.parse(stored);
      }
    } catch {}
    return [];
  }

  public static clearLookupLogs(): void {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(this.LOOKUP_LOGS_KEY);
        localStorage.removeItem(this.LOOKUP_ERRORS_KEY);
      }
    } catch {}
  }

  public static logLookup(result: FlightLookupResult, inputEntered?: string, currentUser = 'Abdullali56@gmail.com'): void {
    try {
      const canonical = this.getCanonicalDestination(result.fullFlightNumber);
      const expectedDest = canonical ? canonical.code : undefined;
      const expectedGate = canonical && (canonical as any).gate ? (canonical as any).gate : '—';
      const isError = Boolean(
        expectedDest &&
        result.destinationCode &&
        expectedDest !== '____' &&
        result.destinationCode !== '____' &&
        expectedDest !== result.destinationCode &&
        !result.destinationCode.split(/[\/\/\-,\/]+/).includes(expectedDest)
      );

      const entry: FlightLookupLogEntry = {
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        flightEntered: inputEntered || result.fullFlightNumber,
        destinationReturned: result.destinationCode,
        fullDestination: result.fullDestination,
        expectedDestination: expectedDest,
        dataSource: result.source,
        lookupTime: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
        timestamp: Date.now(),
        status: isError ? 'ERROR' : 'SUCCESS',
        flag: isError ? 'Lookup Error' : 'Normal',
        errorDetails: isError ? `Expected ${expectedDest} but returned ${result.destinationCode}` : undefined,
      };

      if (isError) {
        result.status = 'ERROR';
        result.expectedDestination = expectedDest;

        // Structured automatic lookup error log
        const errorDetail: FlightLookupErrorDetail = {
          id: `ERR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          user: currentUser,
          flightNumber: result.fullFlightNumber,
          expectedGate: expectedGate,
          returnedGate: result.gate || 'Unassigned',
          expectedDestination: expectedDest || '—',
          returnedDestination: result.destinationCode,
          sourceDataset: result.source,
          timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
          errorType: 'DESTINATION_MISMATCH',
        };

        const currentErrors = this.getLookupErrorDetails();
        const updatedErrors = [errorDetail, ...currentErrors.slice(0, 99)];
        if (typeof window !== 'undefined') {
          localStorage.setItem(this.LOOKUP_ERRORS_KEY, JSON.stringify(updatedErrors));
        }
      }

      const currentLogs = this.getLookupLogs();
      const updated = [entry, ...currentLogs.slice(0, 99)];
      if (typeof window !== 'undefined') {
        localStorage.setItem(this.LOOKUP_LOGS_KEY, JSON.stringify(updated));
      }
    } catch {}
  }

  /**
   * MASTER OPERATIONAL RECORD SELECTOR:
   * Selects the single Master Operational Record currently visible in Departures Live Feed.
   * - Eliminates proximity ranking, distance in minutes, operational shift priority, and closest timestamp logic.
   * - Prioritizes visible Departures Live Feed record, then Master Operational Statuses
   *   (Departs in xxm, Final Call, Boarding, Gate Open).
   */
  public static getMasterDepartureFlight(
    candidates: DxbRawFlight[],
    airlineCode: string,
    rawNumber: string,
    _targetNumVal?: number
  ): DxbRawFlight | null {
    return selectMasterDepartureRecord(
      candidates,
      `${airlineCode}${rawNumber}`,
      getDisplayedDepartureFlights(),
      airlineCode
    );
  }

  /**
   * 4-TIER FLIGHT LOOKUP PRIORITY ENGINE
   * 1. Displayed Departures Live Feed / Passed Live Flights (Master Operational Record)
   * 2. Global Live Feed (Master Operational Record)
   * 3. Live Flight Cache (Master Operational Record)
   * 4. Historical Cache / Canonical Reference Dictionary & Custom Accumulator Store (Last priority)
   */
  public static lookupFlightDetails(
    flightNumberInput: string,
    liveFlights?: DxbRawFlight[],
    defaultAirline = 'EK'
  ): FlightLookupResult | null {
    if (!flightNumberInput || typeof flightNumberInput !== 'string') return null;

    const validation = FlightNormalizationLookupService.validateFlightInput(flightNumberInput);
    if (validation.status !== 'valid' || !validation.canonicalFlightKey) {
      return null;
    }

    const airlineCode = validation.airlineCode!;
    const rawNumber = validation.numericPart!;
    const targetFullNum = validation.canonicalFlightKey;
    const displayedDepartures = getDisplayedDepartureFlights();

    // An explicitly empty live feed means no authoritative source is available;
    // do not fall back to fabricated/static schedules.
    if (Array.isArray(liveFlights) && liveFlights.length === 0) {
      return null;
    }

    // --------------------------------------------------------------------------
    // PRIORITY 1: PASSED LIVE FLIGHTS (Synced with Displayed Departures Live Feed)
    // --------------------------------------------------------------------------
    if (liveFlights && liveFlights.length > 0) {
      const masterFlight = selectMasterDepartureRecord(
        liveFlights,
        targetFullNum,
        displayedDepartures,
        airlineCode
      );

      if (masterFlight) {
        const result = DestinationLookupService.extractFlightLookupResult(
          masterFlight,
          airlineCode,
          rawNumber,
          'Live Feed'
        );
        if (result && result.destinationCode && result.destinationCode !== '____') {
          DestinationLookupService.logLookup(result, flightNumberInput);
          return result;
        }
      }
    }

    // --------------------------------------------------------------------------
    // PRIORITY 2: GLOBAL ACTIVE DEPARTURES FEED (Master Operational Record)
    // --------------------------------------------------------------------------
    const allLiveFlights = getGlobalLiveFlights();
    if (allLiveFlights && allLiveFlights.length > 0) {
      const masterFlight = selectMasterDepartureRecord(
        allLiveFlights,
        targetFullNum,
        displayedDepartures,
        airlineCode
      );

      if (masterFlight) {
        const result = DestinationLookupService.extractFlightLookupResult(
          masterFlight,
          airlineCode,
          rawNumber,
          'Live Feed'
        );
        if (result && result.destinationCode && result.destinationCode !== '____') {
          DestinationLookupService.logLookup(result, flightNumberInput);
          return result;
        }
      }
    }

    // --------------------------------------------------------------------------
    // PRIORITY 3: LIVE FLIGHT CACHE (Cached AODB snapshot)
    // --------------------------------------------------------------------------
    const cacheSnapshot = flightFeedCache.getSnapshot();
    if (cacheSnapshot && cacheSnapshot.length > 0) {
      const masterFlight = selectMasterDepartureRecord(
        cacheSnapshot,
        targetFullNum,
        displayedDepartures,
        airlineCode
      );

      if (masterFlight) {
        const result = DestinationLookupService.extractFlightLookupResult(
          masterFlight,
          airlineCode,
          rawNumber,
          'Live Feed'
        );
        if (result && result.destinationCode && result.destinationCode !== '____') {
          DestinationLookupService.logLookup(result, flightNumberInput);
          return result;
        }
      }
    }

    // --------------------------------------------------------------------------
    // PRIORITY 4: CENTRALIZED FLIGHT ROUTING MANAGER (Overrides / Seasonal / Manual)
    // Always supersedes Custom Accumulator Store & Static Dictionary
    // --------------------------------------------------------------------------
    const managedRouting = FlightRoutingService.resolveManagedRoutingOnly(targetFullNum);
    if (managedRouting) {
      if (managedRouting.hasConflict) {
        return {
          airlineCode,
          flightNumber: rawNumber,
          fullFlightNumber: targetFullNum,
          destinationCode: 'CONFLICT',
          fullDestination: managedRouting.conflictMessage || 'Routing Configuration Conflict',
          foundInLiveFlights: false,
          source: 'Flight Routing Manager',
          routingSource: managedRouting.source,
          hasConflict: true,
          conflictMessage: managedRouting.conflictMessage,
          timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
          status: 'ERROR',
        };
      }
      if (managedRouting.canonicalRouting && managedRouting.canonicalRouting !== '____') {
        const res: FlightLookupResult = {
          airlineCode,
          flightNumber: rawNumber,
          fullFlightNumber: targetFullNum,
          destinationCode: managedRouting.canonicalRouting,
          fullDestination: managedRouting.fullDestination,
          foundInLiveFlights: false,
          source: 'Flight Routing Manager',
          routingSource: managedRouting.source,
          diagnosticsWarning: managedRouting.diagnosticsWarning,
          timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
          status: 'SUCCESS',
        };
        DestinationLookupService.logLookup(res, flightNumberInput);
        return res;
      }
    }

    // --------------------------------------------------------------------------
    // PRIORITY 5: CUSTOM ACCUMULATOR STORE & CANONICAL DICTIONARY (Last priority)
    // Never use stale cached data when a live departure or managed routing exists.
    // --------------------------------------------------------------------------

    // A. Custom Accumulator Store
    const customFlights = this.getCustomFlights();
    const customMatch =
      customFlights[targetFullNum] ||
      customFlights[validation.normalizedInput];

    if (customMatch && customMatch.code && customMatch.code !== '____') {
      const res: FlightLookupResult = {
        airlineCode,
        flightNumber: rawNumber,
        fullFlightNumber: targetFullNum,
        destinationCode: customMatch.code,
        fullDestination: customMatch.name,
        foundInLiveFlights: false,
        source: 'Custom Accumulator Store',
        timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
        status: 'SUCCESS',
      };
      DestinationLookupService.logLookup(res, flightNumberInput);
      return res;
    }

    // B. Canonical Reference Dictionary
    const refLookup = DestinationLookupService.getStaticFlightReference(targetFullNum);
    if (refLookup && refLookup.code && refLookup.code !== '____' && refLookup.code !== 'DXB') {
      const res: FlightLookupResult = {
        airlineCode,
        flightNumber: rawNumber,
        fullFlightNumber: targetFullNum,
        destinationCode: refLookup.code,
        fullDestination: refLookup.name,
        foundInLiveFlights: false,
        source: 'Canonical Reference Dictionary',
        routingSource: 'Approved Static Reference',
        timestamp: new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai' }) + ' GST',
        status: 'SUCCESS',
      };
      DestinationLookupService.logLookup(res, flightNumberInput);
      return res;
    }

    return null;
  }

  /**
   * ADMIN MODE: Validate Flight Mappings Engine
   * Scans all loaded flight records, canonical dictionaries, and live feed cache.
   * Generates comprehensive Flight Mapping Health Report.
   */
  public static validateFlightMappings(liveFlights?: DxbRawFlight[]): FlightMappingHealthReport {
    const scannedAt = new Date().toISOString();
    const duplicates: Array<{ flightNumber: string; destinations: string[]; source: string }> = [];
    const incorrectMappings: Array<{ flightNumber: string; returnedCode: string; expectedCode: string; details: string }> = [];
    const missingCodes: Array<{ flightNumber: string; source: string }> = [];
    const invalidCodes: Array<{ flightNumber: string; code: string; source: string }> = [];

    let totalScanned = 0;
    let passedCount = 0;

    // 1. Benchmark validation against critical operational flights
    const testCases = [
      { flight: 'EK600', expected: 'KHI' },
      { flight: 'EK585', expected: 'DAC' },
      { flight: 'EK302', expected: 'PVG' },
      { flight: 'EK414', expected: 'SYD' },
      { flight: 'EK538', expected: 'AMD' },
      { flight: 'EK717', expected: 'NBO' },
      { flight: 'EK504', expected: 'BOM' },
      { flight: 'EK72', expected: 'CDG' },
      { flight: 'EK903', expected: 'AMM' },
      { flight: 'EK624', expected: 'LHE' },
      { flight: 'EK356', expected: 'CGK' },
      { flight: 'EK358', expected: 'CGK' },
    ];

    for (const tc of testCases) {
      totalScanned++;
      const res = this.lookupFlightDetails(tc.flight, liveFlights);
      if (!res || !res.destinationCode || res.destinationCode === '____') {
        missingCodes.push({ flightNumber: tc.flight, source: res?.source || 'Unknown' });
      } else if (res.destinationCode !== tc.expected && !res.destinationCode.includes(tc.expected)) {
        incorrectMappings.push({
          flightNumber: tc.flight,
          returnedCode: res.destinationCode,
          expectedCode: tc.expected,
          details: `Returned ${res.destinationCode} (${res.fullDestination}) from ${res.source}, expected ${tc.expected}`,
        });
      } else {
        passedCount++;
      }
    }

    // 2. Scan all Canonical Dictionary entries
    const canonicalEntries = Object.entries(this.CANONICAL_FLIGHT_DESTINATIONS);
    for (const [flt, item] of canonicalEntries) {
      totalScanned++;
      if (!item.code || item.code === '____') {
        missingCodes.push({ flightNumber: flt, source: 'Canonical Reference Dictionary' });
      } else if (!APPROVED_DESTINATIONS[item.code] && !item.code.includes('/')) {
        invalidCodes.push({ flightNumber: flt, code: item.code, source: 'Canonical Reference Dictionary' });
      } else {
        passedCount++;
      }
    }

    // 3. Scan active flights in memory / cache
    const flightsToAudit = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    const flightDestMap = new Map<string, Set<string>>();

    for (const f of flightsToAudit) {
      if (!f.flightNumber) continue;
      const cleanNum = f.flightNumber.replace(/\s+/g, '').toUpperCase();
      const dest = (f.destination_iata || '').toUpperCase();
      if (dest && dest !== 'DXB' && dest !== 'DWC') {
        totalScanned++;
        if (!APPROVED_DESTINATIONS[dest] && !dest.includes('/')) {
          invalidCodes.push({ flightNumber: cleanNum, code: dest, source: 'Active Flight Feed' });
        } else {
          passedCount++;
        }
        if (!flightDestMap.has(cleanNum)) {
          flightDestMap.set(cleanNum, new Set());
        }
        flightDestMap.get(cleanNum)!.add(dest);
      }
    }

    for (const [flt, dests] of flightDestMap.entries()) {
      if (dests.size > 1) {
        duplicates.push({
          flightNumber: flt,
          destinations: Array.from(dests),
          source: 'Live Flight Stream (Multi-Sector / Multi-Departure Rotation)',
        });
      }
    }

    const accuracyRate = totalScanned > 0 ? Math.round((passedCount / totalScanned) * 100) : 100;
    const status: FlightMappingHealthReport['status'] =
      incorrectMappings.length > 0 ? 'CRITICAL' : duplicates.length > 0 || missingCodes.length > 0 ? 'WARNING' : 'HEALTHY';

    return {
      scannedAt,
      totalScanned,
      status,
      accuracyRate,
      duplicatesCount: duplicates.length,
      incorrectMappingsCount: incorrectMappings.length,
      missingCodesCount: missingCodes.length,
      invalidCodesCount: invalidCodes.length,
      duplicates,
      incorrectMappings,
      missingCodes,
      invalidCodes,
      summary:
        status === 'HEALTHY'
          ? `100% Lookup Accuracy: All ${totalScanned} records validated with 0 errors.`
          : `${incorrectMappings.length} mapping errors, ${duplicates.length} duplicate numbers, ${missingCodes.length} missing codes.`,
    };
  }

  /**
   * FLIGHT MAPPING VALIDATION ENGINE
   * Scans:
   * - Arrivals
   * - Departures
   * - Placards (Saved Arrangements)
   * - Auto Placard
   * - Paging Placard (Active Form State)
   * Reports:
   * - Incorrect destinations
   * - Incorrect gates
   * - Missing flight mappings
   * - Duplicate mappings
   */
  public static validateAllFlightsAcrossApp(options?: {
    liveFlights?: DxbRawFlight[];
  }): ComprehensiveFlightValidationReport {
    const scannedAt = new Date().toISOString();
    const allLive = options?.liveFlights && options.liveFlights.length > 0 ? options.liveFlights : getGlobalLiveFlights();
    const arrivals = allLive.filter((f) => f.arrivalDepartureFlag === 'A');
    const departures = allLive.filter((f) => f.arrivalDepartureFlag === 'D');

    // Retrieve saved placard arrangements
    let savedArrangements: SavedArrangement[] = [];
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem('dxb_saved_arrangements_v1');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) savedArrangements = parsed;
        }
      }
    } catch {}

    const activePlacard = getActivePlacardState();

    const incorrectDestinations: ComprehensiveFlightValidationReport['incorrectDestinations'] = [];
    const incorrectGates: ComprehensiveFlightValidationReport['incorrectGates'] = [];
    const missingFlightMappings: ComprehensiveFlightValidationReport['missingFlightMappings'] = [];
    const duplicateMap = new Map<string, { destinations: Set<string>; contexts: Set<string> }>();

    let totalScanned = 0;
    let passedCount = 0;

    const recordDuplicate = (flightNumber: string, destination: string, context: string) => {
      if (!flightNumber || !destination || destination === '____') return;
      const cleanNum = flightNumber.trim().toUpperCase().replace(/\s+/g, '');
      if (!duplicateMap.has(cleanNum)) {
        duplicateMap.set(cleanNum, { destinations: new Set(), contexts: new Set() });
      }
      const entry = duplicateMap.get(cleanNum)!;
      entry.destinations.add(destination.toUpperCase());
      entry.contexts.add(context);
    };

    // 1. Scan Arrivals Feed
    for (const arr of arrivals) {
      if (!arr.flightNumber) continue;
      totalScanned++;
      const fNum = arr.flightNumber.replace(/\s+/g, '').toUpperCase();
      const origin = (arr.origin_iata || '').trim().toUpperCase();
      const gate = (arr.gateNumber || '').trim().toUpperCase();

      if (!origin || origin === '____' || origin.length < 3) {
        missingFlightMappings.push({
          flightNumber: fNum,
          context: 'Arrivals',
          reason: 'Missing origin/destination IATA code',
        });
      } else {
        passedCount++;
        recordDuplicate(fNum, origin, 'Arrivals');
      }

      if (!gate) {
        incorrectGates.push({
          flightNumber: fNum,
          returnedGate: 'Unassigned',
          expectedGate: 'Valid Gate or Stand',
          context: 'Arrivals',
        });
      }
    }

    // 2. Scan Departures Feed
    for (const dep of departures) {
      if (!dep.flightNumber) continue;
      totalScanned++;
      const fNum = dep.flightNumber.replace(/\s+/g, '').toUpperCase();
      const dest = (dep.destination_iata || '').trim().toUpperCase();
      const gate = (dep.gateNumber || '').trim().toUpperCase();

      if (!dest || dest === '____' || dest.length < 3) {
        missingFlightMappings.push({
          flightNumber: fNum,
          context: 'Departures',
          reason: 'Missing destination IATA code',
        });
      } else {
        const canonical = DestinationLookupService.getCanonicalDestination(fNum);
        if (canonical && canonical.code && canonical.code !== '____' && canonical.code !== dest && !dest.includes(canonical.code)) {
          incorrectDestinations.push({
            flightNumber: fNum,
            returnedDest: dest,
            expectedDest: canonical.code,
            context: 'Departures',
          });
        } else {
          passedCount++;
        }
        recordDuplicate(fNum, dest, 'Departures');
      }

      if (!gate) {
        incorrectGates.push({
          flightNumber: fNum,
          returnedGate: 'Unassigned',
          expectedGate: 'Valid Gate or Stand',
          context: 'Departures',
        });
      }
    }

    // 3. Scan Saved Placards
    for (const arr of savedArrangements) {
      if (!Array.isArray(arr.flights)) continue;
      for (const f of arr.flights) {
        if (!f.flightNumber) continue;
        totalScanned++;
        const fNum = `${f.airlineCode || 'EK'}${f.flightNumber}`.replace(/\s+/g, '').toUpperCase();
        const dest = (f.destinationCode || '').trim().toUpperCase();

        if (!dest || dest === '____') {
          missingFlightMappings.push({
            flightNumber: fNum,
            context: 'Placards',
            reason: 'Blank destination code in saved placard',
          });
        } else {
          const canonical = DestinationLookupService.getCanonicalDestination(fNum);
          if (canonical && canonical.code && canonical.code !== '____' && canonical.code !== dest && !dest.includes(canonical.code)) {
            incorrectDestinations.push({
              flightNumber: fNum,
              returnedDest: dest,
              expectedDest: canonical.code,
              context: 'Placards',
            });
          } else {
            passedCount++;
          }
          recordDuplicate(fNum, dest, 'Placards');
        }
      }
    }

    // 4. Scan Paging Placard (Active Form State)
    if (activePlacard && Array.isArray(activePlacard.flights)) {
      for (const row of activePlacard.flights) {
        if (!row.flightNumber) continue;
        totalScanned++;
        const fNum = `${row.airlineCode || 'EK'}${row.flightNumber}`.replace(/\s+/g, '').toUpperCase();
        const dest = (row.destinationCode || '').trim().toUpperCase();
        const gate = (row.gate || '').trim().toUpperCase();

        if (!dest || dest === '____') {
          missingFlightMappings.push({
            flightNumber: fNum,
            context: 'Paging Placard',
            reason: 'Destination code unassigned',
          });
        } else {
          const canonical = DestinationLookupService.getCanonicalDestination(fNum);
          if (canonical && canonical.code && canonical.code !== '____' && canonical.code !== dest && !dest.includes(canonical.code)) {
            incorrectDestinations.push({
              flightNumber: fNum,
              returnedDest: dest,
              expectedDest: canonical.code,
              context: 'Paging Placard',
            });
          } else {
            passedCount++;
          }
          recordDuplicate(fNum, dest, 'Paging Placard');
        }

        if (!gate || gate === '____') {
          incorrectGates.push({
            flightNumber: fNum,
            returnedGate: 'Unassigned',
            expectedGate: 'Valid Gate or Stand',
            context: 'Paging Placard',
          });
        }
      }
    }

    // Process duplicate mappings
    const duplicateMappings: ComprehensiveFlightValidationReport['duplicateMappings'] = [];
    for (const [fNum, data] of duplicateMap.entries()) {
      if (data.destinations.size > 1) {
        duplicateMappings.push({
          flightNumber: fNum,
          destinations: Array.from(data.destinations),
          context: Array.from(data.contexts).join(', '),
        });
      }
    }

    const accuracyRate = totalScanned > 0 ? Math.round((passedCount / totalScanned) * 100) : 100;
    const status: ComprehensiveFlightValidationReport['status'] =
      incorrectDestinations.length > 0
        ? 'CRITICAL'
        : incorrectGates.length > 0 || missingFlightMappings.length > 0 || duplicateMappings.length > 0
        ? 'WARNING'
        : 'HEALTHY';

    return {
      scannedAt,
      totalScanned,
      arrivalsCount: arrivals.length,
      departuresCount: departures.length,
      placardsCount: savedArrangements.length,
      autoPlacardCount: savedArrangements.filter((a) => a.id?.startsWith('auto-')).length,
      pagingPlacardCount: activePlacard?.flights?.length || 0,
      status,
      accuracyRate,
      incorrectDestinations,
      incorrectGates,
      missingFlightMappings,
      duplicateMappings,
      summary:
        status === 'HEALTHY'
          ? `All ${totalScanned} flight records across Arrivals, Departures, Placards, Auto Placard, and Paging Placard validated successfully with 0 mapping errors.`
          : `Validation detected ${incorrectDestinations.length} incorrect destinations, ${incorrectGates.length} unassigned gates, ${missingFlightMappings.length} missing mappings, and ${duplicateMappings.length} duplicate conflicts.`,
    };
  }

  /**
   * Look up primary flight number for a destination code (e.g. 'PVG' => '302', 'KHI' => '600', 'AMD' => '538', 'NBO' => '717')
   * Checks live flights feed first, then falls back to canonical destination flight map.
   */
  public static lookupFlightNumberByDestination(
    destCode: string,
    liveFlights?: DxbRawFlight[],
    defaultAirline = 'EK'
  ): string {
    if (!destCode || typeof destCode !== 'string') return '';
    const cleanCode = destCode.trim().toUpperCase();
    if (!cleanCode || cleanCode === '____' || cleanCode === 'DXB') return '';

    const primaryCode = cleanCode.split(/[\/\/\-,\/]+/)[0].trim();
    if (!primaryCode || primaryCode === '____') return '';

    const airline = defaultAirline.toUpperCase();

    // 1. Scan live flights feed for departure matching primaryCode and airline
    const flightsToScan = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    if (flightsToScan && flightsToScan.length > 0) {
      const match = flightsToScan.find((f) => {
        if (!f || !f.flightNumber) return false;
        const fAirline = (f.airlineCode_iata || '').trim().toUpperCase();
        const fDest = (f.destination_iata || f.origin_iata || '').trim().toUpperCase();
        const fNumClean = f.flightNumber.trim().toUpperCase().replace(/\s+/g, '').replace(/Z$/i, '');
        
        const airlineMatch = fAirline === airline || fNumClean.startsWith(airline);
        return airlineMatch && fDest === primaryCode;
      });

      if (match && match.flightNumber) {
        const rawNum = match.flightNumber.trim().toUpperCase().replace(/\s+/g, '').replace(/Z$/i, '');
        return rawNum.replace(/^[A-Z]{2}\s*/i, '');
      }
    }

    // 2. Fallback to canonical static destination-to-flight map
    const STATIC_DEST_FLIGHT_MAP: Record<string, string> = {
      PVG: '302',
      PEK: '306',
      KHI: '600',
      ISB: '612',
      LHE: '614',
      AMD: '538',
      NBO: '717',
      BOM: '504',
      DEL: '510',
      HYD: '526',
      COK: '530',
      MAA: '544',
      BLR: '560',
      CCU: '570',
      DAC: '585',
      CGK: '356',
      SYD: '414',
      MEL: '408',
      PER: '420',
      BNE: '430',
      NRT: '318',
      KIX: '316',
      BKK: '384',
      HKT: '378',
      SIN: '354',
      MNL: '332',
      CEB: '338',
      KUL: '346',
      HAN: '394',
      KTI: '348',
      CDG: '72',
      LHR: '1',
      LGW: '11',
      AMS: '145',
      MAD: '184',
      JFK: '201',
      EWR: '209',
      BOS: '237',
      IAD: '231',
      ORD: '235',
      LAX: '215',
      SFO: '225',
      SEA: '229',
      MCO: '219',
      MIA: '213',
      YYZ: '241',
      MRU: '701',
      JNB: '767',
      CPT: '772',
      EBB: '730',
      DAR: '725',
      JED: '801',
      RUH: '813',
      BAH: '835',
      DOH: '841',
      KWI: '859',
      MCT: '866',
      AMM: '903',
      BEY: '953',
      SJJ: '717',
    };

    if (STATIC_DEST_FLIGHT_MAP[primaryCode]) {
      return STATIC_DEST_FLIGHT_MAP[primaryCode];
    }

    return '';
  }

  /**
   * INVESTIGATION TOOL:
   * Inspects all matching Departure records anchored directly to the single
   * Master Operational Record currently visible in Departures Live Feed.
   * Eliminates proximityMinutes / timestamp-proximity ranking completely and
   * audits any gate mismatch against the Master Record.
   */
  public static investigateFlightRecords(flightNumber: string, liveFlights?: DxbRawFlight[], nowMs = Date.now()): any[] {
    const parsed = parseCanonicalFlightQuery(flightNumber, 'EK');
    if (!parsed) return [];

    const allRecords: any[] = [];
    const candidateFlights = liveFlights && liveFlights.length > 0 ? liveFlights : getGlobalLiveFlights();
    const displayedDepartures = getDisplayedDepartureFlights();

    const masterFlight = selectMasterDepartureRecord(
      candidateFlights,
      parsed.fullFlightNumber,
      displayedDepartures,
      parsed.airlineCode
    );

    const masterDetails = masterFlight ? resolveMasterFlightOperationalDetails(masterFlight, nowMs) : null;
    const masterGateNorm = masterDetails ? normalizeGateCode(masterDetails.gate) : '';

    // 1. Live Departures Feed candidate breakdown (Master Operational Record ranked #0)
    candidateFlights.forEach((f) => {
      const isDep = f.arrivalDepartureFlag === 'D' || f.aviation === 'departure';
      if (isExactCanonicalFlightMatch(f, parsed)) {
        const details = resolveMasterFlightOperationalDetails(f, nowMs);
        const time = details.scheduledTime || 0;
        const dxbTime = parseFeedTimestampToDxb(time);
        const isMaster = Boolean(
          isDep &&
            masterFlight &&
            (f === masterFlight || (Boolean(f.aodbUniqueField) && f.aodbUniqueField === masterFlight.aodbUniqueField))
        );

        const candGateNorm = normalizeGateCode(details.gate);
        const mismatchWithMaster = Boolean(
          !isMaster &&
            isDep &&
            masterDetails &&
            masterGateNorm &&
            candGateNorm &&
            masterGateNorm !== 'UNASSIGNED' &&
            candGateNorm !== masterGateNorm
        );

        allRecords.push({
          source: isMaster ? 'Departures Live Feed (Master)' : 'Departures Live Feed (Alternate Slot)',
          module: 'Investigation',
          recordId: details.recordId,
          flightNumber: f.flightNumber,
          arrivalDepartureFlag: f.arrivalDepartureFlag || (f.aviation === 'departure' ? 'D' : 'A'),
          gateNumber: f.gateNumber || '—',
          aircraftParkingPosition: f.aircraftParkingPosition || '—',
          mappedGate: details.mappedGate || '—',
          mappedStand: details.mappedStand || '—',
          finalGate: details.gate,
          expectedGate: masterDetails?.gate || details.gate,
          stand: details.stand || '—',
          scheduledTime: time,
          dxbTime: dxbTime.feedDxb,
          status: details.countdownText || f.flightStatus || 'Scheduled',
          aviation: f.aviation,
          isMasterRecord: isMaster,
          validationStatus: mismatchWithMaster ? 'Alternate Record' : isMaster ? 'PASS' : 'Historical/Non-Master',
        });
      }
    });

    // 2. Audit Paging Placard active row for Flight Record Mismatch against Master Record
    if (masterDetails) {
      const activePlacard = getActivePlacardState();
      if (activePlacard && Array.isArray(activePlacard.flights)) {
        activePlacard.flights.forEach((row) => {
          const rowParsed = parseCanonicalFlightQuery(
            `${row.airlineCode || 'EK'}${row.flightNumber || ''}`,
            row.airlineCode || 'EK'
          );
          if (
            rowParsed &&
            rowParsed.airlineCode === parsed.airlineCode &&
            rowParsed.numericValue === parsed.numericValue &&
            rowParsed.suffix === parsed.suffix
          ) {
            const rowGateNorm = normalizeGateCode(row.gate);
            if (
              rowGateNorm &&
              masterGateNorm &&
              masterGateNorm !== 'UNASSIGNED' &&
              rowGateNorm !== masterGateNorm
            ) {
              GateSynchronizationService.logFlightRecordMismatch(
                'Paging Placard',
                parsed.fullFlightNumber,
                row.recordId || masterDetails.recordId,
                row.gate || 'Unassigned',
                masterDetails.gate,
                'Departures Live Feed'
              );
            }
          }
        });
      }
    }

    // Sort strictly so Master Operational Record is ALWAYS index 0 (no proximity sorting)
    allRecords.sort((a, b) => {
      if (a.isMasterRecord && !b.isMasterRecord) return -1;
      if (!a.isMasterRecord && b.isMasterRecord) return 1;
      return 0;
    });

    return allRecords;
  }
}
