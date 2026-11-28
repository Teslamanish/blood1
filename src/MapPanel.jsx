import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from "react-leaflet";

const bloodGroups = ["Any", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

function FitMap({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length) map.fitBounds(points.map((point) => [point.latitude, point.longitude]), { padding: [36, 36], maxZoom: 12 });
  }, [map, points]);
  return null;
}

function matchesFilter(value, filter) {
  return !filter || (value || "").toLowerCase().includes(filter.trim().toLowerCase());
}

export default function MapPanel({ donors, requests }) {
  const [filters, setFilters] = useState({ bloodGroup: "Any", city: "", area: "", urgency: "Any" });
  const cities = {
    Pune: [18.5204, 73.8567],
    Mumbai: [19.076, 72.8777],
    Bengaluru: [12.9716, 77.5946],
    Delhi: [28.6139, 77.209],
    Hyderabad: [17.385, 78.4867],
    Chennai: [13.0827, 80.2707],
    Kolkata: [22.5726, 88.3639],
    Ahmedabad: [23.0225, 72.5714],
  };
  const cityCoordinates = new Map(
    Object.entries(cities).map(([city, coordinates]) => [city.toLowerCase(), coordinates])
  );
  const points = useMemo(() => {
    const matchesCommonFilters = (point) =>
      (filters.bloodGroup === "Any" || point.bloodGroup === filters.bloodGroup) &&
      matchesFilter(point.city, filters.city) &&
      matchesFilter(point.area, filters.area);
    const donorPoints = donors.filter(matchesCommonFilters);
    const requestPoints = requests
      .filter((request) =>
        request.verificationStatus === "verified" &&
        ["Pending", "In Progress"].includes(request.status) &&
        (filters.urgency === "Any" || request.urgency === filters.urgency) &&
        matchesCommonFilters(request) &&
        cityCoordinates.has((request.city || "").toLowerCase())
      )
      .map((request) => ({
        id: `request-${request.id}`,
        kind: "request",
        bloodGroup: request.bloodGroup,
        urgency: request.urgency,
        hospital: request.hospital,
        city: request.city,
        area: request.area,
        latitude: cityCoordinates.get(request.city.toLowerCase())[0],
        longitude: cityCoordinates.get(request.city.toLowerCase())[1],
      }));
    return [...donorPoints, ...requestPoints];
  }, [donors, requests, filters]);
  const center = points.length ? [points[0].latitude, points[0].longitude] : [20.5937, 78.9629];

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }

  return <div className="map-panel">
    <div className="map-filters" aria-label="Filter community map">
      <label><span>Blood group</span><select name="bloodGroup" value={filters.bloodGroup} onChange={updateFilter}>{bloodGroups.map((group) => <option key={group}>{group}</option>)}</select></label>
      <label><span>City</span><input name="city" value={filters.city} onChange={updateFilter} placeholder="Any city" /></label>
      <label><span>Area</span><input name="area" value={filters.area} onChange={updateFilter} placeholder="Any area" /></label>
      <label><span>Request urgency</span><select name="urgency" value={filters.urgency} onChange={updateFilter}><option>Any</option><option>Critical</option><option>Urgent</option><option>Routine</option></select></label>
      <button className="button-text" type="button" onClick={() => setFilters({ bloodGroup: "Any", city: "", area: "", urgency: "Any" })}>Clear filters</button>
    </div>
    <p className="map-result-summary" aria-live="polite">
      {points.filter((point) => point.kind !== "request").length} opted-in donor locations · {points.filter((point) => point.kind === "request").length} verified active requests
    </p>
    <div className="map-frame">
      <MapContainer center={center} zoom={5} scrollWheelZoom={false} className="leaflet-map">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitMap points={points} />
        {points.map((point) => (
          <CircleMarker
            key={point.id}
            center={[point.latitude, point.longitude]}
            radius={point.kind === "request" ? 9 : 7}
            pathOptions={{ color: point.kind === "request" ? "#bd3b41" : "#148268", fillColor: point.kind === "request" ? "#e76d6d" : "#31ad85", fillOpacity: 0.88, weight: 2 }}
          >
            <Popup>
              <strong>{point.kind === "request" ? `Active ${point.urgency.toLowerCase()} request · ${point.hospital}` : "Available donor"}</strong>
              <br />{point.bloodGroup} · {point.area}, {point.city}
              {point.kind === "request" && <><br /><small>City-level marker; coordinate with the hospital directly.</small></>}
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
    {!points.length && <p className="map-empty">No opted-in donor locations or verified requests from supported cities match these filters.</p>}
    <small className="map-location-note">Request pins use city-level locations for supported cities; donor pins are approximate and shown only with explicit consent.</small>
  </div>;
}
