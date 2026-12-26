import type { Pip, Region } from './cardDetector';

const FULL_VIEW: Region = { x: 0, y: 0, size: 1 };

/**
 * Side of the region, relative to the space taken by the corners. It leaves room
 * for a card that lands a bit off the pile
 */
const MARGIN = 2;

/** Zooming more than this doesn't help the model */
const MIN_SIZE = 0.5;

/**
 * Decides which part of the image the model must read.
 *
 * The model reads a small image, because it's faster: the pile must fill it, or
 * the corners are too small. So the first reading after a movement is around the
 * pile. The next one is on the full view: the pile may be elsewhere, and the
 * tracker must not forget the cards around it.
 */
export class PileFinder {
	private pile = FULL_VIEW;
	private isPileNext = true;

	getRegion(isMoving: boolean): Region {
		return this.isPileNext && !isMoving ? this.pile : FULL_VIEW;
	}

	/** To be called after every reading, with the region that was read */
	update(pips: Array<Pip>, region: Region, isMoving: boolean) {
		const isFullView = region.size === 1;
		// While moving, a hand may hide the pile
		this.isPileNext = isFullView || isMoving;
		if (isFullView && !isMoving && pips.length > 0) {
			this.pile = getRegionAround(pips);
		}
	}
}

function getRegionAround(pips: Array<Pip>): Region {
	const left = Math.min(...pips.map((pip) => pip.x - pip.width / 2));
	const right = Math.max(...pips.map((pip) => pip.x + pip.width / 2));
	const top = Math.min(...pips.map((pip) => pip.y - pip.height / 2));
	const bottom = Math.max(...pips.map((pip) => pip.y + pip.height / 2));

	const side = MARGIN * Math.max(right - left, bottom - top);
	const size = Math.min(Math.max(side, MIN_SIZE), 1);
	// Inside the view
	const place = (center: number) =>
		Math.min(Math.max(center - size / 2, 0), 1 - size);
	return {
		x: place((left + right) / 2),
		y: place((top + bottom) / 2),
		size
	};
}
