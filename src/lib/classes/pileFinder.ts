import { getArea, type Pip, type Region } from './cardDetector';

const FULL_VIEW: Region = { x: 0, y: 0, size: 1 };

/** Where the pile is looked for, when it's too far to be seen in the full view */
const CENTER: Region = { x: 0.25, y: 0.25, size: 0.5 };

// Side of the region, relative to the space taken by the corners and to the
// biggest corner, in case there's only one. They leave room for a card that lands
// a bit off the pile
const AREA_MARGIN = 2;
const PIP_MARGIN = 8;

/** Smaller regions have fewer pixels than the model input, in a 960px video */
const MIN_SIZE = 0.35;

/** Zoomed readings in a row. The full view is needed as well: see PileFinder */
const MAX_ZOOMED = { still: 1, moving: 3 };

/** Readings without cards, after which the pile isn't there anymore */
const MAX_EMPTY = 4;

/**
 * Decides which part of the image the model must read.
 *
 * The model reads a small image, because it's faster: the pile must fill it, or
 * the corners are too small. So most readings are around the pile. Some are on
 * the full view: the pile may be elsewhere, and the tracker must not forget the
 * cards around it.
 */
export class PileFinder {
	private pile = CENTER;
	private isZoomNext = true;
	private zoomed = 0;
	private empty = 0;

	get region(): Region {
		return this.isZoomNext ? this.pile : FULL_VIEW;
	}

	/** To be called after every reading, with the region that was read */
	update(pips: Array<Pip>, region: Region, isMoving: boolean) {
		const isFullView = region.size === 1;
		this.zoomed = isFullView ? 0 : this.zoomed + 1;
		this.empty = pips.length > 0 ? 0 : this.empty + 1;

		if (pips.length > 0) {
			this.pile = getRegionAround(pips);
		} else if (this.empty >= MAX_EMPTY) {
			this.pile = CENTER;
		}

		const maxZoomed = isMoving ? MAX_ZOOMED.moving : MAX_ZOOMED.still;
		this.isZoomNext =
			isFullView || (pips.length > 0 && this.zoomed < maxZoomed);
	}
}

function getRegionAround(pips: Array<Pip>): Region {
	const { left, right, top, bottom } = getArea(pips);
	const biggestPip = Math.max(
		...pips.map((pip) => Math.max(pip.width, pip.height))
	);
	const side = Math.max(
		AREA_MARGIN * Math.max(right - left, bottom - top),
		PIP_MARGIN * biggestPip
	);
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
