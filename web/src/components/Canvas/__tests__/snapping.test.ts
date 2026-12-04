import { describe, expect, it } from 'vitest';
import { nearestAlignDelta, snapAngle } from '../CanvasElement';

describe('snapAngle', () => {
    it('snaps to 15° steps within 3°', () => {
        expect(snapAngle(46.5, false)).toBe(45);
        expect(snapAngle(88, false)).toBe(90);
    });
    it('keeps the raw angle away from a step', () => {
        expect(snapAngle(37, false)).toBe(37);
    });
    it('is exact to 1° with Shift', () => {
        expect(snapAngle(46.4, true)).toBe(46);
        expect(snapAngle(88.6, true)).toBe(89);
    });
});

describe('nearestAlignDelta', () => {
    it('aligns to a close edge', () => {
        expect(nearestAlignDelta([100], [104])).toBe(4);
    });
    it('ignores edges further away than the threshold', () => {
        expect(nearestAlignDelta([100], [120])).toBe(0);
    });
    it('picks the closest of several candidates', () => {
        expect(nearestAlignDelta([100, 150], [97, 152])).toBe(2);
    });
});
