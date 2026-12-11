import { DxbRawFlight } from '../types/flight';

interface FlightBlueprint {
  flightNumber: string;
  airlineCode_iata: string;
  airlineName: string;
  arrivalDepartureFlag: 'A' | 'D';
  aircraftTerminal: string;
  origin_iata?: string;
  originName?: string;
  destination_iata?: string;
  destinationName?: string;
  hourOffset: number; // hour from shift anchor (0 to 23)
  minuteOffset: number;
  stand: string;
  gate: string;
  belt?: string;
  trafficType?: string;
}

const BLUEPRINTS: FlightBlueprint[] = [
  // --- ARRIVALS ---
  { flightNumber: 'EK 030', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'LHR', originName: 'London Heathrow', hourOffset: 2, minuteOffset: 55, stand: 'H01', gate: 'B15', belt: '04' },
  { flightNumber: 'EK 230', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'SEA', originName: 'Seattle', hourOffset: 19, minuteOffset: 25, stand: 'H02', gate: 'B18', belt: '06' },
  { flightNumber: 'EK 202', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'JFK', originName: 'New York JFK', hourOffset: 19, minuteOffset: 50, stand: 'H03', gate: 'A04', belt: '02' },
  { flightNumber: 'EK 008', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'LHR', originName: 'London Heathrow', hourOffset: 19, minuteOffset: 55, stand: 'H03', gate: 'A04', belt: '03' },
  { flightNumber: 'EK 858', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'KWI', originName: 'Kuwait', hourOffset: 20, minuteOffset: 25, stand: 'H05', gate: 'C08', belt: '01' },
  { flightNumber: 'EK 720', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'NBO', originName: 'Nairobi', hourOffset: 22, minuteOffset: 45, stand: 'H06', gate: 'B22', belt: '05' },
  { flightNumber: 'EK 748', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'TUN', originName: 'Tunis', hourOffset: 22, minuteOffset: 55, stand: 'H07', gate: 'B24', belt: '07' },
  { flightNumber: 'EK 180', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'WAW', originName: 'Warsaw', hourOffset: 23, minuteOffset: 25, stand: 'H08', gate: 'A12', belt: '08' },
  { flightNumber: 'EK 152', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'CPH', originName: 'Copenhagen', hourOffset: 23, minuteOffset: 40, stand: 'H09', gate: 'A14', belt: '09' },
  { flightNumber: 'EK 056', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'DUS', originName: 'Dusseldorf', hourOffset: 23, minuteOffset: 55, stand: 'H10', gate: 'A16', belt: '10' },
  { flightNumber: 'EK 384', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'BKK', originName: 'Bangkok', hourOffset: 6, minuteOffset: 20, stand: 'A03', gate: 'A03', belt: '03' },
  { flightNumber: 'EK 414', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'SYD', originName: 'Sydney', hourOffset: 5, minuteOffset: 15, stand: 'A05', gate: 'A05', belt: '05' },
  { flightNumber: 'EK 500', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'BOM', originName: 'Mumbai', hourOffset: 7, minuteOffset: 40, stand: 'B06', gate: 'B06', belt: '02' },
  { flightNumber: 'EK 652', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'MLE', originName: 'Male', hourOffset: 8, minuteOffset: 10, stand: 'B08', gate: 'B08', belt: '04' },
  { flightNumber: 'EK 701', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'MRU', originName: 'Mauritius', hourOffset: 9, minuteOffset: 30, stand: 'C03', gate: 'C03', belt: '06' },
  { flightNumber: 'EK 787', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'ACC', originName: 'Accra', hourOffset: 10, minuteOffset: 50, stand: 'C05', gate: 'C05', belt: '07' },
  { flightNumber: 'EK 901', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'AMM', originName: 'Amman', hourOffset: 11, minuteOffset: 20, stand: 'F02', gate: 'C10', belt: '01' },
  { flightNumber: 'EK 028', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'GLA', originName: 'Glasgow', hourOffset: 12, minuteOffset: 45, stand: 'F04', gate: 'C12', belt: '08' },
  { flightNumber: 'EK 074', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'CDG', originName: 'Paris Charles de Gaulle', hourOffset: 13, minuteOffset: 35, stand: 'B10', gate: 'B10', belt: '04' },
  { flightNumber: 'EK 098', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'FCO', originName: 'Rome Fiumicino', hourOffset: 14, minuteOffset: 15, stand: 'B12', gate: 'B12', belt: '05' },
  { flightNumber: 'EK 132', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'MUC', originName: 'Munich', hourOffset: 15, minuteOffset: 50, stand: 'A08', gate: 'A08', belt: '02' },
  { flightNumber: 'EK 242', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'YYZ', originName: 'Toronto', hourOffset: 16, minuteOffset: 40, stand: 'A10', gate: 'A10', belt: '06' },
  { flightNumber: 'EK 261', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'GRU', originName: 'Sao Paulo', hourOffset: 17, minuteOffset: 30, stand: 'A15', gate: 'A15', belt: '09' },
  { flightNumber: 'EK 302', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'PVG', originName: 'Shanghai Pudong', hourOffset: 18, minuteOffset: 10, stand: 'A18', gate: 'A18', belt: '10' },
  { flightNumber: 'EK 318', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'NRT', originName: 'Tokyo Narita', hourOffset: 18, minuteOffset: 45, stand: 'A20', gate: 'A20', belt: '03' },
  { flightNumber: 'EK 762', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'JNB', originName: 'Johannesburg', hourOffset: 20, minuteOffset: 50, stand: 'B16', gate: 'B16', belt: '08' },
  { flightNumber: 'EK 776', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'DUR', originName: 'Durban', hourOffset: 21, minuteOffset: 30, stand: 'B20', gate: 'B20', belt: '07' },
  { flightNumber: 'EK 533', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'COK', originName: 'Kochi', hourOffset: 16, minuteOffset: 15, stand: 'B18L', gate: 'B14', belt: '05' },
  { flightNumber: 'EK 779', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'CPT', originName: 'Cape Town', hourOffset: 17, minuteOffset: 45, stand: 'C40', gate: 'Remote', belt: '03' },
  { flightNumber: 'EK 799', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'DUR', originName: 'Durban', hourOffset: 18, minuteOffset: 30, stand: 'G19', gate: 'Remote', belt: '06' },
  { flightNumber: 'EK 535', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'DEL', originName: 'Delhi', hourOffset: 19, minuteOffset: 10, stand: 'B21L', gate: 'B20', belt: '04' },
  { flightNumber: 'EK 537', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'BOM', originName: 'Mumbai', hourOffset: 19, minuteOffset: 35, stand: 'B21R', gate: 'B20', belt: '07' },

  // Flydubai Arrivals
  { flightNumber: 'FZ 001', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '2', origin_iata: 'DOH', originName: 'Doha', hourOffset: 1, minuteOffset: 15, stand: 'G01', gate: 'F01', belt: '01' },
  { flightNumber: 'FZ 055', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '2', origin_iata: 'KWI', originName: 'Kuwait', hourOffset: 3, minuteOffset: 45, stand: 'G03', gate: 'F03', belt: '02' },
  { flightNumber: 'FZ 101', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '2', origin_iata: 'BAH', originName: 'Bahrain', hourOffset: 5, minuteOffset: 30, stand: 'G05', gate: 'F05', belt: '03' },
  { flightNumber: 'FZ 725', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'TBS', originName: 'Tbilisi', hourOffset: 7, minuteOffset: 15, stand: 'C14', gate: 'B14', belt: '04' },
  { flightNumber: 'FZ 789', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'EVN', originName: 'Yerevan', hourOffset: 9, minuteOffset: 45, stand: 'C16', gate: 'B16', belt: '05' },
  { flightNumber: 'FZ 803', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '2', origin_iata: 'RUH', originName: 'Riyadh', hourOffset: 11, minuteOffset: 30, stand: 'G07', gate: 'F07', belt: '02' },
  { flightNumber: 'FZ 143', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '3', origin_iata: 'IST', originName: 'Istanbul', hourOffset: 14, minuteOffset: 20, stand: 'C20', gate: 'B20', belt: '06' },
  { flightNumber: 'FZ 451', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: '2', origin_iata: 'CMB', originName: 'Colombo', hourOffset: 16, minuteOffset: 55, stand: 'G09', gate: 'F09', belt: '03' },

  // Global Carriers Arrivals (Terminal 1)
  { flightNumber: 'BA 105', airlineCode_iata: 'BA', airlineName: 'British Airways', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'LHR', originName: 'London Heathrow', hourOffset: 7, minuteOffset: 0, stand: 'D02', gate: 'D02', belt: '01' },
  { flightNumber: 'LH 630', airlineCode_iata: 'LH', airlineName: 'Lufthansa', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'FRA', originName: 'Frankfurt', hourOffset: 8, minuteOffset: 30, stand: 'D04', gate: 'D04', belt: '02' },
  { flightNumber: 'AI 995', airlineCode_iata: 'AI', airlineName: 'Air India', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'DEL', originName: 'Delhi', hourOffset: 10, minuteOffset: 15, stand: 'D06', gate: 'D06', belt: '03' },
  { flightNumber: 'SV 552', airlineCode_iata: 'SV', airlineName: 'Saudia', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'RUH', originName: 'Riyadh', hourOffset: 12, minuteOffset: 0, stand: 'D08', gate: 'D08', belt: '04' },
  { flightNumber: 'QR 1002', airlineCode_iata: 'QR', airlineName: 'Qatar Airways', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'DOH', originName: 'Doha', hourOffset: 13, minuteOffset: 45, stand: 'D10', gate: 'D10', belt: '05' },
  { flightNumber: '6E 1401', airlineCode_iata: '6E', airlineName: 'IndiGo', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'BOM', originName: 'Mumbai', hourOffset: 15, minuteOffset: 10, stand: 'D12', gate: 'D12', belt: '06' },
  { flightNumber: 'TK 760', airlineCode_iata: 'TK', airlineName: 'Turkish Airlines', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'IST', originName: 'Istanbul', hourOffset: 17, minuteOffset: 25, stand: 'D14', gate: 'D14', belt: '07' },
  { flightNumber: 'SQ 494', airlineCode_iata: 'SQ', airlineName: 'Singapore Airlines', arrivalDepartureFlag: 'A', aircraftTerminal: '1', origin_iata: 'SIN', originName: 'Singapore', hourOffset: 19, minuteOffset: 10, stand: 'D16', gate: 'D16', belt: '08' },

  // --- DEPARTURES ---
  { flightNumber: 'EK 001', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'LHR', destinationName: 'London Heathrow', hourOffset: 3, minuteOffset: 45, stand: 'A01', gate: 'A01' },
  { flightNumber: 'EK 011', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'LGW', destinationName: 'London Gatwick', hourOffset: 3, minuteOffset: 10, stand: 'B15', gate: 'B15' },
  { flightNumber: 'EK 201', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'JFK', destinationName: 'New York JFK', hourOffset: 8, minuteOffset: 30, stand: 'A04', gate: 'A04' },
  { flightNumber: 'EK 205', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'JFK', destinationName: 'New York JFK', hourOffset: 20, minuteOffset: 10, stand: 'A04', gate: 'A04' },
  { flightNumber: 'EK 231', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'IAD', destinationName: 'Washington Dulles', hourOffset: 2, minuteOffset: 20, stand: 'A06', gate: 'A06' },
  { flightNumber: 'EK 003', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'LHR', destinationName: 'London Heathrow', hourOffset: 14, minuteOffset: 30, stand: 'A02', gate: 'A02' },
  { flightNumber: 'EK 029', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'LHR', destinationName: 'London Heathrow', hourOffset: 9, minuteOffset: 40, stand: 'A07', gate: 'A07' },
  { flightNumber: 'EK 055', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'DUS', destinationName: 'Dusseldorf', hourOffset: 8, minuteOffset: 30, stand: 'A09', gate: 'A09' },
  { flightNumber: 'EK 073', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'CDG', destinationName: 'Paris Charles de Gaulle', hourOffset: 8, minuteOffset: 0, stand: 'B01', gate: 'B01' },
  { flightNumber: 'EK 097', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'FCO', destinationName: 'Rome Fiumicino', hourOffset: 9, minuteOffset: 10, stand: 'B03', gate: 'B03' },
  { flightNumber: 'EK 131', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'MUC', destinationName: 'Munich', hourOffset: 8, minuteOffset: 50, stand: 'B05', gate: 'B05' },
  { flightNumber: 'EK 151', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'CPH', destinationName: 'Copenhagen', hourOffset: 8, minuteOffset: 20, stand: 'B07', gate: 'B07' },
  { flightNumber: 'EK 179', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'WAW', destinationName: 'Warsaw', hourOffset: 8, minuteOffset: 10, stand: 'B09', gate: 'B09' },
  { flightNumber: 'EK 241', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'YYZ', destinationName: 'Toronto', hourOffset: 2, minuteOffset: 15, stand: 'B11', gate: 'B11' },
  { flightNumber: 'EK 262', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'GRU', destinationName: 'Sao Paulo', hourOffset: 9, minuteOffset: 0, stand: 'B13', gate: 'B13' },
  { flightNumber: 'EK 303', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'PVG', destinationName: 'Shanghai Pudong', hourOffset: 9, minuteOffset: 15, stand: 'B15', gate: 'B15' },
  { flightNumber: 'EK 319', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'NRT', destinationName: 'Tokyo Narita', hourOffset: 2, minuteOffset: 55, stand: 'B17', gate: 'B17' },
  { flightNumber: 'EK 385', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'BKK', destinationName: 'Bangkok', hourOffset: 9, minuteOffset: 30, stand: 'C01', gate: 'C01' },
  { flightNumber: 'EK 415', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'SYD', destinationName: 'Sydney', hourOffset: 10, minuteOffset: 15, stand: 'C02', gate: 'C02' },
  { flightNumber: 'EK 501', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'BOM', destinationName: 'Mumbai', hourOffset: 21, minuteOffset: 45, stand: 'C04', gate: 'C04' },
  { flightNumber: 'EK 653', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'MLE', destinationName: 'Male', hourOffset: 9, minuteOffset: 50, stand: 'C06', gate: 'C06' },
  { flightNumber: 'EK 702', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'MRU', destinationName: 'Mauritius', hourOffset: 2, minuteOffset: 35, stand: 'C07', gate: 'C07' },
  { flightNumber: 'EK 763', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'JNB', destinationName: 'Johannesburg', hourOffset: 10, minuteOffset: 5, stand: 'C09', gate: 'C09' },
  { flightNumber: 'EK 777', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'DUR', destinationName: 'Durban', hourOffset: 10, minuteOffset: 40, stand: 'C11', gate: 'C11' },
  { flightNumber: 'EK 788', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'ACC', destinationName: 'Accra', hourOffset: 7, minuteOffset: 45, stand: 'C13', gate: 'C13' },
  { flightNumber: 'EK 859', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'KWI', destinationName: 'Kuwait', hourOffset: 8, minuteOffset: 25, stand: 'C15', gate: 'C15' },
  { flightNumber: 'EK 902', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'AMM', destinationName: 'Amman', hourOffset: 7, minuteOffset: 10, stand: 'C17', gate: 'C17' },
  { flightNumber: 'EK 585', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'DAC', destinationName: 'Dhaka', hourOffset: 12, minuteOffset: 15, stand: 'B22', gate: 'B22' },
  { flightNumber: 'EK 600', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'KHI', destinationName: 'Karachi', hourOffset: 10, minuteOffset: 30, stand: 'C08', gate: 'C08' },
  { flightNumber: 'EK 302', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'PVG', destinationName: 'Shanghai Pudong', hourOffset: 3, minuteOffset: 15, stand: 'F13', gate: 'C23' },
  { flightNumber: 'EK 414', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'SYD', destinationName: 'Sydney', hourOffset: 2, minuteOffset: 15, stand: 'A05', gate: 'A05' },
  { flightNumber: 'EK 538', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'AMD', destinationName: 'Ahmedabad', hourOffset: 13, minuteOffset: 50, stand: 'B20', gate: 'B20' },
  { flightNumber: 'EK 717', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'NBO', destinationName: 'Nairobi', hourOffset: 14, minuteOffset: 20, stand: 'C20', gate: 'C20' },
  { flightNumber: 'EK 504', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'BOM', destinationName: 'Mumbai', hourOffset: 16, minuteOffset: 10, stand: 'F02', gate: 'C01' },
  { flightNumber: 'EK 624', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'LHE', destinationName: 'Lahore', hourOffset: 17, minuteOffset: 45, stand: 'C12', gate: 'C12' },
  { flightNumber: 'EK 903', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'AMM', destinationName: 'Amman', hourOffset: 8, minuteOffset: 40, stand: 'C16', gate: 'C16' },
  { flightNumber: 'EK 072', airlineCode_iata: 'EK', airlineName: 'Emirates', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'CDG', destinationName: 'Paris Charles de Gaulle', hourOffset: 11, minuteOffset: 20, stand: 'A11', gate: 'A11' },

  // Flydubai Departures
  { flightNumber: 'FZ 002', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '2', destination_iata: 'DOH', destinationName: 'Doha', hourOffset: 2, minuteOffset: 10, stand: 'G02', gate: 'F02' },
  { flightNumber: 'FZ 056', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '2', destination_iata: 'KWI', destinationName: 'Kuwait', hourOffset: 5, minuteOffset: 0, stand: 'G04', gate: 'F04' },
  { flightNumber: 'FZ 102', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '2', destination_iata: 'BAH', destinationName: 'Bahrain', hourOffset: 6, minuteOffset: 40, stand: 'G06', gate: 'F06' },
  { flightNumber: 'FZ 726', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'TBS', destinationName: 'Tbilisi', hourOffset: 8, minuteOffset: 30, stand: 'C18', gate: 'B18' },
  { flightNumber: 'FZ 790', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'EVN', destinationName: 'Yerevan', hourOffset: 11, minuteOffset: 0, stand: 'C19', gate: 'B19' },
  { flightNumber: 'FZ 804', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '2', destination_iata: 'RUH', destinationName: 'Riyadh', hourOffset: 13, minuteOffset: 15, stand: 'G08', gate: 'F08' },
  { flightNumber: 'FZ 144', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '3', destination_iata: 'IST', destinationName: 'Istanbul', hourOffset: 16, minuteOffset: 0, stand: 'C21', gate: 'B21' },
  { flightNumber: 'FZ 452', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: '2', destination_iata: 'CMB', destinationName: 'Colombo', hourOffset: 18, minuteOffset: 40, stand: 'G10', gate: 'F10' },

  // Global Carriers Departures (Terminal 1)
  { flightNumber: 'BA 106', airlineCode_iata: 'BA', airlineName: 'British Airways', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'LHR', destinationName: 'London Heathrow', hourOffset: 9, minuteOffset: 15, stand: 'D01', gate: 'D01' },
  { flightNumber: 'LH 631', airlineCode_iata: 'LH', airlineName: 'Lufthansa', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'FRA', destinationName: 'Frankfurt', hourOffset: 10, minuteOffset: 45, stand: 'D03', gate: 'D03' },
  { flightNumber: 'AI 996', airlineCode_iata: 'AI', airlineName: 'Air India', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'DEL', destinationName: 'Delhi', hourOffset: 12, minuteOffset: 30, stand: 'D05', gate: 'D05' },
  { flightNumber: 'SV 553', airlineCode_iata: 'SV', airlineName: 'Saudia', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'RUH', destinationName: 'Riyadh', hourOffset: 14, minuteOffset: 15, stand: 'D07', gate: 'D07' },
  { flightNumber: 'QR 1003', airlineCode_iata: 'QR', airlineName: 'Qatar Airways', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'DOH', destinationName: 'Doha', hourOffset: 15, minuteOffset: 50, stand: 'D09', gate: 'D09' },
  { flightNumber: '6E 1402', airlineCode_iata: '6E', airlineName: 'IndiGo', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'BOM', destinationName: 'Mumbai', hourOffset: 17, minuteOffset: 20, stand: 'D11', gate: 'D11' },
  { flightNumber: 'TK 761', airlineCode_iata: 'TK', airlineName: 'Turkish Airlines', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'IST', destinationName: 'Istanbul', hourOffset: 19, minuteOffset: 35, stand: 'D13', gate: 'D13' },
  { flightNumber: 'SQ 495', airlineCode_iata: 'SQ', airlineName: 'Singapore Airlines', arrivalDepartureFlag: 'D', aircraftTerminal: '1', destination_iata: 'SIN', destinationName: 'Singapore', hourOffset: 21, minuteOffset: 20, stand: 'D15', gate: 'D15' },

  // DWC (Dubai World Central / Al Maktoum Int) Flights
  { flightNumber: 'FZ 1901', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'A', aircraftTerminal: 'DWC', origin_iata: 'MCT', originName: 'Muscat', hourOffset: 4, minuteOffset: 10, stand: 'DWC-01', gate: 'DWC-G1', belt: '01' },
  { flightNumber: 'FZ 1902', airlineCode_iata: 'FZ', airlineName: 'flydubai', arrivalDepartureFlag: 'D', aircraftTerminal: 'DWC', destination_iata: 'MCT', destinationName: 'Muscat', hourOffset: 6, minuteOffset: 30, stand: 'DWC-01', gate: 'DWC-G1' },
  { flightNumber: 'EK 9981', airlineCode_iata: 'EK', airlineName: 'Emirates SkyCargo', arrivalDepartureFlag: 'A', aircraftTerminal: 'DWC', origin_iata: 'FRA', originName: 'Frankfurt', hourOffset: 11, minuteOffset: 15, stand: 'DWC-C01', gate: 'Remote' },
  { flightNumber: 'EK 9982', airlineCode_iata: 'EK', airlineName: 'Emirates SkyCargo', arrivalDepartureFlag: 'D', aircraftTerminal: 'DWC', destination_iata: 'HKG', destinationName: 'Hong Kong', hourOffset: 14, minuteOffset: 40, stand: 'DWC-C01', gate: 'Remote' },
  { flightNumber: 'W6 2451', airlineCode_iata: 'W6', airlineName: 'Wizz Air', arrivalDepartureFlag: 'A', aircraftTerminal: 'DWC', origin_iata: 'BUD', originName: 'Budapest', hourOffset: 18, minuteOffset: 20, stand: 'DWC-02', gate: 'DWC-G2', belt: '02' },
  { flightNumber: 'W6 2452', airlineCode_iata: 'W6', airlineName: 'Wizz Air', arrivalDepartureFlag: 'D', aircraftTerminal: 'DWC', destination_iata: 'BUD', destinationName: 'Budapest', hourOffset: 20, minuteOffset: 0, stand: 'DWC-02', gate: 'DWC-G2' },
];

