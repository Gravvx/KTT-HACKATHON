// app/frontend/src/components/CivicMap.jsx
// Interactive OpenStreetMap Geo-tagging Component using Leaflet with Precision GPS Watch + Street Search
import React, { useEffect, useRef, useState } from 'react';

function CivicMap({ issues = [], selectedLocation = null, onLocationSelect = null, isPickerMode = false }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const pickerMarkerRef = useRef(null);
  const accuracyCircleRef = useRef(null);
  const issuesLayerRef = useRef(null);
  const watchIdRef = useRef(null);

  const [geoLocating, setGeoLocating] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [currentAddress, setCurrentAddress] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [mapNotice, setMapNotice] = useState('');

  // Neutral India center until GPS / Search / Issues zoom to exact location
  const defaultCenter = [20.5937, 78.9629];
  const defaultZoom = 5;

  useEffect(() => {
    if (!mapContainerRef.current || !window.L) return;

    if (!mapInstanceRef.current) {
      const initialCoords =
        selectedLocation?.lat && selectedLocation?.lng
          ? [selectedLocation.lat, selectedLocation.lng]
          : defaultCenter;
      const initialZoom = selectedLocation?.lat && selectedLocation?.lng ? 15 : defaultZoom;

      const map = window.L.map(mapContainerRef.current, {
        zoomControl: true,
        scrollWheelZoom: true,
      }).setView(initialCoords, initialZoom);

      // Clean OpenStreetMap tiles
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      issuesLayerRef.current = window.L.layerGroup().addTo(map);
      mapInstanceRef.current = map;

      // Force tile size recalculation when inside modal/animated containers
      setTimeout(() => map.invalidateSize(), 250);

      // Click anywhere on map to geo-tag exact street point
      map.on('click', async (e) => {
        if (!onLocationSelect && !isPickerMode) return;
        const { lat, lng } = e.latlng;
        setGpsAccuracy(null);
        setMapNotice('');
        if (accuracyCircleRef.current) {
          accuracyCircleRef.current.remove();
          accuracyCircleRef.current = null;
        }
        await setPickerPin(lat, lng, map);
      });
    }

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  // Update complaint markers and fit map bounds cleanly in view mode
  useEffect(() => {
    if (!mapInstanceRef.current || !window.L || !issuesLayerRef.current) return;

    issuesLayerRef.current.clearLayers();
    const validBounds = [];

    issues.forEach((issue) => {
      const latNum = Number(issue.lat ?? issue.coordinates?.lat);
      const lngNum = Number(issue.lng ?? issue.coordinates?.lng);
      const hasRealCoords = Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum !== 0 && lngNum !== 0;

      if (!hasRealCoords) return;

      validBounds.push([latNum, lngNum]);

      const color =
        issue.category?.includes('Road') || issue.category === 'ROADS'
          ? '#ff007a'
          : issue.category?.includes('Sanitation') || issue.category === 'SANITATION'
          ? '#a3ff00'
          : issue.category?.includes('Water') || issue.category === 'WATER'
          ? '#00d2ff'
          : '#ffd600';

      const customIcon = window.L.divIcon({
        className: 'custom-map-marker',
        html: `<div style="background-color: ${color}; width: 26px; height: 26px; border: 2px solid black; box-shadow: 2px 2px 0px black; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: bold;">📍</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 26],
        popupAnchor: [0, -24],
      });

      const rawPortal = issue.officialPortalUrl || '';
      const portalUrl = rawPortal.startsWith('http') ? rawPortal : 'https://pgportal.gov.in/';

      const popupContent = `
        <div style="font-family: sans-serif; font-size: 12px; color: #000; min-width: 190px;">
          <div style="font-size: 10px; font-weight: bold; text-transform: uppercase; background: #000; color: #a3ff00; padding: 2px 5px; display: inline-block; margin-bottom: 4px;">${issue.id}</div>
          <div style="font-weight: 800; font-size: 13px; margin-bottom: 4px;">${issue.title}</div>
          <div style="color: #444; margin-bottom: 4px;"><strong>Location:</strong> ${issue.location || 'Pinned Location'}</div>
          <div style="color: #444; margin-bottom: 6px;"><strong>Status:</strong> ${issue.status}</div>
          <a href="${portalUrl}" target="_blank" rel="noopener noreferrer" style="display: block; background: #000; color: #a3ff00; text-align: center; font-weight: bold; text-decoration: none; padding: 5px; font-size: 11px; text-transform: uppercase; border: 1px solid black;">🌐 Open Official Portal ➔</a>
        </div>
      `;

      window.L.marker([latNum, lngNum], { icon: customIcon })
        .bindPopup(popupContent)
        .addTo(issuesLayerRef.current);
    });

    if (!isPickerMode && validBounds.length > 0 && !pickerMarkerRef.current) {
      if (validBounds.length === 1) {
        mapInstanceRef.current.setView(validBounds[0], 13);
      } else {
        mapInstanceRef.current.fitBounds(validBounds, { padding: [40, 40], maxZoom: 14 });
      }
    }
  }, [issues, isPickerMode]);

  const setPickerPin = async (lat, lng, map = mapInstanceRef.current) => {
    if (!window.L || !map) return;

    if (pickerMarkerRef.current) {
      pickerMarkerRef.current.setLatLng([lat, lng]);
    } else {
      const pinIcon = window.L.divIcon({
        className: 'picker-pin',
        html: `<div style="background-color: #ff007a; color: white; width: 32px; height: 32px; border: 2px solid black; box-shadow: 3px 3px 0px black; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: bold; border-radius: 50%;">🎯</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      pickerMarkerRef.current = window.L.marker([lat, lng], {
        icon: pinIcon,
        draggable: true,
      }).addTo(map);

      pickerMarkerRef.current.on('dragend', async (event) => {
        const position = event.target.getLatLng();
        setGpsAccuracy(null);
        setMapNotice('');
        if (accuracyCircleRef.current) {
          accuracyCircleRef.current.remove();
          accuracyCircleRef.current = null;
        }
        await reverseGeocode(position.lat, position.lng);
      });
    }

    await reverseGeocode(lat, lng);
  };

  const reverseGeocode = async (lat, lng) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en&format=json`
      );
      if (res.ok) {
        const data = await res.json();
        const addr = data.address || {};
        const shortParts = [
          addr.road || addr.pedestrian || addr.neighbourhood,
          addr.suburb || addr.quarter || addr.village || addr.town,
          addr.city || addr.state_district,
        ].filter(Boolean);

        const address =
          shortParts.length >= 2
            ? shortParts.join(', ')
            : data.display_name || `Geo-tag: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        setCurrentAddress(address);

        if (onLocationSelect) {
          onLocationSelect({
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            address,
          });
        }
        return;
      }
    } catch (e) {
      // Fallback below
    }

    const fallback = `Geo-tag: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    setCurrentAddress(fallback);
    if (onLocationSelect) {
      onLocationSelect({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        address: fallback,
      });
    }
  };

  // Search specific street, landmark, neighborhood or pincode via Nominatim
  const handleSearchLocation = async (e) => {
    if (e) e.preventDefault();
    const query = searchText.trim();
    if (!query) return;

    setSearching(true);
    setMapNotice('');
    setSearchResults([]);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&addressdetails=1&limit=5&countrycodes=in&accept-language=en`
      );
      if (res.ok) {
        const results = await res.json();
        if (Array.isArray(results) && results.length > 0) {
          if (results.length === 1) {
            selectSearchResult(results[0]);
          } else {
            setSearchResults(results);
          }
        } else {
          setMapNotice('No matching street or area found. Try adding your city name (e.g. "Kothrud Pune").');
        }
      }
    } catch (err) {
      setMapNotice('Search failed. You can click directly on the map to pin your exact spot.');
    } finally {
      setSearching(false);
    }
  };

  const selectSearchResult = async (place) => {
    const lat = Number(place.lat);
    const lng = Number(place.lon);
    setSearchResults([]);
    setSearchText(place.display_name.split(',').slice(0, 3).join(', '));
    setGpsAccuracy(null);
    setMapNotice('📍 Exact searched location pinned! Drag 🎯 if you want to adjust by a few meters.');
    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([lat, lng], 16);
      await setPickerPin(lat, lng);
    }
  };

  // High-precision watchPosition tracker that filters out coarse cached ISP/city centroids (like Bund Garden IP hubs)
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMapNotice('Geolocation is not supported in this browser. Search your area below.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setGeoLocating(true);
    setMapNotice('Refining live GPS signal (avoiding stale ISP cache)...');

    let bestPos = null;
    let settled = false;

    const applyBestPosition = async (pos) => {
      if (settled) return;
      settled = true;
      setGeoLocating(false);

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      const { latitude, longitude, accuracy } = pos.coords;
      setGpsAccuracy(Math.round(accuracy));

      if (accuracyCircleRef.current) {
        accuracyCircleRef.current.remove();
        accuracyCircleRef.current = null;
      }

      if (mapInstanceRef.current) {
        const zoomLevel = accuracy <= 150 ? 17 : accuracy <= 500 ? 15 : 13;
        mapInstanceRef.current.setView([latitude, longitude], zoomLevel);

        if (accuracy > 150 && window.L) {
          accuracyCircleRef.current = window.L.circle([latitude, longitude], {
            radius: Math.min(accuracy, 3000),
            color: '#ff007a',
            fillColor: '#ff007a',
            fillOpacity: 0.1,
            dashArray: '6, 6',
          }).addTo(mapInstanceRef.current);
        }

        await setPickerPin(latitude, longitude);
      }

      if (accuracy > 400) {
        const km = (accuracy / 1000).toFixed(1);
        setMapNotice(
          `⚠️ Desktop/Wi-Fi estimated approximate ISP hub (±${km} km). Type your exact street or pincode below to pin precisely!`
        );
      } else {
        setMapNotice(`✅ Exact location locked (±${Math.round(accuracy)}m accuracy).`);
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (!bestPos || pos.coords.accuracy < bestPos.coords.accuracy) {
          bestPos = pos;
        }
        // If we got high accuracy (<= 60m), finish immediately
        if (pos.coords.accuracy <= 60) {
          applyBestPosition(pos);
        }
      },
      (err) => {
        if (bestPos) {
          applyBestPosition(bestPos);
        } else {
          settled = true;
          setGeoLocating(false);
          console.warn('Geolocation error:', err.message);
          setMapNotice(
            'Could not detect browser GPS permission. Please search your area/street in the search box below.'
          );
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 9000 }
    );

    // After 3.5 seconds, lock the best accuracy reading collected so far
    setTimeout(() => {
      if (!settled && bestPos) {
        applyBestPosition(bestPos);
      }
    }, 3500);
  };

  return (
    <div className="relative w-full border-2 border-black shadow-[4px_4px_0px_#000000] overflow-hidden bg-white">
      {/* Map Header Action Bar */}
      <div className="bg-black text-white p-2.5 px-3 flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 bg-[#a3ff00] border border-black"></span>
          <span className="font-bold uppercase text-[#a3ff00]">
            {isPickerMode ? '🎯 Search or Tap Map to Pin' : '🗺️ Civic Grievances Geo-Map'}
          </span>
          {gpsAccuracy !== null && (
            <span
              className={`px-1.5 py-0.5 text-[10px] font-bold uppercase border border-black ${
                gpsAccuracy <= 300 ? 'bg-[#a3ff00] text-black' : 'bg-[#ffd600] text-black'
              }`}
            >
              ±{gpsAccuracy >= 1000 ? `${(gpsAccuracy / 1000).toFixed(1)}km` : `${gpsAccuracy}m`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={geoLocating}
            aria-label="Detect live GPS location"
            className="btn-neo bg-[#a3ff00] hover:bg-[#8ee000] text-black border border-black px-2.5 py-1 text-[11px] font-bold uppercase cursor-pointer flex items-center gap-1"
          >
            <span>📍</span>
            <span>{geoLocating ? 'Locking GPS...' : 'My Live GPS'}</span>
          </button>
        </div>
      </div>

      {/* Exact Area / Street / Pincode Search Bar (Eliminates ISP Hub Guessing like Bund Garden) */}
      <div className="bg-zinc-100 border-b-2 border-black p-2 px-3">
        <form onSubmit={handleSearchLocation} className="flex items-center gap-2">
          <label htmlFor="map-location-search" className="sr-only">Search street, locality, or pincode</label>
          <input
            id="map-location-search"
            type="text"
            aria-label="Search exact street, landmark, or pincode"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Type exact street, area, or pincode (e.g. Kothrud Pune, 411038)..."
            className="flex-1 bg-white border-2 border-black px-2.5 py-1.5 text-xs font-medium outline-none"
          />
          <button
            type="submit"
            disabled={searching || !searchText.trim()}
            className="btn-neo bg-black text-[#a3ff00] border-2 border-black px-3 py-1.5 text-[11px] font-extrabold uppercase cursor-pointer disabled:opacity-50"
          >
            {searching ? 'Finding...' : 'Find 📍'}
          </button>
        </form>

        {/* Search Dropdown Results */}
        {searchResults.length > 0 && (
          <div className="mt-1.5 bg-white border-2 border-black divide-y divide-zinc-200 max-h-40 overflow-y-auto shadow-[3px_3px_0px_#000000]">
            {searchResults.map((place, idx) => (
              <button
                key={place.place_id || idx}
                type="button"
                onClick={() => selectSearchResult(place)}
                className="w-full text-left px-3 py-2 text-xs font-medium hover:bg-[#a3ff00] text-black cursor-pointer flex items-center gap-2"
              >
                <span>📌</span>
                <span className="truncate">{place.display_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Notice / Coarse Accuracy Warning */}
      {mapNotice && (
        <div
          role="status"
          className="bg-[#ffd600] border-b-2 border-black p-2 px-3 text-[11px] font-bold text-black"
        >
          {mapNotice}
        </div>
      )}

      {/* Selected Address Indicator (in Picker Mode) */}
      {isPickerMode && currentAddress && (
        <div className="bg-yellow-50 border-b-2 border-black p-2 px-3 text-xs font-medium text-black flex items-center gap-2">
          <span className="font-bold uppercase text-[10px] bg-black text-[#a3ff00] px-1.5 py-0.2 shrink-0">
            Selected Pin
          </span>
          <span className="truncate">{currentAddress}</span>
        </div>
      )}

      {/* Leaflet Map Div */}
      <div
        ref={mapContainerRef}
        style={{ height: isPickerMode ? '240px' : '340px', width: '100%', zIndex: 1 }}
      />
    </div>
  );
}

export default CivicMap;
