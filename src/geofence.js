// geofence.js
import { ROUTES } from "./checkpoints.js";

// Haversine formula: distance in km between two lat/lng points
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Find the checkpoint closest to a given position, and estimate how far
// along the route (in km) that position roughly corresponds to.
export function locateOnRoute(routeKey, lat, lng) {
  const route = ROUTES[routeKey];
  if (!route) return null;

  let nearest = null;
  let nearestDist = Infinity;
  route.checkpoints.forEach((cp) => {
    const d = haversineKm(lat, lng, cp.lat, cp.lng);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = cp;
    }
  });

  return { nearestCheckpoint: nearest, distanceToNearestKm: nearestDist };
}

// Estimated average speed (km/h) between two GPS pings
export function speedKmh(prevPing, currPing) {
  if (!prevPing) return null;
  const distKm = haversineKm(prevPing.lat, prevPing.lng, currPing.lat, currPing.lng);
  const hours = (currPing.timestamp - prevPing.timestamp) / 1000 / 3600;
  if (hours <= 0) return null;
  return distKm / hours;
}

// Given the latest and previous ping for a route, produce the full JSON
// payload in the same shape the dashboard's data.json already expects.
export function buildRouteStatus(routeKey, latestPing, prevPing) {
  const route = ROUTES[routeKey];
  if (!route || !latestPing) return null;

  const { nearestCheckpoint, distanceToNearestKm } = locateOnRoute(
    routeKey,
    latestPing.lat,
    latestPing.lng
  );

  const totalRouteKm = route.checkpoints[route.checkpoints.length - 1].distanceKm;
  const progressPercent = Math.min(
    100,
    Math.round((nearestCheckpoint.distanceKm / totalRouteKm) * 100)
  );

  const speed = speedKmh(prevPing, latestPing);

  const checkpoints = route.checkpoints
    .filter((cp) => cp.resources) // only checkpoints meant for display have resources defined
    .map((cp) => {
      let statusColor = "green";
      let status = "On track";

      if (cp.id === nearestCheckpoint.id) {
        statusColor = "amber";
        status = "Approaching";
        if (speed !== null && cp.paceAlertThresholdKmh && speed < cp.paceAlertThresholdKmh) {
          statusColor = "red";
          status = "Slow pace";
        }
      } else if (cp.distanceKm < nearestCheckpoint.distanceKm) {
        statusColor = "green";
        status = "Passed";
      } else {
        statusColor = "green";
        status = "On track";
      }

      // rough ETA: remaining distance / assumed walking pace (fallback 3 km/h)
      const remainingKm = cp.distanceKm - nearestCheckpoint.distanceKm;
      const assumedPace = speed && speed > 0.5 ? speed : 3;
      const etaHours = Math.max(0, remainingKm / assumedPace);
      const windowStart = formatEta(etaHours);
      const windowEnd = formatEta(etaHours + 0.5);

      return {
        name: cp.name,
        status,
        statusColor,
        windowStart,
        windowEnd,
        resources: cp.resources,
        lat: cp.lat,
        lng: cp.lng
      };
    });

  const alerts = [];
  if (speed !== null && nearestCheckpoint.paceAlertThresholdKmh && speed < nearestCheckpoint.paceAlertThresholdKmh) {
    alerts.push({
      time: formatNow(latestPing.timestamp),
      text: `Pace near ${nearestCheckpoint.name} dropped below threshold (${speed.toFixed(1)} km/h); flagged for review.`
    });
  }
  const minutesSincePing = (Date.now() - latestPing.timestamp) / 1000 / 60;
  if (minutesSincePing > 10) {
    alerts.push({
      time: formatNow(Date.now()),
      text: `No position update received for ${Math.round(minutesSincePing)} minutes; escalated to supervisor.`
    });
  }

  return {
    label: route.label,
    progressPercent,
    currentPosition: { lat: latestPing.lat, lng: latestPing.lng },
    checkpoints,
    alerts
  };
}

function formatEta(hoursFromNow) {
  const d = new Date(Date.now() + hoursFromNow * 3600 * 1000);
  return d.toTimeString().slice(0, 5);
}

function formatNow(ts) {
  return new Date(ts).toTimeString().slice(0, 5) + " IST";
}