/**
 * Generates an authentic DXB AODB flight dataset dynamically anchored around the current date and time.
 * Covers both Today and Tomorrow across Morning and Night shifts so operational filters (Shift, Airline, Terminal)
 * function seamlessly.
 */
export function generateOperationalDxbFlights(baseDate = new Date()): DxbRawFlight[] {
  const dxbDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' });
  const baseDxbDateStr = dxbDateFormatter.format(baseDate); // YYYY-MM-DD
  const [baseY, baseM, baseD] = baseDxbDateStr.split('-').map(Number);

  const days = [0, 1]; // Today (0), Tomorrow (1)
  const flights: DxbRawFlight[] = [];

  for (const dayOffset of days) {
    const targetDate = new Date(Date.UTC(baseY, baseM - 1, baseD + dayOffset));
    const targetDateStr = dxbDateFormatter.format(targetDate);

    for (const bp of BLUEPRINTS) {
      const hStr = String(bp.hourOffset).padStart(2, '0');
      const mStr = String(bp.minuteOffset).padStart(2, '0');

      // ISO scheduled string in GST (UTC+4)
      const scheduledIso = `${targetDateStr}T${hStr}:${mStr}:00+04:00`;
      const schedTimeMs = new Date(scheduledIso).getTime();
      const diffMinutes = Math.floor((schedTimeMs - baseDate.getTime()) / 60000);

      // Determine realistic operational flight status
      let status = 'Scheduled';
      let actualTimeIso: string | undefined = undefined;
      let estimatedTimeIso: string | undefined = undefined;

      // Special showcase delayed arrival example: EK 202 from New York (JFK) with D +123m
      if ((bp.flightNumber === 'EK 202' || bp.flightNumber === 'EK 008') && bp.arrivalDepartureFlag === 'A') {
        status = 'D +123m';
        estimatedTimeIso = new Date(schedTimeMs + 123 * 60000).toISOString();
      } else if (bp.flightNumber === 'FZ 725' && bp.arrivalDepartureFlag === 'A') {
        status = 'D +45m';
        estimatedTimeIso = new Date(schedTimeMs + 45 * 60000).toISOString();
      } else if (bp.flightNumber === 'EK 074' && bp.arrivalDepartureFlag === 'A') {
        // Special showcase early arrival: EK 074 arriving 25m early ahead of schedule
        status = 'Estimated';
        estimatedTimeIso = new Date(schedTimeMs - 25 * 60000).toISOString();
      } else if (diffMinutes < -60) {
        status = bp.arrivalDepartureFlag === 'A' ? 'Arrived' : 'Departed';
        actualTimeIso = new Date(schedTimeMs - 5 * 60000).toISOString();
      } else if (diffMinutes <= 0) {
        status = bp.arrivalDepartureFlag === 'A' ? 'Landed' : 'Departed';
        actualTimeIso = new Date(schedTimeMs).toISOString();
      } else if (diffMinutes <= 30) {
        status = bp.arrivalDepartureFlag === 'A' ? 'Final Approach' : 'Gate Closed';
        estimatedTimeIso = scheduledIso;
      } else if (diffMinutes <= 90) {
        status = bp.arrivalDepartureFlag === 'A' ? 'Estimated' : 'Boarding';
        estimatedTimeIso = scheduledIso;
      } else {
        status = bp.arrivalDepartureFlag === 'A' ? 'Scheduled' : 'Gate Open';
      }

      const uniqueId = `DXB-${targetDateStr}-${bp.flightNumber.replace(/\s+/g, '')}-${bp.arrivalDepartureFlag}`;

      const flightRecord: DxbRawFlight = {
        aodbUniqueField: uniqueId,
        flightNumber: bp.flightNumber,
        airlineCode_iata: bp.airlineCode_iata,
        airlineName: bp.airlineName,
        arrivalDepartureFlag: bp.arrivalDepartureFlag,
        aircraftTerminal: bp.aircraftTerminal,
        origin_iata: bp.origin_iata,
        originName: bp.originName,
        destination_iata: bp.destination_iata,
        destinationName: bp.destinationName,
        scheduledOnblockTime: bp.arrivalDepartureFlag === 'A' ? scheduledIso : undefined,
        estimatedOnBlockTime: bp.arrivalDepartureFlag === 'A' ? estimatedTimeIso : undefined,
        actualOnBlockTime: bp.arrivalDepartureFlag === 'A' ? actualTimeIso : undefined,
        scheduledoffblockTime: bp.arrivalDepartureFlag === 'D' ? scheduledIso : undefined,
        estimatedOffBlockTime: bp.arrivalDepartureFlag === 'D' ? estimatedTimeIso : undefined,
        actualOffBlockTime: bp.arrivalDepartureFlag === 'D' ? actualTimeIso : undefined,
        flightStatus: status,
        aircraftParkingPosition: bp.stand,
        gateNumber: bp.gate,
        baggageBeltNumber: bp.belt,
        trafficType: bp.trafficType || 'J',
        aviation: bp.arrivalDepartureFlag === 'A' ? 'arrival' : 'departure',
      };

      flights.push(flightRecord);
    }
  }

  return flights;
}
