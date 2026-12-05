import { describe, expect, it } from 'vitest';

import {
    addressSubtitle,
    addressTitle,
    areaOf,
    composeLine1,
    formFor,
    landmarkLine,
    toAddressInput,
    toLabel,
    validateDetails,
    type DetailsForm,
} from './address-details';

const place = { formattedAddress: 'Sipri Bazar, Jhansi, Uttar Pradesh 284003, India', city: 'Jhansi', pincode: '284003' };
const form = (over: Partial<DetailsForm> = {}): DetailsForm => ({ house: 'Flat 302', street: '', landmark: '', label: null, city: 'Jhansi', pincode: '284003', ...over });

describe('labels', () => {
    it('maps Home / Work / Other in any case, and nothing else', () => {
        expect(toLabel(' home ')).toBe('Home');
        expect(toLabel('WORK')).toBe('Work');
        expect(toLabel('Other')).toBe('Other');
        expect(toLabel('Mom')).toBeNull();
        expect(toLabel(null)).toBeNull();
        expect(toLabel(3)).toBeNull();
    });
});

describe('formFor', () => {
    it('starts a new address from the spot, with the found pincode locked', () => {
        expect(formFor(place)).toEqual({ form: form({ house: '' }), pincodeLocked: true });
    });
    it('leaves the pincode open when the map found none', () => {
        expect(formFor({ ...place, pincode: '' }).pincodeLocked).toBe(false);
    });
    it('prefills an edit with the saved details, and the spot wins for city and pincode', () => {
        const saved = { id: 'a1', line1: 'Flat 302, MG Road', city: 'Jaipur', pincode: '302001', house: 'Flat 302', street: 'MG Road', landmark: 'Near City Mall', label: 'work' };
        expect(formFor(place, saved).form).toEqual({ house: 'Flat 302', street: 'MG Road', landmark: 'Near City Mall', label: 'Work', city: 'Jhansi', pincode: '284003' });
        expect(formFor({ formattedAddress: '', city: '', pincode: '' }, saved).form).toMatchObject({ city: 'Jaipur', pincode: '302001' });
    });
    it('puts an old row line1 in the house field', () => {
        expect(formFor(place, { id: 'a1', line1: 'EWS/2/9 Ashiana Greens', city: 'Jhansi', pincode: '284003' }).form.house).toBe('EWS/2/9 Ashiana Greens');
    });
});

describe('validateDetails', () => {
    it('needs a house, a city and a 6-digit pincode, and names the field', () => {
        expect(validateDetails(form({ house: '  ' }))).toEqual({ field: 'house', message: 'Add your house or flat number' });
        expect(validateDetails(form({ city: '' }))?.field).toBe('city');
        expect(validateDetails(form({ pincode: '28400' }))?.field).toBe('pincode');
        expect(validateDetails(form())).toBeNull();
    });
    it('caps the lengths the server caps', () => {
        expect(validateDetails(form({ house: 'x'.repeat(121) }))?.field).toBe('house');
        expect(validateDetails(form({ street: 'x'.repeat(201) }))?.field).toBe('street');
        expect(validateDetails(form({ landmark: 'x'.repeat(121) }))?.field).toBe('landmark');
    });
});

describe('line1 for older readers (same rule as the server)', () => {
    it('takes the area before the city', () => {
        expect(areaOf(place.formattedAddress, 'Jhansi', '284003')).toBe('Sipri Bazar');
        expect(areaOf('Jhansi, Uttar Pradesh 284003, India', 'Jhansi', '284003')).toBeNull();
        expect(areaOf('Jhansi, Uttar Pradesh, India', 'Jhansi', null)).toBeNull();
        expect(areaOf('7JVW+XX Jhansi, Uttar Pradesh, India', 'Jhansi', null)).toBeNull();
        expect(areaOf('Somewhere odd', 'Jhansi', '284003')).toBeNull();
        expect(areaOf(null)).toBeNull();
    });
    it('is "house, street", else "house, map area"', () => {
        expect(composeLine1({ house: 'Flat 302', street: 'Shanti Apartments', ...place })).toBe('Flat 302, Shanti Apartments, Sipri Bazar');
        expect(composeLine1({ house: 'Flat 302', street: ' ', ...place })).toBe('Flat 302, Sipri Bazar');
        expect(composeLine1({ house: 'Sipri Bazar', ...place })).toBe('Sipri Bazar');
        expect(composeLine1({ house: 'H-12' })).toBe('H-12');
        expect(composeLine1({ house: 'Rampur House, Flat 2', street: 'Rampur' })).toBe('Rampur House, Flat 2, Rampur');
        // An older row's whole line1 in house: its area is not repeated.
        expect(composeLine1({ house: 'H-12, Sipri Bazar, Jhansi', ...place })).toBe('H-12, Sipri Bazar, Jhansi');
    });
});

describe('toAddressInput', () => {
    it('sends the trimmed parts, line1, the pin and blanks as null', () => {
        expect(toAddressInput(form({ house: ' Flat 302 ', landmark: 'Near City Mall', label: 'Home' }), { latitude: 25.4, longitude: 78.5, place })).toEqual({
            line1: 'Flat 302, Sipri Bazar',
            house: 'Flat 302',
            street: null,
            landmark: 'Near City Mall',
            label: 'Home',
            formattedAddress: place.formattedAddress,
            city: 'Jhansi',
            pincode: '284003',
            lat: '25.4',
            long: '78.5',
        });
    });
});

describe('card text', () => {
    const row = { line1: 'Flat 302, Sipri Bazar', city: 'Jhansi', pincode: '284003' };
    it('titles by label when set, with the address underneath', () => {
        expect(addressTitle({ ...row, label: 'Home' })).toBe('Home');
        expect(addressSubtitle({ ...row, label: 'Home' })).toBe('Flat 302, Sipri Bazar, Jhansi - 284003');
    });
    it('falls back to line1 and city - pincode', () => {
        expect(addressTitle({ ...row, label: null })).toBe('Flat 302, Sipri Bazar');
        expect(addressSubtitle(row as never)).toBe('Jhansi - 284003');
        expect(addressTitle({ line1: '', city: 'Jhansi', label: 'Gym' })).toBe('Jhansi');
    });
});

describe('landmarkLine', () => {
    it('adds "Near" to a bare landmark', () => {
        expect(landmarkLine('City Mall')).toBe('Near City Mall');
    });

    it('keeps a landmark that already says where it is', () => {
        expect(landmarkLine('Near gate 2')).toBe('Near gate 2');
        expect(landmarkLine('near gate 2')).toBe('near gate 2');
        expect(landmarkLine('Opp. SBI bank')).toBe('Opp. SBI bank');
        expect(landmarkLine('Behind the temple')).toBe('Behind the temple');
        expect(landmarkLine('Next to Metro')).toBe('Next to Metro');
    });

    it('does not mistake a word that only starts the same way', () => {
        expect(landmarkLine('Nearby Park')).toBe('Near Nearby Park');
        expect(landmarkLine('Oppo store')).toBe('Near Oppo store');
    });

    it('shows nothing for an empty landmark', () => {
        expect(landmarkLine(null)).toBeNull();
        expect(landmarkLine('   ')).toBeNull();
    });
});
