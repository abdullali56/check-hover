export interface DxbRawFlight {
  aodbUniqueField: string;
  flightNumber: string;
  airlineCode_iata: string;
  airlineCode_icao?: string;
  airlineName: string;
  airlineNameA?: string;
  flightStatusTextA?: string;
  arrivalDepartureFlag: 'A' | 'D';
  aircraftTerminal?: string;
  origin_iata?: string;
  origin_icao?: string;
  originName?: string;
  originNameA?: string;
  destination_iata?: string;
  destination_icao?: string;
  destinationName?: string;
  destinationNameA?: string;
  via_iata?: string;
  viaName?: string;
  scheduledOnblockTime?: string;
  estimatedOnBlockTime?: string;
  actualOnBlockTime?: string;
  actualLandingTime?: string;
  scheduledoffblockTime?: string;
  estimatedOffBlockTime?: string;
  actualOffBlockTime?: string;
  actualTakeOffTime?: string;
  flightRemarksCode?: string;
  trafficTypeCode?: string;
  trafficType?: string;
  flightType?: string;
  flightStatus?: string;
  aircraftParkingPosition?: string;
  gateNumber?: string;
  baggageBeltNumber?: string;
  jointFlightNumber?: string;
  homePort?: string;
  logo?: string;
  aviation?: 'arrival' | 'departure';
}

export type AirlineFilter = 'EK_FZ' | 'EK' | 'FZ' | 'ALL' | 'OTHERS' | string | string[];
export type TerminalFilter = 'ALL' | '1' | '2' | '3' | string | string[];
export type DayFilter = 'TODAY' | 'TOMORROW' | 'ALL';
export type ShiftType = 'CURRENT' | 'MORNING' | 'NIGHT' | 'ALL' | string | string[];
export type ViewTab = 'all' | 'arrivals' | 'departures' | 'gates' | 'alerts' | 'followup' | 'action_plan' | 'chat' | 'settings';

export type ArrivalArea = 'Alpha' | 'Golf' | 'H1' | 'Juliet' | 'Charlie' | 'Remote' | 'Concourse D' | 'Concourse F';
export type DepartureConcourse = 'A' | 'B' | 'C' | 'D' | 'Terminal 2';

export interface GateRecord {
  gateNumber: string;
  flightNumber: string;
  airline: string;
  terminal: string;
  status: string;
  direction: 'Arrival' | 'Departure';
  time: string;
  parkingStand?: string;
  mappedGate?: string;
  mappedStand?: string;
  arrivalArea?: ArrivalArea;
  departureConcourse?: DepartureConcourse;
  isRemote?: boolean;
  mappingAvailable?: boolean;
  mappingMessage?: string;
}

export interface ConnectionAlertRecord {
  id: string;
  flightNumber: string;
  airline: string;
  terminal: string;
  alertType: string;
  severity: 'critical' | 'warning' | 'info';
  time: string;
  direction: 'Arrival' | 'Departure';
  detail: string;
  parkingStand?: string;
  gateNumber?: string;
  mappedGate?: string;
  mappedStand?: string;
  arrivalArea?: ArrivalArea;
  departureConcourse?: DepartureConcourse;
  isRemote?: boolean;
}

export interface LiveFeedResponse {
  success: boolean;
  flights: DxbRawFlight[];
  fetchedAt?: string;
  count?: number;
  cached?: boolean;
  stale?: boolean;
  error?: string;
  message?: string;
}
