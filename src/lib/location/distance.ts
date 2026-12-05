/** How far a saved address is from where the person is now. Pure, so it is tested without a phone. */
import type { Point } from '@/lib/checkout/pick-request';

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres (haversine). */
export function distanceMetres(a: Point, b: Point): number {
    const dLat = rad(b.latitude - a.latitude);
    const dLong = rad(b.longitude - a.longitude);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLong / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "350 m" under a kilometre (to the nearest 10 m), "1.2 km" under 10 km, "24 km" after that. */
export function formatDistance(metres: number): string {
    if (!Number.isFinite(metres) || metres < 0) return '';
    if (metres < 995) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
    const km = metres / 1000;
    if (km < 9.95) return `${km.toFixed(1)} km`;
    return `${Math.round(km).toLocaleString('en-IN')} km`;
}

/** A saved address's coordinates, or null when it has none (older addresses saved by pincode). */
export function pointOf(address: { lat?: string | null; long?: string | null }): Point | null {
    const latitude = Number(address.lat);
    const longitude = Number(address.long);
    if (!address.lat?.trim() || !address.long?.trim()) return null;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) return null;
    return { latitude, longitude };
}

/** The distance label for a card, or '' when either end is unknown. */
export function distanceLabel(from: Point | null | undefined, address: { lat?: string | null; long?: string | null }): string {
    const to = pointOf(address);
    return from && to ? formatDistance(distanceMetres(from, to)) : '';
}
