import { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix leaflet icon issue in React
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const MapUpdater = ({ path }: { path: [number, number][] }) => {
  const map = useMap();
  useEffect(() => {
    if (path.length > 0) {
      const bounds = L.latLngBounds(path);
      map.fitBounds(bounds, { padding: [50, 50] });
    } else {
      map.setView([39.8283, -98.5795], 4);
    }
  }, [path, map]);
  return null;
};

const createCustomIcon = (color: string) => {
  return L.divIcon({
    className: 'custom-icon',
    html: `<div style="background-color: ${color}; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.3);"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
};

const originIcon = createCustomIcon('#22c55e'); // Green
const destinationIcon = createCustomIcon('#ef4444'); // Red
const pickupIcon = createCustomIcon('#eab308'); // Yellow

interface TimelineEvent {
  start: number;
  end: number;
  status: string;
  duration: number;
  label: string;
}

interface RouteResponse {
  route_coordinates: [number, number][];
  waypoints: {
    origin: [number, number];
    pickup: [number, number];
    destination: [number, number];
  };
  total_miles: number;
  total_drive_hours: number;
  pdf_base64: string;
  timeline: TimelineEvent[];
}

interface Suggestion {
  display_name: string;
  lat: string;
  lon: string;
}

interface AutocompleteProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
}

const AutocompleteInput: React.FC<AutocompleteProps> = ({ label, placeholder, value, onChange }) => {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!value || value.length < 3) {
      setSuggestions([]);
      return;
    }
    
    // Add a debounce to avoid hammering the free OpenStreetMap API
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(value)}&limit=5&countrycodes=us`, {
          headers: { 'User-Agent': 'IntelliLog/1.0' }
        });
        if (res.ok) {
          const data = await res.json();
          setSuggestions(data);
          setShowDropdown(true);
        }
      } catch (err) {
        console.error("Autocomplete fetch error: ", err);
      }
    }, 600);
    
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <div className="relative" ref={dropdownRef}>
      <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
      <input
        type="text"
        required
        className="w-full bg-slate-50 border border-slate-300 rounded-md px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        onFocus={() => {
          if (suggestions.length > 0) setShowDropdown(true);
        }}
      />
      
      {showDropdown && suggestions.length > 0 && (
        <ul className="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-60 overflow-auto">
          {suggestions.map((s, idx) => (
            <li 
              key={idx}
              className="px-4 py-2 hover:bg-slate-50 cursor-pointer text-sm text-slate-700 border-b border-slate-100 last:border-0 truncate"
              onClick={() => {
                onChange(s.display_name);
                setShowDropdown(false);
              }}
            >
              {s.display_name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

function App() {
  const [currentLoc, setCurrentLoc] = useState('');
  const [pickupLoc, setPickupLoc] = useState('');
  const [dropoffLoc, setDropoffLoc] = useState('');
  const [cycleUsed, setCycleUsed] = useState('0');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [routeData, setRouteData] = useState<RouteResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    try {
      const res = await fetch('http://localhost:8000/api/route/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_location: currentLoc,
          pickup_location: pickupLoc,
          dropoff_location: dropoffLoc,
          cycle_used: cycleUsed
        })
      });
      
      if (!res.ok) {
        throw new Error(`API Error: ${res.statusText}`);
      }
      
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      
      setRouteData(data);
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Ensure the backend server is running on port 8000.');
    } finally {
      setLoading(false);
    }
  };

  const renderRoute = () => {
    const path: [number, number][] = routeData?.route_coordinates 
      ? routeData.route_coordinates.map(coord => [coord[1], coord[0]])
      : [];
      
    return (
      <div className="h-[400px] w-full rounded-md overflow-hidden border border-slate-200 shadow-sm relative z-0">
        <MapContainer center={[39.8283, -98.5795]} zoom={4} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapUpdater path={path} />
          {path.length > 0 && routeData?.waypoints && (
            <>
              {/* Outer stroke for aesthetics */}
              <Polyline positions={path} pathOptions={{ color: '#ffffff', weight: 8, opacity: 0.8 }} />
              {/* Inner stroke */}
              <Polyline positions={path} pathOptions={{ color: '#2563eb', weight: 4 }} />
              
              <Marker position={[routeData.waypoints.origin[1], routeData.waypoints.origin[0]] as [number, number]} icon={originIcon}>
                <Popup>Origin</Popup>
              </Marker>
              
              <Marker position={[routeData.waypoints.pickup[1], routeData.waypoints.pickup[0]] as [number, number]} icon={pickupIcon}>
                <Popup>Pickup Location</Popup>
              </Marker>
              
              <Marker position={[routeData.waypoints.destination[1], routeData.waypoints.destination[0]] as [number, number]} icon={destinationIcon}>
                <Popup>Destination</Popup>
              </Marker>
            </>
          )}
        </MapContainer>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20 font-sans">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <div className="p-2 bg-blue-600 text-white rounded-md">
            <svg width="24" height="24" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 leading-tight">IntelliLog Dashboard</h1>
            <p className="text-sm text-slate-500">Automated Route & ELD Generation</p>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Form Panel */}
          <div className="lg:col-span-4">
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 relative z-20">
              <h2 className="text-lg font-semibold text-slate-800 mb-6 flex items-center gap-2 border-b border-slate-100 pb-4">
                Trip Details
              </h2>
              
              <form onSubmit={handleSubmit} className="space-y-5">
                <AutocompleteInput 
                  label="Origin Location"
                  placeholder="e.g. Chicago, IL"
                  value={currentLoc}
                  onChange={setCurrentLoc}
                />
                
                <AutocompleteInput 
                  label="Pickup Waypoint"
                  placeholder="e.g. Indianapolis, IN"
                  value={pickupLoc}
                  onChange={setPickupLoc}
                />
                
                <AutocompleteInput 
                  label="Final Destination"
                  placeholder="e.g. Dallas, TX"
                  value={dropoffLoc}
                  onChange={setDropoffLoc}
                />

                <div className="pt-4 border-t border-slate-100">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Current Cycle Hours Used (70hr/8day)</label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="70"
                      step="0.1"
                      className="w-full bg-slate-50 border border-slate-300 rounded-md pl-3 pr-12 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
                      value={cycleUsed}
                      onChange={(e) => setCycleUsed(e.target.value)}
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      <span className="text-slate-500 text-sm">hrs</span>
                    </div>
                  </div>
                </div>

                <button 
                  type="submit" 
                  disabled={loading}
                  className="w-full mt-6 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-medium py-2.5 px-4 rounded-md transition-colors flex justify-center items-center gap-2"
                >
                  {loading ? (
                    <>
                      <svg width="20" height="20" className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                         <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                         <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Processing...
                    </>
                  ) : (
                    'Generate Manifest & Logistics'
                  )}
                </button>
              </form>
              
              {error && (
                <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-sm flex items-start gap-2">
                  <svg width="16" height="16" className="w-4 h-4 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p>{error}</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 space-y-8 relative z-10">
            <div className="bg-white p-2 rounded-xl shadow-sm border border-slate-200">
              {renderRoute()}
            </div>

            {routeData ? (
              <>
                <div className="grid grid-cols-2 gap-4">
                   <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 flex flex-col justify-center">
                     <p className="text-sm font-medium text-slate-500 uppercase tracking-widest mb-1">Total Distance</p>
                     <p className="text-3xl font-bold text-slate-900">{routeData.total_miles} <span className="text-lg font-normal text-slate-500">mi</span></p>
                   </div>
                   <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 flex flex-col justify-center">
                     <p className="text-sm font-medium text-slate-500 uppercase tracking-widest mb-1">Total Drive Time</p>
                     <p className="text-3xl font-bold text-slate-900">{routeData.total_drive_hours} <span className="text-lg font-normal text-slate-500">hrs</span></p>
                   </div>
                </div>

                <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-slate-800">Trip Itinerary & Rest Stops</h3>
                    <span className="bg-indigo-100 text-indigo-800 text-xs font-semibold px-2.5 py-0.5 rounded-full border border-indigo-200">
                      {routeData.timeline.length} Events
                    </span>
                  </div>
                  
                  <div className="p-6">
                    <div className="relative border-l-2 border-slate-200 ml-3 space-y-8">
                      {routeData.timeline.map((evt, idx) => {
                        let iconColor = "bg-slate-400";
                        let ringColor = "ring-slate-50";
                        
                        if (evt.status === 'driving') { iconColor = 'bg-blue-500'; ringColor = 'ring-blue-50'; }
                        if (evt.status === 'off_duty') { iconColor = 'bg-green-500'; ringColor = 'ring-green-50'; }
                        if (evt.status === 'on_duty') { iconColor = 'bg-amber-500'; ringColor = 'ring-amber-50'; }
                        if (evt.status === 'sleeper') { iconColor = 'bg-purple-500'; ringColor = 'ring-purple-50'; }
                        
                        return (
                          <div key={idx} className="relative pl-6">
                            <span className={`absolute -left-[9px] top-1.5 flex h-4 w-4 rounded-full ring-4 ${ringColor} ${iconColor}`}></span>
                            <div>
                              <h4 className="text-sm font-bold text-slate-900">{evt.label}</h4>
                              <p className="text-xs text-slate-500 mt-0.5 font-medium uppercase tracking-wide">
                                Hour {evt.start.toFixed(1)} to {evt.end.toFixed(1)} &bull; {evt.duration.toFixed(1)} hrs &bull; {evt.status.replace('_', ' ')}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-slate-800">Generated ELD PDF Report</h3>
                    <a 
                      href={`data:application/pdf;base64,${routeData.pdf_base64}`} 
                      download="IntelliLog_ELD.pdf"
                      className="bg-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-lg hover:bg-blue-700 transition shadow-sm"
                    >
                      Download PDF Document
                    </a>
                  </div>
                  
                  <div className="w-full h-[650px] bg-slate-100 flex items-center justify-center p-4">
                    {routeData.pdf_base64 ? (
                      <object 
                        data={`data:application/pdf;base64,${routeData.pdf_base64}`} 
                        type="application/pdf" 
                        className="w-full h-full rounded-md shadow-lg border border-slate-300"
                      >
                         <p>Your browser does not support inline PDFs. <a href={`data:application/pdf;base64,${routeData.pdf_base64}`} download className="text-blue-500">Download the PDF</a>.</p>
                      </object>
                    ) : (
                      <p>Loading PDF viewer...</p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="p-8 bg-white rounded-xl shadow-sm border border-slate-200 text-center">
                <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <svg width="32" height="32" className="w-8 h-8 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                  </svg>
                </div>
                <h3 className="text-lg font-medium text-slate-900 mb-1">No Logistics Data</h3>
                <p className="text-slate-500 max-w-sm mx-auto text-sm">Enter the trip parameters in the form to generate the route and ELD compliance logs.</p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
